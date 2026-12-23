#!/usr/bin/env python3
"""PICKUPS: retiros en el local de la tienda, para la caja de cada sucursal (mateando-local.vercel.app → solapa Pickups).
Juampi, 23-dic-2026: «un apartado PICKUPS si es Palermo Palermo, si es MDQ MDQ, con la info ahí, que puedan poner
preparado y se ponga en Empretienda también».

Es un módulo de la app de despacho del DonWeb: app.py lo carga con `pickups.registrar(app, db, es_perso, retenidas)`.
La caja no le habla directo: pasa por /api/local-pickups (Vercel). Los datos de los clientes viven solo en el servidor.

  GET  /pickups?sucursal=palermo|guemes        lista de esa sucursal (pagadas y sin retirar, las lee leer-pendientes.mjs)
  POST /pickups/<n>/preparado|retirado|deshacer  {quien, sucursal}   (deshacer = vuelve de entregado a listo)

Pasos de un retiro (Juampi, 23-dic: «cuando los chicos lo tienen listo ellos tildan preparado y le mandan a la gente que está ok»):
  1. Preparado: está armado en el local. Pasa AL INSTANTE a Empretienda con «Colocar como retirada» (PUT
     /venta/{n}/marcar-retirada), que es lo único que su panel ofrece para los retiros (no tiene «preparado») y no se deshace.
     También queda en la app de despacho (tabla envios), para que el depósito no lo arme de nuevo. La caja ofrece avisarle al
     cliente por WhatsApp. Si la sesión de Empretienda está vencida queda en cola y lo pasa el cron de cada minuto
     (`python pickups.py`), que además avisa por mail a Juampi si algo lleva más de 1 hora sin pasar.
  2. Entregado (columna `retirado`): el cliente se lo llevó. Es solo de la caja, se puede deshacer. Hasta entonces el pedido
     sigue en «Listos», con los datos guardados al prepararlo (en Empretienda ya no figura pendiente).

Solo ventas con el pago APROBADO, que sean retiro en el local y no estén retenidas (retenidas.json).
"""
import json, os, re, sqlite3, subprocess, sys, unicodedata
from datetime import datetime, timedelta
from pathlib import Path

APP = Path(os.environ.get("DESPACHO_APP", "/root/despacho/app"))
if str(APP) not in sys.path:
    sys.path.append(str(APP))            # empre_api.py vive con la app de despacho
PENDIENTES = Path(os.environ.get("DESPACHO_PENDIENTES", "/root/despacho/pendientes.json"))
AVISAR = Path(__file__).with_name("avisar.py")
SUCURSALES = {"palermo": "Palermo", "guemes": "Güemes"}
DIAS_RETIRADOS = 7                       # cuánto se ven los ya entregados en la caja
DIAS_LISTOS = 60                         # y los listos que nadie vino a buscar

ahora = lambda: datetime.now().strftime("%Y-%m-%d %H:%M")


def sucursal_de(metodo):
    """«LOCAL PALERMO HOLLYWOOD», «Punto de retiro CABA - Palermo» → palermo · «LOCAL GÜEMES MAR DEL PLATA» → guemes."""
    m = unicodedata.normalize("NFD", metodo or "").encode("ascii", "ignore").decode().upper()
    if not re.search(r"\bLOCAL\b|PUNTO DE RETIRO", m):
        return None
    return "guemes" if "GUEMES" in m or "MAR DEL PLATA" in m else "palermo"


def tabla(c):
    c.execute("""CREATE TABLE IF NOT EXISTS pickups(
        pedido TEXT PRIMARY KEY, sucursal TEXT, datos TEXT, preparado TEXT, preparado_quien TEXT,
        retirado TEXT, retirado_quien TEXT, empre TEXT, empre_cuando TEXT, intentos INTEGER DEFAULT 0)""")
    return c


# ------------------------------------------------------------------------------------------------- Empretienda

def marcar_retirada(numero):
    """«Colocar como retirada» del panel. Devuelve 'ok', 'ok (ya figuraba retirada)', 'no aplica (...)' o 'error: ...'.
    Lanza empre_api.SinPermiso si la sesión de Empretienda está vencida."""
    import time
    import empre_api as E
    numero = str(numero)
    v = E.venta(numero)
    if str(v.get("v_numero")) != numero:
        return "error: Empretienda devolvió otra venta"
    if int(v.get("v_metodo_envio") or 0) != E.RETIRO:
        return "error: en Empretienda no es un retiro en el local"
    if int(v.get("v_estado_envio") or 0) >= E.ENVIADO:
        return "ok (ya figuraba retirada)"
    if int(v.get("v_archivada") or 0):
        return "no aplica (archivada en Empretienda)"
    if int(v.get("v_estado_pago") or 0) != E.PAGO_APROBADO:
        return "error: el pago no está FINALIZADO"
    try:
        E._pedir("PUT", f"/venta/{numero}/marcar-retirada")
    except ValueError:                   # contestó algo que no es JSON: lo que vale es cómo quedó la venta
        pass
    for espera in (0, 2, 4):
        time.sleep(espera)
        if int(E.venta(numero).get("v_estado_envio") or 0) >= E.ENVIADO:
            return "ok"
    return "error: Empretienda no la dejó como retirada"


def pasar(c, pedido):
    """Pasa UN preparado a Empretienda. Lo «reclama» antes, así la caja y el cron nunca lo mandan los dos."""
    import empre_api as E
    hace3 = (datetime.now() - timedelta(minutes=3)).strftime("%Y-%m-%d %H:%M")
    cur = c.execute("UPDATE pickups SET empre=? WHERE pedido=? AND preparado IS NOT NULL AND (empre='pendiente' OR "
                    "empre LIKE 'error%' OR (empre LIKE 'enviando %' AND substr(empre, 10) < ?))",
                    (f"enviando {ahora()}", pedido, hace3))
    c.commit()
    if cur.rowcount != 1:
        return None
    try:
        estado = marcar_retirada(pedido)
    except E.SinPermiso:
        c.execute("UPDATE pickups SET empre='pendiente' WHERE pedido=?", (pedido,)); c.commit()
        raise
    except Exception as e:
        estado = f"error: {e}"
    if estado.startswith("ok"):
        c.execute("UPDATE pickups SET empre='ok', empre_cuando=? WHERE pedido=?", (ahora(), pedido))
    else:
        c.execute("UPDATE pickups SET empre=?, intentos=intentos+1 WHERE pedido=?", (estado[:140], pedido))
    c.commit()
    return estado


def cola(c):
    """Cron de cada minuto: lo que quedó sin pasar (sesión vencida o error, hasta 5 intentos) y el aviso a Juampi."""
    import empre_api as E
    hace3 = (datetime.now() - timedelta(minutes=3)).strftime("%Y-%m-%d %H:%M")
    q = ("SELECT pedido FROM pickups WHERE preparado IS NOT NULL AND (empre='pendiente' OR (empre LIKE 'error%' AND "
         "intentos < 5) OR (empre LIKE 'enviando %' AND substr(empre, 10) < ?)) ORDER BY preparado LIMIT 40")
    for (p,) in c.execute(q, (hace3,)).fetchall():
        try:
            print(ahora(), p, pasar(c, p), flush=True)
        except E.SinPermiso as e:
            print(ahora(), "Empretienda sin sesión, quedan en cola:", e, flush=True)
            break
    hace1h = (datetime.now() - timedelta(hours=1)).strftime("%Y-%m-%d %H:%M")
    mal = c.execute("SELECT pedido, sucursal, preparado, preparado_quien, empre FROM pickups WHERE preparado IS NOT NULL AND "
                    "preparado < ? AND empre NOT LIKE 'ok%' AND empre NOT LIKE 'no aplica%'", (hace1h,)).fetchall()
    if mal:
        texto = ("Estos pickups se marcaron Preparado en la caja del local pero NO quedaron «Retirado» en Empretienda:\n\n"
                 + "\n".join(f"#{p} · {SUCURSALES.get(s, s)} · {r} por {q or '?'} · {e}" for p, s, r, q, e in mal))
        subprocess.run([sys.executable, str(AVISAR), "pickups-" + ",".join(sorted(m[0] for m in mal)),
                        f"⚠️ {len(mal)} pickup(s) que no pasaron a Empretienda", texto], timeout=60)


# --------------------------------------------------------------------------------------------- rutas para la caja

def registrar(app, db, es_perso, retenidas):
    from flask import request

    def pendientes():
        d = json.loads(PENDIENTES.read_text(encoding="utf-8"))
        leida = datetime.fromisoformat(d["actualizado"].replace("Z", "+00:00"))
        return d["pedidos"], int((datetime.now().astimezone() - leida).total_seconds() // 60)

    def ficha(f):
        """Lo que necesita el local, nada más: del DNI solo el final (alcanza para controlar a quien retira)."""
        dni = re.sub(r"\D", "", str(f.get("Envío - Número de documento") or ""))
        return {"n": str(f.get("#")), "fecha": f.get("Fecha"),
                "nombre": f'{f.get("Envío - Nombre", "")} {f.get("Envío - Apellido", "")}'.strip(),
                "tel": str(f.get("Teléfono") or ""), "dni": dni[-4:], "obs": f.get("Observaciones") or "",
                "items": f.get("Items") or [], "metodo": f.get("Método de envío") or "",
                "perso": bool(es_perso(f.get("Items"), f.get("Observaciones") or "", f.get("Productos") or ""))}

    def freno(n, empre):
        """Por qué NO hay que entregarlo: retenido, o al prepararlo Empretienda ya no lo tenía pago (cancelado, devuelto)."""
        return retenidas().get(n) or ("en Empretienda el pago no figura aprobado, avisale a Juampi" if "pago no está" in (empre or "") else "")

    @app.get("/pickups")
    def pickups_lista():
        suc = request.args.get("sucursal", "")
        if suc not in SUCURSALES:
            return {"error": "Falta la sucursal"}, 400
        try:
            filas, minutos = pendientes()
        except Exception as e:
            return {"error": f"No pude leer la lista de Empretienda: {e}"}, 503
        filas = [f for f in filas if sucursal_de(f.get("Método de envío")) == suc]
        frenadas = retenidas()
        dia = lambda n: (datetime.now() - timedelta(days=n)).strftime("%Y-%m-%d")
        with db() as c:
            tabla(c)
            ya = {r[0] for r in c.execute("SELECT pedido FROM pickups WHERE preparado IS NOT NULL")}
            filas = [f for f in filas if str(f.get("#")) not in ya]
            ns = [str(f.get("#")) for f in filas]
            armados = {p: (e, q) for p, e, q in c.execute(
                f"SELECT pedido, enviado, enviado_quien FROM envios WHERE enviado IS NOT NULL AND pedido IN ({','.join('?' * len(ns))})",
                ns)} if ns else {}
            hechos = c.execute("SELECT pedido, datos, preparado, preparado_quien, retirado, retirado_quien, empre FROM pickups "
                               "WHERE sucursal=? AND ((retirado IS NULL AND preparado >= ?) OR retirado >= ?)",
                               (suc, dia(DIAS_LISTOS), dia(DIAS_RETIRADOS))).fetchall()
        activos = []
        for f in filas:
            x = ficha(f)
            arm = armados.get(x["n"])
            x["preparado"] = None
            # lo marcó «Preparado» el depósito en la app de despacho (Alejo y los chicos)
            x["deposito"] = {"cuando": arm[0], "quien": arm[1] or ""} if arm else None
            x["frenado"] = frenadas.get(x["n"], "")
            activos.append(x)
        activos.sort(key=lambda x: str(x["fecha"]))   # primero el que hace más que espera
        listos, retirados = [], []
        for n, d, p, pq, r, rq, e in hechos:
            x = {**json.loads(d or "{}"), "n": n, "preparado": {"cuando": p, "quien": pq or ""}, "empre": e or "",
                 "frenado": freno(n, e)}
            if r:
                retirados.append({**x, "retirado": {"cuando": r, "quien": rq or ""}})
            else:
                listos.append(x)
        activos += sorted(listos, key=lambda x: x["preparado"]["cuando"], reverse=True)
        retirados = sorted(retirados, key=lambda x: x["retirado"]["cuando"], reverse=True)[:100]
        return {"sucursal": suc, "minutos": minutos, "pickups": activos, "retirados": retirados}

    @app.post("/pickups/<n>/<accion>")
    def pickups_marcar(n, accion):
        b = request.get_json(silent=True) or {}
        suc, quien = str(b.get("sucursal") or ""), str(b.get("quien") or "").strip()[:40]
        if suc not in SUCURSALES or accion not in ("preparado", "deshacer", "retirado") or not n.isdigit():
            return {"error": "Pedido inválido"}, 400
        if not quien:
            return {"error": "Elegí quién sos"}, 400
        with db() as c:
            tabla(c)
            previo = c.execute("SELECT preparado, retirado, empre FROM pickups WHERE pedido=? AND sucursal=?", (n, suc)).fetchone()
            motivo = freno(n, previo and previo[2])
            if accion == "deshacer":     # solo el entregado: lo que ya pasó a Empretienda no tiene vuelta
                if not previo or not previo[1]:
                    return {"error": "Ya quedó en Empretienda, no se puede deshacer"}, 409
                c.execute("UPDATE pickups SET retirado=NULL, retirado_quien=NULL WHERE pedido=?", (n,))
                return {"ok": True}
            if motivo:
                return {"error": f"NO entregar: {motivo}"}, 409
            if accion == "retirado":
                if not previo or not previo[0]:
                    return {"error": "Primero marcalo como preparado"}, 409
                c.execute("UPDATE pickups SET retirado=?, retirado_quien=? WHERE pedido=? AND retirado IS NULL", (ahora(), quien, n))
                return {"ok": True}
            if previo and previo[0]:     # doble toque o dos equipos a la vez
                return {"ok": True, "empre": previo[2] or "", "ya": True}
            try:
                filas, _ = pendientes()
            except Exception as e:
                return {"error": f"No pude leer la lista de Empretienda: {e}"}, 503
            f = next((x for x in filas if str(x.get("#")) == n), None)
            if not f:
                return {"error": "Ese pedido ya no está pendiente en Empretienda. Actualizá la lista."}, 409
            if sucursal_de(f.get("Método de envío")) != suc:
                return {"error": "Ese pedido se retira en la otra sucursal"}, 409
            x, t = ficha(f), ahora()
            c.execute("INSERT OR IGNORE INTO pickups(pedido, sucursal, datos) VALUES(?,?,?)", (n, suc, json.dumps(x, ensure_ascii=False)))
            c.execute("UPDATE pickups SET preparado=?, preparado_quien=?, empre='pendiente', intentos=0 WHERE pedido=? AND preparado IS NULL", (t, quien, n))
            # que el depósito lo vea «Preparado» en la app de despacho y no lo arme de nuevo
            c.execute("INSERT OR IGNORE INTO envios(pedido,cliente,direccion,did,link,fecha,quien) VALUES(?,?,?,?,?,?,?)",
                      (n, x["nombre"], f'{x["metodo"]} [Retiro]', None, None, t, quien))
            c.execute("UPDATE envios SET enviado=?, enviado_quien=?, empre='no aplica (retiro en el local)' WHERE pedido=? AND enviado IS NULL",
                      (t, f"Local {SUCURSALES[suc]} · {quien}", n))
            c.commit()
            try:
                pasar(c, n)
            except Exception as e:       # sesión vencida: queda en cola, lo pasa el cron
                print("pickups:", n, e, flush=True)
            return {"ok": True, "empre": c.execute("SELECT empre FROM pickups WHERE pedido=?", (n,)).fetchone()[0] or ""}


if __name__ == "__main__":               # cron de cada minuto
    cfg = json.loads((APP / "config.json").read_text(encoding="utf-8"))
    con = tabla(sqlite3.connect(APP / ("despachos-prueba.db" if cfg.get("modo_prueba") else "despachos.db"), timeout=30))
    cola(con)

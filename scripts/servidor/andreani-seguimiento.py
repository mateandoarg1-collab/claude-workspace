#!/usr/bin/env python3
"""Seguimiento de los envíos de Andreani → pestaña `andreani` de la planilla del panel (la lee /envios, lib/envios.ts).

Corre en el servidor DonWeb cada 30 min (/etc/cron.d/mateando, a los 15 y 45 → /var/log/andreani-seguimiento.log).
Lee de la base de la app de despacho (/root/despacho/app/despachos.db) las ventas con etiqueta de Andreani hecha por la
API (desde 11-dic-2026: el link de seguimiento trae el número de envío) y consulta GET /v2/envios/{numero}/trazas con
andreani_api.py de la app de despacho: la clave de Andreani no sale del servidor (/root/.andreani-api).
En la planilla NO van datos personales: orden, número de envío, quién lo despachó y los eventos con su sucursal.
Los envíos ya entregados no se vuelven a consultar (se copian de la pestaña tal cual estaban).

Uso: python andreani-seguimiento.py [--dry]   (--dry consulta pero no escribe la planilla)
"""
import json
import re
import sqlite3
import sys
import time
from collections import Counter
from datetime import datetime, timedelta

import gspread
from google.oauth2.service_account import Credentials

sys.path.insert(0, "/root/despacho/app")
import andreani_api  # noqa: E402  (módulo de la app de despacho)

SPREADSHEET_ID = "1Cjh2fKaLQ0srGagMzI4nuJDcmRT386pKnkL7hty6hmI"   # misma planilla que emp_ventas
PESTANA = "andreani"
DB = "/root/despacho/app/despachos.db"
SA = "/root/mateando/sa.json"
DIAS = 40            # envíos de Andreani de los últimos 40 días
PAUSA = 0.3          # entre consultas a Andreani
COLS = ["orden", "numero", "etiqueta", "etiqueta_quien", "enviado", "enviado_quien", "estado", "fecha_estado",
        "eventos", "actualizado"]
ENTREGADO = re.compile(r"entregad|delivered", re.I)
NO_ENTREGADO = re.compile(r"no entregad|notdelivered", re.I)


def ventas_andreani():
    desde = (datetime.now() - timedelta(days=DIAS)).strftime("%Y-%m-%d")
    c = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    filas = c.execute("SELECT pedido, link, fecha, quien, enviado, enviado_quien FROM envios "
                      "WHERE direccion LIKE '%[Andreani]%' AND link IS NOT NULL AND fecha >= ? ORDER BY fecha", (desde,)).fetchall()
    c.close()
    out = []
    for pedido, link, fecha, quien, enviado, enviado_quien in filas:
        numero = andreani_api.numero_de_link(link)
        if numero:
            out.append({"orden": str(pedido), "numero": numero, "etiqueta": fecha or "", "etiqueta_quien": quien or "",
                        "enviado": enviado or "", "enviado_quien": enviado_quien or ""})
    return out


def trazas(numero):
    r = andreani_api._pedir("GET", f"/v2/envios/{numero}/trazas")
    if r.status_code != 200:
        raise andreani_api.ErrorAndreani(f"trazas {numero}: HTTP {r.status_code} {r.text[:200]}")
    eventos = []
    for e in (r.json() or {}).get("eventos") or []:
        suc = (e.get("Sucursal") or "").strip()
        eventos.append({"f": (e.get("Fecha") or "")[:16], "e": (e.get("Traduccion") or e.get("Evento") or "").strip(),
                        "s": "" if suc.lower() == "sucursal genérica" else suc, "c": e.get("Estado") or ""})
    eventos.sort(key=lambda x: x["f"])
    return eventos


def entregado(eventos):
    if not eventos:
        return False
    u = f'{eventos[-1]["e"]} {eventos[-1]["c"]}'
    return bool(ENTREGADO.search(u)) and not NO_ENTREGADO.search(u)


def main():
    dry = "--dry" in sys.argv
    print(f"== {datetime.now():%F %T}")
    g = gspread.authorize(Credentials.from_service_account_file(SA, scopes=["https://www.googleapis.com/auth/spreadsheets"]))
    libro = g.open_by_key(SPREADSHEET_ID)
    try:
        ws = libro.worksheet(PESTANA)
    except gspread.WorksheetNotFound:
        ws = libro.add_worksheet(PESTANA, rows=500, cols=len(COLS))
    viejas = {}
    for f in ws.get_all_values()[1:]:
        f = (f + [""] * len(COLS))[:len(COLS)]
        viejas[f[0]] = dict(zip(COLS, f))

    ahora = datetime.now().strftime("%Y-%m-%d %H:%M")
    filas, consultas, errores, estados = [], 0, 0, Counter()
    for v in ventas_andreani():
        vieja = viejas.get(v["orden"])
        ev = None
        if vieja and vieja["numero"] == v["numero"]:
            try:
                ev = json.loads(vieja["eventos"] or "[]")
            except ValueError:
                ev = None
        if ev is None or not entregado(ev):      # los entregados no se vuelven a consultar
            try:
                ev = trazas(v["numero"]); consultas += 1
                act = ahora
            except Exception as x:
                errores += 1
                print(f"#{v['orden']} {v['numero']}: {x}")
                if ev is None:
                    ev = []
                act = (vieja or {}).get("actualizado", "")
            time.sleep(PAUSA)
        else:
            act = vieja["actualizado"]
        ult = ev[-1] if ev else {"e": "", "f": ""}
        estados[ult["e"] or "(sin eventos)"] += 1
        filas.append([v["orden"], v["numero"], v["etiqueta"], v["etiqueta_quien"], v["enviado"], v["enviado_quien"],
                      ult["e"], ult["f"], json.dumps(ev, ensure_ascii=False), act])

    print(f"{len(filas)} envíos · {consultas} consultados · {errores} errores")
    for e, n in estados.most_common():
        print(f"  {n:4}  {e}")
    if dry:
        return
    valores = [COLS] + filas
    ws.update(valores, "A1", value_input_option="RAW")
    sobran = len(viejas) + 1 - len(valores)
    if sobran > 0:
        ws.batch_clear([f"A{len(valores) + 1}:J{len(valores) + sobran}"])


if __name__ == "__main__":
    main()

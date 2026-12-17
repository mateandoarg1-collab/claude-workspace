"""Guarda la contraseña de aplicación de Gmail (mateandoarg1) del tildador. La recibe por stdin (nunca por argumento,
para que no quede en el historial ni en la lista de procesos), la prueba contra Gmail por IMAP y solo si anda la
guarda en config.json (con backup). La usan: el código de Aginco (IMAP), las alertas por mail y avisar.py.
Lo llama scripts/servidor/clave-gmail.sh desde la Mac (alias `clavegmail`)."""
import imaplib, json, shutil, sys, time

CONFIG = "/root/tildar_comprobantes/config.json"
clave = sys.stdin.read().replace(" ", "").strip()
if len(clave) != 16:
    sys.exit(f"❌ La contraseña de aplicación tiene que tener 16 letras (llegaron {len(clave)})")
cfg = json.load(open(CONFIG))
try:
    imaplib.IMAP4_SSL("imap.gmail.com").login(cfg["gmail_user"], clave)
except imaplib.IMAP4.error:
    sys.exit(f"❌ Gmail no la aceptó: revisá que sea de la cuenta {cfg['gmail_user']}")
shutil.copy(CONFIG, f"{CONFIG}.bak-{time.strftime('%d%m-%H%M')}")
cfg["gmail_app_password"] = clave
json.dump(cfg, open(CONFIG, "w"), indent=2, ensure_ascii=False)
print(f"✅ Listo: Gmail aceptó la clave nueva de {cfg['gmail_user']} y quedó guardada en el servidor")

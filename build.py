"""Construit l'application dans dist/.

dist/web/index.html + dist/web/tarif.txt : version en ligne
dist/Tarif-douanier-Algerie.html         : version de bureau, un seul fichier, sans Internet

Le mot de passe vient de la variable d'environnement MDP : il chiffre les
données du tarif (PBKDF2 + AES-256-GCM) et n'est écrit dans aucun fichier.
"""
import base64, gzip, json, os, sys
from pathlib import Path
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

R = Path(__file__).resolve().parent
NM = R / "node_modules"
CDN = "https://cdnjs.cloudflare.com/ajax/libs/"


def lire(p):
    return (R / p).read_text(encoding="utf8")


def cle(mdp, sel):
    return PBKDF2HMAC(hashes.SHA256(), 32, sel, 600_000).derive(mdp.encode())


def chiffrer(donnees, mdp):
    sel, iv = os.urandom(16), os.urandom(12)
    return base64.b64encode(sel + iv + AESGCM(cle(mdp, sel)).encrypt(iv, donnees, None)).decode()


def dechiffrer(texte, mdp):
    b = base64.b64decode(texte)
    return AESGCM(cle(mdp, b[:16])).decrypt(b[16:28], b[28:], None)


def charger(mdp):
    """Données du tarif : JSON en clair s'ils existent, sinon data/tarif.txt."""
    if (R / "data/tarif.json").exists():
        j = {"t": json.loads(lire("data/tarif.json")), "n": json.loads(lire("data/notes.json"))}
        return gzip.compress(json.dumps(j, ensure_ascii=False, separators=(",", ":")).encode(), 9)
    ancien = os.environ.get("MDP_ACTUEL", mdp)
    try:
        return dechiffrer(lire("data/tarif.txt"), ancien)
    except InvalidTag:
        sys.exit("Mot de passe refusé pour data/tarif.txt. Pour en changer : MDP_ACTUEL=ancien MDP=nouveau")


def polices():
    f = {"Jakarta": "plus-jakarta-sans", "Inter": "inter"}
    css = ""
    for nom, d in f.items():
        b = (NM / f"@fontsource-variable/{d}/files/{d}-latin-wght-normal.woff2").read_bytes()
        css += (f"@font-face{{font-family:{nom};font-weight:200 900;font-display:swap;"
                f"src:url(data:font/woff2;base64,{base64.b64encode(b).decode()}) format('woff2')}}")
    return f"<style>{css}</style>\n"


def main():
    mdp = os.environ.get("MDP")
    if not mdp:
        sys.exit("Définissez la variable MDP (mot de passe de l'application) avant de construire.")
    dico = "|".join(":".join(y.strip() for y in l.rsplit(":", 1))
                    for l in lire("src/dictionnaire.txt").split("\n") if ":" in l)
    page = lire("src/template.html")
    for a, b in (("<!--FONTS-->", polices()), ("__DICO__", dico),
                 ("__SEC__", lire("src/sections.js").strip()), ("__SYN__", lire("src/synonymes.js").strip())):
        assert page.count(a) == 1, a
        page = page.replace(a, b)
    donnees = chiffrer(charger(mdp), mdp)
    (R / "data/tarif.txt").write_text(donnees) if "--maj-donnees" in sys.argv else None

    web = R / "dist/web"
    web.mkdir(parents=True, exist_ok=True)
    (web / "index.html").write_text(page, encoding="utf8")
    (web / "tarif.txt").write_text(donnees)

    bureau = page.replace("<!--DATA-->", f'<script type="text/plain" id="dj">{donnees}</script>\n')
    for url, f in (("xlsx/0.18.5/xlsx.full.min.js", "xlsx/dist/xlsx.full.min.js"),
                   ("jszip/3.10.1/jszip.min.js", "jszip/dist/jszip.min.js")):
        balise = f'<script src="{CDN}{url}"></script>'
        assert bureau.count(balise) == 1, url
        js = (NM / f).read_text(encoding="utf8").replace("</script", "<\\/script")
        bureau = bureau.replace(balise, f"<script>{js}</script>")
    (R / "dist/Tarif-douanier-Algerie.html").write_text(bureau, encoding="utf8")
    print("dist/ construit")


if __name__ == "__main__":
    main()

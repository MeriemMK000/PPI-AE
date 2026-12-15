"""Mesure la justesse du dictionnaire hors ligne sur tests/designations.txt.

Format d'une ligne : désignation|positions acceptées|groupe
Usage : MDP=... python tests/precision.py
"""
import asyncio, os
from pathlib import Path
from playwright.async_api import async_playwright

R = Path(__file__).resolve().parent.parent
L = [l.rsplit("|", 2) for l in (R / "tests/designations.txt").read_text(encoding="utf8").splitlines() if l.strip()]


async def main():
    async with async_playwright() as p:
        nav = await p.chromium.launch()
        g = await nav.new_page()
        await g.goto((R / "dist/Tarif-douanier-Algerie.html").as_uri() + "#classer")
        await g.fill("#pw", os.environ["MDP"])
        await g.click("#lb")
        await g.wait_for_selector("#map button", state="attached")
        await g.fill("#pt", "\n".join(x[0] for x in L))
        await g.click("#pb")
        await g.wait_for_selector(".l[data-i]")
        vu = {}
        while True:
            vu.update(await g.evaluate("Object.fromEntries([...document.querySelectorAll('.l[data-i]')].map(e=>"
                                       "[e.querySelector('.de b').textContent,e.querySelector('.co b')?.textContent||'']))"))
            # la liste ne dessine que les lignes visibles : on la fait défiler
            fin = await g.evaluate("(()=>{const b=document.querySelector('#cb'),y=b.scrollTop;"
                                   "b.scrollTop+=b.clientHeight*.8;return b.scrollTop===y})()")
            await g.wait_for_timeout(80)
            if fin:
                break
        juste = faux = vide = 0
        for d, attendu, _ in L:
            c = vu.get(d, "").replace(".", "")
            ok = c and any(c.startswith(a.replace(".", "")) for a in attendu.split(","))
            juste, faux, vide = juste + bool(ok), faux + bool(c and not ok), vide + (not c)
            if c and not ok:
                print("à revoir :", d, "| attendu", attendu, "| proposé", c)
        print(f"{len(L)} désignations : {juste} justes, {faux} fausses, {vide} sans code ou à préciser")
        await nav.close()


asyncio.run(main())

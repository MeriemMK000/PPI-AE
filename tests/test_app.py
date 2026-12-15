"""Tests de bout en bout de la version de bureau, dans Chromium.

Usage : MDP=... python build.py && MDP=... python tests/test_app.py
"""
import asyncio, os, tempfile
from pathlib import Path
import openpyxl
from playwright.async_api import async_playwright

R = Path(__file__).resolve().parent.parent
PAGE = (R / "dist/Tarif-douanier-Algerie.html").as_uri()
MDP = os.environ["MDP"]
LIGNES = [("Pompe Grundfos", "CR32"), ("Pompe Grundfos", "CR64"), ("POMPE  GRUNDFOS", "inox"),
          ("Groupe électrogène", "200 kVA"), ("Groupe électrogène", "diesel 500 kVA"), ("Groupe électrogène", "")]


def classeur(chemin):
    w = openpyxl.Workbook()
    s = w.active
    s["A1"] = "Besoins"
    s.append([])
    s.append(["N°", "Désignation", "Caractéristiques", "Qté", "Double"])
    for i, (a, b) in enumerate(LIGNES, 4):
        s.append([i, a, b, 2, f"=D{i}*2"])
    w.save(chemin)


async def ouvrir(nav):
    ctx = await nav.new_context(viewport={"width": 1280, "height": 800}, accept_downloads=True)
    g = await ctx.new_page()
    g.erreurs = []
    g.on("pageerror", lambda e: g.erreurs.append(str(e)))
    await g.goto(PAGE + "#classer")
    return g


async def entrer(g):
    await g.fill("#pw", MDP)
    await g.click("#lb")
    await g.wait_for_selector("#map button", state="attached")


async def codes(g):
    return await g.evaluate("Object.fromEntries([...document.querySelectorAll('.l[data-i]')].map(e=>"
                            "[e.dataset.i,e.querySelector('.co b')?.textContent||'']))")


async def saisir(g, i, code):
    await g.click(f'.l[data-i="{i}"] .de')
    await g.evaluate("document.querySelectorAll('#I details').forEach(d=>d.open=true)")
    await g.fill("#vk", code)
    await g.click("[data-vk]")
    await g.wait_for_timeout(250)


async def main():
    tmp = Path(tempfile.mkdtemp())
    classeur(tmp / "besoins.xlsx")
    async with async_playwright() as p:
        nav = await p.chromium.launch()
        g = await ouvrir(nav)

        await g.fill("#pw", "mauvais")
        await g.click("#lb")
        await g.wait_for_function("document.querySelector('#lm2').textContent.includes('incorrect')")
        assert await g.locator("#map button").count() == 0, "données visibles sans mot de passe"
        await entrer(g)

        await g.set_input_files("#file", tmp / "besoins.xlsx")
        await g.wait_for_selector("#go")
        await g.fill("#ln", "Liste test")
        await g.click("#go")
        await g.wait_for_selector(".l[data-i]")
        c = await codes(g)
        assert c["4"] == "8502.13.10.00", c
        assert c["5"] == "", "une puissance inconnue doit être demandée"

        await saisir(g, 0, "8413819000")
        c = await codes(g)
        assert c["0"] == c["1"] == c["2"] == "8413.81.90.00", "même désignation, même code"
        await g.click("#un0")
        await g.wait_for_timeout(200)
        assert (await codes(g))["1"] != "8413.81.90.00", "annulation"
        await saisir(g, 0, "8413819000")

        async with g.expect_download() as d:
            await g.click("#ex")
        await (await d.value).save_as(tmp / "sortie.xlsx")
        a, b = (openpyxl.load_workbook(tmp / f).active for f in ("besoins.xlsx", "sortie.xlsx"))
        for x, y in zip(a.iter_rows(values_only=True), b.iter_rows(values_only=True)):
            assert x == y[:5], "colonnes d'origine modifiées"
        assert b["F3"].value == "Position tarifaire" and b["F4"].value == "8413.81.90.00"

        await g.wait_for_timeout(1500)
        await g.reload()
        await entrer(g)
        await g.wait_for_selector(".l[data-i]")
        assert await g.inner_text("#bn") == "1" and (await codes(g))["0"] == "8413.81.90.00", "liste retrouvée"

        await g.click("#na")
        for mot, debut in (("frigo", "8418"), ("disjonteur", "853"), ("8504.23", "8504.23")):
            await g.fill("#q", mot)
            await g.wait_for_timeout(500)
            r = await g.get_attribute("#res .r[data-c]", "data-c")
            assert r.startswith(debut), (mot, r)
        assert not g.erreurs, g.erreurs
        await nav.close()
    print("Tous les tests passent.")


asyncio.run(main())

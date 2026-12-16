// Parcours de la version web dans un vrai navigateur (Chromium), avec captures d'écran.
//   node tests/web.mjs <url> <email> <mot-de-passe> [dossier-de-sortie]
// Vérifie : connexion (refus puis accès), session conservée au rechargement, annuaire, import Excel par le
// sélecteur de fichier, classement, téléchargements (fichier complété, rapport PDF), déconnexion.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';

const args = process.argv.slice(2);
const [URL0 = 'http://127.0.0.1:1234/', EMAIL, PWD] = args;
const OUT = path.resolve(args[3] || path.join(ROOT, 'tests', 'web-out'));
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0, shot = 0;
const check = (n, c, i = '') => { c ? pass++ : fail++; console.log(`${c ? 'OK  ' : 'ÉCHEC'} ${n}${i ? ' — ' + i : ''}`); };
const errors = [];

const browser = await chromium.launch({ executablePath: process.env.PPI_CHROME || undefined });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, locale: 'fr-FR', extraHTTPHeaders: { 'X-Tunnel-Skip-AntiPhishing-Page': 'true' } });
const page = await ctx.newPage();
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const snap = async name => { shot++; await page.waitForTimeout(500); await page.screenshot({ path: path.join(OUT, `${String(shot).padStart(2, '0')}-${name}.png`) }); };

await page.goto(URL0, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-test=login-pwd]', { timeout: 60000 });
await page.waitForTimeout(1800);
await snap('connexion');
check('Écran de connexion affiché', true);

await page.fill('[data-test=login-email]', EMAIL);
await page.fill('[data-test=login-pwd]', 'mauvais-mot-de-passe1');
await page.click('[data-test=login]');
await page.waitForSelector('.err');
check('Mauvais mot de passe refusé', /incorrect/.test(await page.locator('.err').innerText()));
await page.fill('[data-test=login-pwd]', PWD);
await page.click('[data-test=login]');
await page.waitForTimeout(450);
await snap('tampon');
await page.waitForSelector('[data-test=dash-import]', { timeout: 60000 });
await page.waitForTimeout(1500);
await snap('accueil');
check('Accès à l’accueil', true);

await page.reload();
await page.waitForSelector('[data-test=dash-import]', { timeout: 60000 });
check('Session conservée au rechargement', true);

await page.click('[data-nav=annuaire]');
await page.fill('[data-test=an-q]', 'groupe electrogene');
await page.waitForSelector('[data-test=an-results] .res-row[data-code]');
const codes = await page.locator('[data-test=an-results] .res-row[data-code]').evaluateAll(els => els.map(e => e.dataset.code));
check('Annuaire : groupe électrogène en 8502', codes.slice(0, 3).every(c => c.startsWith('8502')), codes.slice(0, 3).map(c => c.replace(/\D/g, '')).join(', '));
await snap('annuaire');

await page.click('[data-nav=listes]');
await page.click('[data-test=new-list]');
await page.waitForSelector('.drop');
await snap('import');
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-test=pick]')]);
await chooser.setFiles(path.join(ROOT, 'Test (2).xlsx'));
await page.waitForSelector('[data-test=launch]', { timeout: 60000 });
await snap('import-colonnes');
await page.click('[data-test=launch]');
await page.waitForSelector('[data-test=ws-title]', { timeout: 60000 });
await page.waitForTimeout(1200);
await snap('liste');
check('Liste importée et classée', (await page.locator('.vt-row').count()) > 10);
await page.locator('.vt-row').nth(3).click();
await page.waitForSelector('[data-test=panel]');
await snap('panneau');

const shownW = await page.locator('.vt-row .co .code').evaluateAll(els => els.map(e => e.innerText.trim()));
check('Codes affichés sans points', shownW.length > 3 && shownW.every(c => /^\d{10}$/.test(c)), shownW.slice(0, 3).join(', '));
await page.click('[data-tab=stats]');
await page.waitForSelector('[data-test=stats]');
await snap('statistiques');
await page.click('[data-tab=droits]');
await page.waitForTimeout(300);
const rate = page.locator('input[placeholder="Taux du jour"]').first();
if (await rate.count()) { await rate.fill('150'); await rate.dispatchEvent('change'); await page.waitForTimeout(400); }
await page.evaluate(() => { window.print = () => { window.__printed = document.getElementById('print-root')?.innerText || ''; }; });
await page.click('[data-test=dd-print]');
const pDD = await page.evaluate(() => window.__printed || '');
check('Estimation DD prête à imprimer', /Estimation des droits et taxes/.test(pDD) && /Total à payer/.test(pDD), (await page.locator('[data-test=dd-total]').innerText()) + ' DA');
await snap('estimation-dd');
const [dd] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), page.click('[data-test=dd-pdf]')]);
const fdd = path.join(OUT, dd.suggestedFilename()); await dd.saveAs(fdd);
check('Estimation DD en PDF', fs.readFileSync(fdd).subarray(0, 4).toString() === '%PDF', path.basename(fdd));
await page.click('[data-tab=classement]');
await page.waitForTimeout(300);

await page.click('[data-test=export]');
await page.click('text=Fichier d’origine complété');
await page.waitForSelector('[data-test=export-go]');
const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('[data-test=export-go]')]);
const fx = path.join(OUT, dl.suggestedFilename()); await dl.saveAs(fx);
check('Téléchargement du fichier complété', fs.statSync(fx).size > 5000 && /classé\.xlsx$/.test(fx), path.basename(fx));
await page.waitForTimeout(800);
await page.click('[data-test=export]');
const [dp] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), page.click('.menu >> text=Rapport PDF')]);
const fp = path.join(OUT, dp.suggestedFilename()); await dp.saveAs(fp);
check('Téléchargement du rapport PDF', fs.readFileSync(fp).subarray(0, 4).toString() === '%PDF', path.basename(fp));

await page.click('[data-nav=listes]');
await page.waitForSelector('[data-test=lists-print]');
await snap('listes-statistiques');
await page.click('[data-test=lists-print]');
const pL = await page.evaluate(() => window.__printed || '');
check('Statistiques par fichier prêtes à imprimer', /Statistiques par fichier/.test(pL) && /Test \(2\)/.test(pL));
for (const [nav, name] of [['bibliotheque', 'bibliotheque'], ['simulateur', 'simulateur'], ['parametres', 'parametres'], ['accueil', 'accueil-final']]) {
  await page.click(`[data-nav=${nav}]`);
  await page.waitForTimeout(700);
  await snap(name);
}

await page.click('[data-test=avatar]');
await page.click('.menu >> text=Se déconnecter');
await page.waitForSelector('[data-test=login-pwd]', { timeout: 30000 });
check('Déconnexion', true);
await page.reload();
await page.waitForSelector('[data-test=login-pwd]', { timeout: 30000 });
check('Session fermée après rechargement', true);

check('Aucune erreur JavaScript', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(`\n${pass} réussis, ${fail} échecs. Captures : ${OUT}`);
process.exit(fail ? 1 : 0);

// Parcours complet d'un utilisateur dans l'application réelle (Electron), avec captures d'écran.
//   node build.mjs && node tests/e2e.mjs [dossier-de-sortie]
// Vérifie : activation, mot de passe, accueil, annuaire, import Excel, classement, questions, validation,
// propagation, annulation, statistiques, synthèse, estimation DD (impression, Excel, PDF), exports (fichier d'origine intact hors position et sous-position),
// bibliothèque et apprentissage, simulateur, palette, verrouillage, persistance, expiration, horloge.
import { _electron as electron } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { ROOT } from './helpers.mjs';

const require = createRequire(import.meta.url);
const L = require('../src/shared/licence-core.cjs');
const { issue } = require('../src/shared/emission.cjs');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, 'tests', 'e2e-out'));
const UD = path.join(OUT, 'userdata');
const FILES = path.join(OUT, 'fichiers');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(FILES, { recursive: true });
const SAMPLE = path.join(ROOT, 'Test (2).xlsx');
const KEYS = { privateKey: fs.readFileSync(path.join(ROOT, 'keys/editeur-prive.pem'), 'utf8'), dataKeyHex: fs.readFileSync(path.join(ROOT, 'keys/donnees.key'), 'utf8').trim() };

let pass = 0, fail = 0, shot = 0;
const results = [];
function check(name, cond, info = '') { (cond ? pass++ : fail++); results.push(`${cond ? 'OK  ' : 'ÉCHEC'} ${name}${info ? ' — ' + info : ''}`); console.log(results.at(-1)); }
const errors = [];

async function launch(env = {}) {
  const app = await electron.launch({ args: [ROOT], env: { ...process.env, PPI_USER_DATA: UD, ...env } });
  const win = await app.firstWindow();
  win.on('pageerror', e => errors.push('pageerror: ' + e.message));
  win.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await win.setViewportSize({ width: 1480, height: 900 }).catch(() => {});
  await app.evaluate(({ dialog }, dir) => {
    dialog.showSaveDialog = async (_w, o) => ({ canceled: false, filePath: dir + '/' + String(o.defaultPath).split(/[\\/]/).pop() });
  }, FILES);
  return { app, win };
}
const snap = async (win, name) => { shot++; await win.waitForTimeout(350); await win.screenshot({ path: path.join(OUT, `${String(shot).padStart(2, '0')}-${name}.png`) }); };
const text = (win, sel) => win.locator(sel).first().innerText();
const state = win => win.evaluate(() => window.__ppi?.S?.route?.name);

// ======================================================================
let { app, win } = await launch();
await win.waitForSelector('[data-test=societe]');
await snap(win, 'activation');

// 1. activation
await win.fill('[data-test=societe]', 'SARL Démo Import');
await win.fill('[data-test=email]', 'achats@demo-import.dz');
await win.click('[data-test=gen]');
await win.waitForSelector('[data-test=req]');
const req = (await text(win, '[data-test=req]')).trim();
check('Code de demande produit', req.startsWith('DEM1.'));
await snap(win, 'demande');
const d = L.decodeRequest(req);
check('Demande décodable par l’éditeur', d.ok && d.info.co === 'SARL Démo Import' && d.info.em === 'achats@demo-import.dz');
// une clé pour un autre poste doit être refusée
const other = issue({ info: { ...d.info, fp: 'f'.repeat(32) }, id: 'PPI-2026-0099', exp: L.defaultExpiry(new Date()) }, KEYS).key;
await win.click('[data-test=havekey]');
await win.fill('[data-test=key]', other);
await win.click('text=Activer la licence');
await win.waitForSelector('.err');
check('Clé d’un autre poste refusée', /autre poste/.test(await text(win, '.err')));
const { key } = issue({ info: d.info, id: 'PPI-2026-0001', exp: L.defaultExpiry(new Date()) }, KEYS);
await win.fill('[data-test=key]', key);
await win.click('text=Activer la licence');
await win.waitForSelector('[data-test=pwd]');
await snap(win, 'mot-de-passe');
await win.fill('[data-test=pwd]', 'court');
await win.fill('[data-test=pwd2]', 'court');
await win.click('[data-test=setpwd]');
await win.waitForSelector('.err');
check('Mot de passe faible refusé', /8 caract/.test(await text(win, '.err')));
await win.fill('[data-test=pwd]', 'Demo2026x');
await win.fill('[data-test=pwd2]', 'Demo2026x');
await win.click('[data-test=setpwd]');
await win.waitForSelector('[data-test=dash-import]', { timeout: 30000 });
check('Accès à l’accueil après activation', true);
await snap(win, 'accueil-vide');

// 2. annuaire
await win.click('[data-nav=annuaire]');
await win.fill('[data-test=an-q]', 'groupe electrogene');
await win.waitForSelector('[data-test=an-results] .res-row[data-code]');
const n1 = await win.locator('[data-test=an-results] .res-row[data-code]').count();
const codes1 = await win.locator('[data-test=an-results] .res-row[data-code]').evaluateAll(els => els.map(e => e.dataset.code));
check('Recherche « groupe electrogene » : premiers résultats en 85.02', n1 > 0 && codes1.slice(0, 3).every(c => c.startsWith('8502')), `${n1} résultats, ${codes1.slice(0, 3).join(', ')}`);
await snap(win, 'annuaire-recherche');
await win.fill('[data-test=an-q]', 'frigo');
await win.waitForTimeout(300);
const codesF = await win.locator('[data-test=an-results] .res-row[data-code]').evaluateAll(els => els.map(e => e.dataset.code));
check('Terme courant « frigo » trouvé (8418)', codesF.some(c => c.startsWith('8418')), codesF.slice(0, 3).join(', '));
await win.fill('[data-test=an-q]', '850440');
await win.waitForTimeout(300);
const codesN = await win.locator('[data-test=an-results] .res-row[data-code]').evaluateAll(els => els.map(e => e.dataset.code));
check('Recherche par code 850440 (sans points)', codesN.length > 0 && codesN.every(c => c.startsWith('8504.40')), `${codesN.length} résultats`);
await win.locator('[data-test=an-results] .res-row[data-code]').first().click();
await win.waitForSelector('.drawer');
await snap(win, 'annuaire-fiche');
const ficheTxt = await text(win, '.drawer');
check('Fiche : droits et formalités affichés', /droit de douane/i.test(ficheTxt) && /formalit/i.test(ficheTxt));
await win.keyboard.press('Escape');
await win.fill('[data-test=an-q]', '');
await win.waitForTimeout(200);
await snap(win, 'annuaire-sections');

// 3. import du fichier de test (glisser-déposer)
await win.click('[data-nav=listes]');
await win.click('[data-test=new-list]');
await win.waitForSelector('.drop');
await snap(win, 'import');
const b64 = fs.readFileSync(SAMPLE).toString('base64');
await win.evaluate(async ({ b64, name }) => {
  const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const dt = new DataTransfer(); dt.items.add(new File([bin], name));
  document.querySelector('.drop').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
}, { b64, name: 'Test (2).xlsx' });
await win.waitForSelector('[data-test=launch]', { timeout: 60000 });
const roleDesc = await win.$eval('select[data-col="8"]', s => s.value);
const roleQte = await win.$eval('select[data-col="12"]', s => s.value);
const roleSous = await win.$eval('select[data-col="1"]', s => s.value);
check('Colonnes reconnues (désignation, qté demandée, sous-position)', roleDesc === 'desc' && roleQte === 'qte' && roleSous === 'sous', `${roleDesc}/${roleQte}/${roleSous}`);
await snap(win, 'import-colonnes');
await win.click('[data-test=launch]');
await win.waitForSelector('[data-test=ws-title]', { timeout: 60000 });
await win.waitForTimeout(800);
await snap(win, 'liste-classement');
const counts = await win.evaluate(() => { const o = Object.values(window.__ppi.S.open)[0]; return { C: o.M.counts(), n: o.M.idx().length, id: o.id }; });
check('Liste importée et classée', counts.n >= 70, JSON.stringify(counts.C));
const rowCount = await win.locator('.vt-row').count();
check('Tableau virtuel affiché', rowCount > 10, `${rowCount} lignes rendues`);

// 4. traitement des lignes : suivante à vérifier, question, validation
await win.click('[data-test=next]');
await win.waitForSelector('[data-test=panel]');
await snap(win, 'panneau-ligne');
const hasQ = await win.locator('[data-test=question]').count();
if (hasQ) {
  const before = await win.evaluate(() => { const o = Object.values(window.__ppi.S.open)[0]; return o.M.status(o.ui.sel); });
  await win.locator('[data-test=question] .opt').first().click();
  await win.waitForTimeout(300);
  const after = await win.evaluate(() => { const o = Object.values(window.__ppi.S.open)[0]; return o.M.counts(); });
  check('Réponse à une question prise en compte', !!after, `statut avant ${before}`);
  await snap(win, 'question-repondue');
}
const vBefore = await win.evaluate(() => Object.values(window.__ppi.S.open)[0].M.counts().V);
const selDesc = await win.evaluate(() => { const o = Object.values(window.__ppi.S.open)[0]; return o.M.desc(o.ui.sel); });
if (await win.locator('[data-test=validate]').count()) {
  await win.click('[data-test=validate]');
  await win.waitForTimeout(300);
  const vAfter = await win.evaluate(() => Object.values(window.__ppi.S.open)[0].M.counts().V);
  check('Validation d’un code', vAfter > vBefore, `${selDesc} : V ${vBefore} → ${vAfter}`);
  await win.keyboard.press('Control+z');
  await win.waitForTimeout(300);
  const vUndo = await win.evaluate(() => Object.values(window.__ppi.S.open)[0].M.counts().V);
  check('Annulation (Ctrl+Z)', vUndo === vBefore, `V ${vUndo}`);
}
// clavier : flèche bas, Entrée valide
await win.locator('.vt-row').nth(2).click();
await win.keyboard.press('ArrowDown');
const selK = await win.evaluate(() => Object.values(window.__ppi.S.open)[0].ui.sel);
check('Navigation au clavier', selK >= 0);
// correction par recherche de code
await win.fill('[data-test=code-finder]', '85044030');
await win.waitForTimeout(300);
await snap(win, 'recherche-code-panneau');
await win.keyboard.press('Escape');

// filtre par statut et texte
await win.click('[data-filter=verifier]');
await win.waitForTimeout(200);
const nVer = await win.evaluate(() => { const o = Object.values(window.__ppi.S.open)[0]; return o.vc.rows.every(e => 'KPN'.includes(e.s)); });
check('Filtre « À vérifier »', nVer);
await win.click('[data-filter=tout]');
await win.fill('[data-test=ws-filter]', 'chargeur');
await win.waitForTimeout(300);
const nFil = await win.evaluate(() => Object.values(window.__ppi.S.open)[0].vc.rows.length);
check('Filtre texte « chargeur »', nFil > 0, `${nFil} lignes`);
await snap(win, 'filtre-texte');
await win.fill('[data-test=ws-filter]', '');

// validation en bloc des lignes classées
if (await win.locator('[data-test=validate-c]').count()) {
  const c1 = await win.evaluate(() => Object.values(window.__ppi.S.open)[0].M.counts());
  await win.click('[data-test=validate-c]');
  await win.click('.modal .btn.primary');
  await win.waitForTimeout(500);
  const c2 = await win.evaluate(() => Object.values(window.__ppi.S.open)[0].M.counts());
  check('Validation en bloc des classées', c2.V > c1.V, `${JSON.stringify(c1)} → ${JSON.stringify(c2)}`);
}
// répondre aux lignes à préciser restantes : premier choix, puis valider tout ce qui a un code
for (let k = 0; k < 40; k++) {
  const r = await win.evaluate(() => { const o = Object.values(window.__ppi.S.open)[0], M = o.M; const i = M.idx().find(i => M.status(i) === 'P'); if (i == null) return false; M.answer(i, 0); return true; });
  if (!r) break;
}
// la validation peut reclasser d’autres lignes (apprentissage) : on répète jusqu’à stabilité
for (let k = 0; k < 4; k++) await win.evaluate(() => { const o = Object.values(window.__ppi.S.open)[0], M = o.M; const ks = new Set(M.idx().filter(i => M.code(i) && M.status(i) !== 'V').map(i => M.key(i))); if (ks.size) M.validateKeys(ks); o.vc = null; o.later(); window.__ppi.S.ui.toasts = []; });
await win.waitForTimeout(400);
const c3 = await win.evaluate(() => Object.values(window.__ppi.S.open)[0].M.counts());
check('Toutes les lignes avec code validées', c3.C === 0 && c3.K === 0 && c3.P === 0, JSON.stringify(c3));
await snap(win, 'liste-validee');

// 5. onglets statistiques, synthèse, estimation DD (codes affichés sans points, impression)
const shown = await win.locator('.vt-row .co .code').evaluateAll(els => els.map(e => e.innerText.trim()));
check('Codes affichés sans points (10 chiffres)', shown.length > 3 && shown.every(c => /^\d{10}$/.test(c)), shown.slice(0, 3).join(', '));
await win.click('[data-tab=stats]');
await win.waitForSelector('[data-test=stats]');
await snap(win, 'statistiques');
check('Statistiques du fichier : avancement affiché', /%/.test(await text(win, '[data-test=stats-ready] .val')));
await win.evaluate(() => { window.print = () => { window.__printed = document.getElementById('print-root')?.innerText || ''; }; });
await win.click('[data-test=stats-print]');
const pStats = await win.evaluate(() => window.__printed || '');
check('Statistiques : document imprimable', /Statistiques du fichier/.test(pStats) && /Comment les codes ont été trouvés/.test(pStats), `${pStats.length} caractères`);
await win.click('[data-tab=synthese]');
await win.waitForSelector('.tbl');
const nSyn = await win.locator('.tbl tbody tr').count();
check('Synthèse par sous-position', nSyn > 3, `${nSyn} sous-positions`);
await snap(win, 'synthese');
await win.click('[data-tab=droits]');
await win.waitForTimeout(300);
await win.locator('input[placeholder="Taux du jour"]').first().fill('150');
await win.locator('input[placeholder="Taux du jour"]').first().dispatchEvent('change');
await win.waitForTimeout(400);
const tot = await text(win, '[data-test=dd-total]');
check('Estimation DD calculée avec le taux saisi', tot && !/^(0|—)$/.test(tot.trim()), tot);
await snap(win, 'droits');
await win.click('[data-dd=code]');
await win.waitForTimeout(200);
await snap(win, 'droits-par-code');
await win.evaluate(() => { window.__printed = ''; });
await win.click('[data-test=dd-print]');
const pDD = await win.evaluate(() => window.__printed || '');
check('Estimation DD : document imprimable (totaux, codes sans points)', /Estimation des droits et taxes/.test(pDD) && /Total à payer/.test(pDD) && /1 [A-Z]{3} = 150/.test(pDD) && !/\d{4}\.\d{2}\.\d{2}/.test(pDD), `${pDD.length} caractères`);
await win.click('[data-dd=article]');
await win.click('[data-test=dd-xlsx]');
await win.waitForTimeout(1500);
const outDD = fs.readdirSync(FILES).find(f => /estimation DD\.xlsx$/.test(f));
check('Estimation DD exportée en Excel', !!outDD && fs.statSync(path.join(FILES, outDD)).size > 3000, outDD);
await win.click('[data-test=dd-pdf]');
await win.waitForTimeout(4000);
const outDDp = fs.readdirSync(FILES).find(f => /estimation DD\.pdf$/.test(f));
check('Estimation DD exportée en PDF', !!outDDp && fs.readFileSync(path.join(FILES, outDDp)).subarray(0, 4).toString() === '%PDF', outDDp);
await win.click('[data-tab=classement]');

// 6. exports
await win.click('[data-test=export]');
await win.click('text=Fichier d’origine complété');
await win.waitForSelector('[data-test=export-go]');
await snap(win, 'export-dialogue');
await win.click('[data-test=export-go]');
await win.waitForTimeout(6000);
const outX = fs.readdirSync(FILES).find(f => /classé\.xlsx$/.test(f));
check('Fichier d’origine complété enregistré', !!outX, outX);
if (outX) {
  // contrôle indépendant : toutes les cellules identiques sauf les colonnes A et B des lignes de marchandises
  const exp = await win.evaluate(() => {
    const o = Object.values(window.__ppi.S.open)[0], M = o.M, out = {};
    for (const i of M.idx()) { const c = M.code(i), s = M.status(i); if (!c || !'VC'.includes(s) || M.sol(i).g.by === 'fichier') continue; const r = o.doc.rn[i]; out['A' + r] = +c.slice(0, 4); out['B' + r] = c.replace(/\D/g, ''); }
    return out;
  });
  fs.writeFileSync(path.join(OUT, 'attendu.json'), JSON.stringify(exp));
  try {
    const r = execFileSync('python3', [path.join(ROOT, 'tests/compare_xlsx.py'), SAMPLE, path.join(FILES, outX), Object.keys(exp).join(','), path.join(OUT, 'attendu.json')], { encoding: 'utf8', timeout: 600000 });
    check('Fichier exporté : seules la position et la sous-position changent', /OK/.test(r), r.trim().split('\n').pop());
  } catch (e) { check('Fichier exporté : seules la position et la sous-position changent', false, String(e.stdout || e.message).slice(0, 400)); }
}
for (const [label, re] of [['Liste enrichie', /liste enrichie/], ['Synthèse par sous-position', /synthèse PPI/], ['Rapport PDF', /rapport/]]) {
  await win.click('[data-test=export]');
  await win.click(`.menu >> text=${label}`);
  await win.waitForTimeout(label === 'Rapport PDF' ? 5000 : 1500);
  const f = fs.readdirSync(FILES).find(x => re.test(x));
  check(`Export ${label}`, !!f && fs.statSync(path.join(FILES, f)).size > 2000, f);
}

// 7. bibliothèque et apprentissage : une nouvelle liste reprend les codes validés
await win.click('[data-nav=bibliotheque]');
await win.waitForTimeout(300);
const nBib = await win.evaluate(() => Object.values(window.__ppi.S.docs.bibliotheque).filter(e => e.c).length);
check('Bibliothèque alimentée par les validations', nBib > 20, `${nBib} désignations`);
await snap(win, 'bibliotheque');
await win.click('[data-nav=listes]');
await win.click('[data-test=new-list]');
await win.fill('[data-test=paste]', `${selDesc}\t10\tU\nCHARG BATT 24V/10A\t5\tU\nGroupe électrogène diesel 250 kVA\t1\tU\nClimatiseur split 12000 BTU\t20\tU`);
await win.click('[data-test=paste-go]');
await win.waitForSelector('[data-test=launch]');
await win.click('[data-test=launch]');
await win.waitForSelector('[data-test=ws-title]');
await win.waitForTimeout(500);
const learn = await win.evaluate(() => { const o = window.__ppi.S.open[window.__ppi.S.route.id], M = o.M; return M.idx().map(i => [M.desc(i), M.status(i), M.code(i), M.sol(i).g.by]); });
check('Nouvelle liste : désignations déjà validées reprises (même sans le type produit)', learn.filter(x => x[3] === 'appris' && x[1] === 'C').length >= 2, JSON.stringify(learn));
// 250 kVA : entre 75 et 375 kVA, donc 8502.12
check('Groupe électrogène 250 kVA classé en 850212', learn.find(x => /250 kVA/.test(x[0]))?.[2]?.startsWith('8502.12'), learn.find(x => /250 kVA/.test(x[0]))?.[2]);
await snap(win, 'liste-apprentissage');

// 8. simulateur
await win.click('[data-nav=simulateur]');
await win.fill('[data-test=code-finder]', '850213');
await win.waitForTimeout(300);
await win.keyboard.press('Enter');
await win.fill('[data-test=sim-val]', '20000');
await win.waitForTimeout(300);
const simTxt = await text(win, '[data-test=sim-table]');
check('Simulateur : total des droits calculé', /Total/.test(simTxt) && /DA/.test(simTxt));
await snap(win, 'simulateur');

// 9. palette de commandes, accueil, paramètres, aide
await win.keyboard.press('Control+k');
await win.waitForSelector('.palette');
await win.keyboard.type('onduleur');
await win.waitForTimeout(300);
check('Palette : résultats du tarif', (await win.locator('.palette .pr').count()) > 2);
await snap(win, 'palette');
await win.keyboard.press('Escape');
await win.click('[data-nav=accueil]');
await snap(win, 'accueil');
for (const sec of ['entreprise', 'export', 'valeurs', 'securite', 'ia', 'tarif', 'licence']) {
  await win.click('[data-nav=parametres]');
  await win.click(`[data-sec=${sec}]`);
  await win.waitForTimeout(150);
  if (sec === 'licence' || sec === 'export') await snap(win, 'parametres-' + sec);
}
await win.click('[data-nav=aide]');
await snap(win, 'aide');

// 10. verrouillage et reconnexion
await win.keyboard.press('Control+l');
await win.waitForSelector('[data-test=login-pwd]');
await snap(win, 'verrouille');
await win.fill('[data-test=login-pwd]', 'mauvais1');
await win.click('[data-test=login]');
await win.waitForSelector('.err');
check('Mauvais mot de passe refusé', /incorrect/.test(await text(win, '.err')));
await win.fill('[data-test=login-pwd]', 'Demo2026x');
await win.click('[data-test=login]');
await win.waitForSelector('[data-nav=accueil]');
check('Reconnexion', true);
await app.close();

// 11. persistance après redémarrage
({ app, win } = await launch());
await win.waitForSelector('[data-test=login-pwd]');
await win.fill('[data-test=login-pwd]', 'Demo2026x');
await win.click('[data-test=login]');
await win.waitForSelector('[data-nav=listes]', { timeout: 30000 });
await win.click('[data-nav=listes]');
await win.waitForSelector('[data-list]', { timeout: 10000 }).catch(() => {});
const nLists = await win.locator('[data-list]').count();
check('Listes conservées après redémarrage', nLists === 2, `${nLists} listes`);
await snap(win, 'listes');
await win.locator('[data-list]').last().click();
await win.waitForSelector('[data-test=ws-title]');
await win.waitForTimeout(500);
const c4 = await win.evaluate(() => window.__ppi.S.open[window.__ppi.S.route.id].M.counts());
check('Validations conservées après redémarrage', c4.V > 50, JSON.stringify(c4));
await app.close();

// 12. licence expirée (date simulée après l'échéance)
const exp = L.defaultExpiry(new Date());
({ app, win } = await launch({ PPI_NOW: `${+exp.slice(0, 4) + 1}-01-02T10:00:00` }));
await win.waitForSelector('text=Votre licence a expiré');
check('Licence expirée : écran de renouvellement', true);
await snap(win, 'expiree');
await app.close();

// 13. horloge reculée
({ app, win } = await launch({ PPI_NOW: '2020-01-01T10:00:00' }));
await win.waitForSelector('text=Date du poste incohérente');
check('Horloge reculée détectée', true);
await snap(win, 'horloge');
await app.close();

// 14. coffre copié sur un autre poste : illisible
const vaultFiles = fs.readdirSync(path.join(UD, 'coffre'), { recursive: true }).filter(f => /\.dat$/.test(f));
const sample = fs.readFileSync(path.join(UD, 'coffre', vaultFiles.find(f => /listes/.test(f)) || vaultFiles[0]));
check('Données chiffrées sur le disque', !sample.includes(Buffer.from('CHARG BATT')) && sample.subarray(0, 3).toString() === 'PV1');

const real = errors.filter(e => !/Autofill|DevTools|Electron Security Warning/.test(e));
check('Aucune erreur JavaScript', real.length === 0, real.slice(0, 5).join(' | '));
fs.writeFileSync(path.join(OUT, 'resultats.txt'), results.join('\n') + `\n\n${pass} réussis, ${fail} échecs\n`);
console.log(`\n${pass} réussis, ${fail} échecs. Captures : ${OUT}`);
process.exit(fail ? 1 : 0);

// Console éditeur dans l'application réelle : émission d'une clé, registre, paquet de mise à jour du tarif,
// puis installation de ce paquet dans l'application cliente.
//   node build.mjs --console && node tests/console.mjs [dossier-de-sortie]
import { _electron as electron } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { ROOT } from './helpers.mjs';

const require = createRequire(import.meta.url);
const L = require('../src/shared/licence-core.cjs');
const { issue } = require('../src/shared/emission.cjs');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, 'tests', 'console-out'));
const FILES = path.join(OUT, 'fichiers');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(FILES, { recursive: true });
const PUB = fs.readFileSync(path.join(ROOT, 'keys/editeur-public.pem'), 'utf8');
const KEYS = { privateKey: fs.readFileSync(path.join(ROOT, 'keys/editeur-prive.pem'), 'utf8'), dataKeyHex: fs.readFileSync(path.join(ROOT, 'keys/donnees.key'), 'utf8').trim() };

let pass = 0, fail = 0, shot = 0;
const check = (name, cond, info = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'OK  ' : 'ÉCHEC'} ${name}${info ? ' — ' + info : ''}`); };
const errors = [];
const snap = async (win, name) => { shot++; await win.waitForTimeout(300); await win.screenshot({ path: path.join(OUT, `c${String(shot).padStart(2, '0')}-${name}.png`) }); };
async function launch(main, ud, open) {
  const app = await electron.launch({ args: [main], env: { ...process.env, PPI_USER_DATA: ud } });
  const win = await app.firstWindow();
  win.on('pageerror', e => errors.push(e.message));
  win.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await win.setViewportSize({ width: 1400, height: 880 }).catch(() => {});
  await app.evaluate(({ dialog }, { dir, open }) => {
    dialog.showSaveDialog = async (_w, o) => ({ canceled: false, filePath: dir + '/' + String(o.defaultPath).split(/[\\/]/).pop() });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [open] });
  }, { dir: FILES, open });
  return { app, win };
}

// 1. émission
const fp = crypto.randomBytes(16).toString('hex');
const DEM = L.encodeRequest({ co: 'SARL Console Test', em: 'dg@console-test.dz', nif: '99887766', tel: '0550 00 00 00', fp, hw: '', app: '2.0.0', t: new Date().toISOString() });
let { app, win } = await launch(path.join(ROOT, 'app-console', 'main.cjs'), path.join(OUT, 'console-data'), path.join(ROOT, 'data/tarif.json'));
await win.waitForSelector('[data-test=c-req]');
await snap(win, 'attente');
await win.fill('[data-test=c-req]', 'n’importe quoi');
await win.waitForTimeout(300);
check('Texte invalide signalé', /DEM1/.test(await win.locator('.page').first().innerText()));
await win.fill('[data-test=c-req]', `Bonjour, voici mon code :\n${DEM.slice(0, 30)}\n${DEM.slice(30)}\nMerci`);
await win.waitForSelector('[data-test=c-emit]');
const txt = await win.locator('.page').first().innerText(), vals = await win.locator('.page input').evaluateAll(l => l.map(x => x.value));
check('Demande décodée (société, e-mail, poste)', vals.includes('SARL Console Test') && vals.includes('dg@console-test.dz') && txt.includes(L.posteCode(fp)), L.posteCode(fp));
await snap(win, 'demande');
await win.click('[data-test=c-emit]');
await win.waitForSelector('[data-test=c-key]');
const key = (await win.locator('[data-test=c-key]').innerText()).trim();
const v = L.verifyLicence(key, PUB);
check('Clé émise et authentique', v.ok, v.payload?.id);
check('Clé liée au poste et au 31/12', v.payload?.fp === fp && /-12-31$/.test(v.payload?.exp) && v.payload?.em === 'dg@console-test.dz', v.payload?.exp);
await snap(win, 'cle');

// 2. registre
await win.click('nav.dock-nav >> text=Registre');
await win.waitForTimeout(300);
const reg = await win.locator('.page').first().innerText();
check('Registre : licence inscrite', reg.includes(v.payload?.id) && /SARL Console Test/.test(reg));
await snap(win, 'registre');
await win.click('text=Exporter (CSV)');
await win.waitForTimeout(800);
const csv = fs.readdirSync(FILES).find(f => f.endsWith('.csv'));
check('Registre exporté en CSV', !!csv && fs.readFileSync(path.join(FILES, csv), 'utf8').includes(v.payload?.id), csv);
// renouvellement : même client, l'année suivante
await win.click('nav.dock-nav >> text=Émettre une licence');
await win.fill('[data-test=c-req]', DEM);
// l'écran se redessine à l'image suivante : on attend le formulaire de la nouvelle demande, pas l'ancien
const connu = await win.waitForFunction(() => /Client connu/.test(document.querySelector('.page')?.innerText || ''), null, { timeout: 5000 }).then(() => true, () => false);
check('Client connu reconnu (renouvellement)', connu);

// 3. paquet de mise à jour du tarif
await win.click('nav.dock-nav >> text=Mise à jour du tarif');
await win.waitForTimeout(200);
await win.locator('.page input').first().fill('Tarif douanier 2025');
await win.click('text=Créer le paquet');
await win.waitForTimeout(4000);
const ppit = fs.readdirSync(FILES).find(f => f.endsWith('.ppit'));
check('Paquet .ppit créé', !!ppit && fs.statSync(path.join(FILES, ppit)).size > 100000, ppit);
await snap(win, 'tarif');
check('Console : aucune erreur JavaScript', errors.length === 0, errors.slice(0, 3).join(' | '));
await app.close();

// 4. installation du paquet dans l'application cliente (licence émise directement pour ce poste de test)
const UD = path.join(OUT, 'client-data');
({ app, win } = await launch(ROOT, UD, path.join(FILES, ppit || 'absent.ppit')));
await win.waitForSelector('[data-test=societe]');
await win.fill('[data-test=societe]', 'SARL Client');
await win.fill('[data-test=email]', 'client@essai.dz');
await win.click('[data-test=gen]');
await win.waitForSelector('[data-test=req]');
const dem = (await win.locator('[data-test=req]').innerText()).trim();
const info = L.decodeRequest(dem).info;
const k2 = issue({ info, id: 'PPI-2099-0001', exp: L.defaultExpiry(), now: new Date() }, KEYS).key;
await win.click('[data-test=havekey]');
await win.fill('[data-test=key]', k2);
await win.click('text=Activer la licence');
await win.waitForSelector('[data-test=pwd]');
await win.fill('[data-test=pwd]', 'Console2026');
await win.fill('[data-test=pwd2]', 'Console2026');
await win.click('[data-test=setpwd]');
await win.waitForSelector('[data-nav=parametres]', { timeout: 30000 });
await win.click('[data-nav=parametres]');
await win.click('[data-sec=tarif]');
await win.waitForTimeout(200);
await win.click('text=Installer une mise à jour');
await win.waitForTimeout(5000);
const ed = await win.evaluate(() => window.__ppi.S.T?.edition || window.__ppi.S.info?.tarif?.edition || '');
const pageTxt = await win.locator('main').first().innerText().catch(() => '');
check('Mise à jour installée dans l’application cliente', /2025/.test(ed) || /Tarif douanier 2025/.test(pageTxt), ed);
await snap(win, 'client-tarif');
check('Client : aucune erreur JavaScript', errors.length === 0, errors.slice(0, 3).join(' | '));
await app.close();

console.log(`\n${pass} réussis, ${fail} échecs. Captures : ${OUT}`);
process.exit(fail ? 1 : 0);

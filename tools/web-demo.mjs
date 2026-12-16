// Prépare l'instance web de démonstration : licence émise pour CE serveur, puis compte (e-mail + mot de passe).
//   node tools/web-demo.mjs "Société" email@exemple.dz MotDePasse1 [dossier-des-données]
// Nécessite keys/ (poste éditeur). La clé est aussi enregistrée dans <données>/licence.lic (mot de passe oublié).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const L = require('../src/shared/licence-core.cjs');
const { issue } = require('../src/shared/emission.cjs');
const { machine } = require('../src/main/machine.cjs');
const { Vault } = require('../src/main/vault.cjs');
const { LicenceManager } = require('../src/main/licence.cjs');
const PRODUIT = require('../src/shared/produit.json');

const [societe, email, password, dir = path.join(ROOT, 'web-data')] = process.argv.slice(2);
if (!societe || !email || !password) { console.error('Usage : node tools/web-demo.mjs "Société" email MotDePasse [dossier]'); process.exit(1); }
const KEYS = { privateKey: fs.readFileSync(path.join(ROOT, 'keys/editeur-prive.pem'), 'utf8'), dataKeyHex: fs.readFileSync(path.join(ROOT, 'keys/donnees.key'), 'utf8').trim() };
const pub = fs.readFileSync(path.join(ROOT, 'keys/editeur-public.pem'), 'utf8');

const m = await machine();
fs.mkdirSync(dir, { recursive: true });
const vault = new Vault(path.join(dir, 'coffre'), m.full).init();
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const lic = new LicenceManager({ vault, machine: m, publicKey: pub, product: { ...PRODUIT, version } });
const now = new Date(), exp = `${now.getMonth() >= 10 ? now.getFullYear() + 1 : now.getFullYear()}-12-31`;
const { key } = issue({ info: { co: societe, em: email, nif: '', tel: '', fp: m.fp, hw: m.hw }, id: `PPI-${now.getFullYear()}-0100`, exp, ed: 'Premium' }, KEYS);
const r = lic.activate(key);
if (!r.ok) { console.error('Activation refusée :', r.error); process.exit(1); }
if (lic.state() === 'motdepasse') lic.setPassword(password);
else { lic.session = true; try { lic.changePassword(password, password); } catch { /* compte déjà créé avec un autre mot de passe */ } }
fs.writeFileSync(path.join(dir, 'licence.lic'), key + '\n', { mode: 0o600 });
lic.session = false;
console.log(`Instance prête : ${societe} <${email}>, poste ${L.posteCode(m.fp)}, échéance ${exp}, état ${lic.state()}`);

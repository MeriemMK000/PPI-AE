// Émission d'une licence en ligne de commande (éditeur).
//   node tools/licence.mjs "DEM1.…" [--exp 2027-12-31] [--edition Standard] [--out client.lic]
// Les clés sont lues dans keys/ ; chaque licence est ajoutée à keys/registre.json.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const L = require('../src/shared/licence-core.cjs');
const { issue, nextId } = require('../src/shared/emission.cjs');

const args = process.argv.slice(2), opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const text = args.find(a => a.startsWith('DEM1.')) || (opt('--demande') && fs.readFileSync(opt('--demande'), 'utf8'));
if (!text) { console.error('Usage : node tools/licence.mjs "DEM1.…" [--exp AAAA-12-31] [--edition Standard] [--out fichier.lic]'); process.exit(2); }
const d = L.decodeRequest(text);
if (!d.ok) { console.error(d.error); process.exit(1); }
const now = process.env.PPI_NOW ? new Date(process.env.PPI_NOW) : new Date();
const regFile = path.join(ROOT, 'keys/registre.json');
const reg = fs.existsSync(regFile) ? JSON.parse(fs.readFileSync(regFile, 'utf8')) : [];
const id = nextId(reg, now.getFullYear());
const { key, payload } = issue({ info: d.info, id, exp: opt('--exp') || L.defaultExpiry(now), ed: opt('--edition') || 'Standard', now }, {
  privateKey: fs.readFileSync(path.join(ROOT, 'keys/editeur-prive.pem'), 'utf8'), dataKeyHex: fs.readFileSync(path.join(ROOT, 'keys/donnees.key'), 'utf8').trim(),
});
reg.push({ id, societe: payload.co, email: payload.em, nif: payload.nif, tel: d.info.tel || '', poste: L.posteCode(payload.fp), emission: payload.iss, echeance: payload.exp, edition: payload.ed, prix: 0, paye: false, cle: key });
fs.writeFileSync(regFile, JSON.stringify(reg, null, 1));
if (opt('--out')) fs.writeFileSync(opt('--out'), key);
console.log(key);

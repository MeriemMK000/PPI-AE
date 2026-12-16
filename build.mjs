// Construction de PPI Studio.
//   node build.mjs              application cliente (app/) pour le développement
//   node build.mjs --release    idem, minifiée, prête pour electron-builder
//   node build.mjs --console    ajoute la console éditeur (app-console/), qui détient la clé privée
//   MDP=… node build.mjs        sans data/tarif.json : déchiffre data/tarif.txt (versionné)
//   MDP=… node build.mjs --maj-donnees   rechiffre data/tarif.txt depuis data/tarif.json
// Les clés de l'éditeur sont créées au premier lancement dans keys/ (non versionné). À SAUVEGARDER :
// sans elles, impossible d'émettre ou de renouveler des licences pour les postes déjà installés.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const R = (...p) => path.join(ROOT, ...p);
const ARGS = new Set(process.argv.slice(2));
const RELEASE = ARGS.has('--release'), CONSOLE = ARGS.has('--console'), WEB = ARGS.has('--web');
const PRODUIT = JSON.parse(fs.readFileSync(R('src/shared/produit.json'), 'utf8'));
const log = (...a) => console.log('›', ...a);

// ---- clés de l'éditeur
function keys() {
  const dir = R('keys');
  fs.mkdirSync(dir, { recursive: true });
  const priv = path.join(dir, 'editeur-prive.pem'), pub = path.join(dir, 'editeur-public.pem'), data = path.join(dir, 'donnees.key');
  if (!fs.existsSync(priv)) {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
    fs.writeFileSync(priv, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
    fs.writeFileSync(pub, publicKey.export({ type: 'spki', format: 'pem' }));
    log('Nouvelle paire de clés éditeur créée dans keys/ : sauvegardez ce dossier en lieu sûr.');
  }
  if (!fs.existsSync(data)) { fs.writeFileSync(data, crypto.randomBytes(32).toString('hex'), { mode: 0o600 }); log('Clé des données créée.'); }
  return { priv: fs.readFileSync(priv, 'utf8'), pub: fs.readFileSync(pub, 'utf8'), data: fs.readFileSync(data, 'utf8').trim() };
}

// ---- lexique (dictionnaire de classement, synonymes, sections)
export function lexique() {
  const t = f => fs.readFileSync(R('src/data', f), 'utf8');
  const DICO = t('dictionnaire.txt').split('\n').filter(l => l.includes(':'))
    .map(l => { const i = l.lastIndexOf(':'); return l.slice(0, i).trim() + ':' + l.slice(i + 1).trim(); }).join('|');
  const SYN = t('synonymes.js').match(/`([\s\S]*)`/)[1];
  const SEC = JSON.parse(t('sections.js').replace(/^const SEC=/, '').replace(/;\s*$/, '').replace(/'/g, '"'));
  return { DICO, SYN, SEC };
}

// ---- tarif chiffré : « PT1 » + iv(12) + tag(16) + AES-256-GCM(gzip(JSON))
export function sealTariff(payload, keyHex) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), iv);
  const ct = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(JSON.stringify(payload)), { level: 9 })), c.final()]);
  return Buffer.concat([Buffer.from('PT1'), iv, c.getAuthTag(), ct]);
}
// ---- sources du tarif : data/tarif.json + notes.json en clair (non versionnés),
// sinon data/tarif.txt (versionné), chiffré par mot de passe : PBKDF2-SHA256 600 000 + AES-256-GCM, gzip({t, n}).
// Le mot de passe vient de la variable MDP et n'est écrit nulle part.
const pbkdf = (mdp, sel) => crypto.pbkdf2Sync(Buffer.from(mdp, 'utf8'), sel, 600000, 32, 'sha256');
function sources() {
  const src = R('data/tarif.json'), notes = R('data/notes.json');
  if (fs.existsSync(src)) return { D: JSON.parse(fs.readFileSync(src, 'utf8')), notes: fs.existsSync(notes) ? JSON.parse(fs.readFileSync(notes, 'utf8')) : {}, date: fs.statSync(src).mtime };
  const mdp = process.env.MDP;
  if (!mdp) throw new Error('data/tarif.json absent : définissez MDP (mot de passe des données) pour déchiffrer data/tarif.txt.');
  const b = Buffer.from(fs.readFileSync(R('data/tarif.txt'), 'utf8').trim(), 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', pbkdf(mdp, b.subarray(0, 16)), b.subarray(16, 28));
  d.setAuthTag(b.subarray(b.length - 16));
  let j;
  try { j = JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(28, b.length - 16)), d.final()]))); } catch { throw new Error('Mot de passe refusé pour data/tarif.txt.'); }
  return { D: j.t, notes: j.n || {}, date: fs.statSync(R('data/tarif.txt')).mtime };
}
// node build.mjs --maj-donnees : rechiffre data/tarif.txt à partir des JSON en clair (après une nouvelle extraction)
function majDonnees() {
  const mdp = process.env.MDP;
  if (!mdp) throw new Error('Définissez MDP pour chiffrer data/tarif.txt.');
  const { D, notes } = sources(), sel = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', pbkdf(mdp, sel), iv);
  const ct = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(JSON.stringify({ t: D, n: notes })), { level: 9 })), c.final(), c.getAuthTag()]);
  fs.writeFileSync(R('data/tarif.txt'), Buffer.concat([sel, iv, ct]).toString('base64'));
  log('data/tarif.txt rechiffré.');
}
function tariff(K) {
  const { D, notes, date } = sources();
  const payload = { v: 1, edition: PRODUIT.tarifEdition, date: date.toISOString().slice(0, 10), D, notes, ...lexique() };
  return sealTariff(payload, K.data);
}

// ---- assemblage
const copy = (a, b) => { fs.mkdirSync(path.dirname(b), { recursive: true }); fs.copyFileSync(a, b); };
const FONTS = {
  'ui-latin.woff2': 'node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
  'ui-latin-ext.woff2': 'node_modules/@fontsource-variable/manrope/files/manrope-latin-ext-wght-normal.woff2',
  'display-latin.woff2': 'node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-standard-normal.woff2',
  'display-latin-ext.woff2': 'node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-ext-standard-normal.woff2',
  'mono-400.woff2': 'node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2',
  'mono-500.woff2': 'node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2',
  'mono-600.woff2': 'node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-600-normal.woff2',
};
const common = { bundle: true, minify: RELEASE, sourcemap: RELEASE ? false : 'inline', legalComments: 'none', logLevel: 'warning', charset: 'utf8' };

async function buildApp(out, { main, renderer, html, css, define, icon = 'resources/icon.png' }) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'renderer', 'fonts'), { recursive: true });
  await esbuild.build({ ...common, entryPoints: [main], outfile: path.join(out, 'main.cjs'), platform: 'node', format: 'cjs', target: 'node22', external: ['electron'], define });
  await esbuild.build({ ...common, entryPoints: [R('src/main/preload.cjs')], outfile: path.join(out, 'preload.cjs'), platform: 'node', format: 'cjs', target: 'node22', external: ['electron'], sourcemap: false });
  await esbuild.build({ ...common, entryPoints: [renderer], outfile: path.join(out, 'renderer', 'app.js'), platform: 'browser', format: 'esm', target: 'chrome140', define: { __RELEASE__: JSON.stringify(RELEASE) } });
  await esbuild.build({ ...common, entryPoints: [css], outfile: path.join(out, 'renderer', 'app.css'), loader: { '.woff2': 'file' }, external: ['fonts/*'], sourcemap: false });
  copy(html, path.join(out, 'renderer', 'index.html'));
  for (const [n, f] of Object.entries(FONTS)) copy(R(f), path.join(out, 'renderer', 'fonts', n));
  if (fs.existsSync(R(icon))) copy(R(icon), path.join(out, 'icon.png'));
}

const t0 = Date.now();
const K = keys();
if (ARGS.has("--maj-donnees")) majDonnees();
await buildApp(R('app'), {
  main: R('src/main/main.cjs'), renderer: R('src/renderer/main.js'), html: R('src/renderer/index.html'), css: R('src/renderer/styles/app.css'),
  define: { __PUBLIC_KEY__: JSON.stringify(K.pub) },
});
fs.writeFileSync(R('app/tarif.bin'), tariff(K));
log(`Application cliente prête dans app/ (${((Date.now() - t0) / 1000).toFixed(1)} s, tarif ${(fs.statSync(R('app/tarif.bin')).size / 1024 / 1024).toFixed(2)} Mo)`);

// ---- version web : serveur Node + même interface, servie au navigateur
async function buildWeb(out) {
  fs.rmSync(path.join(out, 'renderer'), { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'renderer', 'fonts'), { recursive: true });
  const version = JSON.parse(fs.readFileSync(R('package.json'), 'utf8')).version;
  await esbuild.build({ ...common, entryPoints: [R('src/web/server.cjs')], outfile: path.join(out, 'server.cjs'), platform: 'node', format: 'cjs', target: 'node22',
    sourcemap: false, minify: true, external: ['playwright', 'electron'], define: { __PUBLIC_KEY__: JSON.stringify(K.pub), __VERSION__: JSON.stringify(version) } });
  await esbuild.build({ ...common, entryPoints: [R('src/renderer/main.js')], outfile: path.join(out, 'renderer', 'app.js'), platform: 'browser', format: 'esm', target: ['chrome110', 'firefox115', 'safari16'], define: { __RELEASE__: 'true' }, sourcemap: false, minify: true });
  await esbuild.build({ ...common, entryPoints: [R('src/renderer/styles/app.css')], outfile: path.join(out, 'renderer', 'app.css'), loader: { '.woff2': 'file' }, external: ['fonts/*'], sourcemap: false, minify: true });
  const html = fs.readFileSync(R('src/renderer/index.html'), 'utf8').replace("connect-src 'none'", "connect-src 'self'")
    .replace('<title>', '<meta name="robots" content="noindex, nofollow">\n  <link rel="icon" href="icon.png">\n  <title>');
  fs.writeFileSync(path.join(out, 'renderer', 'index.html'), html);
  for (const [n, f] of Object.entries(FONTS)) copy(R(f), path.join(out, 'renderer', 'fonts', n));
  if (fs.existsSync(R('resources/icon.png'))) copy(R('resources/icon.png'), path.join(out, 'renderer', 'icon.png'));
  fs.writeFileSync(path.join(out, 'tarif.bin'), tariff(K));
  log(`Version web prête dans ${path.relative(ROOT, out)}/ : node ${path.relative(ROOT, out)}/server.cjs`);
}
if (WEB) await buildWeb(R('app-web'));

if (CONSOLE) {
  await buildApp(R('app-console'), {
    icon: 'resources/icon-console.png',
    main: R('src/console/main.cjs'), renderer: R('src/console/app.js'), html: R('src/console/index.html'), css: R('src/console/console.css'),
    define: { __PUBLIC_KEY__: JSON.stringify(K.pub), __PRIVATE_KEY__: JSON.stringify(K.priv), __DATA_KEY__: JSON.stringify(K.data), __LEXIQUE__: JSON.stringify(lexique()) },
  });
  log('Console éditeur prête dans app-console/ : elle contient la clé privée, ne la distribuez jamais.');
}

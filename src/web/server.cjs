'use strict';
// Version web de PPI Studio : le navigateur affiche la même interface que l'application de bureau,
// ce serveur tient le rôle du processus principal (licence, coffre chiffré, tarif).
//   node app-web/server.cjs        (après node build.mjs --web)
// Variables : PORT (1234), HOST (127.0.0.1), PPI_WEB_DATA (dossier des données), PPI_CHROME (Chromium pour les PDF).
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { machine } = require('../main/machine.cjs');
const { Vault } = require('../main/vault.cjs');
const { LicenceManager } = require('../main/licence.cjs');
const { openTariff, sealBackup, restoreBackup, openTariffPackage, aiCall } = require('../main/services.cjs');
const PRODUIT = require('../shared/produit.json');

/* global __PUBLIC_KEY__, __VERSION__ */
const PUBLIC_KEY = __PUBLIC_KEY__;
const PORT = +process.env.PORT || 1234, HOST = process.env.HOST || '127.0.0.1';
const DATA = path.resolve(process.env.PPI_WEB_DATA || path.join(__dirname, '..', 'web-data'));
const STATIC = path.join(__dirname, 'renderer');
const product = { ...PRODUIT, version: __VERSION__ };
const SESSION_IDLE = 8 * 3600e3, BODY_MAX = 100 * 1024 * 1024;
const log = (...a) => console.log(new Date().toISOString(), ...a);

let lic = null, vault = null, tarifCache = null, bootError = '';

// ---- tarif
function loadTariff() {
  if (tarifCache) return tarifCache;
  const key = lic.dataKey();
  let last = null;
  for (const f of [path.join(DATA, 'tarif-maj.bin'), path.join(__dirname, 'tarif.bin')]) {
    if (!fs.existsSync(f)) continue;
    try { tarifCache = openTariff(fs.readFileSync(f), key); return tarifCache; } catch (e) { last = e; }
  }
  throw new Error('Tarif illisible : ' + (last?.message || 'fichier absent'));
}

// ---- PDF : la page fournie est imprimée par Chromium, sans script ni accès réseau
let browser = null;
async function pdf(html) {
  if (!browser) {
    const { chromium } = require('playwright');
    browser = await chromium.launch({ executablePath: process.env.PPI_CHROME || undefined, args: ['--no-sandbox'] });
  }
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  try {
    await ctx.route('**/*', r => r.request().url().startsWith('data:') ? r.continue() : r.abort());
    const page = await ctx.newPage();
    await page.setContent(String(html), { waitUntil: 'load' });
    return await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true, margin: { top: '10mm', bottom: '12mm', left: '10mm', right: '10mm' } });
  } finally { await ctx.close(); }
}

// ---- opérations : mêmes droits que l'application de bureau, selon l'état de la licence
const ANY = ['activation', 'horloge', 'expiree', 'motdepasse', 'verrouille', 'pret'];
const OPS = {
  'app:info': [ANY, () => ({ ...product, bootError, web: true, plateforme: 'web', dev: false })],
  'licence:status': [ANY, () => lic ? lic.summary() : { state: 'erreur', problem: bootError, produit: product }],
  'licence:request': [ANY, a => lic.request(a)],
  'licence:activate': [ANY, a => { const r = lic.activate(a.key); if (r.ok) tarifCache = null; return r; }],
  'licence:setPassword': [['motdepasse'], a => lic.setPassword(a.password)],
  'licence:login': [['verrouille', 'pret'], a => lic.login(a.email, a.password)],
  'licence:logout': [ANY, () => lic.logout()],
  'licence:changePassword': [['pret'], a => lic.changePassword(a.old, a.password)],
  'licence:resetPassword': [['verrouille'], a => lic.resetPassword(a.key, a.password)],
  'tarif:get': [['pret'], () => loadTariff()],
  'tarif:install': [['pret'], async a => {
    const { bin, json, info } = openTariffPackage(a.bytes, PUBLIC_KEY, lic.dataKey());
    await fsp.writeFile(path.join(DATA, 'tarif-maj.bin'), bin);
    tarifCache = json;
    return info;
  }],
  'store:get': [['pret'], a => vault.readJSON('doc/' + a.name, a.fallback ?? null)],
  'store:set': [['pret'], async a => { await vault.writeJSON('doc/' + a.name, a.value); return true; }],
  'store:readOnly': [['expiree', 'pret'], a => vault.readJSON('doc/' + a.name, a.fallback ?? null)],
  'liste:get': [['pret', 'expiree'], a => vault.readJSON('listes/' + a.id)],
  'liste:put': [['pret'], async a => { await vault.writeJSON('listes/' + a.id, a.doc); return true; }],
  'liste:delete': [['pret'], async a => { await vault.remove('listes/' + a.id); await vault.remove('fichiers/' + a.id); return true; }],
  'fichier:get': [['pret', 'expiree'], async a => vault.read('fichiers/' + a.id)],
  'fichier:put': [['pret'], async a => { await vault.write('fichiers/' + a.id, Buffer.from(a.bytes)); return true; }],
  'pdf:render': [['pret', 'expiree'], a => pdf(a.html)],
  'backup:seal': [['pret', 'expiree'], a => sealBackup(vault, a.password)],
  'backup:restore': [['pret'], a => restoreBackup(vault, a.bytes, a.password)],
  'ia:call': [['pret'], a => aiCall(vault, a)],
};
// noms de fichiers du coffre : identifiants simples uniquement
const SAFE = /^[\w.-]{1,120}$/;
const checkArgs = a => { for (const k of ['name', 'id']) if (a[k] != null && !SAFE.test(String(a[k]))) throw new Error('Nom invalide.'); };

// ---- sessions : chaque navigateur connecté reçoit un jeton ; la licence ne connaît que « session ouverte ou non »
const sessions = new Map();
const newSession = () => { const id = crypto.randomBytes(32).toString('base64url'); sessions.set(id, Date.now()); return id; };
function sessionOf(req) {
  const m = /(?:^|;\s*)ppi_sid=([\w-]{43})/.exec(req.headers.cookie || '');
  const id = m?.[1], t = id && sessions.get(id);
  if (!t) return null;
  if (Date.now() - t > SESSION_IDLE) { sessions.delete(id); return null; }
  sessions.set(id, Date.now());
  return id;
}
const cookie = (req, id, age) => `ppi_sid=${id}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted ? '; Secure' : ''}`;

// ---- codage JSON des octets : { "$b64": "…" }
function enc(v) {
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { $b64: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64') };
  if (Array.isArray(v)) return v.map(enc);
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = enc(v[k]); return o; }
  return v;
}
function dec(v) {
  if (v && typeof v === 'object') {
    if (typeof v.$b64 === 'string' && Object.keys(v).length === 1) return Buffer.from(v.$b64, 'base64');
    if (Array.isArray(v)) return v.map(dec);
    const o = {}; for (const k of Object.keys(v)) o[k] = dec(v[k]); return o;
  }
  return v;
}

const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const HEAD = { 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'Cross-Origin-Opener-Policy': 'same-origin' };
function send(req, res, status, body, type, extra = {}) {
  let buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  const h = { ...HEAD, 'Content-Type': type, ...extra };
  if (buf.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '') && !/woff2|png/.test(type)) { buf = zlib.gzipSync(buf, { level: 6 }); h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding'; }
  h['Content-Length'] = buf.length;
  res.writeHead(status, h);
  res.end(req.method === 'HEAD' ? undefined : buf);
}
function readBody(req) {
  return new Promise((ok, ko) => {
    const parts = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > BODY_MAX) { ko(Object.assign(new Error('Fichier trop volumineux.'), { status: 413 })); req.destroy(); } else parts.push(c); });
    req.on('end', () => ok(Buffer.concat(parts)));
    req.on('error', ko);
  });
}

async function api(req, res) {
  const origin = req.headers.origin;
  if (req.headers['x-ppi'] !== '1' || (origin && new URL(origin).host !== req.headers.host)) return send(req, res, 403, '{"ok":false,"error":"Origine refusée"}', 'application/json');
  let op, args, sid = sessionOf(req), setCookie;
  try {
    const j = JSON.parse((await readBody(req)).toString('utf8'));
    op = String(j.op); args = dec(j.args || {});
    const def = OPS[op];
    if (!def) throw new Error('Opération inconnue : ' + op);
    if (!lic && !['app:info', 'licence:status'].includes(op)) throw new Error(bootError || 'Démarrage incomplet');
    checkArgs(args);
    if (lic) lic.session = !!sid;            // l'état de la licence est évalué pour ce navigateur
    const st = lic ? lic.state() : 'erreur';
    if (!def[0].includes(st)) throw new Error(st === 'verrouille' ? 'Session verrouillée.' : st === 'expiree' ? 'Licence expirée.' : 'Opération non autorisée.');
    const pending = def[1](args);
    if (lic) lic.session = false;
    let result = await pending;
    if (op === 'licence:login' && result?.ok && !sid) { sid = newSession(); setCookie = cookie(req, sid, SESSION_IDLE / 1000); }
    if (op === 'licence:setPassword' || op === 'licence:resetPassword') { sid = newSession(); setCookie = cookie(req, sid, SESSION_IDLE / 1000); }
    if (op === 'licence:logout') { if (sid) sessions.delete(sid); sid = null; setCookie = cookie(req, '', 0); }
    if (op === 'licence:login') log('connexion', result?.ok ? 'acceptée' : 'refusée', req.headers['x-forwarded-for'] || req.socket.remoteAddress);
    send(req, res, 200, JSON.stringify({ ok: true, result: enc(result) }), 'application/json', setCookie ? { 'Set-Cookie': setCookie, 'Cache-Control': 'no-store' } : { 'Cache-Control': 'no-store' });
  } catch (e) {
    if (lic) lic.session = false;
    send(req, res, e.status || 200, JSON.stringify({ ok: false, error: String(e?.message || e) }), 'application/json', { 'Cache-Control': 'no-store' });
  }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
async function serveStatic(req, res) {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/' || p === '') p = '/index.html';
  const f = path.join(STATIC, path.normalize(p).replace(/^([/\\])+/, ''));
  if (!f.startsWith(STATIC + path.sep)) return send(req, res, 403, 'Accès refusé', 'text/plain; charset=utf-8');
  let st;
  try { st = await fsp.stat(f); } catch { return send(req, res, 404, 'Introuvable', 'text/plain; charset=utf-8'); }
  if (!st.isFile()) return send(req, res, 404, 'Introuvable', 'text/plain; charset=utf-8');
  const etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ...HEAD, ETag: etag }); return res.end(); }
  send(req, res, 200, await fsp.readFile(f), TYPES[path.extname(f)] || 'application/octet-stream', { ETag: etag, 'Cache-Control': 'no-cache' });
}

const server = http.createServer((req, res) => {
  const p = req.url.split('?')[0];
  if (p === '/api' && req.method === 'POST') return void api(req, res);
  if (req.method === 'GET' || req.method === 'HEAD') return void serveStatic(req, res).catch(e => send(req, res, 500, String(e.message), 'text/plain; charset=utf-8'));
  send(req, res, 405, 'Méthode refusée', 'text/plain; charset=utf-8');
});

(async () => {
  try {
    fs.mkdirSync(DATA, { recursive: true });
    const m = await machine();
    vault = new Vault(path.join(DATA, 'coffre'), m.full).init();
    lic = new LicenceManager({ vault, machine: m, publicKey: PUBLIC_KEY, product });
  } catch (e) { bootError = String(e?.message || e); log('démarrage :', bootError); }
  setInterval(() => lic?.tick(), 10 * 60 * 1000).unref();
  setInterval(() => { const t = Date.now(); for (const [k, v] of sessions) if (t - v > SESSION_IDLE) sessions.delete(k); }, 15 * 60 * 1000).unref();
  server.listen(PORT, HOST, () => log(`PPI Studio (web) sur http://${HOST}:${PORT} · données : ${DATA} · état : ${lic ? lic.state() : 'erreur'}`));
})();
const stop = () => { browser?.close().catch(() => {}); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

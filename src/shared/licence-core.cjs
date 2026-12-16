'use strict';
// Cœur des licences, commun à l'application, à la console éditeur et aux tests.
//
// Demande d'activation (envoyée par le client) : DEM1.<json base64url>.<contrôle>
//   { co: société, em: e-mail, nif, tel, fp: empreinte du poste (32 hex), hw: empreinte matérielle (16 hex ou ''),
//     app: version, t: date ISO }
// Clé de licence (renvoyée par l'éditeur) : PPI1.<json base64url>.<signature Ed25519>
//   { v, id, co, em, nif, fp, hw, iss, exp (AAAA-12-31), po: 1 poste, ed: édition, dk: clé des données chiffrée pour ce poste }
// La signature garantit que personne ne peut fabriquer ou modifier une licence sans la clé privée de l'éditeur.
// dk ne s'ouvre qu'avec l'empreinte du poste : copiée ailleurs, la licence ne déchiffre pas le tarif.
const crypto = require('node:crypto');

const enc = b => Buffer.from(b).toString('base64url');
const dec = s => Buffer.from(String(s), 'base64url');
const HEX32 = /^[0-9a-f]{32}$/, HEX16 = /^([0-9a-f]{16})?$/, DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function canon(o) {
  if (Array.isArray(o)) return '[' + o.map(canon).join(',') + ']';
  if (o && typeof o === 'object') return '{' + Object.keys(o).sort().map(k => JSON.stringify(k) + ':' + canon(o[k])).join(',') + '}';
  return JSON.stringify(o);
}

const cleanEmail = e => String(e || '').trim().toLowerCase();
const validEmail = e => EMAIL.test(cleanEmail(e)) && cleanEmail(e).length <= 120;

// ---- demande d'activation
function encodeRequest(info) {
  const body = Buffer.from(JSON.stringify(info), 'utf8');
  const ck = crypto.createHash('sha256').update(body).digest().subarray(0, 4);
  return `DEM1.${enc(body)}.${enc(ck)}`;
}
function decodeRequest(text) {
  const s = String(text || '').replace(/\s+/g, '');
  // contrôle de 4 octets = 6 caractères : le texte collé après la demande (signature d’e-mail…) est ignoré
  const m = s.match(/DEM1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{6})/);
  if (!m) return { ok: false, error: 'Ce texte ne contient pas de demande d’activation (elle commence par DEM1.).' };
  const body = dec(m[1]);
  const ck = crypto.createHash('sha256').update(body).digest().subarray(0, 4);
  if (!ck.equals(dec(m[2]))) return { ok: false, error: 'Demande incomplète ou modifiée : demandez au client de la copier à nouveau en entier.' };
  let info;
  try { info = JSON.parse(body.toString('utf8')); } catch { return { ok: false, error: 'Demande illisible.' }; }
  if (!HEX32.test(info.fp || '') || !HEX16.test(info.hw || '')) return { ok: false, error: 'Empreinte du poste invalide.' };
  return { ok: true, info };
}

// ---- clé des données, chiffrée pour un poste
function wrapKeyFor(fp, id) {
  return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(fp, 'hex'), Buffer.from('PPI/wrap/v1'), Buffer.from(String(id)), 32));
}
function wrapDataKey(dataKey, fp, id) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', wrapKeyFor(fp, id), iv);
  const ct = Buffer.concat([c.update(dataKey), c.final()]);
  return enc(Buffer.concat([iv, c.getAuthTag(), ct]));
}
function unwrapDataKey(wrapped, fp, id) {
  const b = dec(wrapped), d = crypto.createDecipheriv('aes-256-gcm', wrapKeyFor(fp, id), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
}

// ---- licence signée
function signLicence(payload, privateKeyPem) {
  const body = Buffer.from(canon(payload), 'utf8');
  const sig = crypto.sign(null, body, crypto.createPrivateKey(privateKeyPem));
  return `PPI1.${enc(body)}.${enc(sig)}`;
}
function checkPayload(p) {
  if (!p || typeof p !== 'object') return 'contenu';
  if (p.v !== 1) return 'version';
  if (!/^PPI-\d{4}-\d{4,6}$/.test(p.id || '')) return 'identifiant';
  if (!validEmail(p.em) || p.em !== cleanEmail(p.em)) return 'e-mail';
  if (typeof p.co !== 'string' || !p.co.trim()) return 'société';
  if (!HEX32.test(p.fp || '') || !HEX16.test(p.hw || '')) return 'poste';
  if (!DATE.test(p.iss || '') || !DATE.test(p.exp || '')) return 'dates';
  if (typeof p.dk !== 'string' || p.dk.length < 40) return 'données';
  return '';
}
function verifyLicence(text, publicKeyPem) {
  const s = String(text || '').replace(/\s+/g, '');
  // signature Ed25519 de 64 octets = 86 caractères
  const m = s.match(/PPI1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{86})/);
  if (!m) return { ok: false, error: 'format' };
  const body = dec(m[1]), sig = dec(m[2]);
  let ok = false;
  try { ok = crypto.verify(null, body, crypto.createPublicKey(publicKeyPem), sig); } catch { ok = false; }
  if (!ok) return { ok: false, error: 'signature' };
  let p;
  try { p = JSON.parse(body.toString('utf8')); } catch { return { ok: false, error: 'format' }; }
  const bad = checkPayload(p);
  if (bad) return { ok: false, error: 'champ ' + bad };
  return { ok: true, payload: p, key: `PPI1.${m[1]}.${m[2]}` };
}

// ---- paquets signés (mises à jour du tarif)
function signBlob(buf, privateKeyPem) { return enc(crypto.sign(null, buf, crypto.createPrivateKey(privateKeyPem))); }
function verifyBlob(buf, sig, publicKeyPem) {
  try { return crypto.verify(null, buf, crypto.createPublicKey(publicKeyPem), dec(sig)); } catch { return false; }
}

// ---- dates : une licence est valable jusqu'au 31/12 inclus, à minuit heure locale
const pad = n => String(n).padStart(2, '0');
const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const yearEnd = y => `${y}-12-31`;
function daysLeft(exp, now = new Date()) {
  const [y, m, d] = exp.split('-').map(Number);
  const end = new Date(y, m - 1, d + 1); // lendemain 00:00
  return Math.ceil((end - now) / 864e5) - 1; // 0 = dernier jour
}
const isExpired = (exp, now = new Date()) => daysLeft(exp, now) < 0;
// échéance proposée : 31/12 de l'année en cours, ou de l'année suivante à partir du 1er novembre
function defaultExpiry(now = new Date()) { return yearEnd(now.getMonth() >= 10 ? now.getFullYear() + 1 : now.getFullYear()); }

// ---- affichage du code du poste : 16 caractères faciles à dicter
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function posteCode(fp) {
  const b = Buffer.from(String(fp).slice(0, 20), 'hex');
  let bits = 0, v = 0, o = '';
  for (const x of b) { v = (v << 8) | x; bits += 8; while (bits >= 5) { o += B32[(v >>> (bits - 5)) & 31]; bits -= 5; } }
  return o.slice(0, 16).match(/.{4}/g).join('-');
}

module.exports = {
  canon, cleanEmail, validEmail, encodeRequest, decodeRequest, wrapDataKey, unwrapDataKey,
  signLicence, verifyLicence, checkPayload, signBlob, verifyBlob, daysLeft, isExpired, defaultExpiry, yearEnd, isoDay, posteCode,
};

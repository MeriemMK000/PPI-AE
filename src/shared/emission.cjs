'use strict';
// Côté éditeur uniquement : émission des licences et des mises à jour signées du tarif.
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const L = require('./licence-core.cjs');

// numéro suivant : PPI-AAAA-NNNN
function nextId(register, year) {
  const pre = `PPI-${year}-`;
  const n = register.filter(e => String(e.id).startsWith(pre)).map(e => +e.id.slice(pre.length)).reduce((a, b) => Math.max(a, b), 0);
  return pre + String(n + 1).padStart(4, '0');
}

// info : demande décodée { co, em, nif, tel, fp, hw }
function issue({ info, id, exp, ed = 'Standard', po = 1, now = new Date() }, { privateKey, dataKeyHex }) {
  if (!L.validEmail(info.em)) throw new Error('E-mail du client invalide.');
  if (!/^\d{4}-12-31$/.test(exp)) throw new Error('L’échéance doit être un 31 décembre (AAAA-12-31).');
  if (L.isExpired(exp, now)) throw new Error('Cette échéance est déjà passée.');
  const payload = {
    v: 1, id, co: String(info.co).trim(), em: L.cleanEmail(info.em), nif: String(info.nif || ''), fp: info.fp, hw: info.hw || '',
    iss: L.isoDay(now), exp, ed, po, dk: L.wrapDataKey(Buffer.from(dataKeyHex, 'hex'), info.fp, id),
  };
  const bad = L.checkPayload(payload);
  if (bad) throw new Error('Licence invalide : ' + bad);
  return { key: L.signLicence(payload, privateKey), payload };
}

// tarif chiffré « PT1 » + paquet signé « PPIT1 »
function sealTariff(payload, dataKeyHex) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', Buffer.from(dataKeyHex, 'hex'), iv);
  const ct = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(JSON.stringify(payload)), { level: 9 })), c.final()]);
  return Buffer.concat([Buffer.from('PT1'), iv, c.getAuthTag(), ct]);
}
function tariffPackage({ payload, edition, date, notes = '' }, { privateKey, dataKeyHex }) {
  const bin = sealTariff({ ...payload, edition, date }, dataKeyHex);
  const signed = Buffer.concat([Buffer.from(L.canon({ edition, date, notes })), crypto.createHash('sha256').update(bin).digest()]);
  return JSON.stringify({ format: 'PPIT1', edition, date, notes, bin: bin.toString('base64'), sig: L.signBlob(signed, privateKey) });
}

module.exports = { nextId, issue, sealTariff, tariffPackage };

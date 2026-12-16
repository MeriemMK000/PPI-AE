'use strict';
// Traitements communs à l'application de bureau (Electron) et à la version web :
// tarif chiffré, sauvegarde portable, paquet de mise à jour signé, assistant IA.
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const L = require('../shared/licence-core.cjs');

// ---- tarif : « PT1 » + iv(12) + tag(16) + AES-256-GCM(gzip(JSON))
function openTariff(buf, key) {
  if (buf.subarray(0, 3).toString() !== 'PT1') throw new Error('Fichier du tarif inconnu');
  const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(3, 15));
  d.setAuthTag(buf.subarray(15, 31));
  return zlib.gunzipSync(Buffer.concat([d.update(buf.subarray(31)), d.final()])).toString('utf8');
}

// ---- sauvegarde portable : « PPIS1 » + sel(16) + iv(12) + tag(16) + AES-256-GCM(gzip(JSON)), clé scrypt du mot de passe
const backupKey = (pwd, salt) => crypto.scryptSync(String(pwd || ''), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 96 * 1024 * 1024 });
async function sealBackup(vault, pwd) {
  if (String(pwd || '').length < 8) throw new Error('Choisissez un mot de passe d’au moins 8 caractères pour la sauvegarde.');
  const files = await vault.exportAll();
  const body = zlib.gzipSync(Buffer.from(JSON.stringify({ v: 1, t: new Date().toISOString(), files })));
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', backupKey(pwd, salt), iv), ct = Buffer.concat([c.update(body), c.final()]);
  return Buffer.concat([Buffer.from('PPIS1'), salt, iv, c.getAuthTag(), ct]);
}
async function restoreBackup(vault, bytes, pwd) {
  const b = Buffer.from(bytes);
  if (b.subarray(0, 5).toString() !== 'PPIS1') throw new Error('Ce fichier n’est pas une sauvegarde.');
  let body;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', backupKey(pwd, b.subarray(5, 21)), b.subarray(21, 33));
    d.setAuthTag(b.subarray(33, 49));
    body = JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(49)), d.final()])).toString('utf8'));
  } catch { throw new Error('Mot de passe de la sauvegarde incorrect.'); }
  let n = 0;
  for (const [name, b64] of Object.entries(body.files || {})) {
    if (/^(controle|licence|compte|horloge)$/.test(name)) continue;
    await vault.write(name, Buffer.from(b64, 'base64'));
    n++;
  }
  return { fichiers: n, date: body.t };
}

// ---- mise à jour du tarif : paquet « PPIT1 » signé par l'éditeur
function openTariffPackage(bytes, publicKey, dataKey) {
  let p;
  try { p = JSON.parse(Buffer.from(bytes).toString('utf8')); } catch { throw new Error('Paquet de mise à jour illisible.'); }
  if (p.format !== 'PPIT1' || !p.bin || !p.sig) throw new Error('Ce fichier n’est pas une mise à jour du tarif.');
  const bin = Buffer.from(p.bin, 'base64');
  const signed = Buffer.concat([Buffer.from(L.canon({ edition: p.edition, date: p.date, notes: p.notes || '' })), crypto.createHash('sha256').update(bin).digest()]);
  if (!L.verifyBlob(signed, p.sig, publicKey)) throw new Error('Mise à jour non authentique : elle n’a pas été signée par l’éditeur.');
  const json = openTariff(bin, dataKey);
  JSON.parse(json);
  return { bin, json, info: { edition: p.edition, date: p.date, notes: p.notes || '' } };
}

// ---- assistant IA (facultatif) : API Anthropic avec la clé de l'entreprise, sortie JSON contrainte par un schéma
async function aiCall(vault, { system, prompt, schema, maxTokens, test }) {
  const sdk = require('@anthropic-ai/sdk'), Anthropic = sdk.Anthropic || sdk.default || sdk;
  const reg = await vault.readJSON('doc/reglages', {});
  const key = String(reg?.ia?.cle || '').trim();
  if (!key) throw new Error('Aucune clé API configurée (Paramètres › Assistant IA).');
  const client = new Anthropic({ apiKey: key, timeout: 120000, maxRetries: 2 });
  try {
    const r = await client.beta.messages.create({
      model: reg.ia.modele || 'claude-opus-5-5',
      max_tokens: Math.min(maxTokens || 4000, 16000),
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: test ? 'low' : 'medium', ...(schema ? { format: { type: 'json_schema', schema } } : {}) },
      system,
      messages: [{ role: 'user', content: prompt }],
    });
    if (r.stop_reason === 'refusal') throw new Error('L’assistant a décliné cette demande.');
    if (r.stop_reason === 'max_tokens') throw new Error('Réponse incomplète de l’assistant : réessayez.');
    const text = (r.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    return schema ? JSON.parse(text) : text;
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error('Clé API refusée par Anthropic : vérifiez-la dans les paramètres.');
    if (e instanceof Anthropic.PermissionDeniedError) throw new Error('Cette clé API n’a pas accès au modèle choisi.');
    if (e instanceof Anthropic.RateLimitError) throw new Error('Trop de demandes envoyées à l’assistant : patientez une minute.');
    if (e instanceof Anthropic.APIConnectionError) throw new Error('Pas de connexion Internet : l’assistant IA est indisponible. Le classement hors ligne reste disponible.');
    if (e instanceof Anthropic.APIError) throw new Error(`Erreur de l’assistant (${e.status || '?'}) : ${e.message}`);
    throw e;
  }
}

module.exports = { openTariff, sealBackup, restoreBackup, openTariffPackage, aiCall };

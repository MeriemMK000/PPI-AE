// Licence : demande d'activation, clé signée, poste unique, échéance au 31/12, compte et horloge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../../src/shared/licence-core.cjs');
const { issue, nextId } = require('../../src/shared/emission.cjs');
const { LicenceManager } = require('../../src/main/licence.cjs');
const { Vault } = require('../../src/main/vault.cjs');

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const PUB = publicKey.export({ type: 'spki', format: 'pem' }), PRIV = privateKey.export({ type: 'pkcs8', format: 'pem' });
const DATA = crypto.randomBytes(32).toString('hex');
const M1 = { fp: 'a'.repeat(32), hw: '1'.repeat(16) }, M2 = { fp: 'b'.repeat(32), hw: '2'.repeat(16) };
const INFO = { co: 'SARL Essai', em: 'achats@essai.dz', nif: '000123', ...M1 };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ppi-lic-'));
const mgr = (dir, machine, now) => new LicenceManager({ vault: new Vault(dir, crypto.createHash('sha256').update(machine.fp).digest('hex')).init(), machine, publicKey: PUB, product: { version: '2.0.0' }, now: () => now.d });

test('demande d’activation : aller-retour et altération détectée', () => {
  const code = L.encodeRequest(INFO);
  assert.match(code, /^DEM1\./);
  const r = L.decodeRequest('  ' + code.slice(0, 20) + '\n' + code.slice(20) + '  ');
  assert.equal(r.ok, true);
  assert.equal(r.info.em, INFO.em);
  const [a, b, c] = code.split('.');
  const bad = a + '.' + b.slice(0, -2) + (b.at(-2) === 'A' ? 'B' : 'A') + b.at(-1) + '.' + c;
  assert.equal(L.decodeRequest(bad).ok, false);
  assert.equal(L.decodeRequest('bonjour').ok, false);
});

test('clé : signée, infalsifiable, échéance au 31 décembre', () => {
  const now = new Date(2026, 5, 1);
  const { key, payload } = issue({ info: INFO, id: 'PPI-2026-0001', exp: '2026-12-31', now }, { privateKey: PRIV, dataKeyHex: DATA });
  assert.equal(L.verifyLicence(key, PUB).ok, true);
  assert.equal(payload.po, 1);
  // modification du contenu : la signature ne correspond plus
  const [p, body, sig] = key.split('.');
  const forged = Buffer.from(body, 'base64url').toString().replace('2026-12-31', '2030-12-31');
  assert.equal(L.verifyLicence(`${p}.${Buffer.from(forged).toString('base64url')}.${sig}`, PUB).ok, false);
  // autre clé d'éditeur
  const other = crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' });
  assert.equal(L.verifyLicence(key, other).ok, false);
  assert.throws(() => issue({ info: INFO, id: 'PPI-2026-0002', exp: '2026-06-30', now }, { privateKey: PRIV, dataKeyHex: DATA }), /31 décembre/);
  assert.throws(() => issue({ info: INFO, id: 'PPI-2026-0003', exp: '2025-12-31', now }, { privateKey: PRIV, dataKeyHex: DATA }), /passée/);
});

test('échéance : valable le 31/12 toute la journée, expirée le 1er janvier', () => {
  assert.equal(L.isExpired('2026-12-31', new Date(2026, 11, 31, 23, 59)), false);
  assert.equal(L.daysLeft('2026-12-31', new Date(2026, 11, 31, 10)), 0);
  assert.equal(L.isExpired('2026-12-31', new Date(2027, 0, 1, 0, 1)), true);
  assert.equal(L.defaultExpiry(new Date(2026, 9, 31)), '2026-12-31');
  assert.equal(L.defaultExpiry(new Date(2026, 10, 1)), '2027-12-31');
});

test('numérotation des licences et code du poste', () => {
  assert.equal(nextId([], 2027), 'PPI-2027-0001');
  assert.equal(nextId([{ id: 'PPI-2027-0009' }, { id: 'PPI-2026-0042' }], 2027), 'PPI-2027-0010');
  assert.match(L.posteCode(M1.fp), /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  assert.notEqual(L.posteCode(M1.fp), L.posteCode(M2.fp));
});

test('clé des données : ne s’ouvre que sur le poste prévu', () => {
  const dk = crypto.randomBytes(32), w = L.wrapDataKey(dk, M1.fp, 'PPI-2026-0001');
  assert.deepEqual(L.unwrapDataKey(w, M1.fp, 'PPI-2026-0001'), dk);
  assert.throws(() => L.unwrapDataKey(w, M2.fp, 'PPI-2026-0001'));
  assert.throws(() => L.unwrapDataKey(w, M1.fp, 'PPI-2026-0002'));
});

test('parcours complet du poste : activation, compte, verrou, horloge, échéance, renouvellement', async () => {
  const dir = tmp(), now = { d: new Date(2026, 5, 1, 10) };
  let m = mgr(dir, M1, now);
  assert.equal(m.state(), 'activation');
  const req = m.request({ societe: 'SARL Essai', email: 'Achats@Essai.dz ' });
  const info = L.decodeRequest(req.code).info;
  assert.equal(info.em, 'achats@essai.dz');
  assert.equal(info.fp, M1.fp);
  assert.throws(() => m.request({ societe: '', email: 'x@y.dz' }), /entreprise/);
  assert.throws(() => m.request({ societe: 'X', email: 'pas-un-mail' }), /invalide/);

  // clé faite pour un autre poste : refusée
  const k2 = issue({ info: { ...info, ...M2 }, id: 'PPI-2026-0007', exp: '2026-12-31', now: now.d }, { privateKey: PRIV, dataKeyHex: DATA }).key;
  assert.match(m.activate(k2).error, /autre poste/);
  assert.match(m.activate('PPI1.abc').error, /clé/i);

  const k1 = issue({ info, id: 'PPI-2026-0008', exp: '2026-12-31', now: now.d }, { privateKey: PRIV, dataKeyHex: DATA }).key;
  assert.equal(m.activate(k1).ok, true);
  assert.equal(m.state(), 'motdepasse');
  assert.throws(() => m.setPassword('court1'), /8 caractères/);
  assert.throws(() => m.setPassword('seulementdeslettres'), /chiffres/);
  m.setPassword('Bonjour2026');
  assert.equal(m.state(), 'pret');
  assert.equal(m.dataKey().toString('hex'), DATA);

  // redémarrage : session verrouillée, connexion par e-mail + mot de passe
  m = mgr(dir, M1, now);
  assert.equal(m.state(), 'verrouille');
  assert.equal((await m.login('achats@essai.dz', 'mauvais123')).ok, false);
  assert.equal((await m.login('autre@essai.dz', 'Bonjour2026')).ok, false);
  assert.equal((await m.login(' ACHATS@essai.dz', 'Bonjour2026')).ok, true);
  assert.equal(m.state(), 'pret');
  assert.throws(() => m.changePassword('faux', 'Nouveau2027'), /incorrect/);
  m.changePassword('Bonjour2026', 'Nouveau2027');
  m.logout();
  assert.equal((await m.login('achats@essai.dz', 'Nouveau2027')).ok, true);

  // horloge reculée de plus de 2 jours : bloqué
  now.d = new Date(2026, 4, 1);
  assert.equal(mgr(dir, M1, now).state(), 'horloge');
  now.d = new Date(2026, 5, 2);

  // échéance dépassée
  now.d = new Date(2027, 0, 2);
  m = mgr(dir, M1, now);
  assert.equal(m.state(), 'expiree');
  assert.equal(m.summary().licence.joursRestants < 0, true);
  // renouvellement : même e-mail, nouvelle échéance, le mot de passe est conservé
  const k3 = issue({ info, id: 'PPI-2027-0001', exp: '2027-12-31', now: now.d }, { privateKey: PRIV, dataKeyHex: DATA }).key;
  const r = m.activate(k3);
  assert.equal(r.ok, true);
  assert.equal(r.renouvellement, true);
  assert.equal(m.state(), 'verrouille');
  assert.equal((await m.login('achats@essai.dz', 'Nouveau2027')).ok, true);
  // une licence plus ancienne ne remplace pas la plus récente
  assert.equal(m.activate(k1).ok, false);

  // mot de passe oublié : la clé installée sert de preuve
  assert.throws(() => m.resetPassword(k1, 'Reprise2027'), /clé de licence installée/);
  m.resetPassword(k3, 'Reprise2027');
  m.logout();
  assert.equal((await m.login('achats@essai.dz', 'Reprise2027')).ok, true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('coffre copié sur un autre poste : licence absente, rien n’est effacé', () => {
  const dir = tmp(), now = { d: new Date(2026, 5, 1) };
  const m = mgr(dir, M1, now);
  const info = L.decodeRequest(m.request({ societe: 'SARL Essai', email: 'a@essai.dz' }).code).info;
  m.activate(issue({ info, id: 'PPI-2026-0011', exp: '2026-12-31', now: now.d }, { privateKey: PRIV, dataKeyHex: DATA }).key);
  const copy = mgr(dir, M2, now);
  assert.equal(copy.state(), 'activation');
  assert.ok(copy.vault.moved && fs.existsSync(copy.vault.moved));
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(copy.vault.moved, { recursive: true, force: true });
});

test('demande et clé collées au milieu d’un e-mail', () => {
  const code = L.encodeRequest(INFO);
  assert.equal(L.decodeRequest(`Bonjour,\nvoici mon code : ${code.slice(0, 25)}\n${code.slice(25)}\nCordialement, Karim`).ok, true);
  const { key } = issue({ info: INFO, id: 'PPI-2026-0101', exp: '2026-12-31', now: new Date(2026, 5, 1) }, { privateKey: PRIV, dataKeyHex: DATA });
  const v = L.verifyLicence(`Votre clé :\n${key.slice(0, 60)}\n${key.slice(60)}\nCordialement`, PUB);
  assert.equal(v.ok, true);
  assert.equal(v.key, key);
});

// Coffre chiffré, droits et taxes, lecture et complément du fichier Excel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { ROOT } from '../helpers.mjs';
import { duties, toDZD, cif, otherTaxes, dapsOf, rateLabel } from '../../src/renderer/ppi/duties.js';
import { patchXlsx, colName, colIndex } from '../../src/renderer/ppi/excel-patch.js';
import { readBook, readSheet, guessRoles } from '../../src/renderer/ppi/excel-read.js';

const require = createRequire(import.meta.url);
const { Vault } = require('../../src/main/vault.cjs');
const SAMPLE = path.join(ROOT, 'Test (2).xlsx');

test('coffre : chiffré sur le disque, illisible avec une autre empreinte', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppi-v-'));
  const s1 = crypto.randomBytes(32).toString('hex');
  const v = new Vault(dir, s1).init();
  await v.writeJSON('listes/abc', { nom: 'Programme S1', secret: 'CHARGEUR BATTERIE' });
  assert.deepEqual(await v.readJSON('listes/abc'), { nom: 'Programme S1', secret: 'CHARGEUR BATTERIE' });
  const raw = fs.readFileSync(path.join(dir, 'listes', 'abc.dat'));
  assert.equal(raw.subarray(0, 3).toString(), 'PV1');
  assert.equal(raw.includes(Buffer.from('CHARGEUR')), false);
  assert.deepEqual(await v.list('listes'), ['abc']);
  assert.throws(() => v.file('../evasion'), /refusé/);
  assert.throws(() => v.file('a/../../b'), /refusé/);
  // fichier altéré : refusé (authentification GCM), jamais lu de travers
  raw[raw.length - 1] ^= 1;
  fs.writeFileSync(path.join(dir, 'listes', 'abc.dat'), raw);
  await assert.rejects(v.readJSON('listes/abc'));
  // sauvegarde portable : sans licence ni compte
  v.writeJSONSync('compte', { email: 'x' });
  await v.writeJSON('bibliotheque', { a: 1 });
  const all = await v.exportAll();
  assert.ok(all.bibliotheque);
  assert.equal(all.compte, undefined);
  // autre poste : le coffre est mis de côté
  const v2 = new Vault(dir, crypto.randomBytes(32).toString('hex')).init();
  assert.ok(v2.moved);
  assert.equal(await v2.readJSON('bibliotheque'), null);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(v2.moved, { recursive: true, force: true });
});

test('droits : DD, DAPS et TVA sur la valeur CAF', () => {
  // [code, clé, GU, UQN, désignation, DD, TVA, autres, formalités]
  const r = ['8504.40.29.00', '', '', 'U', 'Chargeurs', '30', '19', 'DAPS (70%)', 'C.C'];
  const d = duties(r, 1000, { fret: 10, assurance: 1 });
  assert.equal(Math.round(d.base), 1110);
  assert.equal(Math.round(d.dd), 333);
  assert.equal(Math.round(d.daps), 777);
  assert.equal(Math.round(d.tva), Math.round((1110 + 333 + 777) * 0.19));
  assert.equal(Math.round(d.total), Math.round(333 + 777 + 421.8));
  assert.equal(dapsOf(r), 70);
  assert.deepEqual(otherTaxes(['', '', '', '', '', '5', '19', 'T.S.V; DAPS (30%)'], { 'T.S.V': 'Taxe' }).map(x => x.k), ['T.S.V', 'DAPS']);
  // exonéré
  const e = duties(['x', '', '', '', '', 'ex', '9', '', ''], 100);
  assert.equal(e.dd, 0);
  assert.equal(Math.round(e.tva), 9);
  assert.equal(rateLabel('ex'), 'Exonéré');
  assert.equal(cif(null), null);
  assert.equal(toDZD(10, 'EUR', { EUR: 150 }), 1500);
  assert.equal(toDZD(10, 'DZD'), 10);
  assert.equal(toDZD(10, 'GBP', { EUR: 150 }), null);
});

test('lecture du fichier client : colonnes reconnues', () => {
  const { wb, sheets } = readBook(fs.readFileSync(SAMPLE), 'Test (2).xlsx');
  const d = readSheet(wb, sheets[0]);
  assert.equal(d.width, 20);
  assert.equal(d.rows.length, 80);
  const m = guessRoles(d.head, d.rows);
  assert.equal(d.head[m.desc].trim(), 'Désignation');
  assert.equal(d.head[m.qte].trim(), 'Qté demandée');
  assert.equal(m.pos, 0);
  assert.equal(m.sous, 1);
  assert.equal(d.head[m.devise].trim(), 'monnai');
});

test('complément du fichier : seules les cellules visées changent', async () => {
  assert.equal(colName(0), 'A');
  assert.equal(colName(27), 'AB');
  assert.equal(colIndex('AB'), 27);
  const bytes = fs.readFileSync(SAMPLE);
  const out = await patchXlsx(bytes, { sheetName: readBook(bytes, 'x').sheets[0], headerRow: 1, cells: [
    { r: 2, c: 0, v: '8538', t: 'auto' }, { r: 2, c: 1, v: '8538909100', t: 'auto' },
    { r: 5, c: 1, v: '0402101000', t: 'auto' },
  ] });
  const ob = out.bytes;
  assert.equal(out.written, 3);
  const a = XLSX.read(bytes), b = XLSX.read(ob, { type: 'array' });
  const sa = a.Sheets[a.SheetNames[0]], sb = b.Sheets[b.SheetNames[0]];
  assert.equal(sb.A2.v, 8538);
  assert.equal(String(sb.B2.v), '8538909100');
  assert.equal(sb.B5.v, '0402101000', 'zéro de tête conservé : texte');
  let diff = 0;
  for (const k of Object.keys(sa)) if (k[0] !== '!' && !['A2', 'B2', 'B5'].includes(k) && JSON.stringify(sa[k].v) !== JSON.stringify(sb[k]?.v)) diff++;
  assert.equal(diff, 0, 'les autres cellules sont identiques');
  // les autres parties du classeur ne bougent pas
  const za = await JSZip.loadAsync(bytes), zb = await JSZip.loadAsync(ob);
  for (const f of Object.keys(za.files)) {
    if (/sheet\d*\.xml$|calcChain/.test(f) || za.files[f].dir) continue;
    const x = await za.file(f).async('string'), y = await zb.file(f)?.async('string');
    if (/sharedStrings/.test(f)) {
      // les nouveaux textes sont ajoutés à la fin ; les chaînes existantes ne bougent pas
      const body = t => t.slice(t.indexOf('<si>'), t.lastIndexOf('</sst>'));
      assert.ok(body(y).startsWith(body(x)), f);
    } else assert.equal(y, x, f);
  }
});

// Justesse du classement hors ligne sur tests/designations.txt (désignation|positions acceptées|groupe).
// Usage : node tests/precision.mjs [--detail]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, lexique, tarif } from './helpers.mjs';
import { createEngine } from '../src/renderer/engine/core.js';
import { ListModel } from '../src/renderer/engine/lines.js';

const L = fs.readFileSync(path.join(ROOT, 'tests/designations.txt'), 'utf8').split('\n').filter(l => l.trim())
  .map(l => { const p = l.split('|'), g = p.pop(), a = p.pop(); return [p.join('|'), a, g]; });
const E = createEngine({ D: tarif().D, ...lexique() });
const lib = { ME: {}, changed() { E.memoryChanged(); } };
E.setMemory(lib.ME);
const m = new ListModel(E, lib, { nom: 'precision', head: ['Désignation'], rows: L.map(x => [x[0]]), map: { desc: 0, ext: [] } });
let juste = 0, faux = 0, vide = 0;
const out = {};
m.idx().forEach(i => {
  const d = m.desc(i), c = m.code(i).replace(/\./g, ''), a = L[i][1];
  out[d] = c;
  const ok = c && a.split(',').some(x => c.startsWith(x.replace(/\./g, '')));
  if (ok) juste++; else if (c) { faux++; if (process.argv.includes('--detail')) console.log('à revoir :', d, '| attendu', a, '| proposé', c); } else vide++;
});
console.log(`${L.length} désignations : ${juste} justes, ${faux} fausses, ${vide} sans code ou à préciser`);
const ref = process.env.PPI_REF && JSON.parse(fs.readFileSync(process.env.PPI_REF, 'utf8'));
if (ref) {
  const diff = Object.keys(ref).filter(d => (ref[d] || '') !== (out[d] || ''));
  console.log('écarts avec la version 1 :', diff.length);
  diff.slice(0, 20).forEach(d => console.log('  ', d, '| v1', ref[d], '| v2', out[d]));
}
if (juste < 300) process.exit(1);

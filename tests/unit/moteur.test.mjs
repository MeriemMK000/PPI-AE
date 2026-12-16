// Moteur de classement : recherche, questions, apprentissage, mise à jour des lignes identiques, contrôles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lexique, tarif } from '../helpers.mjs';
import { createEngine } from '../../src/renderer/engine/core.js';
import { ListModel, currency, toNum } from '../../src/renderer/engine/lines.js';
import { synthese, controles, droitsListe } from '../../src/renderer/ppi/analyse.js';

const E = createEngine({ D: tarif().D, ...lexique() });
const fresh = () => { const lib = { ME: {}, changed() { E.memoryChanged(); } }; E.setMemory(lib.ME); return lib; };
const list = (lib, rows, map = {}) => new ListModel(E, lib, { nom: 'essai', head: [], rows, map: { desc: 0, ext: [], qte: 1, unite: 2, valeur: 3, devise: 4, ...map } });

test('tarif chargé : 17 322 sous-positions, recherche par code et par mot', () => {
  assert.equal(E.D.r.length, 17322);
  assert.ok(E.find('8504.40').l.every(r => r[0].startsWith('8504.40')));
  assert.ok(E.find('frigo').l.slice(0, 5).some(r => r[0].startsWith('8418')));
  assert.ok(E.find('groupe electrogene').l.slice(0, 3).every(r => r[0].startsWith('8502')));
});

test('nombres et devises lus comme dans un fichier client', () => {
  assert.equal(toNum('1 234,50'), 1234.5);
  assert.equal(toNum('1.234,50'), 1234.5);
  assert.equal(toNum('1,234.50'), 1234.5);
  assert.equal(currency('euro'), 'EUR');
  assert.equal(currency('€'), 'EUR');
  assert.equal(currency('Livre turque'), 'TRY');
  assert.equal(currency('£'), 'GBP');
  assert.equal(currency('0'), '');
  assert.equal(currency(''), '');
});

test('classement : puissance lue dans la désignation, question sinon', () => {
  const m = list(fresh(), [['Groupe électrogène diesel 250 kVA', 1, 'U'], ['Groupe électrogène diesel', 1, 'U'], ['Moteur 130 KVA', 1, 'U'], ['Génératrice 400 KVA', 1, 'U']]);
  assert.ok(m.code(0).startsWith('8502.12'), m.code(0));
  assert.equal(m.status(1), 'P');
  assert.match(E.ask(m.sol(1).q).t, /puissance/);
  // réponse chiffrée : le bon code est retenu
  m.answerValue(1, '500');
  assert.ok(m.code(1).startsWith('8502.13'), m.code(1));
  // moteur chiffré en kVA : moteur diesel de groupe, 130 kVA ≈ 104 à 117 kW
  assert.equal(m.code(2), '8408.90.99.50');
  // génératrice vendue seule : alternateur
  assert.ok(m.code(3).startsWith('8501.63'), m.code(3));
});

test('pièces de remorque reconnues', () => {
  const m = list(fresh(), [['Pied béquille 3,5 tonnes'], ['roue jockey'], ['Essieux a frein 10 tonnes'], ["Anneau d'attelage 70/140"], ['Solénoïde']]);
  assert.equal(m.code(0), '8716.90.90.00');
  assert.equal(m.code(1), '8716.90.40.00');
  assert.equal(m.code(2), '8716.90.30.00');
  assert.equal(m.code(3), '8716.90.60.00');
  assert.equal(m.code(4), '8505.90.10.00');
});

test('apprentissage : validation reprise dans la liste suivante, même sans colonnes complémentaires', () => {
  const lib = fresh();
  const a = list(lib, [['CHARG BATT 24V/10A', 3, 'U', 120, 'EUR', 'chargeur de batterie'], ['CHARG BATT 24V/10A', 2, 'U', 80, 'EUR', 'chargeur de batterie'], ['Filtre', 1, 'U', 5, 'EUR', 'air']], { ext: [5] });
  assert.equal(a.idx().length, 3);
  // lignes identiques : une seule validation suffit
  a.validateKeys(new Set([a.key(0)]), '8504.40.29.00');
  assert.equal(a.status(0), 'V');
  assert.equal(a.status(1), 'V');
  a.validateKeys(new Set([a.key(2)]), '8421.31.00.00');
  const b = list(lib, [['CHARG BATT 24V/10A'], ['charg batt 24v-10a'], ['Filtre']], { qte: -1, unite: -1, valeur: -1, devise: -1 });
  assert.equal(b.code(0), '8504.40.29.00');
  assert.equal(b.sol(0).g.by, 'appris');
  assert.equal(b.status(0), 'C');
  assert.equal(b.code(1), '8504.40.29.00', 'même désignation, ponctuation différente');
  // désignation trop vague : proposée mais à confirmer
  assert.equal(b.code(2), '8421.31.00.00');
  assert.equal(b.status(2), 'K');
});

test('annulation et oubli', () => {
  const lib = fresh();
  const m = list(lib, [['Climatiseur split 12000 BTU', 20, 'U']]);
  const s = m.snapshot();
  m.validateKeys(new Set([m.key(0)]), '8415.10.91.10');
  assert.equal(m.status(0), 'V');
  assert.ok(lib.ME[m.key(0)]);
  m.restore(s);
  assert.notEqual(m.status(0), 'V');
  assert.equal(lib.ME[m.key(0)]?.c || '', '', 'la bibliothèque n’en garde rien');
  // nouvelle liste : la désignation n’est plus reprise
  const n = list(lib, [['Climatiseur split 12000 BTU', 1, 'U']]);
  assert.notEqual(n.sol(0).g.by, 'vous');
});

test('synthèse, droits et contrôles d’une liste', () => {
  const m = list(fresh(), [
    ['Chargeur de batterie 24V 10A', 10, 'U', 1000, 'EUR'], ['Chargeur de batterie 24V 10A', 5, 'U', 500, 'EUR'],
    ['Climatiseur split 12000 BTU', 2, 'U', 800, 'USD'], ['Groupe électrogène diesel', 1, 'U', '', ''],
  ]);
  const C0 = controles(m);
  assert.ok(C0.issues.some(x => /à préciser/.test(x.titre)), 'la puissance du groupe manque');
  assert.ok(C0.score < 100);
  for (const i of m.idx()) if (m.code(i)) m.validateKeys(new Set([m.key(i)]));
  const S = synthese(m, {});
  const ch = S.find(g => g.code.startsWith('8504.40'));
  assert.equal(ch.n, 2);
  assert.equal(ch.qty, 15);
  assert.equal(ch.val.EUR, 1500);
  const D = droitsListe(m, { fret: 0, assurance: 0, taux: { EUR: 150 } });
  assert.ok(D.sansTaux.has('USD'));
  assert.ok(D.total > 0);
  const C = controles(m);
  assert.ok(C.issues.some(x => /sans valeur/.test(x.titre)));
  assert.ok(C.issues.some(x => /DAPS/.test(x.titre)));
});

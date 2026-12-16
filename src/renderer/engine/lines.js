// Classement des lignes d'une liste PPI.
// Les lignes de même désignation (et mêmes précisions) partagent une seule décision : res[clé].
// La bibliothèque (lib.ME) retient les codes validés ; ils sont repris dans toutes les listes suivantes.
// Logique reprise de la version 1, éprouvée : get/sol/stt/spread/relearn.

const N0G = () => ({ ans: {}, v: {}, note: '', cf: '', hyp: '', qx: '', alt: [] });
const TT = /^(sous[ -]?)?totau?x?\b|^montant|^net a payer|^(lot|chapitre|section|poste|titre)\s*(n|no)?\s*[\divx]+\b/;
const nf = r => r.filter(c => String(c ?? '').trim()).length;
export const keepRes = g => g.by === 'vous' || g.by === 'analyse' || g.by === 'fichier' || g.note
  || Object.keys(g.ans || {}).length || Object.keys(g.v || {}).length;
const digits = v => String(v ?? '').replace(/\D/g, '');

// nombre écrit à la française ou à l'anglaise : « 1 234,50 », « 1,234.50 », « 12 pcs »
export function toNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v ?? '').trim();
  if (!s) return null;
  s = s.replace(/[\s  ']/g, '').replace(/[^\d,.-]/g, '');
  if (!/\d/.test(s)) return null;
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc > -1 && ld > -1) s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (lc > -1) s = (s.match(/,/g).length > 1) ? s.replace(/,/g, '') : s.replace(',', '.');
  else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}
const CUR = [[/€|\beur/i, 'EUR'], [/\$|usd|dollar/i, 'USD'], [/cny|rmb|yuan/i, 'CNY'], [/\btry\b|livre turque|turc/i, 'TRY'], [/gbp|£|livre|sterling/i, 'GBP'], [/chf|franc suisse/i, 'CHF'],
  [/aed|dirham/i, 'AED'], [/jpy|yen/i, 'JPY'], [/dzd|\bda\b|dinar/i, 'DZD']];
// devise lisible : « euro », « € », « USD »… ; une cellule sans lettre (0, vide, formule à zéro) n’est pas une devise
export const currency = v => { const s = String(v ?? '').trim(); if (!s || !/[a-z€$£¥]/i.test(s)) return ''; for (const [re, c] of CUR) if (re.test(s)) return c; return /^[a-z]{3}$/i.test(s) ? s.toUpperCase() : ''; };

export class ListModel {
  constructor(E, lib, doc) {
    this.E = E; this.lib = lib; this.doc = doc;
    doc.res ??= {};
    doc.map ??= {};
    doc.map.ext ??= [];
    this.reset();
  }
  get rows() { return this.doc.rows; }
  reset() { this.c = { d: [], x: [], k: [], nd: [], tk: [], i: null, tw: null, wf: null }; this.RC = new WeakMap(); this.version = (this.version || 0) + 1; }
  touch() { this.version++; this.dirty = true; }

  desc(i) { return this.c.d[i] ??= String(this.rows[i][this.doc.map.desc] ?? '').trim(); }
  // colonnes complémentaires (type, puissance…) ; une copie de la désignation n’ajoute rien
  ex2(i) {
    if (this.c.x[i] != null) return this.c.x[i];
    const nd = this.nd(i), seen = new Set([nd]);
    return this.c.x[i] = this.doc.map.ext.map(j => String(this.rows[i][j] ?? '').trim()).filter(v => { const z = this.E.nz(v); if (!v || seen.has(z)) return false; seen.add(z); return true; }).join(' · ');
  }
  nd(i) { return this.c.nd[i] ??= this.E.nz(this.desc(i)); }
  key(i) { return this.c.k[i] ??= this.E.nz(this.desc(i) + ' ' + this.ex2(i)); }
  tkk(i) { return this.c.tk[i] ??= this.E.toks(this.desc(i) + ' ' + this.ex2(i)); }
  // lignes de total ou de titre : pas des marchandises
  isT(i) {
    if (TT.test(this.nd(i))) return true;
    if ((this.doc.head || []).length < 3) return false;
    if (!this.c.wf) { const a = this.rows.map(nf).sort((a, b) => a - b); this.c.wf = a[a.length >> 1] || 0; }
    return this.c.wf >= 3 && nf(this.rows[i]) === 1;
  }
  ide(i) { const d = this.desc(i); return !!d && /\p{L}{2}/u.test(d) && !this.isT(i); }
  idx() { return this.c.i ??= this.rows.map((_, i) => i).filter(i => this.ide(i)); }
  txt(i, g) { return this.desc(i) + ' ' + this.ex2(i) + ' ' + (g.note || ''); }

  fresh(i) { const t = this.desc(i) + ' ' + this.ex2(i); return { ...N0G(), ...(this.E.taught(t, this.desc(i)) || this.E.start(t)) }; }
  // entrée de bibliothèque : texte complet + désignation seule quand des colonnes complémentaires s’y ajoutent
  ent(i, c, extra) { const x = this.ex2(i); return { d: (this.desc(i) + ' ' + x).trim().slice(0, 400), ...(x ? { dd: this.desc(i).slice(0, 400) } : {}), c, ...extra }; }
  get(i) {
    const k = this.key(i), e = this.lib.ME[k];
    return this.doc.res[k] ??= e?.c && this.E.BY.has(e.c)
      ? { ...N0G(), base: [e.c], pref: [], by: 'vous', src: 'bib', why: 'Code déjà validé pour cette désignation : repris de votre bibliothèque.' }
      : this.fresh(i);
  }
  sol(i) {
    const g = this.get(i), q = [g.by, g.base.length, g.base[0], g.note, JSON.stringify(g.ans), JSON.stringify(g.v || 0), g.pref?.join(), g.lc].join('|');
    const z = this.RC.get(g);
    if (z && z.q === q) return z.o;
    const o = { g, ...this.E.resolve(g.base, this.txt(i, g), g.ans, g.v, g.pref, g.by === 'appris' ? g.lc : 0, g.lq) };
    this.RC.set(g, { q, o });
    return o;
  }
  // V validée, C classée sûre, K à confirmer, P à préciser, N sans code
  stt(o) {
    if (!o.c) return o.q ? 'P' : 'N';
    const b = o.g.by;
    if (b === 'vous' || b === 'fichier') return 'V';
    if (b === 'appris') return o.g.fort && (!o.q || o.sur) ? 'C' : 'K';
    if (b === 'analyse') return o.g.cf === 'élevée' && !o.g.qx ? 'C' : 'K';
    return o.g.lo || (o.q && !o.sur) || b === 'proche' ? 'K' : 'C';
  }
  status(i) { return this.stt(this.sol(i)); }
  code(i) { return this.sol(i).c || ''; }

  memo(i, c, by = 'vous') {
    const k = this.key(i), ME = this.lib.ME;
    if (!c && !ME[k]) return;
    ME[k] = this.ent(i, c || '', { t: Date.now(), n: c && ME[k]?.c === c ? (ME[k].n || 1) + 1 : 1, s: this.doc.nom || '', by });
    this.lib.changed([k]);
  }
  twins(i) {
    if (!this.c.tw) {
      this.c.tw = new Map();
      for (const j of this.idx()) { const d = this.nd(j); this.c.tw.has(d) ? this.c.tw.get(d).push(j) : this.c.tw.set(d, [j]); }
    }
    return (this.c.tw.get(this.nd(i)) || []).filter(j => j !== i);
  }
  // même désignation, même code : appliqué aussitôt à toutes les lignes, sauf si un chiffre (puissance, tension…) désigne un autre seuil
  spread(i, c, all) {
    const E = this.E, k0 = this.key(i), ks = new Set();
    let n = 0, d = 0;
    for (const j of this.twins(i)) {
      const k = this.key(j);
      if (k === k0 || ks.has(k)) { n++; continue; }
      const g = this.get(j);
      if (!all) {
        if ((g.by === 'vous' || g.by === 'fichier') && g.base[0] !== c) { d++; continue; }
        const h = E.dg(c), b = E.under([h.slice(0, 4)], this.txt(j, g));
        if (E.resolve(b.includes(c) ? b : [c, ...b], this.txt(j, g), {}, {}, [h], c).c !== c) { d++; continue; }
      }
      this.doc.res[k] = { ...N0G(), base: [c], pref: [], by: 'vous', why: 'Même désignation qu’une ligne que vous avez validée.' };
      this.lib.ME[k] = this.ent(j, c, { t: Date.now(), n: 1, s: this.doc.nom || '', by: 'vous' });
      ks.add(k); n++;
    }
    if (ks.size) this.lib.changed([...ks]);
    return { n, d };
  }
  // réapplique la bibliothèque aux lignes que l'utilisateur n'a pas traitées lui-même
  relearn(ks) {
    const E = this.E, ME = this.lib.ME;
    let n = 0;
    if (!this.rows.length) return 0;
    const W = ks && new Set(ks.flatMap(k => E.toks(ME[k]?.d || k)).filter(w => E.wt(w) >= 1)), seen = new Set();
    const DD = ks && new Set(ks.map(k => ME[k] && E.nz(ME[k].dd || ME[k].d)).filter(Boolean));
    for (const i of this.idx()) {
      const k = this.key(i), g = this.doc.res[k];
      if (!g || seen.has(k)) continue;
      seen.add(k);
      if (W && !this.tkk(i).some(w => W.has(w)) && !DD.has(this.nd(i))) continue;
      if (g.by === 'fichier' || (g.by === 'vous' && ME[k]?.c === g.base[0]) || Object.keys(g.ans).length || g.note) continue;
      const e = ME[k]?.c, z = !e && E.learn(this.desc(i) + ' ' + this.ex2(i), this.desc(i));
      if (!e && !z && g.by !== 'appris') continue;
      if (g.by === 'vous' && !e) continue;
      if (z && g.by === 'analyse' && !z.ref && z.sm < 0.8 && this.status(i) === 'C') continue;
      const a = this.sol(i), s0 = this.stt(a);
      delete this.doc.res[k];
      const b = this.sol(i);
      if (a.c !== b.c || s0 !== this.stt(b)) n++;
    }
    if (n) this.touch();
    return n;
  }

  // ---- actions de l'utilisateur
  setCode(i, c, all) {
    Object.assign(this.get(i), { ...N0G(), base: [c], pref: [], by: 'vous', src: '', why: 'Code validé par vous et retenu pour vos prochains classements.' });
    this.memo(i, c);
    const w = this.spread(i, c, all), n = this.relearn([this.key(i)]);
    this.touch();
    return { w, n };
  }
  afterAnswer(i) {
    const o = this.sol(i);
    let n = 0, w = { n: 0, d: 0 };
    if (this.stt(o) === 'C') { this.memo(i, o.c, 'reponse'); w = this.spread(i, o.c); n = this.relearn([this.key(i)]); }
    this.touch();
    return { w, n };
  }
  answer(i, j) { const o = this.sol(i); if (!o.q) return null; o.g.ans[o.q.id] = o.q.op[j].k; return this.afterAnswer(i); }
  answerValue(i, t) {
    const E = this.E, o = this.sol(i), g = o.g, a = E.ask(o.q);
    if (!a.u) return null;
    const v = E.nb(String(t).trim().replace(/\.(?=\d{1,2}$)/, ','));
    const y = !t || Number.isNaN(v) ? [] : o.q.op.filter(p => p.r?.[a.u] && E.inr(p.r[a.u], v * E.UN[a.un][1]));
    const z = o.q.op.filter(p => !p.r);
    const p = y.length === 1 ? y[0] : !y.length && t && v >= 0 && z.length === 1 ? z[0] : null;
    if (!p) return null;
    g.ans[o.q.id] = p.k;
    (g.v ??= {})[a.u] = [v * E.UN[a.un][1], String(t).trim() + ' ' + E.un(a.un)];
    return this.afterAnswer(i);
  }
  reopen(i, id) {
    const g = this.get(i);
    for (const k in g.ans) if (k.startsWith(id)) delete g.ans[k];
    g.ans[id] = '?'; g.v = {};
    this.touch();
  }
  describe(i, note) {
    const E = this.E, g = this.get(i);
    if (g.by === 'vous') this.memo(i);
    const q = E.match(note)[0], z = E.start((q && q.sc > 0 ? note + ' ' : '') + this.desc(i) + ' ' + this.ex2(i) + ' ' + note);
    for (const k of Object.keys(g)) delete g[k];
    Object.assign(g, { ...N0G(), note, ...z });
    this.touch();
  }
  chooseFamily(i, P, label) {
    const g = this.get(i), note = g.note;
    for (const k of Object.keys(g)) delete g[k];
    Object.assign(g, { ...N0G(), note, base: this.E.under(P, this.desc(i)), pref: P, by: 'dico', why: `Famille choisie par vous : ${label}` });
    this.touch();
  }
  forget(i) {
    const c = this.sol(i).c;
    for (const j of [i, ...this.twins(i)]) if (this.lib.ME[this.key(j)]?.c === c) { this.memo(j); delete this.doc.res[this.key(j)]; }
    delete this.doc.res[this.key(i)];
    this.relearn();
    this.touch();
  }
  // validation en bloc : code proposé de chaque ligne, ou un même code imposé
  validateKeys(keys, c0) {
    const ks = [], seen = new Set(), t = Date.now();
    let no = 0;
    for (const i of this.idx()) {
      const k = this.key(i);
      if (!keys.has(k) || seen.has(k)) continue;
      seen.add(k);
      const c = c0 || this.sol(i).c;
      if (!c) { no++; continue; }
      this.doc.res[k] = { ...N0G(), base: [c], pref: [], by: 'vous', why: 'Code validé par vous et retenu pour vos prochains classements.' };
      this.lib.ME[k] = this.ent(i, c, { t, n: 1, s: this.doc.nom || '', by: 'vous' });
      ks.push(k);
    }
    this.lib.changed(ks);
    const done = new Set(ks);
    const u = this.relearn(ks);
    this.touch();
    return { n: this.idx().filter(i => done.has(this.key(i))).length, no, u };
  }
  // résultat de l'analyse IA pour une désignation
  applyAnalysis(i, z) {
    const E = this.E, g = this.get(i), c = String(z?.code || '');
    if (g.by === 'vous' || g.by === 'fichier' || !E.BY.has(c)) return false;
    const al = (Array.isArray(z.autres) ? z.autres : []).map(String).filter(x => E.BY.has(x) && x !== c);
    let cf = /lev/.test(z.fiabilite) ? 'élevée' : /moy/.test(z.fiabilite) ? 'moyenne' : 'faible';
    const L = this.sol(i);
    if (g.by === 'dico' && this.stt(L) === 'C' && L.c.slice(0, 4) !== c.slice(0, 4)) { if (cf === 'élevée') cf = 'moyenne'; if (!al.includes(L.c)) al.unshift(L.c); }
    const note = g.note;
    for (const k of Object.keys(g)) delete g[k];
    Object.assign(g, { ...N0G(), note, base: [c], pref: [], alt: al.slice(0, 5), by: 'analyse', cf, why: String(z.raison || ''), hyp: String(z.hypothese || ''), qx: String(z.question || '') });
    this.touch();
    return true;
  }

  // codes déjà présents dans le fichier importé : repris tels quels et appris
  applyFileCodes() {
    const E = this.E, m = this.doc.map, out = { sous: 0, pos: 0, inconnus: [] };
    if (!(m.sous >= 0) && !(m.pos >= 0)) return out;
    const seen = new Set();
    for (const i of this.idx()) {
      const k = this.key(i);
      if (seen.has(k)) continue;
      seen.add(k);
      let s = m.sous >= 0 ? digits(this.rows[i][m.sous]) : '';
      if (s.length === 9) s = '0' + s;
      if (s.length === 8 || s.length === 6) s = s.padEnd(10, '0');
      const c = s.length === 10 ? `${s.slice(0, 4)}.${s.slice(4, 6)}.${s.slice(6, 8)}.${s.slice(8)}` : '';
      if (c && E.BY.has(c)) {
        this.doc.res[k] = { ...N0G(), base: [c], pref: [], by: 'fichier', why: 'Sous-position déjà indiquée dans votre fichier.' };
        this.memo(i, c, 'fichier');
        out.sous++;
        continue;
      }
      if (s) out.inconnus.push(i);
      let h = m.pos >= 0 ? digits(this.rows[i][m.pos]) : '';
      if (h.length === 3) h = '0' + h;
      if (h.length >= 4) h = h.slice(0, 4);
      if (h.length === 4 && E.HI.has(h)) {
        this.doc.res[k] = { ...N0G(), base: E.under([h], this.desc(i) + ' ' + this.ex2(i)), pref: [h], by: 'dico', why: `Position ${h} indiquée dans votre fichier.` };
        out.pos++;
      }
    }
    this.touch();
    return out;
  }

  // ---- lecture
  counts() {
    const C = { V: 0, C: 0, K: 0, P: 0, N: 0 };
    for (const i of this.idx()) C[this.status(i)]++;
    return C;
  }
  // une entrée par désignation distincte (ou par ligne), avec le nombre de lignes identiques
  entries(group = true) {
    const M = new Map(), A = [];
    for (const i of this.idx()) {
      const k = this.key(i);
      let e = M.get(k);
      if (!e) { const o = this.sol(i); e = { i, k, o, s: this.stt(o), n: 0, lines: [] }; M.set(k, e); if (group) A.push(e); }
      e.n++; e.lines.push(i);
      if (!group) A.push({ ...e, i, n: 1, lines: [i] });
    }
    return A;
  }
  qty(i) { const m = this.doc.map; return m.qte >= 0 ? toNum(this.rows[i][m.qte]) : null; }
  unit(i) { const m = this.doc.map; return m.unite >= 0 ? String(this.rows[i][m.unite] ?? '').trim() : ''; }
  origin(i) { const m = this.doc.map; return m.origine >= 0 ? String(this.rows[i][m.origine] ?? '').trim() : ''; }
  supplier(i) { const m = this.doc.map; return m.fournisseur >= 0 ? String(this.rows[i][m.fournisseur] ?? '').trim() : ''; }
  cur(i) { const m = this.doc.map; return (m.devise >= 0 && currency(this.rows[i][m.devise])) || this.doc.devise || 'EUR'; }
  value(i) {
    const m = this.doc.map;
    if (m.valeur >= 0) { const v = toNum(this.rows[i][m.valeur]); if (v != null) return v; }
    if (m.pu >= 0) { const p = toNum(this.rows[i][m.pu]), q = this.qty(i); if (p != null) return q != null ? p * q : p; }
    return null;
  }
  slimRes() { return Object.fromEntries(Object.entries(this.doc.res).filter(([, g]) => keepRes(g))); }
  snapshot() { return { res: JSON.stringify(this.slimRes()), me: { ...this.lib.ME } }; }
  restore(s) {
    this.doc.res = JSON.parse(s.res);
    const ME = this.lib.ME, t = Date.now(), ks = [];
    for (const k of new Set([...Object.keys(ME), ...Object.keys(s.me)])) {
      if (ME[k] !== s.me[k]) { ME[k] = s.me[k] ? { ...s.me[k], t } : { ...ME[k], c: '', t }; ks.push(k); }
    }
    this.lib.changed(ks);
    this.RC = new WeakMap();
    this.touch();
  }
}

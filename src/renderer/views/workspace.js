// Espace de travail d'une liste : classement ligne par ligne, contrôles, synthèse PPI, droits estimés, exports.
import { html, nothing, repeat } from '../ui/lit.js';
import { icon, stPill, STATUTS } from '../ui/icons.js';
import { call } from '../api.js';
import { S, update, go, R, journal, saveDoc } from '../state.js';
import { n0, n2, pl, code, cut, money, compact, ago, digits, date, cl } from '../ui/format.js';
import { toDZD } from '../ppi/duties.js';
import { menu, ok, fail, warn, toast, modal, confirmBox, promptBox, busy, tipAt, tipOff } from '../ui/overlay.js';
import { nom, fiche, rate, tva, codeFinder, copyCode, pathLine, heading } from '../ui/tarif.js';
import { openList, saveList, act, undo, deleteList, duplicateList, entry } from '../ppi/listes.js';
import { controles, synthese, droitsListe, lineData, statsListe } from '../ppi/analyse.js';
import { exportOriginal, exportEnriched, exportSynthese, exportDroits, reportHTML, fileBase } from '../ppi/exports.js';
import { estimationDoc, statsDoc, fullHTML } from '../ppi/documents.js';
import { printDoc } from '../ui/print.js';
import { analyse, aiReady } from '../ppi/ai.js';
import { ROLES } from '../ppi/excel-read.js';
import { statusBar, readyPct } from './lists.js';

const H = 56, ST = ['V', 'C', 'K', 'P', 'N'];
const BYL = { vous: 'Validé par vous', fichier: 'Repris de votre fichier', appris: 'Appris de vos choix', dico: 'Proposé par le moteur', proche: 'Famille la plus proche', analyse: 'Proposé par l’assistant IA', reponse: 'Déduit de vos réponses' };
const loading = new Set();

// ---- chargement
function current() {
  const id = S.route.id, o = S.open[id];
  if (!o && !loading.has(id)) {
    loading.add(id);
    openList(id).then(() => update()).catch(e => { fail(e); go('listes'); }).finally(() => loading.delete(id));
  }
  return o;
}

// ---- entrées affichées (mises en cache par version du modèle)
function view(o) {
  const M = o.M, u = o.ui, key = [M.version, u.groupe, u.filtre, u.q, u.sort, u.only?.label].join('|');
  if (o.vc?.key === key) return o.vc;
  const all = M.entries(u.groupe), C = { V: 0, C: 0, K: 0, P: 0, N: 0 }, L = { V: 0, C: 0, K: 0, P: 0, N: 0 };
  for (const e of all) { C[e.s] += e.n; L[e.s]++; }
  const q = M.E.nz(u.q || ''), only = u.only?.set;
  let rows = all.filter(e => (u.filtre === 'tout' || (u.filtre === 'verifier' ? 'KPN'.includes(e.s) : e.s === u.filtre))
    && (!q || M.key(e.i).includes(q) || (e.o.c || '').replace(/\./g, '').startsWith(q.replace(/\s/g, '')))
    && (!only || e.lines.some(i => only.has(i))));
  if (u.sort === 'statut') { const w = { P: 0, N: 1, K: 2, C: 3, V: 4 }; rows = [...rows].sort((a, b) => w[a.s] - w[b.s] || a.i - b.i); }
  else if (u.sort === 'code') rows = [...rows].sort((a, b) => (a.o.c || 'z').localeCompare(b.o.c || 'z') || a.i - b.i);
  return o.vc = { key, rows, C, L, total: Object.values(C).reduce((a, b) => a + b, 0) };
}

// ---- actions
function told(r) {
  if (!r) return;
  const t = [];
  if (r.w?.n) t.push(`Appliqué aussi à ${pl(r.w.n, 'autre ligne', 'autres lignes')} de même désignation.`);
  if (r.w?.d) t.push(`${pl(r.w.d, 'ligne garde', 'lignes gardent')} un autre code (caractéristiques différentes ou choix antérieur).`);
  if (r.n) t.push(`${pl(r.n, 'ligne semblable mise', 'lignes semblables mises')} à jour grâce à votre choix.`);
  if (t.length) toast(t.join(' '), { kind: 'ok', action: { label: 'Annuler', run: () => doUndo(S.open[S.route.id]) } });
}
function doUndo(o) { if (!o) return; const l = undo(o); if (l) ok(`Annulé : ${l}.`, { ms: 2500 }); else warn('Rien à annuler.'); }
const sel = o => o.ui.sel;
function select(o, i, scroll = true) {
  o.ui.sel = i; o.ui.cf = { q: '' }; o.ui.note = null; o.ui.val = '';
  update();
  if (scroll) requestAnimationFrame(() => {
    const V = view(o), p = V.rows.findIndex(e => e.lines.includes(i)), b = document.querySelector('.vt');
    if (p < 0 || !b) return;
    const top = p * H, hh = 38;
    if (top < b.scrollTop) b.scrollTop = top;
    else if (top + H + hh > b.scrollTop + b.clientHeight) b.scrollTop = top + H + hh - b.clientHeight;
  });
}
function move(o, d) {
  const R0 = view(o).rows;
  if (!R0.length) return;
  const p = R0.findIndex(e => e.lines.includes(sel(o)));
  select(o, R0[p < 0 ? 0 : Math.max(0, Math.min(R0.length - 1, p + d))].i);
}
function nextToCheck(o, from = sel(o)) {
  const R0 = view(o).rows, n = R0.length, k0 = from >= 0 ? o.M.key(from) : '';
  const p = R0.findIndex(e => e.k === k0);
  for (let k = 1; k <= n; k++) {
    const e = R0[((p < 0 ? -1 : p) + k + n) % n];
    if (e && e.k !== k0 && 'KPN'.includes(e.s)) return select(o, e.i);
  }
  if (o.ui.filtre !== 'tout' || o.ui.q || o.ui.only) { o.ui.filtre = 'tout'; o.ui.q = ''; o.ui.only = null; o.vc = null; return nextToCheck(o, from); }
  o.ui.sel = -1;
  ok('Toutes les lignes sont classées. Vous pouvez exporter votre fichier.', { title: 'Liste terminée' });
  update();
}
const validate = (o, i, c, all) => told(act(o, 'validation du code', () => o.M.setCode(i, c, all)));
function answer(o, i, j) { const r = act(o, 'réponse', () => o.M.answer(i, j)); told(r); if (r && 'VC'.includes(o.M.status(i))) setTimeout(() => nextToCheck(o, i), 250); }
function answerValue(o, i) {
  const r = act(o, 'réponse', () => o.M.answerValue(i, o.ui.val));
  if (!r) { warn('Valeur non reconnue : choisissez dans la liste.'); return; }
  o.ui.val = ''; told(r);
}
async function runAI(o, i, extra = '') {
  o.ui.ai = i; update();
  try {
    const z = await analyse(o.M, i, extra);
    act(o, 'analyse IA', () => o.M.applyAnalysis(i, z));
    ok('Proposition de l’assistant IA appliquée.', { ms: 2500 });
  } catch (e) { fail(e); } finally { o.ui.ai = -1; update(); }
}
async function aiBatch(o) {
  const ents = view(o).rows.filter(e => 'KPN'.includes(e.s));
  if (!ents.length) return ok('Aucune ligne à vérifier.');
  if (!await confirmBox({ title: 'Analyser avec l’assistant IA', text: `${pl(ents.length, 'désignation sera envoyée', 'désignations seront envoyées')} à l’API Anthropic avec votre clé, pour proposer une sous-position. Les résultats restent à confirmer.`, ok: 'Lancer l’analyse', ic: 'sparkles' })) return;
  let done = 0, bad = 0;
  const id = toast(`Analyse IA : 0 / ${ents.length}`, { ms: 0 });
  const snap = o.M.snapshot();
  const queue = [...ents];
  const worker = async () => {
    while (queue.length) {
      const e = queue.shift();
      try { const z = await analyse(o.M, e.i); o.M.applyAnalysis(e.i, z); } catch { bad++; }
      done++;
      const t = S.ui.toasts.find(x => x.id === id); if (t) t.text = `Analyse IA : ${done} / ${ents.length}`;
      update();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  o.undo.push({ snap, label: 'analyse IA' });
  S.ui.toasts = S.ui.toasts.filter(x => x.id !== id);
  o.later();
  ok(`${pl(done - bad, 'désignation analysée', 'désignations analysées')}${bad ? `, ${bad} sans résultat` : ''}. Vérifiez les propositions avant de valider.`);
}

// ---- exports
async function doExport(o, kind) {
  const reg = R(), doc = o.doc, M = o.M;
  try {
    await saveList(o);
    let res;
    if (kind === 'original') {
      const C = M.counts(), reste = C.K + C.P + C.N;
      const s = await modal({
        title: 'Exporter le fichier d’origine complété', ic: 'filecheck', s: { k: reg.export.inclureK },
        body: m => html`<p class="muted">Seules les colonnes <b>Position</b> et <b>Sous-position</b> sont renseignées ; toutes les autres cellules, formules et mises en forme restent identiques.</p>
          <div class="kpis mt16" style="grid-template-columns:repeat(3,1fr)">
            <div class="card kpi"><div class="lbl">Prêtes</div><div class="val">${n0(C.V + C.C)}</div></div>
            <div class="card kpi"><div class="lbl">À confirmer</div><div class="val">${n0(C.K)}</div></div>
            <div class="card kpi"><div class="lbl">Laissées vides</div><div class="val">${n0(C.P + C.N + (m.s.k ? 0 : C.K))}</div></div></div>
          <label class="check mt16"><input type="checkbox" .checked=${m.s.k} @change=${e => { m.s.k = e.target.checked; update(); }}>Inclure aussi les ${n0(C.K)} lignes à confirmer</label>
          ${reste ? html`<div class="banner mt16">${icon('alert')}<span>${pl(reste, 'ligne reste', 'lignes restent')} à vérifier. Vous pourrez exporter à nouveau plus tard.</span></div>` : nothing}`,
        foot: m => html`<button class="btn" @click=${() => m.close(null)}>Annuler</button><button class="btn primary" @click=${() => m.close(m.s)} data-test="export-go">${icon('download', 's16')}Exporter</button>`,
      });
      if (!s) return;
      const bytes = await call('fichier:get', { id: o.id });
      if (!bytes) throw new Error('Le fichier d’origine n’est plus disponible.');
      const out = await busy('Préparation du fichier…', () => exportOriginal(M, bytes, reg, { inclureK: s.k }));
      const ext = doc.ext === 'xlsm' ? 'xlsm' : 'xlsx';
      res = await call('fs:save', { name: `${fileBase(doc)} - classé.${ext}`, bytes: out.bytes, kind: ext });
      if (res) journal('export', `Fichier d’origine complété : ${out.lignes} lignes (« ${doc.nom} »)`, { id: o.id });
    } else if (kind === 'enrichi') {
      res = await call('fs:save', { name: `${fileBase(doc)} - liste enrichie.xlsx`, bytes: exportEnriched(M, reg), kind: 'xlsx' });
    } else if (kind === 'synthese') {
      res = await call('fs:save', { name: `${fileBase(doc)} - synthèse PPI.xlsx`, bytes: exportSynthese(M, reg), kind: 'xlsx' });
    } else if (kind === 'pdf') {
      res = await busy('Création du rapport PDF…', () => call('pdf:save', { html: reportHTML(M, reg, prod()), name: `${fileBase(doc)} - rapport.pdf` }));
    } else if (kind === 'droits-xlsx') {
      res = await call('fs:save', { name: `${fileBase(doc)} - estimation DD.xlsx`, bytes: exportDroits(M, reg), kind: 'xlsx' });
    } else if (kind === 'droits-pdf') {
      res = await busy('Création du PDF…', () => call('pdf:save', { html: fullHTML('Estimation DD', estimationDoc(M, reg, prod(), o.ui.dd?.mode)), name: `${fileBase(doc)} - estimation DD.pdf` }));
    } else if (kind === 'stats-pdf') {
      res = await busy('Création du PDF…', () => call('pdf:save', { html: fullHTML('Statistiques', statsDoc(M, reg, prod())), name: `${fileBase(doc)} - statistiques.pdf` }));
    }
    if (res) {
      if (['original', 'enrichi', 'synthese', 'pdf'].includes(kind)) { doc.exporte = Date.now(); o.M.dirty = true; o.later(); }
      ok(res.split(/[\\/]/).pop(), S.info?.web ? { title: 'Fichier téléchargé' } : { title: 'Fichier enregistré', action: { label: 'Ouvrir', run: () => call('fs:openPath', { path: res }) } });
    }
  } catch (e) { fail(e); }
}
const prod = () => ({ ...S.info, tarifEdition: S.T.edition });
const printDroits = o => printDoc(`${fileBase(o.doc)} - estimation DD`, estimationDoc(o.M, R(), prod(), o.ui.dd?.mode || 'article'));
const printStats = o => printDoc(`${fileBase(o.doc)} - statistiques`, statsDoc(o.M, R(), prod()));
function exportMenu(e, o) {
  menu(e, [
    { label: 'Fichier d’origine complété', sub: o.doc.original ? 'Seules la position et la sous-position sont insérées' : 'Disponible pour les fichiers .xlsx et .xlsm', icon: 'filecheck', disabled: !o.doc.original, run: () => doExport(o, 'original') },
    { label: 'Liste enrichie (.xlsx)', sub: 'Vos colonnes + codes, taxes et formalités', icon: 'sheet', run: () => doExport(o, 'enrichi') },
    { label: 'Synthèse par sous-position (.xlsx)', sub: 'Quantités et valeurs regroupées', icon: 'layers', run: () => doExport(o, 'synthese') },
    { label: 'Rapport PDF', sub: 'Pour votre dossier ou votre transitaire', icon: 'printer', run: () => doExport(o, 'pdf') },
  ]);
}
async function remap(o) {
  const doc = o.doc, m0 = JSON.parse(JSON.stringify(doc.map));
  const res = await modal({
    title: 'Colonnes du fichier', ic: 'sliders', size: 'wide', s: { m: m0 },
    body: mm => html`<p class="muted">Changer la colonne des désignations ou des précisions relance le classement des lignes non validées. Vos validations sont conservées dans la bibliothèque.</p>
      <div class="form-grid mt16">${ROLES.map(([k, t]) => html`<label class="field"><span>${t}</span>
        ${k === 'ext' ? html`<select class="select" multiple size="4" @change=${e => { mm.s.m.ext = [...e.target.selectedOptions].map(x => +x.value); }}>${doc.head.map((h, j) => html`<option value=${j} ?selected=${mm.s.m.ext.includes(j)}>${h}</option>`)}</select>`
        : html`<select class="select" @change=${e => { mm.s.m[k] = +e.target.value; }}><option value="-1">—</option>${doc.head.map((h, j) => html`<option value=${j} ?selected=${mm.s.m[k] === j}>${h}</option>`)}</select>`}</label>`)}</div>`,
    foot: mm => html`<button class="btn" @click=${() => mm.close(null)}>Annuler</button><button class="btn primary" @click=${() => mm.close(mm.s.m)}>Appliquer</button>`,
  });
  if (!res) return;
  if (!(res.desc >= 0)) return warn('La colonne des désignations est indispensable.');
  act(o, 'changement de colonnes', () => { doc.map = res; o.M.reset(); doc.res = Object.fromEntries(Object.entries(o.M.slimRes())); o.M.touch(); });
  ok('Colonnes mises à jour.');
}
function moreMenu(e, o) {
  menu(e, [
    { label: 'Renommer', icon: 'pencil', run: async () => { const n = await promptBox({ title: 'Renommer la liste', label: 'Nom', value: o.doc.nom, check: v => v ? '' : 'Indiquez un nom.' }); if (n) { o.doc.nom = n; o.M.dirty = true; await saveList(o); update(); } } },
    { label: 'Période du programme', icon: 'calendar', sub: o.doc.periode || 'Non renseignée', run: async () => { const n = await promptBox({ title: 'Période du programme', label: 'Période', value: o.doc.periode, placeholder: 'S1 2027' }); if (n != null) { o.doc.periode = n; o.M.dirty = true; await saveList(o); update(); } } },
    { label: 'Colonnes du fichier', icon: 'sliders', run: () => remap(o) },
    ...(aiReady() ? [{ label: 'Analyser les lignes à vérifier (IA)', icon: 'sparkles', run: () => aiBatch(o) }] : []),
    { label: 'Dupliquer', icon: 'copy', run: () => duplicateList(o.id).then(n => { ok('Liste dupliquée.'); go('liste', { id: n.id }); }).catch(fail) },
    '-',
    { label: 'Supprimer la liste', icon: 'trash', danger: true, run: async () => { if (await confirmBox({ title: 'Supprimer la liste ?', text: 'La liste et son fichier d’origine seront supprimés de ce poste. Les codes appris restent dans la bibliothèque.', ok: 'Supprimer', danger: true })) { await deleteList(o.id); go('listes'); ok('Liste supprimée.'); } } },
  ]);
}

// ---- en-tête
function head(o) {
  const V = view(o), doc = o.doc, u = o.ui, pct = readyPct(V.C), CO = o.co?.key === o.M.version ? o.co : (o.co = { key: o.M.version, ...controles(o.M) });
  const errs = CO.issues.filter(x => x.niveau === 'erreur').length;
  return html`<div class="ws-head">
    <div class="crumbs"><button @click=${() => go('listes')}>Listes PPI</button>${icon('chevR', 's14')}<span class="ellipsis">${doc.nom}</span></div>
    <div class="ws-title">
      <div class="ring" style="--p:${pct}" title="Lignes prêtes au dépôt"><span>${pct}%</span></div>
      <div class="grow" style="overflow:hidden"><h1 class="ellipsis" data-test="ws-title">${doc.nom}</h1>
        <div class="row small muted mt4">${doc.fichier ? html`<span class="row gap4">${icon('sheet', 's14')}${cut(doc.fichier, 60)}</span>` : nothing}
          ${doc.periode ? html`<span class="chip blue">${doc.periode}</span>` : nothing}<span>${pl(V.total, 'ligne', 'lignes')}</span><span>· modifiée ${ago(doc.modifie)}</span></div></div>
      <button class="btn" ?disabled=${!o.undo.length} title="Annuler (Ctrl+Z)" @click=${() => doUndo(o)}>${icon('undo', 's16')}Annuler</button>
      <button class="btn primary" @click=${e => exportMenu(e, o)} data-test="export">${icon('download', 's16')}Exporter</button>
      <button class="btn icon" aria-label="Plus d’actions" @click=${e => moreMenu(e, o)}>${icon('more')}</button>
    </div>
    <div class="mt12 ws-bar">${statusBar(V.C)}</div>
    <div class="tabs mt16" role="tablist">${[['classement', 'Classement', V.C.K + V.C.P + V.C.N, 'lists'], ['stats', 'Statistiques', errs, 'chart'], ['synthese', 'Synthèse PPI', 0, 'layers'], ['droits', 'Estimation DD', 0, 'calculator']].map(([k, t, n, ic]) => html`
      <button role="tab" aria-selected=${u.tab === k} @click=${() => { u.tab = k; update(); }} data-tab=${k}>${icon(ic, 's16')}${t}${n ? html`<span class="chip ${k === 'stats' ? 'red' : 'amber'}" style="height:20px">${n0(n)}</span>` : nothing}</button>`)}</div>
  </div>`;
}

// ---- onglet classement
function tools(o) {
  const V = view(o), u = o.ui, C = V.C, nC = V.L.C;
  const seg = [['tout', 'Tout', V.total], ['verifier', 'À vérifier', C.K + C.P + C.N], ...ST.map(s => [s, STATUTS[s].t, C[s]])];
  return html`<div class="ws-tools">
    <div class="search" style="width:260px">${icon('search', 's16')}<input class="input sm" id="ws-q" placeholder="Filtrer (désignation ou code)" .value=${u.q} @input=${e => { u.q = e.target.value; update(); }} data-test="ws-filter"></div>
    <div class="seg" role="group" aria-label="Filtrer par statut">${seg.map(([k, t, n]) => html`<button aria-pressed=${u.filtre === k} @click=${() => { u.filtre = k; update(); }} data-filter=${k}>
      ${ST.includes(k) ? html`<span class="dot c-${k}"></span>` : nothing}${t}<span class="n">${n0(n)}</span></button>`)}</div>
    ${u.only ? html`<span class="chip blue">${cut(u.only.label, 40)}<button class="link" aria-label="Retirer le filtre" @click=${() => { u.only = null; update(); }}>${icon('x', 's14')}</button></span>` : nothing}
    <span class="sp"></span>
    <label class="check small" title="Une seule ligne par désignation identique"><span class="switch"><input type="checkbox" .checked=${u.groupe} @change=${e => { u.groupe = e.target.checked; R().vue.groupe = u.groupe; saveDoc('reglages'); update(); }}></span>Regrouper les identiques</label>
    <select class="select sm" style="width:150px" aria-label="Trier" @change=${e => { u.sort = e.target.value; update(); }}>
      ${[['ordre', 'Ordre du fichier'], ['statut', 'Par statut'], ['code', 'Par code']].map(([k, t]) => html`<option value=${k} ?selected=${u.sort === k}>${t}</option>`)}</select>
    ${nC ? html`<button class="btn sm" title="Valider toutes les lignes classées avec certitude" @click=${() => validateAllC(o)} data-test="validate-c">${icon('checks', 's16')}Valider les classées (${n0(C.C)})</button>` : nothing}
    <button class="btn sm primary" @click=${() => nextToCheck(o)} data-test="next" title="Ligne suivante à vérifier (N)">${icon('target', 's16')}Suivante à vérifier</button>
  </div>`;
}
async function validateAllC(o) {
  const ks = new Set(o.M.entries(true).filter(e => e.s === 'C').map(e => e.k));
  if (!ks.size) return;
  if (!await confirmBox({ title: 'Valider les lignes classées ?', text: `${pl(ks.size, 'désignation classée', 'désignations classées')} avec certitude ${ks.size > 1 ? 'seront validées et retenues' : 'sera validée et retenue'} dans votre bibliothèque pour vos prochaines listes.`, ok: 'Valider', ic: 'checks' })) return;
  const r = act(o, 'validation en bloc', () => o.M.validateKeys(ks));
  ok(`${pl(r.n, 'ligne validée', 'lignes validées')}.${r.u ? ` ${pl(r.u, 'ligne semblable mise', 'lignes semblables mises')} à jour.` : ''}`);
}
function rowView(o, e, top) {
  const M = o.M, i = e.i, c = e.o.c, r = c ? M.E.at(c) : null, u = o.ui, ck = u.chk.has(e.k);
  const q = e.lines.reduce((a, j) => { const v = M.qty(j); return v == null ? a : (a ?? 0) + v; }, null);
  const nar = u.sel >= 0;
  return html`<div class="vt-row ${e.lines.includes(sel(o)) ? 'sel' : ''} ${ck ? 'chk' : ''}" style="top:${top}px;height:${H}px;grid-template-columns:${nar ? COLS_P : COLS}" data-i=${i}
    @click=${() => select(o, i, false)}>
    <input type="checkbox" class="check" aria-label="Sélectionner" .checked=${ck} @click=${ev => ev.stopPropagation()} @change=${ev => { ev.target.checked ? u.chk.add(e.k) : u.chk.delete(e.k); update(); }}>
    <span class="ln">${u.groupe && e.n > 1 ? html`×${e.n}` : M.doc.rn?.[i] ?? i + 1}</span>
    <span class="de"><b title=${M.desc(i)}>${M.desc(i)}</b>${M.ex2(i) ? html`<small>${M.ex2(i)}</small>` : nothing}</span>
    <span class="co">${c ? html`${code(c)}<small title=${nom(r)}>${nom(r)}</small>` : e.o.q ? html`<span class="q">${M.E.ask(e.o.q).t}</span><small>${cut(M.E.D.h[M.E.at(e.o.cand[0])[10]][1], 60)}</small>`
      : html`<span class="q" style="color:var(--bad-ink)">Aucune proposition</span><small>Décrivez mieux le produit</small>`}</span>
    ${nar ? nothing : html`<span>${r ? rate(r[5]) : nothing}</span><span>${r ? tva(r[6]) : nothing}</span>
    <span class="small num" style="text-align:right">${q != null ? n2(q) : ''} <span class="faint">${M.unit(i)}</span></span>`}
    <span>${stPill(e.s)}</span>
  </div>`;
}
const COLS = '22px 46px minmax(0,1fr) minmax(190px,260px) 56px 52px 90px 124px';
// panneau ouvert : désignation, code et statut seulement
const COLS_P = '22px 34px minmax(0,1fr) minmax(130px,170px) 118px';
function list(o) {
  const V = view(o), u = o.ui, st = u.st || 0, vh = u.vh || 900;
  const a = Math.max(0, Math.floor(st / H) - 8), b = Math.min(V.rows.length, Math.ceil((st + vh) / H) + 8);
  const allChk = V.rows.length && V.rows.every(e => u.chk.has(e.k));
  return html`<div class="ws-list">
    <div class="vt" @scroll=${ev => { u.st = ev.target.scrollTop; u.vh = ev.target.clientHeight; update(); }} tabindex="-1">
      <div class="vt-head" style="grid-template-columns:${u.sel >= 0 ? COLS_P : COLS}">
        <input type="checkbox" class="check" aria-label="Tout sélectionner" .checked=${allChk} @change=${ev => { V.rows.forEach(e => ev.target.checked ? u.chk.add(e.k) : u.chk.delete(e.k)); update(); }}>
        <span>${u.groupe ? '×' : 'Ligne'}</span><span>Désignation</span><span>${u.sel >= 0 ? 'Code' : 'Code proposé'}</span>
        ${u.sel >= 0 ? nothing : html`<span>D.D</span><span>TVA</span><span style="text-align:right">Quantité</span>`}<span>Statut</span></div>
      ${V.rows.length ? html`<div style="position:relative;height:${V.rows.length * H}px">${repeat(V.rows.slice(a, b), e => e.k + ':' + e.i, (e, k) => rowView(o, e, (a + k) * H))}</div>`
        : html`<div class="empty"><div class="ill">${icon('filter', 's24')}</div><h3>Aucune ligne</h3><p>Aucune ligne ne correspond à ce filtre.</p>
          <button class="btn" @click=${() => { u.filtre = 'tout'; u.q = ''; u.only = null; update(); }}>Tout afficher</button></div>`}
    </div>
    ${u.chk.size ? bulk(o) : nothing}
  </div>`;
}
function bulk(o) {
  const u = o.ui;
  u.bk ??= { c: '' };
  const apply = () => {
    const d = u.bk.c.replace(/\D/g, ''), c = `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}.${d.slice(8)}`;
    if (d.length !== 10 || !o.M.E.BY.has(c)) return warn('Saisissez une sous-position du tarif (10 chiffres).');
    const r = act(o, 'code appliqué en bloc', () => o.M.validateKeys(new Set(u.chk), c));
    u.chk.clear(); u.bk.c = '';
    ok(`Code ${d} appliqué à ${pl(r.n, 'ligne', 'lignes')}.`);
  };
  return html`<div class="bulk" role="toolbar" aria-label="Actions sur la sélection">
    <b>${pl(u.chk.size, 'désignation', 'désignations')}</b>
    <button class="btn sm ok" @click=${() => { const r = act(o, 'validation de la sélection', () => o.M.validateKeys(new Set(u.chk))); u.chk.clear(); ok(`${pl(r.n, 'ligne validée', 'lignes validées')}.${r.no ? ` ${pl(r.no, 'désignation sans code ignorée', 'désignations sans code ignorées')}.` : ''}`); }}>${icon('check', 's16')}Valider les propositions</button>
    <input class="input mono" placeholder="Code à 10 chiffres" .value=${u.bk.c} @input=${e => { u.bk.c = e.target.value; }} @keydown=${e => e.key === 'Enter' && apply()}>
    <button class="btn sm" @click=${apply}>Appliquer ce code</button>
    <button class="btn sm ghost" @click=${() => { u.chk.clear(); update(); }}>${icon('x', 's16')}Désélectionner</button>
  </div>`;
}

// aide : puissance demandée en kW alors que la ligne l’indique en kVA (groupes électrogènes, cos φ 0,8)
function kvaHint(E, ask, t) {
  if (ask.u !== 'W') return nothing;
  const va = E.vals(t).VA;
  if (!va?.size) return nothing;
  const f = x => (x / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 });
  return html`<p class="small mt8 hint">${icon('info', 's14')}<span>La ligne indique ${[...va].map(x => `${f(x)} kVA`).join(' et ')}. Le tarif raisonne en kW : environ ${[...va].map(x => `${f(x * .8)} kW`).join(' et ')} électriques (cos φ 0,8), un peu plus côté moteur. Indiquez la puissance de la plaque signalétique.</span></p>`;
}

// ---- panneau de la ligne sélectionnée
function panel(o) {
  const M = o.M, i = sel(o), E = M.E, u = o.ui;
  if (i < 0 || !M.ide(i)) return nothing;
  const sol = M.sol(i), g = sol.g, c = sol.c, r = c ? E.at(c) : null, s = M.stt(sol), ia = g.by === 'analyse';
  const V = view(o), p = V.rows.findIndex(e => e.lines.includes(i)), L = lineData(M, i);
  const tw = M.twins(i), diff = c ? tw.filter(j => M.sol(j).c !== c).length : 0;
  const fam = ia || g.by === 'vous' ? [] : E.match(M.desc(i) + ' ' + M.ex2(i) + ' ' + (g.note || '')).filter(m => m.sc > -3 && m.P.join() !== (g.pref || []).join()).slice(0, 4);
  let near = [];
  if (s === 'N' && !ia) { E.close(M.desc(i) + ' ' + (g.note || '')); near = E.CL.filter(x => !fam.some(m => m.P[0].slice(0, 4) === x[0])); }
  const steps = (sol.steps || []).filter(x => x.how !== 'defaut');
  const alt = ia ? (g.alt || []).filter(x => E.BY.has(x) && x !== c) : [];
  const ask = sol.q && !ia ? E.ask(sol.q) : null;
  u.cf ??= { q: '' };
  if (u.note == null) u.note = g.note || '';
  return html`<aside class="ws-panel" aria-label="Détail de la ligne" data-test="panel">
    <div class="ph">
      <button class="btn ghost icon sm" aria-label="Ligne précédente" title="Précédente (↑)" @click=${() => move(o, -1)}>${icon('chevU', 's16')}</button>
      <button class="btn ghost icon sm" aria-label="Ligne suivante" title="Suivante (↓)" @click=${() => move(o, 1)}>${icon('chevD', 's16')}</button>
      <span class="small muted">${p >= 0 ? `${n0(p + 1)} / ${n0(V.rows.length)}` : ''}</span><span class="sp"></span>
      <button class="btn ghost icon sm" aria-label="Fermer" title="Fermer (Échap)" @click=${() => { u.sel = -1; update(); }}>${icon('x')}</button>
    </div>
    <div class="pb">
      <div><div class="row">${stPill(s)}<span class="xs faint">${BYL[g.by] || ''}</span></div>
        <div class="desig mt8">${M.desc(i)}</div>${M.ex2(i) ? html`<div class="small muted mt4">${M.ex2(i)}</div>` : nothing}
        <div class="row wrap mt8 gap4">
          <span class="chip">Ligne ${L.rn}${tw.length ? ` · ×${tw.length + 1}` : ''}</span>
          ${L.qty != null ? html`<span class="chip">${n2(L.qty)} ${L.unit}</span>` : nothing}
          ${L.value != null ? (z => z != null ? html`<span class="chip" title=${cl(L.cur) !== 'DA' ? `${n2(L.value, 2)} ${L.cur}` : ''}>${money(z, 'DA')}</span>` : html`<span class="chip amber">Taux ${L.cur} à saisir</span>`)(toDZD(L.value, L.cur, R().valeurs.taux)) : nothing}
          ${L.origin ? html`<span class="chip">${icon('globe', 's14')}${L.origin}</span>` : nothing}
          ${L.supplier ? html`<span class="chip">${icon('building', 's14')}${cut(L.supplier, 30)}</span>` : nothing}
        </div></div>

      ${r ? html`<div class="card pad" style="padding:16px">
        <div class="row"><span class="label grow">Sous-position ${s === 'V' ? 'validée' : 'proposée'}</span>${copyCode(c)}</div>
        <div class="row mt4">${code(c, 'big')}</div>
        <div class="strong mt8">${nom(r)}</div><div class="mt4">${pathLine(r)}</div>
        ${s !== 'V' ? html`<div class="row mt16"><button class="btn ok grow" @click=${() => { validate(o, i, c); nextToCheck(o, i); }} data-test="validate">${icon('check', 's16')}Valider ce code<span class="kbd" style="background:transparent;color:inherit;border-color:currentColor;box-shadow:none;opacity:.55">Entrée</span></button>
          <button class="btn" @click=${() => nextToCheck(o, i)}>Passer</button></div>`
        : html`<div class="row mt12"><span class="okmsg row gap4">${icon('checks', 's16')}Retenu dans votre bibliothèque</span><span class="sp"></span>
          ${g.by === 'vous' ? html`<button class="link small" @click=${() => { act(o, 'oubli du choix', () => M.forget(i)); ok('Choix oublié : la ligne est reclassée.'); }}>Oublier ce choix</button>` : nothing}</div>`}
        ${c && tw.length && diff ? html`<button class="btn sm block mt12" @click=${() => validate(o, i, c, true)}>Appliquer ce code aux ${pl(tw.length + 1, 'ligne', 'lignes')} de même désignation</button>` : nothing}
      </div>` : nothing}

      ${g.why ? html`<div class="why">${icon(ia ? 'sparkles' : 'info', 's16')}<div>${g.why}${g.hyp ? html`<div class="mt4"><b>Hypothèse :</b> ${g.hyp}</div>` : nothing}${ia && g.cf ? html`<div class="xs faint mt4">Fiabilité ${g.cf}</div>` : nothing}</div></div>` : nothing}

      ${ia && g.qx ? html`<div class="answer"><h3>${icon('question', 's16')}${g.qx}</h3>
        <div class="row mt12"><input class="input sm grow" placeholder="Votre réponse" .value=${u.val} @input=${e => { u.val = e.target.value; }} @keydown=${e => e.key === 'Enter' && runAI(o, i, u.val)}>
        <button class="btn sm primary" ?disabled=${u.ai === i} @click=${() => runAI(o, i, u.val)}>Répondre</button></div></div>` : nothing}

      ${ask ? html`<div class="answer" data-test="question"><h3>${icon('question', 's16')}${ask.t}</h3>
        ${sol.q.top ? nothing : html`<p class="small muted mt4">${cut(sol.q.par, 180)}</p>`}
        ${r && sol.q.same ? html`<p class="small mt8"><b>Les droits et taxes sont les mêmes dans tous les cas.</b></p>` : nothing}
        ${kvaHint(E, ask, M.txt(i, g))}
        ${ask.u ? html`<div class="row mt12"><input class="input sm" style="width:130px" inputmode="decimal" placeholder="Valeur" .value=${u.val} @input=${e => { u.val = e.target.value; }} @keydown=${e => e.key === 'Enter' && answerValue(o, i)} data-test="qvalue">
          <b>${E.un(ask.un)}</b><button class="btn sm primary" @click=${() => answerValue(o, i)}>Valider</button><span class="xs faint">ou choisissez :</span></div>` : nothing}
        <div class="opts">${sol.q.op.map((op, j) => html`<button class="opt ${r && op.l.includes(c) ? 'cur' : ''}" @click=${() => answer(o, i, j)} data-opt=${j}>
          <span class="k">${j < 9 ? j + 1 : '·'}</span><span class="grow">${sol.q.top ? html`<b class="mono">${E.D.h[+op.k.slice(1)]?.[0]}</b> ` : nothing}${E.AX.test(op.t) ? 'Autres, aucun des cas précédents' : cut(op.t, 220)}
          ${r && op.l.includes(c) ? html`<small>Choix retenu par défaut</small>` : op.l.length === 1 ? html`<small class="mono">${digits(op.l[0])}</small>` : nothing}</span></button>`)}</div></div>` : nothing}

      ${alt.length ? html`<div><div class="label">Autres codes possibles</div><div class="opts">${alt.slice(0, 5).map(x => html`<button class="opt" @click=${() => validate(o, i, x)}>${code(x)}<span class="grow small">${cut(E.full(E.at(x)).slice(-2).join(' › '), 140)}</span></button>`)}</div></div>` : nothing}
      ${near.length ? html`<div><div class="label">Familles les plus proches</div><div class="opts">${near.map(h => html`<button class="opt" @click=${() => act(o, 'choix de famille', () => M.chooseFamily(i, [h[0]], h[1]))}><b class="mono" style="flex:none">${h[0]}</b><span class="grow small">${cut(h[1], 140)}</span></button>`)}</div></div>` : nothing}
      ${fam.length ? html`<div><div class="label">Ce n’est pas ce produit ?</div><div class="opts">${fam.map(m => html`<button class="opt" @click=${() => act(o, 'choix de famille', () => M.chooseFamily(i, m.P, m.x))}>
        <span class="grow">${m.x[0].toUpperCase() + m.x.slice(1)}<small>${m.P[0].slice(0, 4)} ${cut(E.D.h[E.HI.get(m.P[0].slice(0, 4))]?.[1] || '', 90)}</small></span></button>`)}</div></div>` : nothing}

      ${steps.length && !ia ? html`<div><div class="label">Raisonnement</div><ul class="steps mt4">${steps.map(x => html`<li><span class="b"></span><span>${cut(E.AX.test(x.t) ? 'Autres' : x.t, 140)}<small>${x.how === 'vous' ? 'Votre réponse' : x.how === 'appris' ? 'Appris de vos choix' : 'Déduit de la désignation'}</small></span>
        <button class="link xs" @click=${() => act(o, 'modification d’une réponse', () => M.reopen(i, x.id))}>Modifier</button></li>`)}</ul></div>` : nothing}

      <div class="card pad" style="padding:16px"><div class="label">Corriger le classement</div>
        <label class="field mt8"><span class="xs">Précisez la marchandise (matière, usage, caractéristiques)</span>
          <div class="row"><input class="input sm grow" .value=${u.note} placeholder="ex. en acier inoxydable, pour usage industriel" @input=${e => { u.note = e.target.value; }}
            @keydown=${e => e.key === 'Enter' && act(o, 'précision', () => M.describe(i, u.note))} data-test="note">
          <button class="btn sm" @click=${() => act(o, 'précision', () => M.describe(i, u.note))}>Reclasser</button></div></label>
        <div class="field mt12"><span class="xs">Ou cherchez le code dans le tarif</span>${codeFinder(u.cf, cc => { validate(o, i, cc); u.cf.q = ''; })}</div>
        ${aiReady() ? html`<button class="btn ai sm block mt12" ?disabled=${u.ai === i} @click=${() => runAI(o, i)}>${u.ai === i ? html`<span class="spinner"></span>Analyse en cours…` : html`${icon('sparkles', 's16')}Analyser avec l’assistant IA`}</button>` : nothing}
      </div>

      ${r ? html`<div><div class="row"><h3 class="grow">Fiscalité</h3><button class="link small" @click=${() => go('annuaire', { code: c })}>Voir dans l’annuaire</button></div>
        <div class="mt8">${fiche(r, { valeur: L.value, devise: L.cur, compact: true })}</div></div>` : nothing}
    </div>
  </aside>`;
}

// ---- onglet statistiques : chiffres du fichier et points à vérifier
function statsTab(o) {
  const M = o.M, doc = o.doc, reg = R();
  const tk = M.version + '|' + JSON.stringify(reg.valeurs.taux), St = o.st?.key === tk ? o.st : (o.st = { key: tk, ...statsListe(M, reg.valeurs.taux) });
  const CO = o.co?.key === M.version ? o.co : (o.co = { key: M.version, ...controles(M) });
  const D = droitsListe(M, reg.valeurs);
  const IC = { erreur: 'alertc', alerte: 'alert', info: 'info' };
  const pct = n => St.total ? Math.round(n / St.total * 100) : 0;
  const mo = Math.max(1, ...St.origines.map(x => x.n)), chs = St.chapitres.slice(0, 8), mc = chs[0]?.[1] || 1, E = M.E;
  const kpi = (lbl, ic, cls, val, sub, t) => html`<div class="card kpi" data-test=${t || nothing}><div class="lbl"><span class="ico ${cls}">${icon(ic, 's16')}</span>${lbl}</div><div class="val">${val}</div><div class="sub">${sub}</div></div>`;
  const see = (label, set) => { o.ui.tab = 'classement'; o.ui.filtre = 'tout'; o.ui.only = { label, set: new Set(set) }; o.ui.sel = -1; update(); };
  return html`<div style="overflow:auto;flex:1"><div class="page" data-test="stats">
    <div class="row wrap gap12"><div class="grow"><h2>Statistiques du fichier</h2>
      <p class="small muted mt4">${doc.fichier || 'Saisie directe'}${doc.sheet ? ` · feuille « ${doc.sheet} »` : ''} · importé le ${date(doc.cree)} · modifié ${ago(doc.modifie)}</p></div>
      <button class="btn" @click=${() => doExport(o, 'stats-pdf')}>${icon('download', 's16')}PDF</button>
      <button class="btn primary" @click=${() => printStats(o)} data-test="stats-print">${icon('printer', 's16')}Imprimer</button></div>
    <div class="kpis mt16" style="grid-template-columns:repeat(5,minmax(0,1fr))">
      ${kpi('Lignes du fichier', 'sheet', '', n0(St.total), `${pl(St.sous, 'sous-position', 'sous-positions')} différentes`)}
      ${kpi('Prêtes au dépôt', 'checks', 'green', `${St.pct} %`, `${n0(St.ready)} lignes validées ou classées`, 'stats-ready')}
      ${kpi('À vérifier', 'eye', 'amber', n0(St.verifier), `${n0(St.C.K)} à confirmer · ${n0(St.C.P)} à préciser`)}
      ${kpi('Sans code', 'alertc', '', n0(St.sansCode), St.sansCode ? 'Désignation à compléter' : 'Aucune')}
      ${kpi('Droits estimés (DA)', 'calculator', 'violet', D.lignes ? n0(D.total) : '—', D.lignes ? 'Voir l’onglet Estimation DD' : 'Valeurs ou taux manquants', 'stats-dd')}
    </div>
    <div class="grid2 mt16" style="align-items:start">
      <div class="card pad"><h3>Avancement par statut</h3><p class="xs faint mt4">Une ligne est prête lorsqu’elle est validée ou classée avec certitude.</p>
        <div class="mt16">${statusBar(St.C, false)}</div>
        <table class="tbl mt12 stat-tbl"><tbody>${['V', 'C', 'K', 'P', 'N'].map(s => html`<tr><td><span class="row gap4"><span class="dot c-${s}"></span>${STATUTS[s].t}</span></td><td class="r num strong">${n0(St.C[s])}</td><td class="r num faint">${pct(St.C[s])} %</td>
          <td class="r">${St.C[s] && s !== 'V' ? html`<button class="link small" @click=${() => { o.ui.tab = 'classement'; o.ui.filtre = s; o.ui.only = null; update(); }}>Voir</button>` : nothing}</td></tr>`)}</tbody></table></div>
      <div class="card pad"><h3>Comment les codes ont été trouvés</h3><p class="xs faint mt4">Part du travail faite par le logiciel sur ce fichier.</p>
        <div class="hbars mt16">${St.origines.map(x => html`<div class="hbar"><span class="n">${x.t}</span><span class="v">${n0(x.n)} <span class="faint">· ${pct(x.n)} %</span></span><span class="track"><i style="width:${x.n / mo * 100}%;${x.k === 'aucun' ? 'background:var(--bad-100)' : x.k === 'question' ? 'background:var(--serious-100)' : ''}"></i></span></div>`)}</div></div>
    </div>
    <div class="grid2 mt16" style="align-items:start">
      <div class="card pad"><h3>Chapitres les plus présents</h3><p class="xs faint mt4">Nombre de lignes classées par chapitre du tarif</p>
        ${chs.length ? html`<div class="hbars mt16">${chs.map(([ch, n]) => html`<div class="hbar" @mousemove=${e => tipAt(e, html`<b>Chapitre ${ch}</b> : ${E.D.ch[+ch] || ''}<br>${pl(n, 'ligne', 'lignes')}`)} @mouseleave=${tipOff}>
          <span class="n"><b>${ch}</b>${cut(E.D.ch[+ch] || '', 40)}</span><span class="v">${n0(n)}</span><span class="track"><i style="width:${n / mc * 100}%"></i></span></div>`)}</div>` : html`<p class="small muted mt12">Aucune ligne classée.</p>`}</div>
      <div class="card pad"><h3>Valeurs du fichier</h3>
        <dl class="kv mt12">${St.avecValeur ? html`<dt>Valeur totale</dt><dd class="num">${money(St.valeurDA, 'DA')}${St.sansTaux.size ? html`<div class="xs" style="color:var(--warn-ink)">hors ${[...St.sansTaux].join(', ')} : taux à saisir</div>` : nothing}</dd>`
            : html`<dt>Valeur totale</dt><dd class="faint">Aucune colonne de valeur</dd>`}
          <dt>Positions (4 chiffres)</dt><dd class="num">${n0(St.positions)}</dd>
          <dt>Sous-positions</dt><dd class="num">${n0(St.sous)}</dd>
          <dt>Droits et taxes estimés</dt><dd class="num">${D.lignes ? money(D.total, 'DA') : '—'}</dd>
          <dt>Période</dt><dd>${doc.periode || '—'}</dd><dt>Dernier export</dt><dd>${doc.exporte ? ago(doc.exporte) : 'Pas encore exporté'}</dd></dl>
        <button class="btn sm mt16" @click=${() => { o.ui.tab = 'droits'; update(); }}>${icon('calculator', 's16')}Ouvrir l’estimation DD</button></div>
    </div>
    <div class="card mt16"><div class="card-h"><h3>Points à vérifier avant le dépôt</h3><span class="chip ${CO.issues.some(x => x.niveau === 'erreur') ? 'red' : 'green'}">${CO.issues.length || 'Aucun'}</span></div>
      ${CO.issues.length ? CO.issues.map(x => html`<div class="issue">
        <span class="ii ${x.niveau}">${icon(IC[x.niveau], 's16')}</span>
        <div><div class="strong">${x.titre}</div><div class="small muted mt4">${x.texte}</div></div>
        ${x.lignes.length ? html`<button class="btn sm" @click=${() => see(x.titre, x.lignes)}>Voir les lignes</button>` : html`<span></span>`}
      </div>`) : html`<div class="empty"><div class="ill" style="background:var(--ok-50);color:var(--ok)">${icon('checks', 's24')}</div><h3>Aucun point à signaler</h3><p>Votre liste est prête à être exportée.</p></div>`}</div>
  </div></div>`;
}

// ---- onglet synthèse
function syntheseTab(o) {
  const reg = R(), Sy = synthese(o.M, reg.valeurs), E = o.M.E;
  return html`<div style="overflow:auto;flex:1"><div class="page">
    <div class="row"><div class="grow"><h2>Synthèse par sous-position</h2><p class="small muted mt4">C’est sous cette forme que le programme se saisit : une ligne par sous-position, quantités et valeurs cumulées.</p></div>
      <button class="btn" @click=${() => doExport(o, 'synthese')}>${icon('download', 's16')}Exporter la synthèse</button></div>
    <div class="card tbl-wrap mt16"><table class="tbl"><thead><tr><th>Sous-position</th><th>Libellé</th><th class="r">Lignes</th><th class="r">Quantité</th><th>U.Q.N</th><th class="r">Valeur (DA)</th><th>D.D</th><th>TVA</th></tr></thead>
      <tbody>${Sy.map(g => html`<tr class="clic" @click=${() => { o.ui.tab = 'classement'; o.ui.only = { label: digits(g.code), set: new Set(o.M.idx().filter(i => o.M.code(i) === g.code)) }; update(); }}>
        <td>${code(g.code)}</td><td><div class="clamp2 small" title=${E.full(g.r).join(' › ')}>${nom(g.r)}</div></td><td class="r num">${g.n}</td>
        <td class="r num">${g.qty ? n2(g.qty) : '—'}${g.units.size ? html`<div class="xs faint">${[...g.units].join(', ')}</div>` : nothing}</td><td>${g.r[3]}</td>
        <td class="r num small nowrap">${Object.keys(g.val).length ? html`${n0(g.dzd)}${g.manque.size ? html`<div class="xs" style="color:var(--warn-ink)">hors ${[...g.manque].join(', ')} : taux à saisir</div>` : nothing}` : '—'}</td><td>${rate(g.r[5])}</td><td>${tva(g.r[6])}</td></tr>`)}</tbody></table>
      ${!Sy.length ? html`<div class="empty"><h3>Aucune sous-position pour l’instant</h3></div>` : nothing}</div>
  </div></div>`;
}

// ---- onglet estimation DD : taux, totaux, détail par article ou par sous-position, impression
function droitsTab(o) {
  const reg = R(), v = reg.valeurs, D = droitsListe(o.M, v), u = o.ui, daps = D.daps > 0;
  u.dd ??= { mode: 'article', n: 200 };
  const curs = [...new Set(o.M.idx().map(i => o.M.cur(i)).filter(Boolean))].filter(c => c !== 'DZD');
  const set = (k, val) => { v[k] = val; saveDoc('reglages'); o.vc = null; update(); };
  const num = e => Math.max(0, +String(e.target.value).replace(/[\s\u202f\u00a0]/g, '').replace(',', '.') || 0);
  const byCode = u.dd.mode === 'code', P = [...D.parCode.values()].sort((a, b) => a.code.localeCompare(b.code));
  const rows = byCode ? P : D.detail.slice(0, u.dd.n), rest = byCode ? 0 : D.detail.length - rows.length;
  return html`<div style="overflow:auto;flex:1"><div class="page">
    <div class="row wrap gap12"><div class="grow"><h2>Estimation des droits et taxes</h2>
      <p class="small muted mt4">Tous les montants sont en dinars (DA). Pour les valeurs en devises, saisissez le taux du jour : le calcul se met à jour tout seul.</p></div>
      <button class="btn" @click=${() => doExport(o, 'droits-xlsx')} data-test="dd-xlsx">${icon('sheet', 's16')}Excel</button>
      <button class="btn" @click=${() => doExport(o, 'droits-pdf')} data-test="dd-pdf">${icon('download', 's16')}PDF</button>
      <button class="btn primary" @click=${() => printDroits(o)} data-test="dd-print">${icon('printer', 's16')}Imprimer</button></div>

    <div class="card pad mt16 dd-params">
      ${curs.map(cu => html`<label class="field"><span>Taux de change : 1 ${cu} =</span><div class="row"><input class="input" type="number" min="0" step="0.01" .value=${String(v.taux[cu] || '')} placeholder="Taux du jour"
        @change=${e => { v.taux[cu] = num(e); v.tauxDate = new Date().toISOString().slice(0, 10); set('taux', v.taux); }} data-test="dd-rate"><b class="small muted">DA</b></div></label>`)}
      <label class="field"><span>Fret (% de la valeur)</span><input class="input" type="number" min="0" step="0.5" .value=${String(v.fret)} @change=${e => set('fret', num(e))}></label>
      <label class="field"><span>Assurance (%)</span><input class="input" type="number" min="0" step="0.1" .value=${String(v.assurance)} @change=${e => set('assurance', num(e))}></label>
      <p class="xs faint dd-help">${icon('info', 's14')} Valeur en douane = valeur × (1 + fret + assurance). Le DD${daps ? ' et le DAPS sont calculés' : ' est calculé'} sur la valeur en douane, la TVA sur la valeur en douane + DD${daps ? ' + DAPS' : ''}.</p>
    </div>
    ${D.sansTaux.size ? html`<div class="banner mt16">${icon('alert')}<span>Saisissez le taux de change ${[...D.sansTaux].join(', ')} pour inclure toutes les lignes.</span></div>` : nothing}
    ${D.sansValeur || D.sansCode ? html`<div class="banner blue mt12">${icon('info')}<span>Non comptées : ${[D.sansValeur ? pl(D.sansValeur, 'ligne sans valeur', 'lignes sans valeur') : '', D.sansCode ? pl(D.sansCode, 'ligne sans code', 'lignes sans code') : ''].filter(Boolean).join(' et ')}.</span></div>` : nothing}
    ${D.autres.size ? html`<div class="banner blue mt12">${icon('info')}<span>Taxes spécifiques non chiffrées à prévoir : ${[...D.autres.keys()].join(', ')}.</span></div>` : nothing}

    <div class="kpis mt16 dd-totals">
      <div class="card kpi"><div class="lbl">Valeur en douane (CAF)</div><div class="val">${n0(D.base)}</div><div class="sub">DA · ${pl(D.lignes, 'article chiffré', 'articles chiffrés')}</div></div>
      <div class="card kpi"><div class="lbl">Droits de douane (DD)</div><div class="val">${n0(D.dd)}</div><div class="sub">DA</div></div>
      <div class="card kpi"><div class="lbl">TVA${daps ? ' + DAPS' : ''}</div><div class="val">${n0(D.tva + D.daps)}</div><div class="sub">${daps ? `DA, dont DAPS ${n0(D.daps)}` : 'DA'}</div></div>
      <div class="card kpi dd-total"><div class="lbl">Total à payer</div><div class="val" data-test="dd-total">${n0(D.total)}</div><div class="sub">DA${D.base ? ` · ${n2(D.total / D.base * 100, 1)} % de la valeur en douane` : ''}</div></div>
    </div>

    <div class="card mt16"><div class="card-h"><h3>Détail ${byCode ? 'par sous-position' : 'par article'}</h3>
      <div class="seg" role="group" aria-label="Présentation">${[['article', 'Par article'], ['code', 'Par sous-position']].map(([k, t]) => html`<button aria-pressed=${u.dd.mode === k} @click=${() => { u.dd.mode = k; update(); }} data-dd=${k}>${t}</button>`)}</div></div>
      ${D.lignes ? html`<div class="tbl-wrap"><table class="tbl dd-tbl"><thead><tr>
        ${byCode ? html`<th>Sous-position</th><th>Libellé du tarif</th><th class="r">Articles</th><th class="r">Valeur (DA)</th>` : html`<th>Ligne</th><th>Désignation</th><th>Sous-position</th><th class="r">Valeur (DA)</th>`}
        <th class="r">Valeur en douane (DA)</th><th class="r">D.D</th><th class="r">Montant DD (DA)</th><th class="r">TVA</th><th class="r">Montant TVA (DA)</th>${daps ? html`<th class="r">DAPS (DA)</th>` : nothing}<th class="r">Total (DA)</th></tr></thead>
        <tbody>${rows.map(x => { const d = byCode ? x : x.d; return html`<tr>
          ${byCode ? html`<td>${code(x.code)}</td><td><div class="clamp2 small" title=${nom(x.r)}>${nom(x.r)}</div></td><td class="r num">${x.n}</td><td class="r num">${n0(x.valeur)}</td>`
            : html`<td class="faint num">${x.rn}</td><td><div class="clamp2 small" title=${x.desc}>${x.desc}</div></td><td>${code(x.code)}</td><td class="r num nowrap" title=${cl(x.cur) !== 'DA' ? `${n2(x.value, 2)} ${x.cur} × ${n2(R().valeurs.taux[x.cur], 2)}` : ''}>${n0(x.dzd)}</td>`}
          <td class="r num">${n0(d.base)}</td><td class="r">${rate(x.r[5])}</td><td class="r num">${n0(d.dd)}</td><td class="r">${tva(x.r[6])}</td><td class="r num">${n0(d.tva)}</td>${daps ? html`<td class="r num">${d.daps ? n0(d.daps) : '—'}</td>` : nothing}<td class="r num strong">${n0(d.total)}</td></tr>`; })}</tbody>
        <tfoot><tr><td colspan="3">Total en DA</td><td class="r num">${n0(D.valeur)}</td><td class="r num">${n0(D.base)}</td><td></td><td class="r num">${n0(D.dd)}</td><td></td><td class="r num">${n0(D.tva)}</td>${daps ? html`<td class="r num">${n0(D.daps)}</td>` : nothing}<td class="r num">${n0(D.total)}</td></tr></tfoot></table></div>
        ${rest > 0 ? html`<div class="row" style="justify-content:center;padding:12px"><button class="btn sm" @click=${() => { u.dd.n += 500; update(); }}>Afficher ${n0(Math.min(500, rest))} lignes de plus (${n0(rest)} restantes)</button><span class="xs faint">L’impression contient toutes les lignes.</span></div>` : nothing}`
      : html`<div class="empty"><div class="ill">${icon('calculator', 's24')}</div><h3>Aucune estimation pour l’instant</h3><p>Il faut une colonne de valeur dans le fichier et, pour les devises, le taux de change ci-dessus.</p></div>`}
    </div>
  </div></div>`;
}

// ---- vue
export function workspaceView() {
  const o = current();
  if (!o) return html`<div class="ws"><div class="ws-head"><div class="skel" style="height:22px;width:300px"></div><div class="skel mt12" style="height:8px"></div></div></div>`;
  const u = o.ui, tab = u.tab;
  return html`<div class="ws">${head(o)}
    ${tab === 'classement' ? html`${tools(o)}<div class="ws-body ${u.sel >= 0 ? 'with-panel' : ''}" style="position:relative">${list(o)}${panel(o)}</div>`
      : tab === 'stats' || tab === 'controles' ? statsTab(o) : tab === 'synthese' ? syntheseTab(o) : droitsTab(o)}
  </div>`;
}

// ---- clavier
addEventListener('keydown', e => {
  if (e.defaultPrevented || S.route.name !== 'liste' || S.ui.modal || S.ui.palette || S.ui.drawer) return;
  const o = S.open[S.route.id];
  if (!o || o.ui.tab !== 'classement') return;
  const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'z' && !inField) { e.preventDefault(); doUndo(o); return; }
  if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); document.getElementById('ws-q')?.focus(); return; }
  if (inField) { if (e.key === 'Escape') e.target.blur(); return; }
  const i = sel(o);
  if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); move(o, 1); }
  else if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); move(o, -1); }
  else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); nextToCheck(o); }
  else if (e.key === 'Escape' && i >= 0) { o.ui.sel = -1; update(); }
  else if (e.key === 'Enter' && i >= 0) {
    const s = o.M.sol(i);
    if (s.c && o.M.stt(s) !== 'V') { e.preventDefault(); validate(o, i, s.c); nextToCheck(o, i); }
  } else if (/^[1-9]$/.test(e.key) && i >= 0) {
    const s = o.M.sol(i), j = +e.key - 1;
    if (s.q && s.g.by !== 'analyse' && s.q.op[j]) { e.preventDefault(); answer(o, i, j); }
  }
});

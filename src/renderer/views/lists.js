// Listes PPI : tableau des listes et assistant d'import (fichier Excel ou désignations collées).
import { html, nothing } from '../ui/lit.js';
import { icon, STATUTS } from '../ui/icons.js';
import { call } from '../api.js';
import { S, update, go, R } from '../state.js';
import { n0, ago, pl, compact, cut, cl, DEVISES } from '../ui/format.js';
import { menu, confirmBox, promptBox, ok, fail, busy, tipAt, tipOff } from '../ui/overlay.js';
import { readBook, readSheet, guessRoles, ROLES, defaultName } from '../ppi/excel-read.js';
import { index, createList, deleteList, renameList, duplicateList, valeurDA } from '../ppi/listes.js';
import { fichiersDoc } from '../ppi/documents.js';
import { printDoc } from '../ui/print.js';

export const listCount = () => index().length;
const ST = ['V', 'C', 'K', 'P', 'N'];

export function statusBar(C, thin = true) {
  const tot = ST.reduce((a, s) => a + (C?.[s] || 0), 0) || 1;
  return html`<div class="progress ${thin ? 'thin' : ''}" role="img" aria-label=${ST.map(s => `${STATUTS[s].t} ${C?.[s] || 0}`).join(', ')}>
    ${ST.filter(s => C?.[s]).map(s => html`<i class="c-${s}" style="flex:${C[s] / tot}" @mousemove=${e => tipAt(e, html`<b>${STATUTS[s].t}</b> : ${n0(C[s])} ligne${C[s] > 1 ? 's' : ''} (${Math.round(C[s] / tot * 100)} %)`)} @mouseleave=${tipOff}></i>`)}</div>`;
}
export const readyPct = C => { const t = ST.reduce((a, s) => a + (C?.[s] || 0), 0); return t ? Math.round(((C.V || 0) + (C.C || 0)) / t * 100) : 0; };

function rowMenu(e, x) {
  menu(e, [
    { label: 'Ouvrir', icon: 'eye', run: () => go('liste', { id: x.id }) },
    { label: 'Renommer', icon: 'pencil', run: async () => { const n = await promptBox({ title: 'Renommer la liste', label: 'Nom', value: x.nom, check: v => v ? '' : 'Indiquez un nom.' }); if (n) renameList(x.id, n).catch(fail); } },
    { label: 'Dupliquer', icon: 'copy', run: () => duplicateList(x.id).then(() => { ok('Liste dupliquée.'); update(); }).catch(fail) },
    '-',
    { label: 'Supprimer', icon: 'trash', danger: true, run: async () => {
      if (await confirmBox({ title: 'Supprimer la liste ?', text: `« ${x.nom} » et son fichier d’origine seront supprimés de ce poste. Les codes appris restent dans votre bibliothèque.`, ok: 'Supprimer', danger: true }))
        deleteList(x.id).then(() => ok('Liste supprimée.')).catch(fail);
    } },
  ]);
}

const LS = { q: '', tri: 'modifie' };
// valeur du fichier en dinars ; un taux manquant est signalé au lieu d'une somme fausse
function valDA(x) {
  const { da, manque } = valeurDA(x, R().valeurs.taux);
  if (da == null) return nothing;
  return manque.length ? html`<div class="xs nowrap" style="color:var(--warn-ink)" title="Saisissez le taux dans l’onglet Estimation DD ou dans Paramètres › Valeurs et devises">taux ${manque.join(', ')} à saisir</div>`
    : html`<div class="xs faint nowrap">${compact(da)} DA</div>`;
}
export function listsView() {
  const all = index();
  const q = LS.q.trim().toLowerCase();
  const L = all.filter(x => !q || (x.nom + ' ' + (x.fichier || '') + ' ' + (x.periode || '')).toLowerCase().includes(q))
    .sort((a, b) => LS.tri === 'nom' ? a.nom.localeCompare(b.nom) : LS.tri === 'avancement' ? readyPct(a.counts) - readyPct(b.counts) : b.modifie - a.modifie);
  const T = { V: 0, C: 0, K: 0, P: 0, N: 0, lignes: 0 };
  for (const x of all) { T.lignes += x.lignes || 0; for (const s of ST) T[s] += x.counts?.[s] || 0; }
  const enCours = all.filter(x => readyPct(x.counts) < 100).length;
  const print = () => printDoc('Statistiques par fichier', fichiersDoc(L, R(), { ...S.info, tarifEdition: S.T.edition }));
  const nb = (n, cls) => n ? html`<span class="chip ${cls}">${n0(n)}</span>` : html`<span class="faint">0</span>`;
  return html`<div class="page">
    <div class="page-h"><div class="t"><h1>Listes PPI</h1><p>Chaque liste correspond à un fichier importé. Les chiffres de chaque fichier sont à droite ; cliquez sur une liste pour la traiter.</p></div>
      ${all.length ? html`<button class="btn" @click=${print} data-test="lists-print">${icon('printer', 's16')}Imprimer les statistiques</button>` : nothing}
      <button class="btn primary" @click=${() => go('import')} data-test="new-list">${icon('upload', 's16')}Importer un fichier</button></div>
    ${all.length ? html`<div class="kpis lists-kpis">
      <div class="card kpi"><div class="lbl"><span class="ico">${icon('sheet', 's16')}</span>Fichiers</div><div class="val">${n0(all.length)}</div><div class="sub">${pl(enCours, 'en traitement', 'en traitement')}</div></div>
      <div class="card kpi"><div class="lbl"><span class="ico">${icon('lists', 's16')}</span>Lignes</div><div class="val">${n0(T.lignes)}</div><div class="sub">tous fichiers confondus</div></div>
      <div class="card kpi"><div class="lbl"><span class="ico green">${icon('checks', 's16')}</span>Prêtes</div><div class="val">${n0(T.V + T.C)}</div><div class="sub">${readyPct(T)} % des lignes</div></div>
      <div class="card kpi"><div class="lbl"><span class="ico amber">${icon('eye', 's16')}</span>À vérifier</div><div class="val">${n0(T.K + T.P)}</div><div class="sub">à confirmer ou à préciser</div></div>
      <div class="card kpi"><div class="lbl"><span class="ico">${icon('alertc', 's16')}</span>Sans code</div><div class="val">${n0(T.N)}</div><div class="sub">désignations à compléter</div></div>
    </div>
    <div class="card mt16">
      <div class="card-h"><div class="search grow" style="max-width:420px">${icon('search', 's16')}<input class="input sm" placeholder="Rechercher une liste" .value=${LS.q} @input=${e => { LS.q = e.target.value; update(); }}></div>
        <span class="sp"></span><span class="small muted">Trier par</span>
        <div class="seg">${[['modifie', 'Récentes'], ['nom', 'Nom'], ['avancement', 'À finir']].map(([k, t]) => html`<button aria-pressed=${LS.tri === k} @click=${() => { LS.tri = k; update(); }}>${t}</button>`)}</div></div>
      <div class="list-card lists-row lists-head"><span>Liste</span><span>Avancement</span><span class="r">Lignes</span><span class="r">Prêtes</span><span class="r">À vérifier</span><span class="r">Sans code</span><span>Modifiée</span><span></span></div>
      ${L.map(x => { const c = x.counts || {}; return html`<div class="list-card lists-row" @click=${() => go('liste', { id: x.id })} data-list=${x.id}>
        <div class="row gap12"><span class="ic">${icon('sheet')}</span><div style="overflow:hidden"><div class="strong ellipsis">${x.nom}</div>
          <div class="xs faint ellipsis">${x.fichier || 'Saisie directe'}${x.periode ? ` · ${x.periode}` : ''}${x.sous ? ` · ${pl(x.sous, 'sous-position', 'sous-positions')}` : ''}${x.exporte ? ` · exportée ${ago(x.exporte)}` : ''}</div></div></div>
        <div><div class="row small"><span class="strong">${readyPct(c)} %</span><span class="faint">prêtes</span></div>${statusBar(c)}</div>
        <div class="r small"><b class="num">${n0(x.lignes)}</b>${valDA(x)}</div>
        <div class="r small num">${nb((c.V || 0) + (c.C || 0), 'green')}</div>
        <div class="r small num">${nb((c.K || 0) + (c.P || 0), 'amber')}</div>
        <div class="r small num">${nb(c.N || 0, 'red')}</div>
        <div class="small muted">${ago(x.modifie)}</div>
        <button class="btn ghost icon sm" aria-label="Actions" @click=${e => { e.stopPropagation(); rowMenu(e, x); }}>${icon('more')}</button>
      </div>`; })}
      ${!L.length ? html`<div class="empty"><h3>Aucune liste ne correspond</h3></div>` : nothing}
    </div>` : html`<div class="card"><div class="empty"><div class="ill">${icon('sheet', 's24')}</div><h3>Aucune liste pour l’instant</h3>
      <p>Importez le fichier Excel de vos besoins : désignations, quantités, valeurs. Le logiciel propose une position et une sous-position pour chaque article.</p>
      <button class="btn primary" @click=${() => go('import')}>${icon('upload', 's16')}Importer un fichier</button></div></div>`}
  </div>`;
}

// ---- assistant d'import
const I = { step: 'fichier', file: null, book: null, sheet: '', data: null, map: null, nom: '', periode: '', devise: 'EUR', drag: false, err: '', paste: '' };
export const resetImport = () => Object.assign(I, { step: 'fichier', file: null, book: null, sheet: '', data: null, map: null, nom: '', periode: '', err: '', paste: '' });

function periodeDefaut() {
  const d = new Date(), y = d.getFullYear(), m = d.getMonth();
  return m >= 9 ? `S1 ${y + 1}` : m >= 3 ? `S2 ${y}` : `S1 ${y}`;
}
async function loadFile(file) {
  try {
    I.err = '';
    const { wb, ext, sheets } = readBook(file.bytes, file.name);
    if (!sheets.length) throw new Error('Ce classeur ne contient aucune donnée.');
    Object.assign(I, { file: { ...file, ext }, book: wb, nom: defaultName(file.name), periode: I.periode || periodeDefaut(), devise: R().valeurs.devise || 'EUR' });
    // feuille qui contient le plus de lignes remplies
    const best = sheets.map(s => [s, readSheet(wb, s)]).sort((a, b) => b[1].rows.length - a[1].rows.length)[0];
    pickSheet(best[0], best[1]);
  } catch (e) { I.err = 'Lecture impossible : ' + (e.message || e); }
  update();
}
function pickSheet(name, data) {
  I.sheet = name;
  I.data = data || readSheet(I.book, name);
  I.map = guessRoles(I.data.head, I.data.rows);
  I.step = 'colonnes';
}
async function pickFile() {
  try { const f = await call('fs:open', { kind: 'excel' }); if (f) await loadFile(f); } catch (e) { fail(e); }
}
async function onDrop(e) {
  e.preventDefault(); I.drag = false;
  const f = e.dataTransfer?.files?.[0];
  if (!f) return update();
  if (!/\.(xlsx|xlsm|xls|csv)$/i.test(f.name)) { I.err = 'Déposez un fichier Excel (.xlsx, .xlsm, .xls) ou CSV.'; return update(); }
  await loadFile({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
}
const roleOf = j => { const m = I.map; for (const [k] of ROLES) if (k === 'ext' ? m.ext.includes(j) : m[k] === j) return k; return ''; };
function setRole(j, k) {
  const m = I.map;
  for (const [r] of ROLES) { if (r === 'ext') m.ext = m.ext.filter(x => x !== j); else if (m[r] === j) m[r] = -1; }
  if (k === 'ext') m.ext.push(j); else if (k) { if (m[k] >= 0 && k !== 'ext') m[k] = -1; m[k] = j; }
  update();
}
const ROLE_CLASS = { desc: 'on1', ext: 'on2', qte: 'on3', valeur: 'on4', pu: 'on4', pos: 'on2', sous: 'on2' };

async function launch() {
  const d = I.data, m = I.map;
  if (!(m.desc >= 0)) { I.err = 'Indiquez la colonne des désignations.'; return update(); }
  if (!I.nom.trim()) { I.err = 'Donnez un nom à la liste.'; return update(); }
  try {
    const { o, fc } = await busy('Classement de la liste en cours…', async () => {
      await new Promise(r => setTimeout(r, 30));
      return createList({ nom: I.nom.trim(), fichier: I.file?.name || '', ext: I.file?.ext || '', sheet: I.sheet, head: d.head, rows: d.rows, rn: d.rn, hr: d.hr, c0: d.c0, width: d.width, map: m, periode: I.periode, devise: I.devise, bytes: I.file?.bytes });
    });
    const C = o.M.counts(), n = o.M.idx().length;
    ok(`${pl(n, 'ligne classée', 'lignes classées')} : ${n0(C.V + C.C)} prêtes, ${n0(C.K + C.P + C.N)} à vérifier.${fc.sous ? ` ${pl(fc.sous, 'code repris', 'codes repris')} du fichier.` : ''}`, { title: 'Liste importée' });
    resetImport();
    go('liste', { id: o.id });
  } catch (e) { fail(e); }
}
function fromPaste() {
  const lines = I.paste.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!lines.length) { I.err = 'Collez au moins une désignation.'; return update(); }
  const rows = lines.map(l => { const c = l.split('\t'); return [c[0], c[1] ?? '', c[2] ?? '']; });
  I.file = null;
  I.data = { head: ['Désignation', 'Quantité', 'Unité'], rows, rn: rows.map((_, i) => i + 2), hr: 1, c0: 0, width: 3 };
  I.map = { desc: 0, ext: [], qte: rows.some(r => r[1]) ? 1 : -1, unite: rows.some(r => r[2]) ? 2 : -1, pu: -1, valeur: -1, devise: -1, origine: -1, fournisseur: -1, pos: -1, sous: -1 };
  I.nom = I.nom || `Saisie du ${new Date().toLocaleDateString('fr-FR')}`;
  I.periode = I.periode || periodeDefaut();
  I.step = 'colonnes';
  update();
}

export function importView() {
  return html`<div class="page">
    <div class="crumbs"><button @click=${() => go('listes')}>Listes PPI</button>${icon('chevR', 's14')}<span>Nouvelle liste</span></div>
    <div class="page-h mt8"><div class="t"><h1>Importer une liste</h1><p>Le fichier n’est jamais modifié : vos exports en sont des copies complétées.</p></div></div>
    ${I.step === 'fichier' ? stepFile() : stepColumns()}
  </div>`;
}
function stepFile() {
  return html`<div class="grid2" style="grid-template-columns:1.4fr 1fr">
    <div class="drop ${I.drag ? 'on' : ''}" @dragover=${e => { e.preventDefault(); if (!I.drag) { I.drag = true; update(); } }} @dragleave=${() => { I.drag = false; update(); }} @drop=${onDrop}>
      <div class="big">${icon('upload', 's24')}</div>
      <h2>Déposez votre fichier Excel ici</h2>
      <p class="muted mt8">Formats acceptés : .xlsx, .xlsm, .xls et .csv. La ligne d’en-tête et les colonnes sont reconnues automatiquement.</p>
      <button class="btn primary lg mt20" @click=${pickFile} data-test="pick">${icon('folder', 's16')}Choisir un fichier</button>
      ${I.err ? html`<p class="err mt16">${I.err}</p>` : nothing}
    </div>
    <div class="card pad"><h3>Ou collez vos désignations</h3><p class="small muted mt4">Une désignation par ligne. Vous pouvez coller trois colonnes depuis Excel : désignation, quantité, unité.</p>
      <textarea class="textarea mt12" rows="9" placeholder=${'Groupe électrogène diesel 250 kVA\tt2\tU\nCâble cuivre 3x2,5 mm²\t500\tm'} .value=${I.paste} @input=${e => { I.paste = e.target.value; I.err = ''; update(); }} data-test="paste"></textarea>
      <button class="btn mt12" @click=${fromPaste} data-test="paste-go">${icon('wand', 's16')}Continuer</button></div>
  </div>`;
}
function stepColumns() {
  const d = I.data, m = I.map, prev = d.rows.slice(0, 12);
  const goods = d.rows.filter(r => /\p{L}{2}/u.test(String(r[m.desc] ?? ''))).length;
  const sheets = I.book ? I.book.SheetNames.filter(n => I.book.Sheets[n]?.['!ref']) : [];
  return html`<div class="card">
    <div class="card-h">${icon('sheet')}<h3>${I.file?.name || 'Désignations collées'}</h3>
      ${sheets.length > 1 ? html`<label class="row small">Feuille<select class="select sm" style="width:200px" @change=${e => { pickSheet(e.target.value); update(); }}>${sheets.map(s => html`<option ?selected=${s === I.sheet}>${s}</option>`)}</select></label>` : nothing}
      <button class="btn ghost sm" @click=${() => { resetImport(); update(); }}>Changer de fichier</button></div>
    <div class="card-b">
      <div class="form-grid" style="grid-template-columns:2fr 1fr 1fr">
        <label class="field"><span>Nom de la liste</span><input class="input" .value=${I.nom} @input=${e => { I.nom = e.target.value; update(); }} data-test="list-name"></label>
        <label class="field"><span>Période du programme</span><input class="input" .value=${I.periode} placeholder="S1 2027" @input=${e => { I.periode = e.target.value; update(); }}></label>
        <label class="field"><span>Devise des prix du fichier</span><select class="select" title="Utilisée pour les lignes sans devise indiquée. Les montants sont ensuite affichés en DA." data-test="import-devise" @change=${e => { I.devise = e.target.value; }}>${DEVISES.map(c => html`<option value=${c} ?selected=${c === I.devise}>${c === 'DZD' ? 'DA (dinar algérien)' : c}</option>`)}</select></label>
      </div>
      <p class="xs faint mt8">Les montants sont affichés en dinars (DA). Si vos prix sont déjà en dinars, choisissez « DA » ; sinon le taux du jour se saisit dans l’onglet Estimation DD.</p>
      <div class="row mt20"><h3 class="grow">Colonnes reconnues</h3><span class="small muted">${pl(d.rows.length, 'ligne', 'lignes')} · ${pl(goods, 'article', 'articles')} · en-tête ${d.hr ? `ligne ${d.hr}` : 'absent'}</span></div>
      <p class="small muted mt4">Vérifiez le rôle de chaque colonne. Seule la désignation est indispensable ; les précisions techniques (type, puissance…) améliorent le classement.</p>
      <div class="map-grid mt12"><table><thead><tr>${d.head.map((h, j) => html`<th class=${ROLE_CLASS[roleOf(j)] || ''}>
        <div class="ellipsis" title=${h}>${cut(h, 34)}</div>
        <select class="select" aria-label=${`Rôle de la colonne ${h}`} data-col=${j} @change=${e => setRole(j, e.target.value)}>
          <option value="" ?selected=${!roleOf(j)}>Ignorer</option>${ROLES.map(([k, t]) => html`<option value=${k} ?selected=${roleOf(j) === k}>${t}</option>`)}
        </select></th>`)}</tr></thead>
      <tbody>${prev.map(r => html`<tr>${d.head.map((_, j) => html`<td class=${ROLE_CLASS[roleOf(j)] || ''} title=${String(r[j] ?? '')}>${String(r[j] ?? '')}</td>`)}</tr>`)}</tbody></table></div>
      ${m.sous >= 0 || m.pos >= 0 ? html`<div class="banner blue mt16">${icon('info')}<span>Les codes déjà présents dans votre fichier seront repris s’ils existent dans le tarif. Les autres lignes seront classées automatiquement.</span></div>` : nothing}
      ${I.err ? html`<p class="err mt12">${I.err}</p>` : nothing}
    </div>
    <div class="mf" style="display:flex;gap:10px;justify-content:flex-end;padding:16px 20px;border-top:1px solid var(--border);background:var(--surface-2);border-radius:0 0 12px 12px">
      <button class="btn" @click=${() => { resetImport(); go('listes'); }}>Annuler</button>
      <button class="btn primary lg" @click=${launch} data-test="launch">${icon('sparkles', 's16')}Classer ${pl(goods, 'article', 'articles')}</button>
    </div>
  </div>`;
}

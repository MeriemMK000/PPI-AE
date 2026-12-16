// Annuaire tarifaire : recherche par mot, terme courant ou code ; navigation par section, chapitre, position ; fiche détaillée.
import * as XLSX from 'xlsx';
import { html, nothing } from '../ui/lit.js';
import { icon } from '../ui/icons.js';
import { call } from '../api.js';
import { S, update, go, saveDoc } from '../state.js';
import { n0, pl, code, cut } from '../ui/format.js';
import { drawer, closeDrawer, ok, fail } from '../ui/overlay.js';
import { nom, fiche, rate, tva, copyCode, pathLine } from '../ui/tarif.js';
import { otherTaxes, formalities, rateLabel, dapsOf } from '../ppi/duties.js';

const A = { q: '', sec: '', ch: '', h: '', dd: '', tva: '', f: '', daps: false, fav: false, n: 60, last: null };
const isFav = c => !!S.docs.favoris?.[c];
function toggleFav(c) {
  const F = S.docs.favoris;
  if (F[c]) delete F[c]; else F[c] = Date.now();
  saveDoc('favoris'); update();
}

function applyRoute() {
  const r = S.route, k = JSON.stringify(r);
  if (A.last === k) return;
  A.last = k;
  if (r.q != null) { Object.assign(A, { q: r.q, sec: '', ch: '', h: '', n: 60 }); }
  if (r.code) { const row = S.E.at(r.code); if (row) { A.h = r.code.slice(0, 4); A.ch = String(+r.code.slice(0, 2)); A.q = ''; requestAnimationFrame(() => openFiche(row)); } }
}

const keep = r => {
  const c = +r[0].slice(0, 2), s = A.sec !== '' ? S.E.SEC[A.sec] : null;
  return (!s || (c >= s[2] && c <= s[3])) && (!A.ch || c === +A.ch) && (!A.h || r[0].slice(0, 4) === A.h)
    && (!A.dd || r[5] === A.dd) && (!A.tva || r[6] === A.tva) && (!A.f || formalities(r).some(f => f.k === A.f))
    && (!A.daps || dapsOf(r)) && (!A.fav || isFav(r[0]));
};

export function openFiche(r) {
  const E = S.E, c = r[0], ch = +c.slice(0, 2), note = S.T.notes?.[ch] || S.T.notes?.[String(ch)];
  const P = S.docs.notesPerso;
  const sib = E.R.filter(x => x[10] === r[10] && x !== r).slice(0, 40);
  drawer({
    label: `Fiche ${c}`,
    view: () => html`<div class="dh"><div class="grow"><div class="label">Sous-position</div><div class="row mt4">${code(c, 'big')}${copyCode(c)}</div></div>
        <button class="btn ghost icon sm" aria-label=${isFav(c) ? 'Retirer des favoris' : 'Ajouter aux favoris'} @click=${() => toggleFav(c)}>${icon('star', isFav(c) ? 's20 fav' : 's20')}</button>
        <button class="btn ghost icon sm" aria-label="Fermer" @click=${closeDrawer}>${icon('x')}</button></div>
      <div class="db">
        <div><div class="strong" style="font-size:16px">${nom(r)}</div><div class="mt8">${pathLine(r)}</div>
          <div class="row wrap mt8"><span class="chip">Chapitre ${ch} · ${cut(E.D.ch[ch] || '', 60)}</span><span class="chip">Position ${c.slice(0, 2)}.${c.slice(2, 4)}</span></div></div>
        ${fiche(r)}
        <div class="row"><button class="btn sm" @click=${() => { closeDrawer(); go('simulateur', { code: c }); }}>${icon('calculator', 's16')}Simuler les droits</button>
          <button class="btn sm" @click=${() => { call('clip:write', { text: `${c} – ${nom(r)} (DD ${rateLabel(r[5])}, TVA ${rateLabel(r[6])})` }); ok('Fiche copiée.'); }}>${icon('clipboard', 's16')}Copier le résumé</button></div>
        <label class="field"><span>Note personnelle</span><textarea class="textarea" rows="3" placeholder="Conseil du transitaire, document à prévoir…" .value=${P[c] || ''}
          @change=${e => { const v = e.target.value.trim(); if (v) P[c] = v; else delete P[c]; saveDoc('notesPerso'); }}></textarea></label>
        ${sib.length ? html`<div><div class="label">Dans la même position (${E.D.h[r[10]][0]})</div>
          <div class="col mt8" style="gap:0">${sib.map(x => html`<button class="tree-item" @click=${() => openFiche(x)}><b>${x[0]}</b><span class="grow small">${nom(x)}</span>${rate(x[5])}</button>`)}</div></div>` : nothing}
        ${note ? html`<details><summary class="strong" style="cursor:pointer">Notes de section et de chapitre</summary><div class="notes mt8">${note}</div></details>` : nothing}
      </div>`,
  });
}

function equiv(F, q) {
  const inf = F?.inf || [];
  if (!inf.length) return nothing;
  return html`<div class="eq mt12">${inf.map(x => html`<div>« ${x.w} » ${x.k === 'ortho' ? html`ne figure pas tel quel dans le tarif. Recherche faite avec : ${x.a.slice(0, 4).map(a => html`<button class="chip btnlike" @click=${() => { A.q = q.replace(new RegExp(x.w, 'i'), a); update(); }}>${a}</button> `)}`
    : x.k === 'ignore' ? 'ne figure pas dans le tarif et n’a pas été pris en compte.' : html`est désigné dans le tarif par : <b>${x.a.slice(0, 3).join(', ')}</b>.`}</div>`)}</div>`;
}

function exportResults(rows) {
  const ab = S.E.D.ab;
  const aoa = [['Sous-position', 'Désignation', 'Position', 'U.Q.N', 'D.D', 'T.V.A', 'Autres taxes', 'Formalités']];
  for (const r of rows) aoa.push([r[0], nom(r), S.E.D.h[r[10]][1], r[3], rateLabel(r[5]), rateLabel(r[6]), otherTaxes(r, ab).map(t => t.k + (t.p ? ` ${t.p} %` : '')).join(', '), formalities(r, ab).map(f => f.k).join(', ')]);
  const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = [{ wch: 15 }, { wch: 60 }, { wch: 50 }, { wch: 7 }, { wch: 8 }, { wch: 8 }, { wch: 18 }, { wch: 18 }];
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Tarif');
  call('fs:save', { name: `Recherche tarif ${A.q || ''}`.trim() + '.xlsx', bytes: new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })), kind: 'xlsx' })
    .then(f => f && ok('Résultats exportés.')).catch(fail);
}

function resRow(r) {
  const F = formalities(r), T = otherTaxes(r);
  return html`<div class="res-row" @click=${() => openFiche(r)} data-code=${r[0]}>
    <span>${code(r[0])}</span>
    <span class="d"><b class="clamp2">${nom(r)}</b><small class="ellipsis">${S.E.D.h[r[10]][1]}</small></span>
    <span>${rate(r[5])}</span><span>${tva(r[6])}</span>
    <span class="row wrap gap4">${T.map(t => html`<span class="chip ${t.k === 'DAPS' ? 'red' : ''}" title=${t.t}>${t.k}${t.p ? ` ${t.p} %` : ''}</span>`)}${F.slice(0, 3).map(f => html`<span class="chip" title=${f.t}>${f.k}</span>`)}</span>
    <button class="btn ghost icon sm" aria-label="Favori" @click=${e => { e.stopPropagation(); toggleFav(r[0]); }}>${icon('star', isFav(r[0]) ? 's16 fav' : 's16')}</button>
  </div>`;
}

function browse() {
  const E = S.E;
  if (A.h) {
    const rows = E.R.filter(r => r[0].slice(0, 4) === A.h && keep(r)), hh = E.D.h[E.HI.get(A.h)];
    let last = '';
    return html`<div class="card mt16"><div class="card-h"><div class="grow"><div class="crumbs" style="margin:0"><button @click=${() => { A.h = ''; update(); }}>Chapitre ${A.ch}</button></div>
      <h3 class="mt4">${A.h} · ${hh?.[1]}</h3></div><span class="small muted">${pl(rows.length, 'sous-position', 'sous-positions')}</span></div>
      ${rows.map(r => { const p = E.path(r).join(' › '), g = p !== last ? html`<div class="tgroup">${p || hh?.[1]}</div>` : nothing; last = p; return html`${g}${resRow(r)}`; })}</div>`;
  }
  if (A.ch) {
    const ch = +A.ch, H = E.D.h.filter(h => +h[0].slice(0, 2) === ch);
    return html`<div class="card mt16"><div class="card-h"><div class="grow"><div class="crumbs" style="margin:0"><button @click=${() => { A.ch = ''; update(); }}>${A.sec !== '' ? `Section ${E.SEC[A.sec][0]}` : 'Toutes les sections'}</button></div>
      <h3 class="mt4">Chapitre ${ch} · ${E.D.ch[ch]}</h3></div>${S.T.notes?.[ch] ? html`<button class="btn sm" @click=${() => openNotes(ch)}>${icon('filetext', 's16')}Notes du chapitre</button>` : nothing}</div>
      ${H.map(h => html`<button class="tree-item" @click=${() => { A.h = h[0]; update(); }}><b>${h[0]}</b><span class="grow">${h[1]}</span><span class="xs faint">${n0(E.R.filter(r => r[0].startsWith(h[0])).length)}</span></button>`)}</div>`;
  }
  if (A.sec !== '') {
    const s = E.SEC[A.sec], C = Object.keys(E.D.ch).map(Number).filter(c => c >= s[2] && c <= s[3]);
    return html`<div class="card mt16"><div class="card-h"><div class="grow"><div class="crumbs" style="margin:0"><button @click=${() => { A.sec = ''; update(); }}>Toutes les sections</button></div>
      <h3 class="mt4">Section ${s[0]} · ${s[1]}</h3></div></div>
      ${C.map(c => html`<button class="tree-item" @click=${() => { A.ch = String(c); update(); }}><b>Ch. ${String(c).padStart(2, '0')}</b><span class="grow">${E.D.ch[c]}</span></button>`)}</div>`;
  }
  const favs = Object.keys(S.docs.favoris || {}).map(c => E.at(c)).filter(Boolean);
  return html`${favs.length ? html`<div class="card mt16"><div class="card-h">${icon('star', 's16 fav')}<h3>Vos favoris</h3></div>${favs.slice(0, 8).map(resRow)}</div>` : nothing}
    <h3 class="mt24">Parcourir par section</h3>
    <div class="secs mt12">${E.SEC.map((s, i) => html`<button class="sec" @click=${() => { A.sec = String(i); update(); }}><span class="n">${s[0]}</span><span><b>${s[1]}</b><small>Chapitres ${s[2]} à ${s[3]}</small></span></button>`)}</div>`;
}
function openNotes(ch) {
  drawer({ label: 'Notes', view: () => html`<div class="dh"><h3 class="grow">Notes · chapitre ${ch}</h3><button class="btn ghost icon sm" aria-label="Fermer" @click=${closeDrawer}>${icon('x')}</button></div><div class="db"><div class="notes" style="max-height:none">${S.T.notes[ch]}</div></div>` });
}

export function annuaireView() {
  applyRoute();
  const E = S.E, q = A.q.trim(), filt = A.dd || A.tva || A.f || A.daps || A.fav;
  const F = q ? E.find(q) : null;
  const rows = q || filt ? (F ? F.l : E.R).filter(keep) : null;
  const FORM = ['C.C', 'A.P.I', 'V.T.I', 'I.S.V', 'D.S.V', 'V.P.H', 'C.P.O', 'A.O.A', 'V.I.M', 'A.A.M', 'H.I.E.T', 'A.I.E.M', 'A.I.E.S'];
  return html`<div class="page">
    <div class="hero-search">
      <h1>Annuaire tarifaire</h1><p class="muted mt4">${n0(E.R.length)} sous-positions · ${S.T.edition}. Cherchez par mot courant (« frigo », « groupe électrogène »), terme technique ou code.</p>
      <div class="search lg mt16">${icon('search')}<input class="input" placeholder="Ex. câble cuivre, 8502, onduleur 3 kVA…" .value=${A.q} autofocus data-test="an-q"
        @input=${e => { A.q = e.target.value; A.n = 60; update(); }}></div>
      <div class="filters mt12">
        <select class="select" aria-label="Section" @change=${e => { A.sec = e.target.value; A.ch = ''; A.h = ''; update(); }}><option value="">Toutes les sections</option>${E.SEC.map((s, i) => html`<option value=${i} ?selected=${A.sec === String(i)}>${s[0]} · ${cut(s[1], 40)}</option>`)}</select>
        <select class="select" aria-label="Chapitre" @change=${e => { A.ch = e.target.value; A.h = ''; update(); }}><option value="">Tous les chapitres</option>${Object.keys(E.D.ch).filter(c => A.sec === '' || (+c >= E.SEC[A.sec][2] && +c <= E.SEC[A.sec][3])).map(c => html`<option value=${c} ?selected=${A.ch === c}>${String(c).padStart(2, '0')} · ${cut(E.D.ch[c], 40)}</option>`)}</select>
        <select class="select" aria-label="Droit de douane" @change=${e => { A.dd = e.target.value; update(); }}><option value="">D.D : tous</option>${['ex', '5', '15', '30', '60'].map(v => html`<option value=${v} ?selected=${A.dd === v}>D.D ${rateLabel(v)}</option>`)}</select>
        <select class="select" aria-label="TVA" @change=${e => { A.tva = e.target.value; update(); }}><option value="">TVA : toutes</option>${['ex', '9', '19'].map(v => html`<option value=${v} ?selected=${A.tva === v}>TVA ${rateLabel(v)}</option>`)}</select>
        <select class="select" aria-label="Formalité" @change=${e => { A.f = e.target.value; update(); }}><option value="">Formalité : toutes</option>${FORM.map(v => html`<option value=${v} ?selected=${A.f === v}>${v}</option>`)}</select>
        <label class="check small"><input type="checkbox" .checked=${A.daps} @change=${e => { A.daps = e.target.checked; update(); }}>Soumis au DAPS</label>
        <label class="check small"><input type="checkbox" .checked=${A.fav} @change=${e => { A.fav = e.target.checked; update(); }}>Favoris</label>
        ${q || filt || A.sec !== '' || A.ch ? html`<button class="btn ghost sm" @click=${() => { Object.assign(A, { q: '', sec: '', ch: '', h: '', dd: '', tva: '', f: '', daps: false, fav: false }); update(); }}>Réinitialiser</button>` : nothing}
      </div>
      ${equiv(F, q)}
    </div>
    ${rows ? html`<div class="card mt16" data-test="an-results">
      <div class="card-h"><h3>${pl(rows.length, 'sous-position', 'sous-positions')}</h3>${F?.loose ? html`<span class="chip amber">Résultats approchés</span>` : nothing}
        ${rows.length ? html`<button class="btn sm" @click=${() => exportResults(rows)}>${icon('download', 's16')}Exporter</button>` : nothing}</div>
      <div class="res-row" style="cursor:default;background:var(--surface-2);padding-top:8px;padding-bottom:8px"><span class="xs faint strong">CODE</span><span class="xs faint strong">DÉSIGNATION</span><span class="xs faint strong">D.D</span><span class="xs faint strong">TVA</span><span class="xs faint strong">TAXES ET FORMALITÉS</span><span></span></div>
      ${rows.slice(0, A.n).map(resRow)}
      ${rows.length > A.n ? html`<div style="padding:14px"><button class="btn block" @click=${() => { A.n += 100; update(); }}>Afficher plus de résultats (${n0(rows.length - A.n)} restants)</button></div>` : nothing}
      ${!rows.length ? html`<div class="empty"><div class="ill">${icon('search', 's24')}</div><h3>Aucune sous-position</h3><p>Essayez un terme plus général, un synonyme ou les premiers chiffres du code.</p></div>` : nothing}
    </div>` : browse()}
  </div>`;
}

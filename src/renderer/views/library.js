// Bibliothèque de capitalisation : désignations validées et leur code, reprises automatiquement dans les listes suivantes.
import * as XLSX from 'xlsx';
import { html, nothing } from '../ui/lit.js';
import { icon } from '../ui/icons.js';
import { call } from '../api.js';
import { S, update, go, lib, journal } from '../state.js';
import { n0, pl, code, cut, ago, date } from '../ui/format.js';
import { ok, fail, warn, confirmBox, modal } from '../ui/overlay.js';
import { nom, codeFinder } from '../ui/tarif.js';
import { readBook, readSheet, guessRoles } from '../ppi/excel-read.js';

const B = { q: '', ch: '', src: '', tri: 'recent', n: 100, last: null };
const SRC = { vous: 'Validée par vous', fichier: 'Reprise d’un fichier', reponse: 'Vos réponses', import: 'Importée' };

function entries() {
  const E = S.E, q = E.nz(B.q);
  return Object.entries(S.docs.bibliotheque || {}).filter(([k, e]) => e.c && (!q || k.includes(q) || e.c.replace(/\./g, '').startsWith(q.replace(/\s/g, '')))
    && (!B.ch || e.c.startsWith(B.ch)) && (!B.src || (e.by || 'vous') === B.src))
    .sort((a, b) => B.tri === 'az' ? a[1].d.localeCompare(b[1].d) : B.tri === 'code' ? a[1].c.localeCompare(b[1].c) : B.tri === 'usage' ? (b[1].n || 1) - (a[1].n || 1) : b[1].t - a[1].t);
}
const touched = () => { lib.changed(); for (const o of Object.values(S.open)) { o.M.relearn(); o.vc = null; } update(); };

async function edit(k, e) {
  const st = { q: '' };
  const c = await modal({
    title: 'Modifier le code retenu', ic: 'pencil', size: 'wide', s: st,
    body: m => html`<p class="strong">${e.d}</p><p class="small muted mt4">Code actuel : ${code(e.c)} ${nom(S.E.at(e.c) || [])}</p>
      <div class="mt16">${codeFinder(m.s, cc => m.close(cc), { limit: 10 })}</div>`,
    foot: m => html`<button class="btn" @click=${() => m.close(null)}>Annuler</button>`,
  });
  if (!c) return;
  S.docs.bibliotheque[k] = { ...e, c, t: Date.now(), by: 'vous' };
  touched();
  ok(`Code ${c} retenu pour « ${cut(e.d, 60)} ».`);
}
async function remove(k, e) {
  if (!await confirmBox({ title: 'Oublier cette désignation ?', text: `« ${cut(e.d, 120)} » ne sera plus reprise automatiquement. Les listes déjà exportées ne changent pas.`, ok: 'Oublier', danger: true })) return;
  S.docs.bibliotheque[k] = { ...e, c: '', t: Date.now() };
  touched();
}
function exportLib() {
  const aoa = [['Désignation', 'Sous-position', 'Libellé du tarif', 'Retenue le', 'Utilisations', 'Liste d’origine']];
  for (const [, e] of entries()) { const r = S.E.at(e.c); aoa.push([e.d, e.c, r ? nom(r) : '', date(e.t), e.n || 1, e.s || '']); }
  const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = [{ wch: 60 }, { wch: 15 }, { wch: 60 }, { wch: 12 }, { wch: 12 }, { wch: 30 }];
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Bibliothèque');
  call('fs:save', { name: 'Bibliothèque de classement.xlsx', bytes: new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })), kind: 'xlsx' }).then(f => f && ok('Bibliothèque exportée.')).catch(fail);
}
// import : une colonne désignation et une colonne sous-position (10 chiffres)
async function importLib() {
  try {
    const f = await call('fs:open', { kind: 'excel' });
    if (!f) return;
    const { wb, sheets } = readBook(f.bytes, f.name), d = readSheet(wb, sheets[0]), m = guessRoles(d.head, d.rows);
    if (!(m.desc >= 0) || !(m.sous >= 0)) return warn('Le fichier doit contenir une colonne de désignations et une colonne de sous-positions à 10 chiffres.');
    const E = S.E, ME = S.docs.bibliotheque, t = Date.now();
    let n = 0, bad = 0;
    for (const r of d.rows) {
      const desc = String(r[m.desc] ?? '').trim(), ext = m.ext.map(j => String(r[j] ?? '').trim()).filter(Boolean).join(' · ');
      let s = String(r[m.sous] ?? '').replace(/\D/g, '');
      if (s.length === 9) s = '0' + s;
      const c = s.length === 10 ? `${s.slice(0, 4)}.${s.slice(4, 6)}.${s.slice(6, 8)}.${s.slice(8)}` : '';
      if (!desc || !E.BY.has(c)) { if (desc) bad++; continue; }
      ME[E.nz(desc + ' ' + ext)] = { d: (desc + ' ' + ext).trim().slice(0, 400), ...(ext ? { dd: desc.slice(0, 400) } : {}), c, t, n: 1, s: f.name, by: 'import' };
      n++;
    }
    touched();
    journal('bib', `${n} désignations importées dans la bibliothèque`);
    ok(`${pl(n, 'désignation importée', 'désignations importées')}.${bad ? ` ${pl(bad, 'ligne ignorée', 'lignes ignorées')} (code absent du tarif).` : ''}`);
  } catch (e) { fail(e); }
}

export function libraryView() {
  if (S.route.q != null && B.last !== S.route.q) { B.q = S.route.q; B.last = S.route.q; }
  const all = Object.values(S.docs.bibliotheque || {}).filter(e => e.c), L = entries();
  const used = all.reduce((a, e) => a + (e.n || 1), 0), codes = new Set(all.map(e => e.c)).size;
  const chs = [...new Set(all.map(e => e.c.slice(0, 2)))].sort();
  return html`<div class="page">
    <div class="page-h"><div class="t"><h1>Bibliothèque de capitalisation</h1><p>Chaque code que vous validez est retenu ici et repris automatiquement dans vos listes suivantes, y compris pour les désignations proches.</p></div>
      <button class="btn" @click=${importLib}>${icon('upload', 's16')}Importer</button><button class="btn" ?disabled=${!all.length} @click=${exportLib}>${icon('download', 's16')}Exporter</button></div>
    <div class="kpis" style="grid-template-columns:repeat(3,1fr)">
      <div class="card kpi"><div class="lbl"><span class="ico violet">${icon('library', 's16')}</span>Désignations retenues</div><div class="val">${n0(all.length)}</div><div class="sub">Reprises sans question dans vos listes</div></div>
      <div class="card kpi"><div class="lbl"><span class="ico">${icon('tag', 's16')}</span>Sous-positions différentes</div><div class="val">${n0(codes)}</div><div class="sub">${pl(chs.length, 'chapitre', 'chapitres')}</div></div>
      <div class="card kpi"><div class="lbl"><span class="ico green">${icon('repeat', 's16')}</span>Réutilisations</div><div class="val">${n0(used)}</div><div class="sub">Validations cumulées</div></div>
    </div>
    <div class="card mt16">
      <div class="card-h"><div class="search grow" style="max-width:380px">${icon('search', 's16')}<input class="input sm" placeholder="Rechercher une désignation ou un code" .value=${B.q} @input=${e => { B.q = e.target.value; B.n = 100; update(); }} data-test="lib-q"></div>
        <select class="select sm" style="width:200px" aria-label="Chapitre" @change=${e => { B.ch = e.target.value; update(); }}><option value="">Tous les chapitres</option>${chs.map(c => html`<option value=${c} ?selected=${B.ch === c}>Chapitre ${c}</option>`)}</select>
        <select class="select sm" style="width:190px" aria-label="Origine" @change=${e => { B.src = e.target.value; update(); }}><option value="">Toutes origines</option>${Object.entries(SRC).map(([k, t]) => html`<option value=${k} ?selected=${B.src === k}>${t}</option>`)}</select>
        <span class="sp"></span>
        <select class="select sm" style="width:170px" aria-label="Trier" @change=${e => { B.tri = e.target.value; update(); }}>${[['recent', 'Plus récentes'], ['usage', 'Plus utilisées'], ['az', 'Désignation A→Z'], ['code', 'Par code']].map(([k, t]) => html`<option value=${k} ?selected=${B.tri === k}>${t}</option>`)}</select></div>
      ${L.length ? html`<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Désignation</th><th>Sous-position retenue</th><th>Origine</th><th class="r">Utilisations</th><th>Mise à jour</th><th></th></tr></thead><tbody>
        ${L.slice(0, B.n).map(([k, e]) => { const r = S.E.at(e.c); return html`<tr>
          <td style="max-width:420px"><div class="clamp2">${e.dd || e.d}</div>${e.dd && e.d.length > e.dd.length ? html`<div class="xs muted ellipsis">${e.d.slice(e.dd.length).trim()}</div>` : nothing}${e.s ? html`<div class="xs faint ellipsis">${icon('sheet', 's12')} ${e.s}</div>` : nothing}</td>
          <td>${code(e.c)}<div class="xs faint ellipsis" style="max-width:300px">${r ? nom(r) : 'Code absent de cette édition'}</div></td>
          <td class="small muted">${SRC[e.by || 'vous'] || e.by}</td><td class="r num">${n0(e.n || 1)}</td><td class="small muted">${ago(e.t)}</td>
          <td class="r" style="white-space:nowrap"><button class="btn ghost icon sm" aria-label="Modifier" @click=${() => edit(k, e)}>${icon('pencil', 's16')}</button>
            <button class="btn ghost icon sm" aria-label="Oublier" @click=${() => remove(k, e)}>${icon('trash', 's16')}</button></td></tr>`; })}
      </tbody></table></div>
      ${L.length > B.n ? html`<div style="padding:14px"><button class="btn block" @click=${() => { B.n += 200; update(); }}>Afficher plus (${n0(L.length - B.n)} restantes)</button></div>` : nothing}`
      : html`<div class="empty"><div class="ill">${icon('library', 's24')}</div><h3>${all.length ? 'Aucune désignation ne correspond' : 'Votre bibliothèque est vide'}</h3>
        <p>${all.length ? 'Modifiez la recherche ou les filtres.' : 'Validez des codes dans vos listes, ou importez un fichier « désignation ; sous-position » déjà établi avec votre transitaire.'}</p>
        ${all.length ? nothing : html`<button class="btn" @click=${() => go('listes')}>Ouvrir mes listes</button>`}</div>`}
    </div>
  </div>`;
}

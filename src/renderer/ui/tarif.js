// Éléments communs liés au tarif : libellé, fiche fiscale, recherche de code.
import { html, nothing } from './lit.js';
import { icon } from './icons.js';
import { S, update, R } from '../state.js';
import { code, money, n2, cut, digits } from './format.js';
import { rateLabel, ddClass, otherTaxes, formalities, duties, toDZD } from '../ppi/duties.js';
import { call } from '../api.js';
import { ok } from './overlay.js';

export const nom = r => { const E = S.E, p = E.path(r); return (E.AU.test(r[4]) && p.length ? p[p.length - 1] + ' : ' : '') + r[4]; };
export const heading = r => S.E.D.h[r[10]];
export const rate = v => html`<span class="rate ${ddClass(v)}">${rateLabel(v) === 'Exonéré' ? 'ex.' : rateLabel(v)}</span>`;
export const tva = v => html`<span class="rate">${rateLabel(v) === 'Exonéré' ? 'ex.' : rateLabel(v)}</span>`;
export const copyCode = c => html`<button class="btn ghost icon xs" title="Copier le code" aria-label="Copier le code" @click=${e => { e.stopPropagation(); call('clip:write', { text: c.replace(/\D/g, '') }); ok(`Code ${digits(c)} copié.`, { ms: 2000 }); }}>${icon('copy', 's14')}</button>`;
export const pathLine = r => html`<div class="pathline">${S.E.full(r).slice(0, -1).map(x => html`<span>${cut(x, 90)}</span>`)}</div>`;

// fiche fiscale d'une sous-position ; valeur facultative pour une estimation des droits
export function fiche(r, { valeur = null, devise = '', compact = false } = {}) {
  const ab = S.E.D.ab, T = otherTaxes(r, ab), F = formalities(r, ab), daps = T.find(t => t.k === 'DAPS');
  const z = valeur != null ? toDZD(valeur, devise, R().valeurs.taux) : null, d = z != null ? duties(r, z, R().valeurs, ab) : null;
  const ren = (r[12] || []).map(n => S.E.D.n[n]).filter(Boolean);
  return html`<div class="col gap12">
    <div class="taxes">
      <div class="tax"><div class="l">Droit de douane</div><div class="v">${rateLabel(r[5])}</div></div>
      <div class="tax"><div class="l">TVA</div><div class="v">${rateLabel(r[6])}</div></div>
      ${daps ? html`<div class="tax red"><div class="l">DAPS</div><div class="v">${n2(daps.p, 1)} %</div></div>` : html`<div class="tax"><div class="l">U.Q.N</div><div class="v">${r[3]}</div></div>`}
    </div>
    ${valeur != null && z == null ? html`<div class="why">${icon('calculator', 's16')}<div>Saisissez le taux ${devise} (onglet Estimation DD) pour voir la valeur et les droits de cette ligne en DA.</div></div>` : nothing}
    ${d ? html`<div class="why">${icon('calculator', 's16')}<div>Pour cette ligne (valeur ${money(z, 'DA')}), droits et taxes estimés à <b>${money(d.total, 'DA')}</b>
      <div class="xs faint">DD ${money(d.dd, 'DA')}${d.daps ? ` · DAPS ${money(d.daps, 'DA')}` : ''} · TVA ${money(d.tva, 'DA')} · base CAF ${money(d.base, 'DA')}</div></div></div>` : nothing}
    ${T.filter(t => t.k !== 'DAPS').length ? html`<div><div class="label">Autres taxes</div><div class="formal mt4">${T.filter(t => t.k !== 'DAPS').map(t => html`<div><b>${t.k}</b><span>${t.t || 'Taxe spécifique'}</span></div>`)}</div></div>` : nothing}
    <div><div class="label">Formalités</div>${F.length ? html`<div class="formal mt4">${F.map(f => html`<div><b>${f.k}</b><span>${f.t}</span></div>`)}</div>` : html`<p class="small muted mt4">Aucune formalité particulière indiquée au tarif.</p>`}</div>
    ${compact ? nothing : html`<dl class="kv"><dt>Unité (U.Q.N)</dt><dd>${r[3]}</dd><dt>Groupe d’utilisation</dt><dd>${r[2]}</dd><dt>Page du tarif</dt><dd>${r[9]}</dd></dl>`}
    ${ren.length ? html`<div><div class="label">Renvois</div>${ren.map(t => html`<p class="small muted mt4">${t}</p>`)}</div>` : nothing}
  </div>`;
}

// recherche d'un code par mots ou par chiffres ; onPick(code)
export function codeFinder(st, onPick, { placeholder = 'Mot-clé ou code (ex. 850213)', limit = 8 } = {}) {
  const q = st.q || '', d = q.replace(/[\s.]/g, '');
  let res = [];
  if (q.trim().length >= 2) res = (/^\d+$/.test(d) ? S.E.find0(q).l : S.E.find(q).l || []).slice(0, limit);
  const exact = d.length === 10 && S.E.BY.has(`${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}.${d.slice(8)}`);
  return html`<div class="col gap4">
    <div class="search">${icon('search', 's16')}<input class="input sm" placeholder=${placeholder} .value=${q} data-test="code-finder"
      @input=${e => { st.q = e.target.value; update(); }} @keydown=${e => { if (e.key === 'Enter' && (exact || res[0])) { e.preventDefault(); onPick(exact ? `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}.${d.slice(8)}` : res[0][0]); } }}></div>
    ${res.length ? html`<div class="opts" style="margin-top:4px">${res.map(r => html`<button class="opt" @click=${() => onPick(r[0])}>
      <span style="flex:none">${code(r[0])}</span><span class="grow"><span class="clamp2">${nom(r)}</span><small>${cut(heading(r)[1], 80)}</small></span>${rate(r[5])}</button>`)}</div>`
      : q.trim().length >= 2 ? html`<p class="xs faint">Aucun résultat.</p>` : nothing}
  </div>`;
}

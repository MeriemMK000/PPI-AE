// Simulateur de droits et taxes : une valeur, une ou plusieurs sous-positions comparées.
import { html, nothing } from '../ui/lit.js';
import { icon } from '../ui/icons.js';
import { S, update, R, saveDoc, go } from '../state.js';
import { n0, n2, money, code, cut, DEVISES } from '../ui/format.js';
import { nom, codeFinder, fiche } from '../ui/tarif.js';
import { duties, toDZD, rateLabel, formalities } from '../ppi/duties.js';
import { simulationDoc } from '../ppi/documents.js';
import { printDoc } from '../ui/print.js';

const SM = { codes: [], valeur: '', devise: '', qte: '', cf: { q: '' }, last: null };

export function simulatorView() {
  const v = R().valeurs, E = S.E;
  if (S.route.code && SM.last !== S.route.code) { SM.last = S.route.code; if (E.BY.has(S.route.code) && !SM.codes.includes(S.route.code)) SM.codes = [S.route.code, ...SM.codes].slice(0, 3); }
  if (!SM.devise) SM.devise = 'DZD';
  const val = parseFloat(String(SM.valeur).replace(/\s/g, '').replace(',', '.'));
  const z = Number.isFinite(val) ? toDZD(val, SM.devise, v.taux) : null;
  const rows = SM.codes.map(c => E.at(c)).filter(Boolean);
  const res = rows.map(r => ({ r, d: z != null ? duties(r, z, v, E.D.ab) : null }));
  const setRate = x => { v.taux[SM.devise] = +x || 0; v.tauxDate = new Date().toISOString().slice(0, 10); saveDoc('reglages'); update(); };
  return html`<div class="page">
    <div class="page-h"><div class="t"><h1>Simulateur de droits et taxes</h1><p>Estimez le coût d’entrée d’une marchandise et comparez jusqu’à trois sous-positions pour mesurer l’enjeu du classement.</p></div>
      ${rows.length && Number.isFinite(val) ? html`<button class="btn primary" data-test="sim-print" @click=${() => printDoc('Simulation des droits', simulationDoc({ res, valeur: val, devise: SM.devise, taux: v.taux[SM.devise], v, E, produit: { ...S.info, tarifEdition: S.T.edition }, ent: R().entreprise }))}>${icon('printer', 's16')}Imprimer</button>` : nothing}</div>
    <div class="grid2" style="grid-template-columns:380px 1fr;align-items:start">
      <div class="card pad col gap16">
        <div class="grid2" style="grid-template-columns:1.4fr 1fr">
          <label class="field"><span>Valeur de la marchandise</span><input class="input" inputmode="decimal" placeholder="ex. 3 000 000" .value=${SM.valeur} @input=${e => { SM.valeur = e.target.value; update(); }} data-test="sim-val"></label>
          <label class="field"><span>Devise</span><select class="select" @change=${e => { SM.devise = e.target.value; update(); }} data-test="sim-cur">${DEVISES.map(c => html`<option value=${c} ?selected=${c === SM.devise}>${c === 'DZD' ? 'DA' : c}</option>`)}</select></label></div>
        ${SM.devise !== 'DZD' && z != null ? html`<div class="banner blue" style="margin:0">${icon('coins')}<span>Soit <b>${money(z, 'DA')}</b></span></div>` : nothing}
        ${SM.devise !== 'DZD' ? html`<label class="field"><span>Taux de change : 1 ${SM.devise} =</span><div class="row"><input class="input" type="number" min="0" step="0.01" .value=${String(v.taux[SM.devise] || '')} placeholder="Taux du jour" @change=${e => setRate(e.target.value)} data-test="sim-rate"><b>DA</b></div>
          <span class="hint">Repris de vos paramètres${v.tauxDate ? `, mis à jour le ${v.tauxDate.split('-').reverse().join('/')}` : ''}.</span></label>` : nothing}
        <div class="grid2"><label class="field"><span>Fret (%)</span><input class="input" type="number" min="0" step="0.5" .value=${String(v.fret)} @change=${e => { v.fret = +e.target.value || 0; saveDoc('reglages'); update(); }}></label>
          <label class="field"><span>Assurance (%)</span><input class="input" type="number" min="0" step="0.1" .value=${String(v.assurance)} @change=${e => { v.assurance = +e.target.value || 0; saveDoc('reglages'); update(); }}></label></div>
        <div class="sep" style="margin:0"></div>
        <div><div class="label">Sous-positions à comparer (${SM.codes.length}/3)</div>
          <div class="col gap4 mt8">${rows.map(r => html`<div class="row" style="padding:8px 10px;border:1px solid var(--border);border-radius:10px">${code(r[0])}<span class="grow small ellipsis">${nom(r)}</span>
            <button class="btn ghost icon xs" aria-label="Retirer" @click=${() => { SM.codes = SM.codes.filter(c => c !== r[0]); update(); }}>${icon('x', 's14')}</button></div>`)}</div>
          ${SM.codes.length < 3 ? html`<div class="mt8">${codeFinder(SM.cf, c => { if (!SM.codes.includes(c)) SM.codes.push(c); SM.cf.q = ''; update(); }, { limit: 6 })}</div>` : nothing}</div>
      </div>
      <div class="col gap16">
        ${!rows.length ? html`<div class="card"><div class="empty"><div class="ill">${icon('calculator', 's24')}</div><h3>Choisissez une sous-position</h3><p>Recherchez un produit ou saisissez un code à gauche, puis indiquez la valeur.</p>
          <button class="btn" @click=${() => go('annuaire')}>Ouvrir l’annuaire</button></div></div>`
        : html`${z == null && Number.isFinite(val) ? html`<div class="banner">${icon('alert')}<span>Saisissez le taux de change ${SM.devise} pour obtenir le montant en dinars.</span></div>` : nothing}
          <div class="card tbl-wrap"><table class="tbl" data-test="sim-table"><thead><tr><th></th>${res.map(x => html`<th>${code(x.r[0])}</th>`)}</tr></thead><tbody>
            <tr><td class="muted">Désignation</td>${res.map(x => html`<td class="small" style="max-width:260px"><div class="clamp2">${nom(x.r)}</div></td>`)}</tr>
            <tr><td class="muted">Taux D.D / TVA</td>${res.map(x => html`<td>${rateLabel(x.r[5])} / ${rateLabel(x.r[6])}</td>`)}</tr>
            <tr><td class="muted">Valeur en douane (CAF)</td>${res.map(x => html`<td class="num">${x.d ? money(x.d.base, 'DA') : '—'}</td>`)}</tr>
            <tr><td class="muted">Droit de douane</td>${res.map(x => html`<td class="num">${x.d ? money(x.d.dd, 'DA') : '—'}</td>`)}</tr>
            <tr><td class="muted">DAPS</td>${res.map(x => html`<td class="num">${x.d ? (x.d.daps ? money(x.d.daps, 'DA') : '—') : '—'}</td>`)}</tr>
            <tr><td class="muted">TVA</td>${res.map(x => html`<td class="num">${x.d ? money(x.d.tva, 'DA') : '—'}</td>`)}</tr>
            <tr><td class="strong">Total des droits et taxes</td>${res.map(x => html`<td class="num strong" style="font-size:16px">${x.d ? money(x.d.total, 'DA') : '—'}</td>`)}</tr>
            <tr><td class="muted">Taux cumulé</td>${res.map(x => html`<td class="num">${x.d ? `${n2(x.d.cumul, 1)} %` : `${n2(S.E.cumul(x.r), 1)} % hors DAPS`}</td>`)}</tr>
            <tr><td class="muted">Coût rendu (valeur + taxes)</td>${res.map(x => html`<td class="num">${x.d ? money(x.d.base + x.d.total, 'DA') : '—'}</td>`)}</tr>
            <tr><td class="muted">Formalités</td>${res.map(x => html`<td class="small">${formalities(x.r).map(f => f.k).join(', ') || '—'}</td>`)}</tr>
            <tr><td class="muted">Autres taxes</td>${res.map(x => html`<td class="small">${x.d?.autres.map(a => a.k).join(', ') || '—'}</td>`)}</tr>
          </tbody></table></div>
          ${res.length > 1 && res.every(x => x.d) ? (() => { const s = [...res].sort((a, b) => a.d.total - b.d.total), gap = s[s.length - 1].d.total - s[0].d.total;
            return gap > 0 ? html`<div class="banner blue">${icon('info')}<span>L’écart entre les classements comparés atteint <b>${money(gap, 'DA')}</b> : un classement juste et documenté a un impact direct sur le coût.</span></div>` : nothing; })() : nothing}
          ${res.length === 1 ? html`<div class="card pad"><h3>Fiche fiscale</h3><div class="mt12">${fiche(res[0].r)}</div></div>` : nothing}
          <p class="xs faint">DD et DAPS calculés sur la valeur en douane ; TVA sur la valeur en douane augmentée du DD et du DAPS. Les taxes spécifiques (TIC, D.P.E…) et les redevances ne sont pas chiffrées. Estimation indicative, à confirmer par votre transitaire.</p>`}
      </div>
    </div>
  </div>`;
}

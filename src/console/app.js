// Interface de la console éditeur.
import { html, render, nothing } from '../renderer/ui/lit.js';
import { icon } from '../renderer/ui/icons.js';
import { call } from '../renderer/api.js';
import { S, update, setRenderer } from '../renderer/state.js';
import { toastsView, modalView, menuView, ok, fail, confirmBox } from '../renderer/ui/overlay.js';
import { n0, date, money, cut } from '../renderer/ui/format.js';
import { cube, initFx, placeDock } from '../renderer/ui/scene.js';

const C = { page: 'emettre', reg: [], info: null, text: '', dec: null, f: {}, res: null, q: '', filtre: 'tous', tarif: { edition: '', date: new Date().toISOString().slice(0, 10), notes: '' } };
const year = new Date().getFullYear();
const expOptions = () => { const m = new Date().getMonth(); return [m >= 10 ? year + 1 : year, m >= 10 ? year + 2 : year + 1].map(y => `${y}-12-31`); };
const daysTo = d => Math.ceil((new Date(d + 'T23:59:59') - Date.now()) / 864e5);

async function load() { C.info = await call('app:info'); C.reg = await call('reg:list'); update(); }
const mailKey = e => ({
  to: e.email, subject: `Votre licence ${C.info.nom} (${e.id})`,
  body: `Bonjour,\n\nVoici votre clé de licence ${C.info.nom}, valable sur le poste ${e.poste} jusqu’au ${date(e.echeance)}.\n\nPour l’installer : ouvrez ${C.info.nom}, cliquez sur « J’ai reçu ma clé » (ou Paramètres › Licence pour un renouvellement), puis collez la clé ci-dessous.\n\n${e.cle}\n\nCordialement,\n${C.info.editeur}`,
});

function decode() {
  C.res = null; C.dec = null; // pas d'ancien formulaire affiché pendant la lecture de la nouvelle demande
  update(); // effacé tout de suite, avant la réponse du décodage
  if (!C.text.trim()) return;
  const t = C.text;
  call('req:decode', { text: t }).then(d => {
    if (t !== C.text) return; // une saisie plus récente l'emporte
    C.dec = d;
    if (d.ok) { const prev = C.reg.find(e => e.email === d.info.em); C.f = { societe: d.info.co, email: d.info.em, nif: d.info.nif || '', exp: expOptions()[0], edition: 'Standard', prix: C.info.prixDZD, paye: false, note: '', prev }; }
    update();
  });
}
async function emit() {
  try {
    const r = await call('lic:issue', { text: C.text, ...C.f });
    C.res = r; C.reg = await call('reg:list');
    ok(`Licence ${r.entry.id} émise pour ${r.entry.societe}.`);
  } catch (e) { fail(e); }
  update();
}

function pageEmettre() {
  const d = C.dec, f = C.f;
  return html`<div class="page" style="max-width:1100px">
    <div class="page-h"><div class="t"><h1>Émettre une licence</h1><p>Collez le code de demande envoyé par le client. La clé produite ne fonctionnera que sur son poste, jusqu’à l’échéance choisie.</p></div></div>
    <div class="grid2" style="align-items:start">
      <div class="card pad"><label class="field"><span>Code de demande</span><textarea class="textarea mono" rows="7" placeholder="DEM1.…" .value=${C.text} @input=${e => { C.text = e.target.value; decode(); }} data-test="c-req"></textarea>
        ${d && !d.ok ? html`<span class="err">${d.error}</span>` : nothing}</label>
        ${d?.ok ? html`<dl class="kv mt16"><dt>Poste</dt><dd class="mono">${d.poste}</dd><dt>Téléphone</dt><dd>${d.info.tel || '—'}</dd><dt>Version</dt><dd>${d.info.app || '—'}</dd><dt>Demande du</dt><dd>${date(d.info.t)}</dd></dl>
          ${f.prev ? html`<div class="banner blue mt16">${icon('info')}<span>Client connu : dernière licence ${f.prev.id}, échéance ${date(f.prev.echeance)}${f.prev.fp && f.prev.fp !== d.info.fp ? ', sur un autre poste' : ''}.</span></div>` : nothing}` : nothing}</div>
      ${d?.ok ? html`<div class="card pad col gap16">
        <label class="field"><span>Raison sociale</span><input class="input" .value=${f.societe} @input=${e => { f.societe = e.target.value; }}></label>
        <label class="field"><span>E-mail (identifiant du client)</span><input class="input" .value=${f.email} @input=${e => { f.email = e.target.value; }}></label>
        <div class="grid2"><label class="field"><span>NIF</span><input class="input" .value=${f.nif} @input=${e => { f.nif = e.target.value; }}></label>
          <label class="field"><span>Échéance</span><select class="select" @change=${e => { f.exp = e.target.value; }}>${expOptions().map(x => html`<option value=${x} ?selected=${x === f.exp}>31/12/${x.slice(0, 4)}</option>`)}</select></label></div>
        <div class="grid2"><label class="field"><span>Édition</span><select class="select" @change=${e => { f.edition = e.target.value; }}>${['Standard', 'Premium', 'Essai'].map(x => html`<option ?selected=${x === f.edition}>${x}</option>`)}</select></label>
          <label class="field"><span>Prix (DA)</span><input class="input" type="number" .value=${String(f.prix)} @input=${e => { f.prix = +e.target.value; }}></label></div>
        <label class="check"><input type="checkbox" .checked=${f.paye} @change=${e => { f.paye = e.target.checked; }}>Paiement reçu</label>
        <label class="field"><span>Note interne</span><input class="input" .value=${f.note} @input=${e => { f.note = e.target.value; }}></label>
        <button class="btn primary lg" @click=${emit} data-test="c-emit">${icon('key', 's16')}Émettre la clé</button></div>` : html`<div class="card"><div class="empty"><div class="ill">${icon('key', 's24')}</div><h3>En attente d’une demande</h3><p>Le client obtient ce code dans le logiciel, à la première ouverture ou dans Paramètres › Licence.</p></div></div>`}
    </div>
    ${C.res ? html`<div class="card pad mt16" data-test="c-result"><div class="row"><span class="mico green">${icon('check', 's20')}</span><div class="grow"><h3>Licence ${C.res.entry.id}</h3><p class="small muted">${C.res.entry.societe} · ${C.res.entry.email} · jusqu’au ${date(C.res.entry.echeance)}</p></div></div>
      <div class="reqbox mt12" data-test="c-key">${C.res.key}</div>
      <div class="row mt12"><button class="btn" @click=${() => { call('clip:write', { text: C.res.key }); ok('Clé copiée.'); }}>${icon('copy', 's16')}Copier</button>
        <button class="btn" @click=${() => call('lic:save', { key: C.res.key, name: `${C.res.entry.id} ${C.res.entry.societe}` }).then(f => f && ok('Fichier enregistré.'))}>${icon('download', 's16')}Fichier .lic</button>
        <button class="btn primary" @click=${() => call('mail:open', mailKey(C.res.entry))}>${icon('mail', 's16')}Envoyer au client</button></div></div>` : nothing}
  </div>`;
}
function pageRegistre() {
  const R0 = C.reg, q = C.q.trim().toLowerCase();
  const st = e => { const d = daysTo(e.echeance); return d < 0 ? 'expiree' : d <= 45 ? 'bientot' : 'active'; };
  const last = new Map(); for (const e of R0) if (!last.has(e.email) || last.get(e.email).echeance < e.echeance) last.set(e.email, e);
  const actives = [...last.values()].filter(e => st(e) !== 'expiree').length, bientot = [...last.values()].filter(e => st(e) === 'bientot').length;
  const ca = R0.filter(e => e.emission?.startsWith(String(year))).reduce((a, e) => a + (+e.prix || 0), 0), impayes = R0.filter(e => !e.paye && +e.prix).length;
  const L = R0.filter(e => (!q || `${e.id} ${e.societe} ${e.email} ${e.nif}`.toLowerCase().includes(q)) && (C.filtre === 'tous' || (C.filtre === 'impayes' ? !e.paye && +e.prix : st(e) === C.filtre)));
  const tone = { active: 'green', bientot: 'amber', expiree: 'red' }, lbl = { active: 'Active', bientot: 'À renouveler', expiree: 'Expirée' };
  return html`<div class="page">
    <div class="page-h"><div class="t"><h1>Registre des licences</h1><p>Toutes les clés émises depuis ce poste.</p></div><button class="btn" @click=${() => call('reg:exportCsv').then(f => f && ok('Registre exporté.'))}>${icon('download', 's16')}Exporter (CSV)</button></div>
    <div class="kpis"><div class="card kpi"><div class="lbl">Clients actifs</div><div class="val">${n0(actives)}</div></div>
      <div class="card kpi"><div class="lbl">À renouveler (45 j)</div><div class="val">${n0(bientot)}</div></div>
      <div class="card kpi"><div class="lbl">Chiffre d’affaires ${year}</div><div class="val">${money(ca, 'DA')}</div></div>
      <div class="card kpi"><div class="lbl">Paiements en attente</div><div class="val">${n0(impayes)}</div></div></div>
    <div class="card mt16"><div class="card-h"><div class="search grow" style="max-width:380px">${icon('search', 's16')}<input class="input sm" placeholder="Société, e-mail, numéro…" .value=${C.q} @input=${e => { C.q = e.target.value; update(); }}></div><span class="sp"></span>
      <div class="seg">${[['tous', 'Toutes'], ['active', 'Actives'], ['bientot', 'À renouveler'], ['expiree', 'Expirées'], ['impayes', 'Impayées']].map(([k, t]) => html`<button aria-pressed=${C.filtre === k} @click=${() => { C.filtre = k; update(); }}>${t}</button>`)}</div></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Numéro</th><th>Client</th><th>Poste</th><th>Échéance</th><th>Type</th><th class="r">Prix</th><th>Payée</th><th></th></tr></thead><tbody>
      ${L.map(e => html`<tr><td class="mono small">${e.id}</td><td><div class="strong">${e.societe}</div><div class="xs faint">${e.email}${e.nif ? ` · NIF ${e.nif}` : ''}</div></td>
        <td class="mono small">${e.poste}</td><td><span class="chip ${tone[st(e)]}">${lbl[st(e)]}</span><div class="xs faint mt4">${date(e.echeance)}</div></td>
        <td class="small">${e.type || ''}</td><td class="r num">${n0(e.prix)}</td>
        <td><label class="switch"><input type="checkbox" .checked=${!!e.paye} @change=${async ev => { await call('reg:update', { id: e.id, patch: { paye: ev.target.checked } }); C.reg = await call('reg:list'); update(); }}></label></td>
        <td class="r" style="white-space:nowrap"><button class="btn ghost icon sm" title="Copier la clé" @click=${() => { call('clip:write', { text: e.cle }); ok('Clé copiée.'); }}>${icon('copy', 's16')}</button>
          <button class="btn ghost icon sm" title="Envoyer au client" @click=${() => call('mail:open', mailKey(e))}>${icon('mail', 's16')}</button>
          <button class="btn ghost icon sm" title="Supprimer du registre" @click=${async () => { if (await confirmBox({ title: 'Supprimer cette ligne du registre ?', text: 'La clé déjà remise reste valable jusqu’à son échéance.', ok: 'Supprimer', danger: true })) { await call('reg:delete', { id: e.id }); C.reg = await call('reg:list'); update(); } }}>${icon('trash', 's16')}</button></td></tr>`)}
      </tbody></table>${!L.length ? html`<div class="empty"><h3>Aucune licence</h3></div>` : nothing}</div></div>
  </div>`;
}
function pageTarif() {
  const t = C.tarif;
  return html`<div class="page" style="max-width:820px"><div class="page-h"><div class="t"><h1>Mise à jour du tarif</h1><p>Produit un paquet .ppit signé et chiffré, à envoyer aux clients (Paramètres › Tarif douanier › Installer une mise à jour).</p></div></div>
    <div class="card pad col gap16"><div class="grid2"><label class="field"><span>Édition</span><input class="input" placeholder="Tarif douanier 2026" .value=${t.edition} @input=${e => { t.edition = e.target.value; }}></label>
      <label class="field"><span>Date des données</span><input class="input" type="date" .value=${t.date} @input=${e => { t.date = e.target.value; }}></label></div>
      <label class="field"><span>Notes de version</span><textarea class="textarea" rows="3" .value=${t.notes} @input=${e => { t.notes = e.target.value; }}></textarea></label>
      <p class="small muted">Choisissez le fichier tarif.json produit par les scripts d’extraction (tools/). Le fichier notes.json du même dossier est joint s’il existe.</p>
      <button class="btn primary" @click=${async () => { if (!t.edition.trim()) return fail('Indiquez l’édition.'); try { const r = await call('tarif:package', t); if (r) ok(`${n0(r.lignes)} sous-positions empaquetées.`, { title: 'Paquet créé' }); } catch (e) { fail(e); } }}>${icon('save', 's16')}Créer le paquet</button></div></div>`;
}

function view() {
  if (!C.info) return html`<div style="height:100vh;display:grid;place-items:center"><div class="spinner"></div></div>`;
  const P = { emettre: pageEmettre, registre: pageRegistre, tarif: pageTarif };
  return html`<div id="app"><header class="dock"><div class="brand">${cube()}<span>${C.info.nom}<small>Console éditeur</small></span></div>
    <nav class="dock-nav"><span class="dock-ind"></span>${[['emettre', 'key', 'Émettre une licence'], ['registre', 'lists', 'Registre'], ['tarif', 'database', 'Mise à jour du tarif']].map(([k, ic, t]) => html`<button class="nav" aria-current=${C.page === k ? 'page' : 'false'} @click=${() => { C.page = k; update(); }}>${icon(ic, 's16')}<span class="lb">${t}</span>${k === 'registre' && C.reg.length ? html`<span class="count">${n0(C.reg.length)}</span>` : nothing}</button>`)}</nav>
    <span class="sp"></span><span class="chip red nd">${icon('shield', 's14')}Poste éditeur : clé privée présente</span></header>
    <main class="main">${P[C.page]()}</main></div>${modalView()}${menuView()}${toastsView()}`;
}
setRenderer(() => { render(view(), document.body); placeDock(); });
initFx();
load().catch(e => { console.error(e); S.ui.toasts.push({ id: 1, kind: 'err', text: String(e.message || e) }); update(); });
update();

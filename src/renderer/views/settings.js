// Paramètres : entreprise, exports, valeurs et devises, échéance, sécurité, assistant IA, tarif, sauvegarde, licence.
import { html, nothing } from '../ui/lit.js';
import { icon } from '../ui/icons.js';
import { call } from '../api.js';
import { S, update, go, R, saveDoc, flushAll, loadDocs, journal } from '../state.js';
import { n0, date, dateLong, dateTime, DEVISES } from '../ui/format.js';
import { ok, fail, warn, promptBox, confirmBox, busy } from '../ui/overlay.js';
import { testKey } from '../ppi/ai.js';
import { reloadTariff, lock } from '../main.js';

const SECS = [
  ['entreprise', 'building', 'Entreprise'], ['export', 'filecheck', 'Exports Excel'], ['valeurs', 'coins', 'Valeurs et devises'],
  ['calendrier', 'calendar', 'Échéance du PPI'], ['securite', 'lock', 'Sécurité'], ['ia', 'sparkles', 'Assistant IA'],
  ['tarif', 'database', 'Tarif douanier'], ['sauvegarde', 'save', 'Sauvegarde'], ['licence', 'key', 'Licence'],
];
const X = { pw: { old: '', n1: '', n2: '', err: '' }, req: null, key: '', iaTest: '', iaBusy: false };
const save = () => { saveDoc('reglages'); update(); };
const inp = (o, k, attrs = {}) => html`<input class="input" .value=${String(o[k] ?? '')} placeholder=${attrs.ph || ''} type=${attrs.type || 'text'}
  @change=${e => { o[k] = attrs.type === 'number' ? Math.max(0, +e.target.value || 0) : e.target.value.trim(); save(); }}>`;

function secEntreprise() {
  const e = R().entreprise;
  return html`<div class="set-sec"><h3>Entreprise</h3><p>Ces informations figurent sur vos rapports PDF.</p>
    <div class="form-grid">
      <label class="field"><span>Raison sociale</span>${inp(e, 'nom', { ph: S.status.licence.societe })}</label>
      <label class="field"><span>Activité</span>${inp(e, 'activite', { ph: 'Importation de matériel électrique' })}</label>
      <label class="field"><span>NIF</span>${inp(e, 'nif')}</label><label class="field"><span>Registre du commerce</span>${inp(e, 'rc')}</label>
      <label class="field" style="grid-column:1/-1"><span>Adresse</span>${inp(e, 'adresse')}</label>
      <label class="field"><span>Contact (nom, téléphone)</span>${inp(e, 'contact')}</label>
    </div></div>`;
}
function secExport() {
  const x = R().export;
  const radio = (k, v, t, sub) => html`<label class="opt ${x[k] === v ? 'cur' : ''}" style="cursor:pointer"><input type="radio" name=${k} .checked=${x[k] === v} @change=${() => { x[k] = v; save(); }} style="margin-top:3px">
    <span class="grow">${t}<small>${sub}</small></span></label>`;
  return html`<div class="set-sec"><h3>Exports Excel</h3><p>Réglages du fichier d’origine complété : seules la position et la sous-position y sont écrites.</p>
    <div class="label">Format de la sous-position</div>
    <div class="opts" style="max-width:520px">${radio('format', 'chiffres', '8538909100', '10 chiffres, comme sur la plateforme PPI')}${radio('format', 'points', '8538.90.91.00', 'Avec points, comme dans le tarif')}</div>
    <div class="col gap12 mt16">
      <label class="check"><span class="switch"><input type="checkbox" .checked=${x.posNum} @change=${e => { x.posNum = e.target.checked; save(); }}></span>Écrire la position (4 chiffres) comme un nombre dans une colonne ajoutée</label>
      <label class="check"><span class="switch"><input type="checkbox" .checked=${x.inclureK} @change=${e => { x.inclureK = e.target.checked; save(); }}></span>Inclure par défaut les lignes « à confirmer »</label>
      <label class="check"><span class="switch"><input type="checkbox" .checked=${x.colonnesSiAbsentes} @change=${e => { x.colonnesSiAbsentes = e.target.checked; save(); }}></span>Ajouter une colonne « Position tarifaire » si le fichier n’en a pas</label>
    </div></div>`;
}
function secValeurs() {
  const v = R().valeurs;
  return html`<div class="set-sec"><h3>Valeurs et devises</h3><p>Tous les montants sont affichés en dinars (DA). Les taux servent à convertir les valeurs en devises. Saisissez les taux du jour publiés par la Banque d’Algérie.</p>
    <div class="form-grid" style="grid-template-columns:repeat(3,1fr)">
      <label class="field"><span>Devise des prix sans devise indiquée</span><select class="select" @change=${e => { v.devise = e.target.value; save(); }}>${DEVISES.map(c => html`<option value=${c} ?selected=${c === v.devise}>${c === 'DZD' ? 'DA (dinar algérien)' : c}</option>`)}</select></label>
      <label class="field"><span>Fret (% de la valeur)</span>${inp(v, 'fret', { type: 'number' })}</label>
      <label class="field"><span>Assurance (%)</span>${inp(v, 'assurance', { type: 'number' })}</label>
    </div>
    <div class="label mt20">Taux de change (dinars pour 1 unité)${v.tauxDate ? html` · <span class="faint">mis à jour le ${date(v.tauxDate)}</span>` : nothing}</div>
    <div class="rates mt8">${Object.keys(v.taux).map(c => html`<label class="field"><span>${c}</span><input class="input" type="number" min="0" step="0.0001" .value=${String(v.taux[c] || '')} placeholder="—"
      @change=${e => { v.taux[c] = Math.max(0, +e.target.value || 0); v.tauxDate = new Date().toISOString().slice(0, 10); save(); }} data-rate=${c}></label>`)}</div></div>`;
}
function secCalendrier() {
  const c = R().calendrier;
  return html`<div class="set-sec"><h3>Échéance du programme</h3><p>Le compte à rebours s’affiche sur l’accueil. Les fenêtres de dépôt sont fixées par le ministère du Commerce extérieur : vérifiez-les sur la plateforme officielle.</p>
    <div class="form-grid"><label class="field"><span>Libellé</span>${inp(c, 'libelle', { ph: 'Dépôt du PPI 1er semestre' })}</label>
      <label class="field"><span>Date limite</span><input class="input" type="date" .value=${c.echeance || ''} @change=${e => { c.echeance = e.target.value; save(); }}></label></div>
    <button class="btn sm mt12" @click=${() => call('mail:open', { to: '', subject: '', body: '' }).catch(() => {})} hidden></button></div>`;
}
function secSecurite() {
  const s = R().securite, p = X.pw;
  return html`<div class="set-sec"><h3>Verrouillage automatique</h3><p>Après une période d’inactivité, le mot de passe est redemandé. Vos listes restent chiffrées sur le disque.</p>
    <div class="row"><select class="select" style="width:240px" @change=${e => { s.verrou = +e.target.value; save(); }}>${[[0, 'Jamais'], [5, 'Après 5 minutes'], [10, 'Après 10 minutes'], [15, 'Après 15 minutes'], [30, 'Après 30 minutes'], [60, 'Après 1 heure']].map(([v, t]) => html`<option value=${v} ?selected=${s.verrou === v}>${t}</option>`)}</select>
      <button class="btn" @click=${lock}>${icon('lock', 's16')}Verrouiller maintenant</button></div></div>
    <div class="set-sec"><h3>Mot de passe</h3><p>Identifiant : ${S.status.licence.email}</p>
    <div class="form-grid" style="grid-template-columns:repeat(3,1fr)">
      <label class="field"><span>Mot de passe actuel</span><input class="input" type="password" .value=${p.old} @input=${e => { p.old = e.target.value; }}></label>
      <label class="field"><span>Nouveau</span><input class="input" type="password" .value=${p.n1} @input=${e => { p.n1 = e.target.value; }}></label>
      <label class="field"><span>Confirmation</span><input class="input" type="password" .value=${p.n2} @input=${e => { p.n2 = e.target.value; }}></label></div>
    ${p.err ? html`<p class="err mt8">${p.err}</p>` : nothing}
    <button class="btn mt12" @click=${async () => {
      try { if (p.n1 !== p.n2) throw new Error('Les deux mots de passe ne sont pas identiques.'); await call('licence:changePassword', { old: p.old, password: p.n1 }); X.pw = { old: '', n1: '', n2: '', err: '' }; ok('Mot de passe modifié.'); }
      catch (e) { p.err = e.message; } update();
    }}>Changer le mot de passe</button></div>`;
}
function secIA() {
  const a = R().ia;
  return html`<div class="set-sec"><h3>Assistant IA <span class="chip violet">Facultatif</span></h3>
    <p>Pour les désignations difficiles, l’assistant propose une sous-position argumentée parmi les candidats du tarif. Il utilise l’API Anthropic avec la clé de votre entreprise et nécessite Internet. Sans clé, tout le reste fonctionne hors ligne.</p>
    <div class="col gap16" style="max-width:560px">
      <label class="check"><span class="switch"><input type="checkbox" .checked=${a.actif} @change=${e => { a.actif = e.target.checked; save(); }} data-test="ia-on"></span>Activer l’assistant IA</label>
      <label class="field"><span>Clé API Anthropic</span><input class="input mono" type="password" .value=${a.cle} placeholder="sk-ant-…" @change=${e => { a.cle = e.target.value.trim(); X.iaTest = ''; save(); }}>
        <span class="hint">Créez une clé sur console.anthropic.com. Elle est stockée chiffrée sur ce poste.</span></label>
      <label class="field"><span>Modèle</span><select class="select" @change=${e => { a.modele = e.target.value; save(); }}>
        ${[['claude-opus-5-5', 'Claude Opus 5.5 (recommandé)'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5 (plus économique)'], ['claude-haiku-5-5', 'Claude Haiku 5.5 (le plus rapide)']].map(([v, t]) => html`<option value=${v} ?selected=${a.modele === v}>${t}</option>`)}</select></label>
      <div class="row"><button class="btn" ?disabled=${!a.cle || X.iaBusy} @click=${async () => { X.iaBusy = true; X.iaTest = ''; update(); try { await testKey(); X.iaTest = 'ok'; } catch (e) { X.iaTest = e.message; } X.iaBusy = false; update(); }}>
        ${X.iaBusy ? html`<span class="spinner"></span>` : icon('zap', 's16')}Tester la connexion</button>
        ${X.iaTest === 'ok' ? html`<span class="okmsg">Connexion réussie.</span>` : X.iaTest ? html`<span class="err">${X.iaTest}</span>` : nothing}</div>
      <div class="banner blue">${icon('shield')}<span>Seules la désignation, ses précisions et la liste des codes candidats sont envoyées, et uniquement lorsque vous lancez une analyse.</span></div>
    </div></div>`;
}
function secTarif() {
  return html`<div class="set-sec"><h3>Tarif douanier</h3><p>Le tarif est intégré et chiffré. L’éditeur publie des mises à jour signées (.ppit) lors des changements de taux ou de nomenclature.</p>
    <dl class="kv"><dt>Édition</dt><dd>${S.T.edition}</dd><dt>Données du</dt><dd>${date(S.T.date)}</dd><dt>Sous-positions</dt><dd>${n0(S.E.R.length)}</dd><dt>Positions</dt><dd>${n0(S.E.D.h.length)}</dd></dl>
    <button class="btn mt16" @click=${async () => {
      try {
        const r = await call('tarif:update');
        if (!r) return;
        await busy('Installation du tarif…', reloadTariff);
        for (const o of Object.values(S.open)) { o.M.E = S.E; o.M.reset(); o.vc = null; }
        journal('tarif', `Tarif mis à jour : ${r.edition}`);
        ok(`${r.edition}${r.notes ? ` : ${r.notes}` : ''}`, { title: 'Tarif mis à jour' });
      } catch (e) { fail(e); }
    }}>${icon('upload', 's16')}Installer une mise à jour</button></div>`;
}
function secSauvegarde() {
  return html`<div class="set-sec"><h3>Sauvegarde</h3><p>Exportez vos listes, votre bibliothèque et vos réglages dans un fichier chiffré par mot de passe, pour les conserver ou les transférer après une réinstallation.</p>
    <div class="row"><button class="btn" @click=${async () => {
      const pwd = await promptBox({ title: 'Exporter une sauvegarde', label: 'Mot de passe de la sauvegarde', type: 'password', ok: 'Exporter', hint: 'Au moins 8 caractères. Il sera demandé pour restaurer.', check: v => v.length < 8 ? 'Au moins 8 caractères.' : '' });
      if (!pwd) return;
      try { await flushAll(); for (const o of Object.values(S.open)) await o.save(); const f = await busy('Sauvegarde…', () => call('backup:export', { password: pwd })); if (f) ok('Sauvegarde enregistrée.'); } catch (e) { fail(e); }
    }}>${icon('download', 's16')}Exporter une sauvegarde</button>
    <button class="btn" @click=${async () => {
      if (!await confirmBox({ title: 'Restaurer une sauvegarde ?', text: 'Les listes et réglages de la sauvegarde remplaceront ceux de ce poste portant le même nom.', ok: 'Choisir le fichier' })) return;
      const pwd = await promptBox({ title: 'Restaurer', label: 'Mot de passe de la sauvegarde', type: 'password', ok: 'Restaurer' });
      if (!pwd) return;
      try {
        const r = await call('backup:import', { password: pwd });
        if (!r) return;
        S.open = {}; await loadDocs(); S.E.setMemory(S.docs.bibliotheque);
        ok(`${r.fichiers} éléments restaurés (sauvegarde du ${dateTime(r.date)}).`); update();
      } catch (e) { fail(e); }
    }}>${icon('upload', 's16')}Restaurer</button></div></div>`;
}
function secLicence() {
  const l = S.status.licence, p = S.status.produit || S.info;
  const mail = req => ({ to: p.contactEmail, subject: `Renouvellement de licence ${p.nom} : ${l.societe}`,
    body: `Bonjour,\n\nNous souhaitons renouveler notre licence ${p.nom} (${l.id}).\n\nEntreprise : ${l.societe}\nE-mail du compte : ${l.email}\nCode du poste : ${req.poste}\n\nCode de demande :\n${req.code}\n\nCordialement` });
  return html`<div class="set-sec"><h3>Licence</h3><p>Licence nominative, liée à ce poste et à l’adresse e-mail de l’entreprise.</p>
    <dl class="kv"><dt>Titulaire</dt><dd>${l.societe}</dd><dt>Identifiant</dt><dd>${l.email}</dd><dt>Numéro</dt><dd class="mono">${l.id}</dd>
      <dt>Édition</dt><dd>${l.edition}</dd><dt>Émise le</dt><dd>${date(l.emission)}</dd><dt>Échéance</dt><dd><b>${dateLong(l.echeance)}</b> · ${n0(l.joursRestants)} jours</dd>
      <dt>Code du poste</dt><dd class="mono">${S.status.poste}</dd></dl></div>
    <div class="set-sec"><h3>Renouvellement</h3><p>La licence expire chaque 31 décembre. Envoyez votre demande avant l’échéance : la nouvelle clé s’installe ici sans perdre vos données.${p.prixDZD ? ` Tarif : ${n0(p.prixDZD)} DA par an.` : ''}</p>
      ${X.req ? html`<div class="reqbox">${X.req.code}</div><div class="row mt8"><button class="btn sm" @click=${() => { call('clip:write', { text: X.req.code }); ok('Code copié.'); }}>${icon('copy', 's16')}Copier</button>
        <button class="btn sm" @click=${() => call('mail:open', mail(X.req)).catch(fail)}>${icon('mail', 's16')}Envoyer par e-mail</button></div>`
      : html`<button class="btn" @click=${async () => { try { X.req = await call('licence:request', { societe: l.societe, email: l.email, nif: l.nif }); update(); } catch (e) { fail(e); } }}>${icon('send', 's16')}Préparer la demande de renouvellement</button>`}
      <label class="field mt16"><span>Nouvelle clé</span><textarea class="textarea mono" rows="3" placeholder="PPI1.…" .value=${X.key} @input=${e => { X.key = e.target.value; }}></textarea></label>
      <button class="btn mt8" @click=${async () => {
        try { const r = await call('licence:activate', { key: X.key.trim() }); if (!r.ok) throw new Error(r.error); X.key = ''; S.status = await call('licence:status'); ok('Nouvelle licence installée.'); update(); }
        catch (e) { fail(e); }
      }}>${icon('key', 's16')}Installer la clé</button></div>
    <div class="set-sec"><h3>À propos</h3><dl class="kv"><dt>Logiciel</dt><dd>${S.info.nom} ${S.info.version}</dd><dt>Éditeur</dt><dd>${S.info.editeur} · ${S.info.contactEmail}</dd><dt>Moteur</dt><dd>${S.info.web ? 'Version web (navigateur)' : `Electron ${S.info.electron}`}</dd></dl></div>`;
}

const VIEWS = { entreprise: secEntreprise, export: secExport, valeurs: secValeurs, calendrier: secCalendrier, securite: secSecurite, ia: secIA, tarif: secTarif, sauvegarde: secSauvegarde, licence: secLicence };
export function settingsView() {
  const cur = VIEWS[S.route.sec] ? S.route.sec : 'entreprise';
  return html`<div class="page">
    <div class="page-h"><div class="t"><h1>Paramètres</h1><p>Réglages enregistrés et chiffrés sur ce poste.</p></div></div>
    <div class="settings"><nav class="set-nav">${SECS.map(([k, ic, t]) => html`<button class="nav" aria-current=${cur === k ? 'page' : 'false'} @click=${() => go('parametres', { sec: k })} data-sec=${k}>${icon(ic)}${t}</button>`)}</nav>
      <div class="card">${VIEWS[cur]()}</div></div>
  </div>`;
}

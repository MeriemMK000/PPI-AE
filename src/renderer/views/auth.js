// Écrans d'accès : activation de la licence, mot de passe, connexion, licence expirée, horloge.
import { html, nothing } from '../ui/lit.js';
import { icon } from '../ui/icons.js';
import { call } from '../api.js';
import { S, update } from '../state.js';
import { ok, fail } from '../ui/overlay.js';
import { date } from '../ui/format.js';
import { yard, cube } from '../ui/scene.js';

const A = { stamp: '', step: 1, f: { societe: '', email: '', nif: '', tel: '' }, req: null, key: '', err: '', busy: false, pwd: '', pwd2: '', login: { email: '', pwd: '' }, reset: false, show: false };
let onReady = () => {};
export const setOnReady = fn => { onReady = fn; };

async function refresh() { S.status = await call('licence:status'); update(); if (S.status.state === 'pret') onReady(); }
async function run(fn) {
  if (A.busy) return;
  A.busy = true; A.err = ''; update();
  try { await fn(); } catch (e) { A.err = String(e.message || e); } finally { A.busy = false; update(); }
}
const P = () => S.status?.produit || S.info || {};
const bind = (o, k) => e => { o[k] = e.target.value; A.err = ''; update(); };

const sleep = ms => new Promise(r => setTimeout(r, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms));
// tampon animé sur le ticket, puis entrée
async function grant(text) { A.stamp = text; update(); await sleep(900); A.stamp = ''; }

function copy() {
  return html`<div class="gate-copy">
    <div class="eyebrow">Programme prévisionnel d’importation · Algérie</div>
    <h1>Chaque article de votre PPI, <em>classé</em> au bon code.</h1>
    <p>Importez votre fichier Excel : position et sous-position du tarif douanier, questions ciblées quand il faut préciser, et votre fichier d’origine rendu complété.</p>
    <div class="manifest">
      <div><b>01</b>Colonnes d’origine intactes à l’export</div>
      <div><b>02</b>Classement automatique, vérifiable ligne à ligne</div>
      <div><b>03</b>Bibliothèque qui retient vos choix</div>
      <div><b>04</b>Données chiffrées, accès protégé</div>
    </div>
  </div>`;
}
// head : ligne du haut du ticket ; body : contenu ; foot : actions sous la perforation
function frame({ head, body, foot, steps }) {
  const p = P();
  return html`<div class="gate" data-parallax>
    ${yard('quai')}
    <div class="gate-top">${cube()}<span class="brand">${p.nom || 'PPI Studio'}</span><span class="sp"></span>
      <span class="tag">Licence annuelle · ${p.prixDZD ? `${new Intl.NumberFormat('fr-FR').format(p.prixDZD).replace(/\u202f|\u00a0/g, ' ')} DA` : ''}</span></div>
    ${copy()}
    <div class="gate-side">
      <div class="ticket ${A.stamp ? 'granted' : ''}">
        <div class="tk-head"><span class="mono">${head}</span><span class="barcode"></span></div>
        <div class="stamp" aria-hidden="true">${A.stamp || 'Accès autorisé'}</div>
        <div class="tk-body">${steps ? stepper(steps) : nothing}${body}</div>
        ${foot ? html`<div class="tk-perf"><i></i><i></i></div><div class="tk-foot">${foot}</div>` : nothing}
      </div>
      <p class="gate-note">Un poste · une entreprise · valable jusqu’au 31 décembre</p>
    </div>
  </div>`;
}
const errLine = () => A.err ? html`<p class="err mt12" role="alert">${A.err}</p>` : nothing;
const stepper = n => html`<div class="tk-steps" aria-label=${`Étape ${n} sur 3`}>${['01 Société', '02 Demande', '03 Clé'].map((t, i) => html`<span class=${i + 1 < n ? 'on' : i + 1 === n ? 'on cur' : ''}>${t}</span>`)}</div>`;

// ---- demande de licence et activation
function requestMail(req) {
  const p = P(), f = A.f;
  return {
    to: p.contactEmail, subject: `Demande de licence ${p.nom} : ${f.societe || S.status?.licence?.societe || ''}`,
    body: `Bonjour,\n\nVeuillez trouver ci-dessous notre demande de licence ${p.nom}.\n\nEntreprise : ${f.societe || S.status?.licence?.societe || ''}\nE-mail du compte : ${f.email || S.status?.licence?.email || ''}\nNIF : ${f.nif || S.status?.licence?.nif || ''}\nTéléphone : ${f.tel}\nCode du poste : ${req.poste}\n\nCode de demande :\n${req.code}\n\nCordialement`,
  };
}
function requestBox(req) {
  return html`
    <div class="poste mt20"><div><div class="label">Code de ce poste</div><div class="code">${req.poste}</div></div>${icon('cpu', 's24')}</div>
    <div class="field mt16"><span>Code de demande</span><div class="reqbox" data-test="req">${req.code}</div></div>
    <div class="row wrap mt12">
      <button class="btn sm" @click=${async () => { await call('clip:write', { text: req.code }); ok('Code de demande copié.'); }}>${icon('copy', 's16')}Copier</button>
      <button class="btn sm" @click=${() => run(async () => { const f = await call('licence:saveRequest', { text: requestMail(req).body }); if (f) ok('Demande enregistrée.'); })}>${icon('download', 's16')}Enregistrer</button>
      <button class="btn sm" @click=${() => call('mail:open', requestMail(req)).catch(fail)}>${icon('mail', 's16')}Envoyer par e-mail</button>
    </div>`;
}
function keyBox(label = 'Activer la licence') {
  return html`
    <label class="field mt20"><span>Clé de licence</span>
      <textarea class="textarea mono" rows="5" placeholder="PPI1.…" .value=${A.key} @input=${bind(A, 'key')} data-test="key"></textarea>
      <span class="hint">Collez la clé reçue, ou ouvrez le fichier .lic joint à notre e-mail.</span></label>
    ${errLine()}
    <div class="row mt16">
      <button class="btn" @click=${() => run(async () => { const t = await call('licence:openKeyFile'); if (t) A.key = t.trim(); })}>${icon('folder', 's16')}Ouvrir un fichier</button>
      <span class="sp"></span>
      <button class="btn primary" ?disabled=${A.busy || !A.key.trim()} @click=${() => run(async () => {
        const r = await call('licence:activate', { key: A.key.trim() });
        if (!r.ok) throw new Error(r.error);
        A.key = ''; A.step = 1;
        await grant(r.renouvellement ? 'Licence renouvelée' : 'Licence activée');
        ok(r.renouvellement ? 'Licence renouvelée. Merci de votre confiance.' : 'Licence activée sur ce poste.');
        await refresh();
      })}>${icon('key', 's16')}${label}</button>
    </div>`;
}
function activation() {
  const f = A.f, poste = S.status?.poste;
  if (A.step === 1) return frame({ steps: 1, head: `Demande de licence${poste ? ` · poste ${poste}` : ''}`,
    body: html`<h2>Activer ${P().nom || 'PPI Studio'}</h2>
      <p class="lead">Ces informations figureront sur votre licence. L’adresse e-mail sera votre identifiant de connexion.</p>
      ${S.status?.problem === 'poste' ? html`<div class="banner red mt16">${icon('alert')}<span>La licence enregistrée ne correspond pas à ce poste : une nouvelle activation est nécessaire.</span></div>` : nothing}
      <div class="col gap16 mt20">
        <label class="field"><span>Raison sociale</span><input class="input" .value=${f.societe} @input=${bind(f, 'societe')} autofocus data-test="societe"></label>
        <label class="field"><span>E-mail du compte</span><input class="input" type="email" .value=${f.email} @input=${bind(f, 'email')} data-test="email"></label>
        <div class="grid2"><label class="field"><span>NIF <span class="faint">(facultatif)</span></span><input class="input" .value=${f.nif} @input=${bind(f, 'nif')}></label>
        <label class="field"><span>Téléphone <span class="faint">(facultatif)</span></span><input class="input" .value=${f.tel} @input=${bind(f, 'tel')}></label></div>
      </div>${errLine()}`,
    foot: html`<div class="row"><button class="link" @click=${() => { A.step = 3; A.err = ''; update(); }}>J’ai déjà ma clé</button><span class="sp"></span>
      <button class="btn primary lg" ?disabled=${A.busy} data-test="gen" @click=${() => run(async () => { A.req = await call('licence:request', { ...f }); A.step = 2; })}>Continuer ${icon('arrowR', 's16')}</button></div>` });
  if (A.step === 2) return frame({ steps: 2, head: `Demande de licence · poste ${A.req.poste}`,
    body: html`<h2>Envoyez votre demande</h2>
      <p class="lead">Transmettez ce code à ${P().editeur || 'l’éditeur'} (${P().contactEmail}). Vous recevrez une clé valable sur ce poste uniquement, jusqu’au 31 décembre.</p>
      ${requestBox(A.req)}`,
    foot: html`<div class="row"><button class="btn ghost" @click=${() => { A.step = 1; update(); }}>Retour</button><span class="sp"></span>
      <button class="btn primary lg" data-test="havekey" @click=${() => { A.step = 3; update(); }}>J’ai reçu ma clé ${icon('arrowR', 's16')}</button></div>` });
  return frame({ steps: 3, head: `Clé de licence${poste ? ` · poste ${poste}` : ''}`,
    body: html`<h2>Saisissez votre clé</h2>
      <p class="lead">La clé commence par « PPI1. ». Elle est liée à ce poste${poste ? html` (<b>${poste}</b>)` : ''}.</p>
      ${keyBox()}`,
    foot: html`<div class="row"><button class="btn ghost" @click=${() => { A.step = A.req ? 2 : 1; update(); }}>Retour</button></div>` });
}

// ---- mot de passe initial
const pwdHint = p => p.length >= 8 && /\d/.test(p) && /\p{L}/u.test(p);
function choosePassword(title, lead, submit, withKey) {
  const lic = S.status?.licence;
  return frame({ head: `${withKey ? 'Réinitialisation' : 'Création de l’accès'} · ${lic?.societe || ''}`,
    body: html`<h2>${title}</h2><p class="lead">${lead}</p>
      <div class="col gap16 mt20">
        <label class="field"><span>Identifiant</span><input class="input" .value=${lic?.email || ''} disabled></label>
        ${withKey ? html`<label class="field"><span>Clé de licence installée</span><textarea class="textarea mono" rows="3" .value=${A.key} @input=${bind(A, 'key')}></textarea></label>` : nothing}
        <label class="field"><span>Mot de passe</span><input class="input" type=${A.show ? 'text' : 'password'} .value=${A.pwd} @input=${bind(A, 'pwd')} autofocus data-test="pwd">
          <span class="hint ${pwdHint(A.pwd) ? 'okmsg' : ''}">${pwdHint(A.pwd) ? '✓ ' : ''}Au moins 8 caractères, avec des lettres et des chiffres.</span></label>
        <label class="field"><span>Confirmation</span><input class="input" type=${A.show ? 'text' : 'password'} .value=${A.pwd2} @input=${bind(A, 'pwd2')} data-test="pwd2"
          @keydown=${e => e.key === 'Enter' && submit()}></label>
        <label class="check small"><input type="checkbox" .checked=${A.show} @change=${e => { A.show = e.target.checked; update(); }}>Afficher</label>
      </div>${errLine()}`,
    foot: html`<div class="row">${withKey ? html`<button class="btn ghost" @click=${() => { A.reset = false; A.err = ''; update(); }}>Retour</button>` : nothing}<span class="sp"></span>
      <button class="btn primary lg" ?disabled=${A.busy} data-test="setpwd" @click=${submit}>${withKey ? 'Réinitialiser' : 'Créer mon accès'} ${icon('arrowR', 's16')}</button></div>` });
}
function setPassword() {
  return choosePassword('Créez votre mot de passe', `Licence activée pour ${S.status.licence.societe}. Ce mot de passe protégera l’accès à vos listes sur ce poste.`, () => run(async () => {
    if (A.pwd !== A.pwd2) throw new Error('Les deux mots de passe ne sont pas identiques.');
    await call('licence:setPassword', { password: A.pwd });
    A.pwd = A.pwd2 = '';
    await grant('Accès créé');
    await refresh();
  }));
}

// ---- connexion
function login() {
  const lic = S.status.licence, L = A.login;
  if (!L.email) L.email = lic?.email || '';
  if (A.reset) return choosePassword('Mot de passe oublié', 'Saisissez la clé de licence installée sur ce poste, puis choisissez un nouveau mot de passe.', () => run(async () => {
    if (A.pwd !== A.pwd2) throw new Error('Les deux mots de passe ne sont pas identiques.');
    await call('licence:resetPassword', { key: A.key.trim(), password: A.pwd });
    A.pwd = A.pwd2 = A.key = ''; A.reset = false;
    ok('Mot de passe modifié.');
    await refresh();
  }), true);
  const submit = () => run(async () => {
    const r = await call('licence:login', { email: L.email, password: L.pwd });
    if (!r.ok) throw new Error(r.error || 'Connexion refusée.');
    L.pwd = '';
    await grant('Accès autorisé');
    await refresh();
  });
  return frame({ head: `Déclaration d’accès · poste ${S.status.poste || ''}`,
    body: html`<h2>Bon retour</h2><p class="lead">${lic.societe} · licence valable jusqu’au ${date(lic.echeance)}</p>
      <div class="col gap16 mt20">
        <label class="field"><span>E-mail</span><input class="input" type="email" autocomplete="username" .value=${L.email} @input=${bind(L, 'email')} data-test="login-email"></label>
        <label class="field"><span>Mot de passe</span><input class="input" type="password" autocomplete="current-password" .value=${L.pwd} @input=${bind(L, 'pwd')} autofocus data-test="login-pwd"
          @keydown=${e => e.key === 'Enter' && submit()}></label>
      </div>${errLine()}`,
    foot: html`<div class="row"><button class="link" @click=${() => { A.reset = true; A.err = ''; update(); }}>Mot de passe oublié ?</button><span class="sp"></span>
      <button class="btn primary lg" ?disabled=${A.busy} data-test="login" @click=${submit}>Se connecter ${icon('arrowR', 's16')}</button></div>` });
}

// ---- licence expirée : renouvellement
function expired() {
  const lic = S.status.licence;
  if (!A.req && !A.busy) run(async () => { A.req = await call('licence:request', { societe: lic.societe, email: lic.email, nif: lic.nif }); });
  return frame({ head: `Renouvellement · ${lic.societe}`,
    body: html`<span class="mico red">${icon('calendar', 's20')}</span>
      <h2 class="mt12">Votre licence a expiré</h2>
      <p class="lead">La licence de ${lic.societe} était valable jusqu’au ${date(lic.echeance)}. Renouvelez-la pour retrouver vos listes, votre bibliothèque et vos réglages, conservés sur ce poste.</p>
      ${A.req ? requestBox(A.req) : html`<div class="skel mt20" style="height:120px"></div>`}
      ${keyBox('Installer la nouvelle clé')}`,
    foot: html`<div class="row"><button class="btn ghost sm" @click=${() => backupExpired()}>${icon('save', 's16')}Exporter une sauvegarde</button><span class="sp"></span>
      <button class="btn ghost sm" @click=${() => call('app:quit')}>${icon('power', 's16')}Quitter</button></div>` });
}
async function backupExpired() {
  const { promptBox } = await import('../ui/overlay.js');
  const pwd = await promptBox({ title: 'Sauvegarde chiffrée', label: 'Mot de passe de la sauvegarde', type: 'password', ok: 'Exporter', check: v => v.length < 8 ? 'Au moins 8 caractères.' : '' });
  if (pwd) call('backup:export', { password: pwd }).then(f => f && ok('Sauvegarde enregistrée.')).catch(fail);
}

function simple(ic, title, text, extra = nothing) {
  return frame({ head: 'Contrôle au démarrage',
    body: html`<span class="mico red">${icon(ic, 's20')}</span><h2 class="mt12">${title}</h2><p class="lead">${text}</p>${extra}`,
    foot: html`<div class="row"><button class="btn" @click=${() => call('app:quit')}>Quitter</button><span class="sp"></span><button class="btn primary" @click=${() => refresh()}>Réessayer</button></div>` });
}

export function authView() {
  const st = S.status?.state;
  if (st === 'activation') return activation();
  if (st === 'motdepasse') return setPassword();
  if (st === 'verrouille') return login();
  if (st === 'expiree') return expired();
  if (st === 'horloge') return simple('clock', 'Date du poste incohérente', 'La date de cet ordinateur est antérieure à la dernière utilisation du logiciel. Remettez l’ordinateur à la bonne date et l’heure, puis réessayez.');
  return simple('alert', 'Démarrage impossible', S.status?.problem || S.info?.bootError || 'Une erreur empêche l’ouverture du logiciel.');
}

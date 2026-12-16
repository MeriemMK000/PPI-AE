// Aide : prise en main, questions fréquentes sur le PPI, glossaire des sigles du tarif, raccourcis.
import { html } from '../ui/lit.js';
import { icon } from '../ui/icons.js';
import { call } from '../api.js';
import { S, update, go } from '../state.js';
import { stPill } from '../ui/icons.js';

const H = { q: '' };
const KEYS = [['Ctrl K', 'Recherche universelle et commandes'], ['Ctrl O', 'Importer un fichier'], ['Ctrl L', 'Verrouiller la session'], ['F1', 'Aide'],
  ['↑ ↓', 'Ligne précédente ou suivante'], ['Entrée', 'Valider le code proposé'], ['1 à 9', 'Choisir une réponse'], ['N', 'Ligne suivante à vérifier'], ['Ctrl Z', 'Annuler la dernière action'], ['Ctrl F', 'Filtrer la liste'], ['Échap', 'Fermer le panneau']];
const FAQ = [
  ['Qu’est-ce que le PPI ?', 'Le programme prévisionnel d’importation recense, pour une période (généralement un semestre), les marchandises qu’une entreprise prévoit d’importer : désignation, sous-position tarifaire, quantité et valeur. Il est déposé sur la plateforme numérique du ministère du Commerce extérieur pour être validé avant les importations.'],
  ['Position ou sous-position ?', 'La position est le code à 4 chiffres du Système harmonisé (par exemple 8502, groupes électrogènes). La sous-position nationale compte 10 chiffres (8502131000) : c’est elle qui fixe les droits, la TVA et les formalités. Le logiciel renseigne les deux.'],
  ['Pourquoi certaines lignes sont « à préciser » ?', 'Le tarif distingue parfois les marchandises par un seuil (puissance, tension, poids, matière…). Si la désignation ne le donne pas, le logiciel vous pose la question au lieu de deviner. Répondez une fois : la réponse vaut pour toutes les lignes identiques et pour vos prochaines listes.'],
  ['Que signifient les statuts ?', 'Validée : vous avez confirmé le code. Classée : le moteur est certain. À confirmer : un code est proposé mais mérite votre regard. À préciser : une question reste ouverte. Sans code : la désignation est trop vague.'],
  ['Mon fichier d’origine est-il modifié ?', 'Jamais. L’export crée une copie où seules les colonnes « Position » et « Sous-position » sont remplies. Les autres colonnes, formules, mises en forme et feuilles sont conservées à l’identique.'],
  ['Comment le logiciel apprend-il ?', 'Chaque code validé est retenu dans la bibliothèque, avec sa désignation. Dans les listes suivantes, la même désignation reprend le même code, et les désignations proches en bénéficient aussi. Vous pouvez corriger ou importer la bibliothèque à tout moment.'],
  ['Qu’est-ce que l’U.Q.N ?', 'L’unité de quantité normalisée exigée par le tarif pour la sous-position (kg, unité, m², litre…). Les contrôles signalent les lignes dont l’unité diffère, pour préparer la conversion avant la saisie.'],
  ['Qu’est-ce que le DAPS ?', 'Le droit additionnel provisoire de sauvegarde (30 % à 200 %) frappe certaines marchandises. Le logiciel le signale et l’intègre aux estimations de droits.'],
  ['Les codes proposés engagent-ils l’administration ?', 'Non. Ce sont des propositions argumentées. En cas de doute, confirmez auprès de votre transitaire ou demandez un renseignement tarifaire à la Direction générale des douanes.'],
  ['Puis-je utiliser le logiciel sur un autre ordinateur ?', 'La licence est liée à un poste. Pour changer d’ordinateur, exportez une sauvegarde, puis demandez une nouvelle clé pour le nouveau poste à l’éditeur.'],
];
const GUIDE = [
  ['upload', 'Importez votre fichier', 'Glissez le fichier Excel de vos besoins. Les colonnes (désignation, quantité, valeur…) sont reconnues automatiquement ; vérifiez-les puis lancez le classement.'],
  ['target', 'Traitez les lignes à vérifier', 'Le bouton « Suivante à vérifier » vous conduit de question en question. Validez d’un clic ou d’une touche ; les lignes identiques suivent.'],
  ['checks', 'Contrôlez', 'L’onglet Contrôles liste ce qui bloque le dépôt : codes manquants, quantités absentes, unités à convertir, formalités à prévoir.'],
  ['download', 'Exportez', 'Récupérez votre fichier d’origine complété, la synthèse par sous-position et un rapport PDF pour votre dossier.'],
];

export function helpView() {
  const ab = Object.entries(S.E.D.ab), q = S.E.nz(H.q);
  const G = ab.filter(([k, v]) => !q || S.E.nz(k + ' ' + v).includes(q));
  const p = S.info;
  return html`<div class="page help" style="max-width:1100px">
    <div class="page-h"><div class="t"><h1>Aide</h1><p>Prise en main, questions fréquentes et glossaire des sigles du tarif.</p></div>
      <button class="btn" @click=${() => call('mail:open', { to: p.contactEmail, subject: `Assistance ${p.nom}`, body: `Bonjour,\n\n\n\nLicence : ${S.status.licence?.id || ''}\nVersion : ${p.version}` }).catch(() => {})}>${icon('mail', 's16')}Contacter l’assistance</button></div>
    <div class="grid2" style="grid-template-columns:repeat(4,1fr)">${GUIDE.map(([ic, t, d], i) => html`<div class="card pad"><span class="mico">${icon(ic, 's20')}</span><div class="xs faint mt12">Étape ${i + 1}</div><h3 class="mt4">${t}</h3><p class="small mt8">${d}</p></div>`)}</div>
    <div class="grid2 mt24" style="grid-template-columns:1.5fr 1fr;align-items:start">
      <div><h3 style="margin-top:0">Questions fréquentes</h3>${FAQ.map(([t, d]) => html`<details><summary>${t}</summary><p class="mt8">${d}</p></details>`)}</div>
      <div class="col gap16"><div class="card pad"><h3 style="margin-top:0">Raccourcis clavier</h3><div class="glossary mt12">${KEYS.map(([k, t]) => html`<span><span class="kbd">${k}</span></span><span class="small">${t}</span>`)}</div></div>
        <div class="card pad"><h3 style="margin-top:0">Statuts des lignes</h3><div class="col gap8 mt12">${['V', 'C', 'K', 'P', 'N'].map(s => stPill(s))}</div></div></div>
    </div>
    <div class="card pad mt24"><div class="row"><h3 class="grow" style="margin:0">Glossaire des sigles du tarif</h3>
      <div class="search" style="width:280px">${icon('search', 's16')}<input class="input sm" placeholder="Rechercher un sigle" .value=${H.q} @input=${e => { H.q = e.target.value; update(); }}></div></div>
      <div class="glossary mt16">${G.map(([k, v]) => html`<b>${k}</b><span>${v}</span>`)}</div></div>
    <p class="xs faint mt24">${p.nom} ${p.version} · ${S.T.edition} · <button class="link xs" @click=${() => go('parametres', { sec: 'licence' })}>Licence</button></p>
  </div>`;
}

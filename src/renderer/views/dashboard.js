// Accueil : état des listes, bibliothèque, échéance du programme, activité.
import { html, nothing } from '../ui/lit.js';
import { icon, STATUTS } from '../ui/icons.js';
import { S, go, R } from '../state.js';
import { n0, pl, ago, dateLong, cut } from '../ui/format.js';
import { tipAt, tipOff } from '../ui/overlay.js';
import { index } from '../ppi/listes.js';
import { statusBar, readyPct } from './lists.js';
import { yard } from '../ui/scene.js';

const ST = ['V', 'C', 'K', 'P', 'N'];
const JI = { import: 'upload', export: 'download', bib: 'library', tarif: 'database', reglage: 'settings' };

function deadline() {
  const c = R().calendrier;
  if (!c.echeance) return html`<div class="card pad"><div class="row"><span class="mico">${icon('calendar', 's20')}</span><div class="grow"><h3>Échéance du programme</h3>
    <p class="small muted mt4">Indiquez la date limite de dépôt de votre prochain PPI pour suivre le compte à rebours.</p></div></div>
    <button class="btn sm mt12" @click=${() => go('parametres', { sec: 'calendrier' })}>Renseigner l’échéance</button></div>`;
  const d = Math.ceil((new Date(c.echeance + 'T23:59:59') - Date.now()) / 864e5);
  const tone = d < 0 ? 'red' : d <= 15 ? 'amber' : 'green';
  return html`<div class="card pad"><div class="row"><span class="mico ${tone}">${icon('calendar', 's20')}</span><div class="grow"><div class="label">${c.libelle || 'Dépôt du programme'}</div>
    <div class="strong mt4">${dateLong(c.echeance)}</div></div>
    <div style="text-align:right"><div style="font-size:28px;font-weight:700;letter-spacing:-.03em">${d < 0 ? 'Passée' : d === 0 ? 'Aujourd’hui' : `J-${d}`}</div></div></div>
    <p class="xs faint mt8">Vérifiez les dates officielles sur la plateforme du ministère du Commerce extérieur.</p></div>`;
}

export function dashboardView() {
  const L = index(), lic = S.status.licence, ent = R().entreprise;
  const T = { V: 0, C: 0, K: 0, P: 0, N: 0 };
  for (const x of L) for (const s of ST) T[s] += x.counts?.[s] || 0;
  const tot = ST.reduce((a, s) => a + T[s], 0), auto = T.V + T.C;
  const B = Object.values(S.docs.bibliotheque || {}).filter(e => e.c);
  const m0 = new Date(); m0.setDate(1); m0.setHours(0, 0, 0, 0);
  const newB = B.filter(e => e.t >= m0.getTime()).length;
  const ch = new Map();
  for (const e of B) { const c = e.c.slice(0, 2); ch.set(c, (ch.get(c) || 0) + 1); }
  const top = [...ch].sort((a, b) => b[1] - a[1]).slice(0, 7), mx = top[0]?.[1] || 1;
  const hours = Math.round(auto * 2 / 60);
  const h = new Date().getHours();
  const qui = ent.nom || lic.societe;
  const pct = tot ? Math.round(auto / tot * 100) : 0;
  return html`<div class="page">
    <section class="hero" data-parallax>
      ${yard('accueil')}
      <div class="hero-copy">
        <div class="eyebrow">${dateLong(new Date())} · ${S.T.edition}</div>
        <h1>${h < 18 ? 'Bonjour' : 'Bonsoir'}${qui ? `, ${qui}` : ''}</h1>
        <p>${n0(S.E.R.length)} sous-positions du tarif chargées, prêtes à classer vos articles.</p>
        <div class="stats">
          <div><b class="lime">${pct} %</b>lignes prêtes</div>
          <div><b>${n0(L.length)}</b>${L.length > 1 ? 'listes' : 'liste'}</div>
          <div><b>${n0(B.length)}</b>appris</div>
        </div>
        <div class="row"><button class="btn ok lg" @click=${() => go('import')} data-test="dash-import">${icon('upload', 's16')}Importer un fichier</button>
          <button class="btn lg" @click=${() => go('annuaire')}>${icon('search', 's16')}Chercher un code</button></div>
      </div>
    </section>

    <div class="kpis mt16">
      <div class="card kpi tilt"><div class="lbl"><span class="ico">${icon('lists', 's16')}</span>Listes PPI</div><div class="val">${n0(L.length)}</div>
        <div class="sub">${pl(L.filter(x => readyPct(x.counts) < 100).length, 'en cours', 'en cours')}</div></div>
      <div class="card kpi tilt"><div class="lbl"><span class="ico green">${icon('checks', 's16')}</span>Lignes prêtes</div><div class="val">${n0(auto)}</div>
        <div class="sub">${tot ? `${pct} % des ${n0(tot)} lignes` : 'Aucune ligne importée'}</div></div>
      <div class="card kpi tilt"><div class="lbl"><span class="ico violet">${icon('library', 's16')}</span>Désignations apprises</div><div class="val">${n0(B.length)}</div>
        <div class="sub">${newB ? `+${n0(newB)} ce mois-ci` : 'Reprises automatiquement'}</div></div>
      <div class="card kpi tilt"><div class="lbl"><span class="ico amber">${icon('clock', 's16')}</span>Temps gagné estimé</div><div class="val">${n0(hours)} h</div>
        <div class="sub">sur la base de 2 min par ligne classée</div></div>
    </div>

    <div class="dash mt16">
      <div class="card"><div class="card-h"><h3>Fichiers en traitement</h3><button class="link small" @click=${() => go('listes')}>Statistiques de tous les fichiers</button></div>
        ${L.length ? [...L].sort((a, b) => b.modifie - a.modifie).slice(0, 5).map(x => html`<div class="list-card" style="grid-template-columns:1fr 180px 100px" @click=${() => go('liste', { id: x.id })}>
          <div class="row gap12"><span class="ic">${icon('sheet')}</span><div style="overflow:hidden"><div class="strong ellipsis">${x.nom}</div><div class="xs faint">${pl(x.lignes, 'ligne', 'lignes')} · ${n0((x.counts?.V || 0) + (x.counts?.C || 0))} prêtes${x.counts?.N ? ` · ${n0(x.counts.N)} sans code` : ''} · ${ago(x.modifie)}</div></div></div>
          <div><div class="small"><b>${readyPct(x.counts)} %</b> <span class="faint">prêtes</span></div>${statusBar(x.counts)}</div>
          <div class="row end">${x.counts && x.counts.K + x.counts.P + x.counts.N ? html`<span class="chip amber">${n0(x.counts.K + x.counts.P + x.counts.N)} à vérifier</span>` : html`<span class="chip green">Terminée</span>`}</div>
        </div>`) : html`<div class="empty"><div class="ill">${icon('sheet', 's24')}</div><h3>Commencez par importer un fichier</h3>
          <p>Glissez le fichier Excel de vos besoins : chaque article reçoit sa position et sa sous-position.</p><button class="btn primary" @click=${() => go('import')}>Importer un fichier</button></div>`}</div>
      <div class="col gap12">
        ${deadline()}
        <button class="qa" @click=${() => go('annuaire')}><span class="ic">${icon('search')}</span><span><b>Rechercher dans le tarif</b><small>Par mot courant, terme technique ou code</small></span></button>
        <button class="qa" @click=${() => go('simulateur')}><span class="ic green">${icon('calculator')}</span><span><b>Simuler des droits</b><small>DD, DAPS et TVA pour une valeur donnée</small></span></button>
        <button class="qa" @click=${() => go('bibliotheque')}><span class="ic violet">${icon('library')}</span><span><b>Bibliothèque</b><small>Vos désignations et codes validés</small></span></button>
      </div>
    </div>

    <div class="grid3 mt16">
      <div class="card pad"><h3>Avancement global</h3><p class="xs faint mt4">Toutes listes confondues</p>
        ${tot ? html`<div class="mt16">${statusBar(T, false)}</div><div class="legend mt12" style="flex-direction:column;gap:8px">${ST.map(s => html`<span><span class="dot c-${s}"></span><span class="grow">${STATUTS[s].t}</span><b>${n0(T[s])}</b></span>`)}</div>`
          : html`<p class="small muted mt16">Aucune ligne pour l’instant.</p>`}</div>
      <div class="card pad"><h3>Chapitres les plus fréquents</h3><p class="xs faint mt4">Désignations apprises par chapitre</p>
        ${top.length ? html`<div class="hbars mt16">${top.map(([c, n]) => html`<div class="hbar" @mousemove=${e => tipAt(e, html`<b>Chapitre ${c}</b><br>${S.E.D.ch[+c] || ''}<br>${pl(n, 'désignation', 'désignations')}`)} @mouseleave=${tipOff}>
          <span class="n ellipsis"><b>${c}</b>${cut(S.E.D.ch[+c] || '', 34)}</span><span class="v">${n0(n)}</span><span class="track"><i style="width:${n / mx * 100}%"></i></span></div>`)}</div>`
          : html`<p class="small muted mt16">Vos validations alimenteront cette répartition.</p>`}</div>
      <div class="card pad"><h3>Activité récente</h3>
        ${(S.docs.journal || []).length ? html`<div class="col mt12" style="gap:10px">${S.docs.journal.slice(0, 6).map(j => html`<div class="row" style="align-items:flex-start">
          <span class="ico" style="width:26px;height:26px;border-radius:7px;display:grid;place-items:center;background:var(--subtle);color:var(--text-2);flex:none">${icon(JI[j.type] || 'history', 's14')}</span>
          <div class="grow"><div class="small">${j.text}</div><div class="xs faint">${ago(j.t)}</div></div></div>`)}</div>`
          : html`<p class="small muted mt12">Vos imports et exports apparaîtront ici.</p>`}</div>
    </div>
  </div>`;
}

// Couches superposées : notifications, fenêtres modales, tiroir latéral, menus, infobulles.
import { html, nothing } from './lit.js';
import { icon } from './icons.js';
import { S, update } from '../state.js';

let seq = 0;
// ---- notifications
export function toast(text, { kind = 'info', title = '', action = null, ms = 4800 } = {}) {
  const t = { id: ++seq, text, kind, title, action };
  S.ui.toasts = [...S.ui.toasts.slice(-3), t];
  update();
  if (ms) setTimeout(() => closeToast(t.id), ms + (action ? 3000 : 0));
  return t.id;
}
export const ok = (text, o = {}) => toast(text, { kind: 'ok', ...o });
export const fail = (e, o = {}) => toast(String(e?.message || e), { kind: 'err', ms: 7000, ...o });
export const warn = (text, o = {}) => toast(text, { kind: 'warn', ms: 6500, ...o });
export function closeToast(id) { S.ui.toasts = S.ui.toasts.filter(t => t.id !== id); update(); }
const TI = { ok: 'check', err: 'x', warn: 'alert', info: 'info' };
export const toastsView = () => html`<div class="toasts" role="status" aria-live="polite">${S.ui.toasts.map(t => html`
  <div class="toast ${t.kind}">
    <span class="ti">${icon(TI[t.kind], 's14')}</span>
    <div class="tx">${t.title ? html`<b>${t.title}</b>` : nothing}${t.text}</div>
    ${t.action ? html`<button class="ta" @click=${() => { closeToast(t.id); t.action.run(); }}>${t.action.label}</button>` : nothing}
    <button class="tc" aria-label="Fermer" @click=${() => closeToast(t.id)}>${icon('x', 's16')}</button>
  </div>`)}</div>`;

// ---- fenêtre modale : body(m) reçoit l'objet modal, qui peut garder son propre état (m.s)
export function modal({ title, icon: ic, tone, body, foot, size = '', onClose, dismiss = true, s = {} }) {
  return new Promise(resolve => {
    const m = { id: ++seq, title, ic, tone, body, foot, size, dismiss, s, busy: false };
    m.close = v => { if (S.ui.modal !== m) return; S.ui.modal = m.prev || null; onClose?.(v); resolve(v); update(); };
    m.prev = S.ui.modal;
    S.ui.modal = m;
    update();
    requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector('.modal [autofocus], .modal input, .modal .btn.primary')?.focus()));
  });
}
export function modalView() {
  const m = S.ui.modal;
  if (!m) return nothing;
  return html`<div class="scrim" @click=${() => m.dismiss && !m.busy && m.close(undefined)}></div>
  <div class="modal ${m.size}" role="dialog" aria-modal="true" aria-label=${m.title} @keydown=${e => { if (e.key === 'Escape' && m.dismiss && !m.busy) { e.stopPropagation(); m.close(undefined); } }}>
    <div class="mh">
      ${m.ic ? html`<span class="mico ${m.tone || ''}">${icon(m.ic, 's20')}</span>` : nothing}
      <h2>${m.title}</h2>
      ${m.dismiss ? html`<button class="btn ghost icon sm" aria-label="Fermer" ?disabled=${m.busy} @click=${() => m.close(undefined)}>${icon('x')}</button>` : nothing}
    </div>
    <div class="mb">${m.body(m)}</div>
    ${m.foot ? html`<div class="mf">${m.foot(m)}</div>` : nothing}
  </div>`;
}

export function confirmBox({ title, text, ok: okLabel = 'Confirmer', danger = false, ic }) {
  return modal({
    title, ic: ic || (danger ? 'alert' : 'question'), tone: danger ? 'red' : '',
    body: () => html`<p class="muted">${text}</p>`,
    foot: m => html`<button class="btn" @click=${() => m.close(false)}>Annuler</button>
      <button class="btn ${danger ? 'danger solid' : 'primary'}" autofocus @click=${() => m.close(true)}>${okLabel}</button>`,
  }).then(v => !!v);
}

export function promptBox({ title, label, value = '', ok: okLabel = 'Enregistrer', hint = '', placeholder = '', type = 'text', check }) {
  return modal({
    title, s: { v: value, err: '' },
    body: m => html`<label class="field"><span>${label}</span>
      <input class="input" type=${type} .value=${m.s.v} placeholder=${placeholder} autofocus
        @input=${e => { m.s.v = e.target.value; m.s.err = ''; update(); }}
        @keydown=${e => { if (e.key === 'Enter') submit(m); }}>
      ${m.s.err ? html`<span class="err">${m.s.err}</span>` : hint ? html`<span class="hint">${hint}</span>` : nothing}</label>`,
    foot: m => html`<button class="btn" @click=${() => m.close(null)}>Annuler</button><button class="btn primary" @click=${() => submit(m)}>${okLabel}</button>`,
  });
  function submit(m) {
    const v = String(m.s.v).trim(), e = check?.(v);
    if (e) { m.s.err = e; update(); return; }
    m.close(v);
  }
}

// ---- tiroir latéral
export function drawer(d) { S.ui.drawer = d; update(); }
export function closeDrawer() { S.ui.drawer = null; update(); }
export function drawerView() {
  const d = S.ui.drawer;
  if (!d) return nothing;
  return html`<div class="scrim" @click=${closeDrawer}></div>
  <aside class="drawer" role="dialog" aria-modal="true" aria-label=${d.label || 'Détail'} @keydown=${e => { if (e.key === 'Escape') { e.stopPropagation(); closeDrawer(); } }}>
    ${d.view()}
  </aside>`;
}

// ---- menu contextuel ancré sous un bouton
export function menu(ev, items) {
  ev.stopPropagation();
  const r = ev.currentTarget.getBoundingClientRect();
  const w = 260, x = Math.min(r.left, innerWidth - w - 12);
  const up = r.bottom + 40 * items.length > innerHeight;
  S.ui.menu = { x, y: up ? null : r.bottom + 6, yb: up ? innerHeight - r.top + 6 : null, items };
  update();
}
export function menuView() {
  const m = S.ui.menu;
  if (!m) return nothing;
  const st = `left:${m.x}px;${m.y != null ? `top:${m.y}px` : `bottom:${m.yb}px`}`;
  return html`<div class="menu" style=${st} role="menu" @click=${e => e.stopPropagation()}>${m.items.map(it => it === '-' ? html`<hr>` : html`
    <button role="menuitem" class=${it.danger ? 'danger' : ''} ?disabled=${it.disabled} @click=${() => { S.ui.menu = null; update(); it.run(); }}>
      ${it.icon ? icon(it.icon, 's16') : nothing}<span class="grow">${it.label}${it.sub ? html`<small>${it.sub}</small>` : nothing}</span>
      ${it.kbd ? html`<span class="kbd">${it.kbd}</span>` : nothing}
    </button>`)}</div>`;
}
document.addEventListener('click', () => { if (S.ui.menu) { S.ui.menu = null; update(); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.ui.menu) { S.ui.menu = null; update(); } }, true);
// Échap ferme le tiroir où que soit le focus (sauf si une fenêtre modale est ouverte par-dessus)
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.ui.drawer && !S.ui.modal && !S.ui.palette && !e.defaultPrevented) { e.preventDefault(); closeDrawer(); } });

// ---- infobulle des graphiques
export function tipAt(e, content) { S.ui.tip = { x: e.clientX, y: e.clientY, content }; update(); }
export function tipOff() { if (S.ui.tip) { S.ui.tip = null; update(); } }
export function tipView() {
  const t = S.ui.tip;
  if (!t) return nothing;
  const x = Math.min(t.x + 14, innerWidth - 330), y = Math.min(t.y + 16, innerHeight - 80);
  return html`<div class="tip" style="left:${x}px;top:${y}px">${t.content}</div>`;
}

// ---- tâche longue avec retour visuel
export async function busy(label, fn) {
  const id = toast(label, { kind: 'info', ms: 0 });
  try { return await fn(); } finally { closeToast(id); }
}

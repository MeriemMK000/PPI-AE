// Décor 3D : cube du logo, parc à conteneurs (CSS 3D), inclinaison des cartes et parallaxe à la souris.
import { html } from './lit.js';

export const cube = (cls = '') => html`<span class="cube-w"><span class="cube ${cls}"><i></i><i></i><i></i><i></i><i></i><i></i></span></span>`;

// [x, y, étage, couleur, code, court]
const QUAI = [
  [20, 20, 0, 'lime', '850212'], [190, 20, 0, 'violet', '840890'], [190, 20, 1, 'white', '871690'], [360, 20, 0, 'coral', '853710'], [360, 20, 1, 'ink', '850590'],
  [20, 92, 0, 'steel', '853649'], [20, 92, 1, 'teal', '850161'], [190, 92, 0, 'white', '870850'], [470, 92, 0, 'lime', '848180', 1],
  [40, 250, 0, 'coral', '392690'], [210, 250, 0, 'teal', '731815'], [210, 250, 1, 'lime', '841370'], [380, 250, 0, 'violet', '847130'], [380, 250, 1, 'steel', '850440'],
  [40, 322, 0, 'white', '401120', 1], [300, 322, 0, 'ink', '848340'], [470, 322, 0, 'coral', '902610', 1],
];
const ACCUEIL = [
  [40, 30, 0, 'lime', '850212'], [210, 30, 0, 'violet', '840890'], [210, 30, 1, 'white', '871690'],
  [40, 102, 0, 'coral', '853710'], [40, 102, 1, 'teal', '850161'], [380, 102, 0, 'white', '870850', 1],
  [120, 260, 0, 'steel', '853649'], [290, 260, 0, 'lime', '841370'], [290, 260, 1, 'violet', '847130'],
];

export function yard(kind = 'quai') {
  const L = kind === 'accueil' ? ACCUEIL : QUAI;
  return html`<div class="yard3d" aria-hidden="true"><div class="yard">
    <div class="floor"></div><div class="lane" style="top:182px"></div>
    ${L.map(([x, y, z, c, code, s], i) => html`<div class="ctn k-${c} ${s ? 'short' : ''}" style=${`--x:${x};--y:${y};--z:${z};--d:${(0.15 + i * 0.09 + z * 0.35).toFixed(2)}s`}>
      <i class="t"></i><i class="fr"><small>PPIU ${String(204851 + i * 7919).slice(0, 6)}</small><b>${code}</b></i><i class="en"></i></div>`)}
    <div class="beam"></div>
  </div></div>`;
}

// ---- effets à la souris : inclinaison des éléments .tilt, parallaxe des scènes [data-parallax]
let cur = null, ev = null, raf = 0;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = v => Math.max(-1, Math.min(1, v));
function reset(t) { t.style.setProperty('--rx', '0deg'); t.style.setProperty('--ry', '0deg'); t.classList.remove('on'); }
function frame() {
  raf = 0;
  const e = ev;
  if (!e || reduce.matches) return;
  for (const s of document.querySelectorAll('[data-parallax]')) {
    s.style.setProperty('--mx', clamp((e.clientX / innerWidth - 0.5) * 2).toFixed(3));
    s.style.setProperty('--my', clamp((e.clientY / innerHeight - 0.5) * 2).toFixed(3));
  }
  const t = e.target?.closest?.('.tilt');
  if (cur && cur !== t) { reset(cur); cur = null; }
  if (t) {
    const r = t.getBoundingClientRect(), px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
    const k = Math.min(9, 2600 / Math.max(r.width, 1));
    t.style.setProperty('--ry', `${(px * k).toFixed(2)}deg`);
    t.style.setProperty('--rx', `${(-py * k).toFixed(2)}deg`);
    t.classList.add('on');
    cur = t;
  }
}
export function initFx() {
  addEventListener('pointermove', e => { ev = e; if (!raf) raf = requestAnimationFrame(frame); }, { passive: true });
  document.addEventListener('pointerleave', () => { if (cur) { reset(cur); cur = null; } });
  addEventListener('resize', placeDock);
  document.fonts?.ready.then(placeDock);
}

// ---- pastille citron vert qui glisse sous l'onglet actif du dock
export function placeDock() {
  const ind = document.querySelector('.dock-ind');
  if (!ind) return;
  const a = document.querySelector('.dock-nav .nav[aria-current="page"]');
  if (!a) { ind.style.width = '0px'; ind.style.opacity = '0'; return; }
  ind.style.opacity = '1';
  ind.style.transform = `translateX(${a.offsetLeft}px)`;
  ind.style.width = `${a.offsetWidth}px`;
}

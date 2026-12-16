// Mise en forme française : nombres, montants, dates, codes tarifaires.
import { html } from './lit.js';

export const n0 = v => v == null || Number.isNaN(+v) ? '—' : Number(v).toLocaleString('fr-FR', { maximumFractionDigits: 0 });
export const n2 = (v, d = 2) => v == null || Number.isNaN(+v) ? '—' : Number(v).toLocaleString('fr-FR', { maximumFractionDigits: d });
// devise affichée : le dinar s'écrit toujours DA
export const cl = c => !c || c === 'DZD' || c === 'DA' ? 'DA' : c;
export const money = (v, cur = 'DA', d = 0) => v == null || Number.isNaN(+v) ? '—'
  : Number(v).toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d }) + ' ' + cl(cur);
export const da = v => money(v, 'DA');
export const DEVISES = ['DZD', 'EUR', 'USD', 'CNY', 'GBP', 'CHF', 'TRY', 'AED', 'JPY'];
export const compact = v => {
  if (v == null || Number.isNaN(+v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e9) return n2(v / 1e9, 2) + ' Md';
  if (a >= 1e6) return n2(v / 1e6, 2) + ' M';
  if (a >= 1e4) return n2(v / 1e3, 1) + ' k';
  return n2(v, 0);
};
export const pct = (v, d = 0) => v == null || Number.isNaN(+v) ? '—' : n2(v, d) + ' %';
export const pl = (n, one, many) => `${n0(n)} ${Math.abs(n) > 1 ? many : one}`;

const D = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const DL = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const DT = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const toDate = v => v instanceof Date ? v : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v + 'T12:00:00') : new Date(v);
export const date = v => v ? D.format(toDate(v)) : '—';
export const dateLong = v => v ? DL.format(toDate(v)) : '—';
export const dateTime = v => v ? DT.format(toDate(v)) : '—';
export function ago(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'à l’instant';
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  if (s < 86400 * 7) { const d = Math.floor(s / 86400); return d === 1 ? 'hier' : `il y a ${d} jours`; }
  return 'le ' + date(t);
}

export const digits = c => String(c || '').replace(/\D/g, '');
// codes affichés sans points : 8538909100, la position (4 premiers chiffres) en gras
export const code = (c, cls = '') => { const d = digits(c); return d ? html`<span class="code ${cls}"><b>${d.slice(0, 4)}</b>${d.slice(4)}</span>` : html`<span class="faint">—</span>`; };
export const dotted = d => { d = digits(d); return d.length === 10 ? `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}.${d.slice(8)}` : d; };
export const initials = s => String(s || '?').split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';
export const uid = () => (Date.now().toString(36) + Math.random().toString(36).slice(2, 8)).slice(0, 14);
export const cut = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

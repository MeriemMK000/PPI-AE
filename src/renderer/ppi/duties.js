// Droits et taxes à l'importation : estimation indicative à partir des taux du tarif.
// Base retenue : valeur en douane (CAF) = valeur déclarée × (1 + fret % + assurance %).
// DD = CAF × taux DD ; DAPS = CAF × taux DAPS ; TVA = (CAF + DD + DAPS) × taux TVA.
// Les autres taxes (TIC, D.P.E, T.PNEU…) dépendent de quantités ou de barèmes : elles sont signalées, pas chiffrées.

export const pct = v => v === 'ex' || v === '-' || v === '' || v == null ? 0 : (+v || 0) / 100;
export const rateLabel = v => v === 'ex' ? 'Exonéré' : v === '-' ? '–' : `${v} %`;
export const ddClass = v => v === 'ex' ? 'd0' : v === '60' ? 'd60' : `d${v}`;

// « T.S.V; DAPS (70%) » -> [{ k: 'T.S.V', t: 'Taxe sanitaire…' }, { k: 'DAPS', p: 70, t: … }]
export function otherTaxes(r, ab = {}) {
  return String(r?.[7] || '').split(';').map(s => s.trim()).filter(Boolean).map(s => {
    const m = s.match(/^D\.?A\.?P\.?S\s*\((\d+(?:[.,]\d+)?)\s*%\)/i);
    if (m) return { k: 'DAPS', p: parseFloat(m[1].replace(',', '.')), t: ab['D.A.P.S'] || 'Droit additionnel provisoire de sauvegarde' };
    return { k: s, t: ab[s] || '' };
  });
}
export const dapsOf = (r, ab) => otherTaxes(r, ab).find(x => x.k === 'DAPS')?.p || 0;
export function formalities(r, ab = {}) {
  return String(r?.[8] || '').split(';').map(s => s.trim()).filter(Boolean).map(k => ({ k, t: ab[k] || '' }));
}

export function cif(v, { fret = 0, assurance = 0 } = {}) { return v == null ? null : v * (1 + (+fret || 0) / 100 + (+assurance || 0) / 100); }

// estimation pour une valeur exprimée dans une devise donnée
export function duties(r, value, opts = {}, ab = {}) {
  if (!r || value == null) return null;
  const base = cif(value, opts), dd = base * pct(r[5]), daps = base * dapsOf(r, ab) / 100, tva = (base + dd + daps) * pct(r[6]);
  const autres = otherTaxes(r, ab).filter(x => x.k !== 'DAPS');
  return { base, dd, daps, tva, total: dd + daps + tva, autres, cumul: base ? (dd + daps + tva) / base * 100 : 0 };
}

// conversion en dinars à partir des taux saisis dans les paramètres (DZD pour 1 unité)
export function toDZD(v, cur, taux = {}) {
  if (v == null) return null;
  if (!cur || cur === 'DZD') return v;
  const t = +taux[cur];
  return t > 0 ? v * t : null;
}

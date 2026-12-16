// Assistant IA facultatif : propose une sous-position parmi des candidats tirés du tarif.
// La désignation n'est envoyée que si l'entreprise a saisi sa clé API et lance l'analyse.
import { call } from '../api.js';
import { S, R } from '../state.js';

export const aiReady = () => !!(R()?.ia?.cle && R()?.ia?.actif);

const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['code', 'autres', 'fiabilite', 'raison', 'hypothese', 'question'],
  properties: {
    code: { type: 'string', description: 'Sous-position retenue, au format 0000.00.00.00, choisie dans la liste fournie ; chaîne vide si aucune ne convient.' },
    autres: { type: 'array', items: { type: 'string' }, description: 'Jusqu’à 4 autres sous-positions plausibles de la liste.' },
    fiabilite: { type: 'string', enum: ['élevée', 'moyenne', 'faible'] },
    raison: { type: 'string', description: 'Justification courte en français (règles générales interprétatives, notes de section ou de chapitre).' },
    hypothese: { type: 'string', description: 'Hypothèse faite sur la marchandise, chaîne vide si aucune.' },
    question: { type: 'string', description: 'Question unique à poser à l’importateur si une information manque pour trancher, sinon chaîne vide.' },
  },
};
const SYSTEM = `Tu es un spécialiste du classement tarifaire des marchandises dans le tarif douanier algérien, fondé sur le Système harmonisé.
Tu reçois la désignation commerciale d'un article importé et une liste de sous-positions candidates extraites du tarif (code et libellés hiérarchiques).
Choisis la sous-position la plus juste en appliquant les règles générales interprétatives (RGI 1 à 6) : libellé des positions et notes d'abord, puis matière ou fonction essentielle.
Ne choisis qu'un code présent dans la liste. Si la désignation ne permet pas de trancher, choisis le code le plus probable, indique ton hypothèse, mets une fiabilité moyenne ou faible et pose une seule question précise.
Réponds en français, brièvement.`;

// candidats : ceux du moteur, des familles reconnues, de la recherche par mots
function candidates(M, i) {
  const E = S.E, o = M.sol(i), t = (M.desc(i) + ' ' + M.ex2(i) + ' ' + (o.g.note || '')).trim();
  const C = new Set([...(o.cand || []), ...(o.g.base || [])]);
  for (const m of E.match(t).slice(0, 4)) for (const c of E.under(m.P, t).slice(0, 25)) C.add(c);
  for (const r of (E.find(M.desc(i)).l || []).slice(0, 30)) C.add(r[0]);
  const c = E.close(t);
  if (c) for (const x of E.under(c.P, t).slice(0, 20)) C.add(x);
  return [...C].filter(c => E.BY.has(c)).slice(0, 140);
}

export async function analyse(M, i, extra = '') {
  const E = S.E, cand = candidates(M, i);
  const lines = cand.map(c => { const r = E.at(c); return `${c} | ${E.full(r).join(' > ')}`; }).join('\n');
  const q = [
    `Désignation : ${M.desc(i)}`,
    M.ex2(i) && `Précisions du fichier : ${M.ex2(i)}`,
    M.sol(i).g.note && `Précision de l'utilisateur : ${M.sol(i).g.note}`,
    extra && `Réponse de l'importateur à ta question : ${extra}`,
    M.origin(i) && `Origine : ${M.origin(i)}`,
    `\nSous-positions candidates (${cand.length}) :\n${lines || '(aucune : propose le code le plus probable du tarif)'}`,
  ].filter(Boolean).join('\n');
  const z = await call('ia:call', { system: SYSTEM, prompt: q, schema: SCHEMA, maxTokens: 2000 });
  if (z.code && !E.BY.has(z.code)) {
    const d = String(z.code).replace(/\D/g, '');
    z.code = d.length === 10 ? `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}.${d.slice(8)}` : '';
  }
  if (!z.code || !E.BY.has(z.code)) throw new Error('L’assistant n’a pas trouvé de sous-position valable dans le tarif.');
  return z;
}

export async function testKey() {
  return call('ia:call', { system: 'Réponds uniquement par OK.', prompt: 'Test de connexion.', maxTokens: 50, test: true });
}

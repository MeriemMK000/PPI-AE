// Outils communs aux tests Node : chargement du tarif en clair et du lexique.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function lexique() {
  const t = f => fs.readFileSync(path.join(ROOT, 'src/data', f), 'utf8');
  const DICO = t('dictionnaire.txt').split('\n').filter(l => l.includes(':'))
    .map(l => { const i = l.lastIndexOf(':'); return l.slice(0, i).trim() + ':' + l.slice(i + 1).trim(); }).join('|');
  const SYN = t('synonymes.js').match(/`([\s\S]*)`/)[1];
  const SEC = JSON.parse(t('sections.js').replace(/^const SEC=/, '').replace(/;\s*$/, '').replace(/'/g, '"'));
  return { DICO, SYN, SEC };
}
export function tarif() {
  const D = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tarif.json'), 'utf8'));
  const notes = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/notes.json'), 'utf8'));
  return { D, notes };
}

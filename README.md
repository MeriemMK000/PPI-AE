# PPI-AE : tarif douanier et classement tarifaire

Application web qui aide à trouver la position tarifaire des marchandises à importer en Algérie.

- **Annuaire** : recherche dans les 17 322 sous-positions du tarif 2024 par mot, terme courant ou code, avec droits, TVA, taxes et formalités.
- **Classement** : import d'un fichier Excel, proposition d'un code à 10 chiffres par ligne, questions si une caractéristique manque, traitement par lots. L'export conserve le fichier d'origine et ajoute les colonnes du tarif.
- **Listes** : fichiers importés enregistrés sous un nom et repris à tout moment.
- **Mémoire** : les codes validés sont retenus et proposés ensuite pour les désignations semblables.
- **Guide** intégré.

> Les taux sont ceux de l'édition 2024 et les codes sont des propositions. Ils doivent être confirmés par un transitaire ou par les services des douanes avant toute déclaration.

## Construire

Il faut Python 3.10 ou plus et Node.js.

```bash
npm ci
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
MDP='mot de passe de l’application' python build.py
```

| Résultat | Usage |
|---|---|
| `dist/Tarif-douanier-Algerie.html` | Version de bureau : un seul fichier, à ouvrir dans Chrome, Edge ou Firefox, sans Internet |
| `dist/web/` | Version en ligne. L'analyse approfondie, la mémoire partagée et l'installation utilisent les services d'un artifact Claude ; ailleurs, l'application fonctionne sans eux |

## Mot de passe

Le mot de passe n'est écrit nulle part dans ce dépôt : il faut le fournir par la variable `MDP`. Il chiffre les données du tarif (`data/tarif.txt`, PBKDF2 et AES-256-GCM). Pour le changer :

```bash
MDP_ACTUEL='ancien' MDP='nouveau' python build.py --maj-donnees
```

Un mot de passe court et numérique peut être retrouvé par essais successifs par quiconque détient `data/tarif.txt` ou le fichier de bureau. Préférez une phrase longue.

## Organisation

| Chemin | Contenu |
|---|---|
| `src/template.html` | Interface et moteur de classement |
| `src/dictionnaire.txt` | Dictionnaire métier : `termes : positions`, la plus courante d'abord |
| `src/synonymes.js`, `src/sections.js` | Termes de recherche et sections du tarif |
| `data/tarif.txt` | Données du tarif, chiffrées |
| `tools/` | Extraction des données depuis le PDF officiel |
| `tests/` | Tests de bout en bout et mesure de justesse |

## Tester

```bash
playwright install chromium
MDP='…' python tests/test_app.py
MDP='…' python tests/precision.py
```

## Mettre à jour le tarif

Avec un nouveau PDF officiel et `pdftotext` (poppler) installé :

```bash
python tools/1_extraire.py tarif.pdf
python tools/2_structurer.py tarif.pdf
python tools/3_publier_donnees.py
MDP='…' python build.py --maj-donnees
```

Ces scripts suivent la mise en page de l'édition 2024 : contrôlez les anomalies affichées si elle change. Les fichiers `data/*.json` en clair ne sont pas versionnés.

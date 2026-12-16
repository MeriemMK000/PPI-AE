# PPI Studio

Logiciel de bureau (Windows) pour préparer le **Programme Prévisionnel d'Importation** : il classe chaque marchandise dans le tarif douanier algérien (position à 4 chiffres, sous-position à 10 chiffres), puis complète le fichier Excel de l'entreprise sans toucher au reste.

> Les codes sont des propositions et les droits des estimations. Faites-les confirmer par un transitaire ou par les services des douanes avant toute déclaration.

## Fonctions

| Module | Ce qu'il fait |
|---|---|
| **Listes PPI** | Import d'un fichier Excel (glisser-déposer) ou d'un copier-coller. Colonnes reconnues automatiquement : désignation, quantité, unité, valeur, devise, origine, position et sous-position existantes. Chaque ligne reçoit un statut : *Validée*, *Classée*, *À confirmer*, *À préciser* (une question est posée : puissance, tension, matière…), *Sans code*. |
| **Mise à jour des lignes identiques** | Valider une désignation valide toutes ses copies dans la liste et l'enseigne à la bibliothèque. |
| **Contrôles** | Lignes à reprendre, désignations classées sous plusieurs codes, unités différentes de l'U.Q.N, lignes soumises au DAPS, formalités (C.C, V.I.M…), désignations trop vagues. Taux de préparation avant dépôt. |
| **Synthèse PPI** | Une ligne par sous-position, quantités et valeurs cumulées : la forme sous laquelle le programme se saisit. |
| **Droits estimés** | DD, DAPS et TVA sur la valeur CAF (fret et assurance en %), taux de change saisis. |
| **Exports** | Le **fichier d'origine complété** : seules les colonnes position et sous-position sont remplies, toutes les autres cellules, formules et mises en forme restent identiques. Également : liste enrichie, synthèse par sous-position, rapport PDF. |
| **Bibliothèque de capitalisation** | Tous les codes validés, repris automatiquement dans les listes suivantes (même désignation, ou désignation proche). Import et export Excel. |
| **Annuaire tarifaire** | 17 322 sous-positions du tarif 2024 : recherche par mot, terme courant, code ; filtres (chapitre, DD, TVA, DAPS, formalités) ; fiche complète avec notes de chapitre et note personnelle. |
| **Simulateur** | Compare jusqu'à trois codes pour une même valeur. |
| **Assistant IA** (facultatif) | Avec une clé API Anthropic de l'entreprise, analyse une désignation difficile et justifie sa proposition. Désactivé par défaut. |

Raccourcis : `Ctrl K` recherche partout, `N` ligne suivante à vérifier, `Entrée` valider, `1`-`9` répondre, `Ctrl Z` annuler, `Ctrl L` verrouiller, `F1` aide.

## Licence

- **Une licence = une entreprise, une adresse e-mail (identifiant de connexion), un poste.**
- Valable jusqu'au **31 décembre** ; renouvellement annuel. Prix catalogue : **9 999 DA** (`src/shared/produit.json`).
- Activation **hors ligne** : le logiciel affiche un *code de demande* (`DEM1.…`) qui contient l'empreinte du poste ; l'éditeur renvoie une *clé* (`PPI1.…`) signée, valable uniquement sur ce poste.
- Copier le logiciel ou ses données sur un autre ordinateur ne fonctionne pas : la clé est refusée et les données (chiffrées avec une clé liée au poste) restent illisibles.
- Une horloge reculée est détectée. À l'échéance, l'écran de renouvellement permet encore d'exporter une sauvegarde.

### Vendre une licence

1. Le client installe PPI Studio, saisit sa raison sociale et son e-mail, puis vous envoie le code `DEM1.…`. Il peut le coller tel quel dans un e-mail : le texte autour est ignoré.
2. Vous ouvrez la **console éditeur** (`npm run console`), page *Émettre une licence*, et collez le code. Vous vérifiez la société, l'e-mail et l'échéance, puis vous cliquez sur *Émettre la clé*.
3. Vous envoyez la clé par e-mail (bouton prévu) ou en fichier `.lic`. Le client la colle et choisit son mot de passe.

Le **registre** de la console liste toutes les licences : statut, échéances à 45 jours, paiements, export CSV.

- **Renouvellement** : le client envoie un nouveau code depuis *Paramètres › Licence* (ou depuis l'écran d'échéance). La nouvelle clé prolonge la licence ; son mot de passe et ses données sont conservés.
- **Changement de poste** : nouvelle demande depuis le nouveau poste. La console signale « Client connu… sur un autre poste ». Les données se transfèrent par *Paramètres › Sauvegarde*, dans un fichier chiffré par mot de passe.
- **En ligne de commande** : `npm run licence -- "DEM1.…" [--exp 2027-12-31]`.

## ⚠ Clés de l'éditeur : à sauvegarder

Le dossier `keys/` (non versionné) contient :

- la clé privée qui signe les licences ;
- la clé qui chiffre le tarif.

Il est créé au premier `node build.mjs`. **Sauvegardez-le hors de cet ordinateur.** Sans lui, il devient impossible de renouveler les licences des postes déjà installés et de leur envoyer des mises à jour du tarif. Ne distribuez jamais la console éditeur : elle contient ces clés.

## Développement

Il faut Node.js 22 ou plus.

```bash
npm ci
npm start            # application cliente
npm run console      # console éditeur
```

Sur un dépôt fraîchement cloné, `data/tarif.json` n'existe pas : la construction déchiffre `data/tarif.txt` (versionné) avec le mot de passe des données, fourni dans la variable `MDP` (`MDP='…' npm start`). Ce mot de passe n'est écrit nulle part.

## Tests

```bash
npm test             # tests unitaires (licence, coffre chiffré, droits, Excel, moteur) + justesse sur 306 désignations
npm run e2e          # parcours complet dans l'application réelle, avec captures, puis console éditeur
node tests/web.mjs <url> <email> <mot de passe>   # parcours de la version web dans Chromium
```

`npm run e2e` utilise le fichier `Test (2).xlsx` à la racine. Il vérifie avec `python3 tests/compare_xlsx.py` (openpyxl) que le fichier exporté ne diffère de l'original que par les colonnes position et sous-position.

## Version web (démonstration sans installation)

La même interface peut être servie à un navigateur. Le serveur Node joue le rôle du processus principal : licence, coffre chiffré, tarif. Les fichiers s'ouvrent par le sélecteur du navigateur et s'enregistrent par téléchargement.

```bash
node build.mjs --web                                   # produit app-web/ (serveur + interface + tarif chiffré)
node tools/web-demo.mjs "Société" email@exemple.dz MotDePasse1   # licence émise pour ce serveur + compte (nécessite keys/)
npm run web                                            # http://127.0.0.1:1234 (PORT, HOST, PPI_WEB_DATA, PPI_CHROME)
node tests/web.mjs http://127.0.0.1:1234/ email@exemple.dz MotDePasse1   # parcours navigateur
```

- Les données sont dans `web-data/` (non versionné). Chaque navigateur connecté reçoit sa session (cookie HttpOnly, SameSite=Strict).
- Le rapport PDF est produit par Chromium (Playwright). `PPI_CHROME` indique son exécutable si besoin.
- Sur ce poste, le serveur tourne en service utilisateur systemd `ppi-studio-web` (port 1234). Après une reconstruction : `systemctl --user restart ppi-studio-web`.

## Construire les installateurs

```bash
npm run icones          # resources/icon.png et icon-console.png (une fois)
npm run dist:win        # dist/client/PPI-Studio-<version>-installation.exe (installateur Windows en français)
npm run dist:console    # dist/console/PPI-Studio-Console-<version>.AppImage (Linux, pour l'éditeur)
```

L'installateur Windows (NSIS) se construit sur un PC Windows. Sous Linux, il faut d'abord `wine` (`sudo apt install wine`). Sans `wine`, une version Windows en archive ZIP se construit quand même :

```bash
node build.mjs --release && npx electron-builder --win zip --x64 --config electron-builder.client.json
```

La version distribuée est minifiée, sans outils de développement. Les protections d'Electron (fuses) interdisent l'inspection du code et vérifient l'intégrité de l'archive.

## Mettre à jour le tarif

1. Extraire le nouveau tarif depuis le PDF officiel (`pip install -r requirements.txt`) :

   ```bash
   python tools/1_extraire.py tarif.pdf
   python tools/2_structurer.py tarif.pdf
   python tools/3_publier_donnees.py        # écrit data/tarif.json et data/notes.json
   MDP='…' node build.mjs --maj-donnees     # rechiffre data/tarif.txt (versionné)
   ```

   Ces scripts suivent la mise en page de l'édition 2024 : contrôlez les anomalies affichées si elle change.

2. Pour les clients déjà installés : console éditeur, page *Mise à jour du tarif*. Elle produit un paquet `.ppit` signé et chiffré. Le client l'installe dans *Paramètres › Tarif douanier*.

3. Pour les nouvelles installations : modifier `tarifEdition` dans `src/shared/produit.json`, puis reconstruire l'installateur.

## Organisation

| Chemin | Contenu |
|---|---|
| `src/main/` | Processus principal Electron : fenêtre, coffre chiffré (`vault.cjs`), licence (`licence.cjs`), empreinte du poste (`machine.cjs`), traitements communs avec la version web (`services.cjs`), opérations autorisées selon l'état de la licence |
| `src/renderer/` | Interface (lit-html) : `views/` les pages, `ppi/` import, exports, droits, contrôles, IA ; `engine/` moteur de classement et modèle de liste ; `ui/scene.js` décor 3D ; `web.js` pont de la version web ; `styles/app.css` |
| `src/console/` | Console éditeur |
| `src/web/` | Serveur de la version web (mêmes opérations que le processus principal) |
| `src/shared/` | Licence et émission (communs), `produit.json` (nom, prix, contact, édition du tarif) |
| `src/data/` | Dictionnaire métier (`termes : positions`), synonymes, sections |
| `data/tarif.txt` | Sources du tarif, chiffrées par mot de passe |
| `tools/` | Extraction du PDF, émission de licence en ligne de commande, icônes |
| `tests/` | Tests unitaires, parcours de bout en bout, justesse du classement |

## Avant la première vente

- Remplacer l'adresse `contactEmail` de `src/shared/produit.json` (actuellement une adresse d'exemple) par l'adresse réelle de l'éditeur.
- Sauvegarder `keys/`.
- Si possible, signer l'installateur Windows avec un certificat de signature de code : sans signature, Windows SmartScreen affiche un avertissement au premier lancement.

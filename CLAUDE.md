# Ludothèque — guide pour Claude Code

PWA perso (Vite + React + TS + Tailwind + Firebase) pour suivre des jeux de société : possédés / wishlist / à surveiller.
Multi-familles : chaque famille a sa propre collection de jeux.

## Commandes projet

- `npm run dev` / `npm run build` / `npm run lint` / `npm run typecheck`
- `npm run deploy` → build + push de `dist/` sur la branche `deploy` (Hostinger Git) — voir README
- Toujours vérifier `npm run build && npm run lint` avant de conclure une modif de code.

## Firestore

```
config/access                    { creatorEmails: string[], openSignup: bool }   (admin)
users/{uid}                      { familyId, email, displayName }
families/{fid}                   { name, ownerUid, inviteCode, createdAt }
families/{fid}/members/{uid}     { role: 'owner'|'member', code, email, displayName, joinedAt }
families/{fid}/games/{gid}       jeu (schéma ci-dessous)
invites/{code}                   { familyId, createdBy, createdAt }
crowdfunding/{id}                campagne de financement participatif (global, CI) — voir « Veille crowdfunding »
crowdfunding/_scan               { scannedAt, criteria, platforms, note?, live, count }
```

Règles : `firestore.rules` (accès aux jeux = membres de la famille). Déploiement des règles : `npm run rules:deploy` (compte de service) ou `npx firebase-tools deploy --only firestore:rules`.

### Schéma d'un jeu

Saisi par l'utilisateur :

| champ | type | note |
|---|---|---|
| name | string | requis |
| status | `'owned' \| 'wishlist' \| 'watch'` | |
| playersMin, playersMax | number | 0 = inconnu |
| durationMin | number | durée typique en minutes, 0 = inconnue |
| ageMin? | number | âge minimum conseillé |
| priceBought?, priceTarget? | number | euros |
| shop?, url? | string | url = lien d'achat |
| priority | 1 \| 2 \| 3 | 1 = haute |
| notes | string | markdown |
| tags | string[] | minuscules |
| missingParts? | md | matériel manquant / abîmé (badge « incomplet ») |
| myRating? | 1–5 | note perso (étoiles) |
| level? | `'ambiance' \| 'familial' \| 'initie' \| 'expert'` | sinon déduit de `complexity` (<1,75 familial, <2,75 initié, sinon expert) |
| mode? | `'coop' \| 'competitif' \| 'equipe' \| 'solo'` | type de jeu |
| plays? | `{ id, date: 'YYYY-MM-DD', players?, winner?, note? }[]` | journal des parties — **jamais modifié par l'enrichissement** |
| loanedTo? | string | « prêté à » |
| expansions? | `{ id, name, owned, wanted?, kind?, thumb?, bggId?, notes? }[]` (wanted = en wishlist) | extensions possédées ou suivies — **jamais modifiées par l'enrichissement** |
| createdAt | Timestamp | |

Enrichi par Claude :

| champ | type | contenu attendu |
|---|---|---|
| bggId | number | id BoardGameGeek |
| coverUrl | string | URL image de couverture (BGG `cf.geekdo-images.com` de préférence) |
| thumbUrl | string | miniature (liste) |
| yearPublished | number | année de sortie |
| bggRating | number | note moyenne BGG (1 décimale) |
| bggExpansions | `{ bggId, name }[]` | extensions connues sur BGG (suggestions dans l'app) |
| autofillNote | string | message de l'autofill BGG (ambiguïté, introuvable) |
| complexity | number 1–5 | poids BGG arrondi à 0,5 près |
| rulesSummary | md | 8–15 lignes : thème, but du jeu, comment on gagne, mécaniques principales |
| setup | md | liste à puces, 5–10 étapes de mise en place |
| turnStructure | md | liste numérotée des phases/actions d'un tour, 10–20 lignes max |
| endCondition | md | 2–5 lignes : déclencheur de fin + décompte + départage |
| tips | md | 3–6 conseils (stratégie débutant, erreurs fréquentes, règles souvent oubliées) |
| variants | md | variantes officielles (solo, 2 joueurs, extensions notables) ; sinon `Aucune variante officielle notable.` |
| sources | string[] | URLs réellement consultées |
| enrichedAt / enrichedBy | Timestamp / string | posés automatiquement par `update` |

**Langue / disponibilité (règle utilisateur)** : uniquement ce qui existe **en français**. Noms **français officiels**
uniquement (pas de « (VO) », pas de titre anglais entre parenthèses). Une boîte/extension disponible seulement en VO
**n'est pas ajoutée** (vérifier une fiche VF chez un éditeur/boutique FR : Matagot, Intrafin, Asmodee, play-in, philibert…).
Pour corriger une liste existante : `expansionsPatch: { "<nom actuel>": { name?, notes?, kind?, remove: true } }`.

**Images** : toutes stockées **carrées**, complétées par un fond blanc (CI `toDataUrl`, appli `fileToCompactDataUrl`).
Ré-encodage global : workflow `firebase-admin` → `squarify`.
**Toujours vérifier visuellement** après ajout d'images : workflow `firebase-admin` → `sheets` (planches contact
jaquette + boîtes/extensions avec noms, base64 entre `LUDO_SHEET_BEGIN <gameId>` / `LUDO_SHEET_END`). Télécharger le log
via `get_job_logs` (return_content=false → URL), décoder les JPEG et les regarder. Refuser : illustrations, bandeaux,
logos de boutique, photos de matériel seul. Préférer ludum.fr / espritjeu.com / play-in.com (og:image = la boîte).
Image douteuse sans alternative → `expansionsPatch: { "<nom>": { clearImage: true } }` (pas d'image plutôt qu'une fausse).

Niveau de détail : **intermédiaire** — structuré et utilisable à table pour se rafraîchir la mémoire, sans être exhaustif (pas de cas particuliers de toutes les cartes).

## Script admin `scripts/games.mjs`

Prérequis : `GOOGLE_APPLICATION_CREDENTIALS` pointe vers le JSON du compte de service (hors du repo, jamais commité, jamais affiché), ou `FIREBASE_SERVICE_ACCOUNT` contient ce JSON.

```bash
node scripts/games.mjs families                       # familles, membres, nb de jeux
node scripts/games.mjs list [--pending] [--family F]  # pending = sans enrichedAt ; sans --family = toutes familles
node scripts/games.mjs get <ref>                      # ref = gameId ou familyId/gameId
node scripts/games.mjs update <ref> <json>            # merge + enrichedAt=now, enrichedBy='claude'
node scripts/games.mjs update <ref> <json> --no-enrich  # merge simple (correction d'un champ de base)
node scripts/games.mjs add <json> [--family F]        # objet ou tableau
node scripts/games.mjs delete <ref>
node scripts/games.mjs access show|allow <email>|revoke <email>|open true|false
node scripts/games.mjs rules deploy                   # publie firestore.rules (= npm run rules:deploy)
node scripts/games.mjs export [--pending]             # liste compacte gzip+base64 (logs CI)
node scripts/games.mjs apply enrichments [--applied f]  # applique enrichments/<fid>__<gid>.json
node scripts/games.mjs autofill [ref] [--all] [--force] # API XML BGG (BGG_API_TOKEN) : image, âge, joueurs…
node scripts/games.mjs crowdfunding apply crowdfunding/campaigns.json | crowdfunding list
```

### Autofill BGG (automatique)

Workflow `BGG autofill` (toutes les 5 min + après chaque enrichissement) : pour chaque jeu nouveau, renommé
ou dont le `bggId` a changé, cherche le jeu sur BGG (noms alternatifs inclus, ex. titres FR) et remplit
`coverUrl`, `thumbUrl`, `ageMin`, `playersMin/Max`, `durationMin`, `yearPublished`, `complexity`, `bggRating`,
`bggExpansions` — sans écraser une saisie existante. Ambigu → `autofillNote` listant les candidats ; on tranche
en posant `bggId` (app : champ « ID BGG », ou enrichissement).

`<json>` = JSON inline, `@fichier.json` ou `-` (stdin). Une valeur `null` supprime le champ.
**Pour `update`, toujours passer par un fichier** (`@`) : le markdown français contient des apostrophes qui cassent les quotes du shell.

## Procédure « enrichis les jeux »

### Depuis une session cloud (pas de JSON de compte de service en local)

Tout passe par GitHub Actions (secret `FIREBASE_SERVICE_ACCOUNT`). Repo **public** : rien de personnel dans les fichiers/logs.

1. Lancer le workflow `firebase-admin.yml` avec `command=export-pending` (outil GitHub `actions_run_trigger`, ref = branche par défaut).
2. Lire les logs du job (`get_job_logs`, `tail_lines: 300`), extraire les lignes entre `LUDO_EXPORT_BEGIN` et `LUDO_EXPORT_END`,
   puis : `tr -d '\n' | base64 -d | gunzip` → JSON `[{ ref, name, playersMin, …, bggId, autofillNote, expansions }]`.
   (Base64 obligatoire : GitHub masque les `{` `}` dans les logs à cause du secret JSON multi-lignes.)
3. Rechercher / rédiger comme ci-dessous, puis écrire **un fichier par jeu** : `enrichments/<familyId>__<gameId>.json`
   (`ref` = `familyId/gameId`). Mêmes champs que pour `update`. Ne pas inclure `expansions`.
   **Créer un jeu** : fichier `enrichments/<familyId>__new-<slug>.json` avec `name` (+ `status`, défaut `watch`) et les champs enrichis.
4. Commit + push sur la branche par défaut → workflow « Appliquer les enrichissements » : écrit dans Firestore,
   supprime les fichiers (commit bot `[skip ci]` → faire `git pull` avant le push suivant), lance l'autofill.
5. Vérifier le run (`actions_list` → `list_workflow_jobs` → logs : `✓ <nom>` par jeu).

### Depuis la machine de l'utilisateur (JSON local)

Quand l'utilisateur dit « enrichis les jeux » (ou « enrichis <nom> ») :

1. `node scripts/games.mjs list --pending` (ou `get` pour un jeu précis). `list` renvoie `familyId` : utiliser `familyId/id` comme ref.
2. Pour chaque jeu :
   1. Identifier le jeu sans ambiguïté : WebSearch / WebFetch sur BoardGameGeek (bggId, image, poids, joueurs, durée), site de l'éditeur, règles officielles (PDF éditeur), FAQ.
   2. **Si incertitude** (homonymes, édition/version inconnue, jeu introuvable, infos contradictoires) : **demander à l'utilisateur** avant d'écrire, ne pas deviner.
   3. Rédiger **en français, avec tes propres mots** — ne jamais copier/coller ni paraphraser de près le livret de règles ; synthétiser.
   4. Remplir **tous** les champs enrichis (cf. tableau) + `sources` (URLs réellement consultées), **plus `level` et `mode`**
      s'ils sont absents (ne jamais écraser un choix de l'utilisateur).
      **Image** : ajouter `"coverPages": [url1, url2, …]` = pages produit FR (play-in, espritjeu, philibert, ludum, éditeur…)
      trouvées par WebSearch, ou URLs d'image directes. La CI télécharge l'image og:image de la première page qui
      répond, la réduit (600 px, JPEG ≤ 180 Ko) et la stocke dans `coverUrl` (`coverSource` = page). **Toujours une page produit
      montrant la boîte** (pas Wikipédia : ses images sont souvent du matériel, pas la boîte ; `covers` reste manuel).
      Pour un jeu déjà enrichi, un fichier `{ "coverPages": [...] }` suffit.
      **Gammes** (boîtes autonomes + extensions) : une seule fiche au nom de la gamme ; `expansionsAdd: [{ name, owned, kind: 'standalone'|'expansion' }]`
      ajoute les éléments absents de `expansions` sans toucher à ceux saisis par l'utilisateur.
      Image d'un élément : `coverPages` dans l'élément d'`expansionsAdd`, ou `expansionImages: { "<nom exact>": [urls] }`
      pour des éléments existants → grand format dans `games/{gid}/images/{id}`, miniature dans `expansions[].thumb`. `bggId` exact en priorité :
      l'autofill complète ensuite image, miniature, note, extensions BGG.
   5. Champs de base `playersMin`, `playersMax`, `durationMin`, `ageMin` : les compléter **uniquement s'ils sont vides/0** (ne jamais écraser une saisie utilisateur). Ne pas toucher `status`, prix, `priority`, `notes`, `tags`, `missingParts`, `expansions`.
   6. Écrire le JSON dans un fichier temporaire (ex. `/tmp/ludo-<id>.json`) puis `node scripts/games.mjs update <familyId>/<id> @/tmp/ludo-<id>.json`. Vérifier la sortie.
3. Récap final en liste :
   - jeux traités (nom → complexité, sources principales)
   - jeux ignorés / en attente (nom → raison, question posée)

Exemple de fichier `update` :

```json
{
  "bggId": 342942,
  "coverUrl": "https://cf.geekdo-images.com/....jpg",
  "complexity": 3.5,
  "rulesSummary": "…",
  "setup": "- …\n- …",
  "turnStructure": "1. …\n2. …",
  "endCondition": "…",
  "tips": "- …",
  "variants": "- **Solo** : …",
  "sources": ["https://boardgamegeek.com/boardgame/342942", "https://…"]
}
```

## Veille crowdfunding (« fais la veille crowdfunding »)

Rubrique **Crowdfunding** de l'app (menu ☰, route `/crowdfunding`) : campagnes Kickstarter / Gamefound / Ulule /
BackerKit… dans l'esprit des jeux coups de cœur de l'utilisateur. Collection Firestore **globale** `crowdfunding/{id}`
(lecture : tout compte connecté ; écriture : CI uniquement) + doc `crowdfunding/_scan` (date, critères, nb en cours).

**Jeux de référence** : *Destinies* (aventure narrative guidée par appli, exploration, choix), *Aeon's End*
(deckbuilding coop sans mélange, boss), *Gloomhaven* (campagne dungeon crawler, cartes d'action, legacy).
Retenir : coop / solo, narratif, campagne, dungeon crawler, deckbuilder coop, appli compagnon, legacy.
Écarter : party games, wargames historiques, euros purs, STL/accessoires, JdR papier, duels.

### Données vérifiées (automatique, workflow « Crowdfunding » toutes les 6 h + à chaque push)

`crowdfunding apply` complète chaque fiche avec des **faits mesurés** (champ `live`, + `bgg`), qui priment sur la saisie :
- **Gamefound** : API publique officielle sans auth (`/api/public/projects/getCrowdfundingProject?urlName=`,
  `getActiveCrowdfundingProjects`, `getUpcomingCrowdfundingProjects`) → dates exactes, contributeurs, fonds, objectif,
  devise, abonnés, image officielle. Pas de champ « late pledge » : garder `status: "late"` à la main.
- **Kickstarter** : `/projects/<créateur>/<slug>/stats.json?v=1` (état, contributeurs, montant) + widget d'intégration
  `/widget/card.html?v=2` (fin, devise, %, image). Prélancement = 404 → fiche non vérifiée (normal).
- **BGG** (si `bggId` + secret `BGG_API_TOKEN`) : `thing?stats=1&versions=1` → joueurs/durée/âge si absents, poids, note,
  **langues des versions** : une version `French` référencée fait passer `french: "unknown"` → `"later"`.
- Statut : `live`/`upcoming`/`ended` déduits de la plateforme (`late` éditorial conservé après la fin).
- **Radar** (`_scan.radar`) : campagnes Gamefound actives/à venir non suivies dont la description contient des
  mots-clés des jeux de référence (`radarMatch`) → section « Radar Gamefound » de l'app, à trier lors de la veille.
- Tout est testable en local sans Firestore : `node scripts/lib/crowdfunding.test.mjs` ; les API Gamefound et
  Kickstarter répondent aussi en curl depuis une session cloud (utile pendant la veille pour vérifier dates/prix).

### Procédure

1. Lire `crowdfunding/campaigns.json` (veille précédente) : mettre à jour les campagnes existantes (`id` stable).
2. Chercher les campagnes **en cours**, **à venir** (pages prélancement) et **late pledge** récents :
   - **radar** de l'app (`_scan.radar`) et `curl https://gamefound.com/api/public/projects/getActiveCrowdfundingProjects` ;
   - agrégateurs : `https://playednow.com/crowdfunding?sort=ending&lang=en` (curl OK), `https://boardgamesorted.co.uk/crowdfunding/`
     (curl OK, liste « Live now » / « Coming soon » avec pledges), Board Game Quest « Crowdfunding Campaigns of the Week » ;
   - FR : Ulule (catégorie jeux), `gameontabletop.com` (campagnes VF), forum cwowd ;
   - éditeurs à surveiller : Lucky Duck Games (Destinies), Indie Boards & Cards (Aeon's End), Cephalofair (Gloomhaven),
     Awaken Realms, Glass Cannon Unplugged, Chip Theory Games, Mythic Games, Lynnvander, Ludus Magnus…
   - pages Gamefound (rendu JS) / Kickstarter / BGG : illisibles en curl et via `web-fetch` → croiser agrégateurs + WebSearch.
3. Renseigner **`bggId`** dès qu'une fiche BGG existe (langues/versions vérifiées automatiquement ensuite).
   **VF** (`french`) : `yes` = VF proposée dans la campagne ; `later` = VF annoncée (éditeur FR partenaire, Game On Tabletop,
   localisation retail) ; `unknown` ; `no` = VO uniquement confirmé. Toujours détailler dans `frenchNote` (qui, quand, source).
4. **Exclusivités** (`exclusives`) : ce qui ne sera **pas** en boutique (extensions KS-only, all-in, stretch goals) —
   c'est le point clé pour l'utilisateur (trauma Destinies : extensions introuvables après la campagne).
5. Écrire `crowdfunding/campaigns.json` (snapshot complet : une campagne absente du fichier est supprimée de Firestore).
   Garder les campagnes terminées ~1 mois (`status: "ended"` ou `"late"` si late pledge ouvert), puis les retirer.
6. Valider en local : `node scripts/lib/crowdfunding.test.mjs` (vérifie aussi `crowdfunding/campaigns.json`).
7. Commit + push → workflow « Crowdfunding » (`crowdfunding apply`) : upsert, suppression, images (`imagePages` → og:image,
   640×360 JPEG). Vérifier le run (`✓ <nom>` par campagne). Aucun redéploiement de l'app nécessaire.
8. Récap à l'utilisateur : tableau nom / plateforme / fin / prix d'entrée / VF / exclusivités, + coups de cœur probables.

### Format de `crowdfunding/campaigns.json`

```jsonc
{
  "scannedAt": "2026-12-04",
  "criteria": ["Destinies", "Aeon's End", "Gloomhaven"],
  "platforms": ["Kickstarter", "Gamefound", "Ulule", "BackerKit"],
  "note": "optionnel, affiché sous l'en-tête",
  "campaigns": [{
    "id": "scoundrels",                 // slug stable [a-z0-9-]
    "name": "Scoundrels", "publisher": "Awaken Realms",
    "platform": "gamefound",            // kickstarter|gamefound|ulule|backerkit|kisskiss|autre
    "url": "https://gamefound.com/…",
    "status": "live",                   // live|upcoming|late|ended (endsAt requis si live)
    "startsAt": "2026-12-01", "endsAt": "2026-12-22",
    "summary": "md, 3–6 lignes, avec tes mots",
    "why": "md : lien avec Destinies / Aeon's End / Gloomhaven",
    "similarTo": ["Gloomhaven"], "fit": 3, // 3 coup de cœur probable, 2 bon candidat, 1 à surveiller
    "playersMin": 1, "playersMax": 4, "durationMin": 90, "ageMin": 14, "mode": "coop",
    "pledges": [{ "name": "Core", "price": 85, "currency": "EUR", "note": "jeu de base + SG" }],
    "shipping": "texte", "delivery": "2027-12",
    "funded": 2430, "backers": 4413, "raised": "1,2 M€",
    "french": "yes", "frenchNote": "…",
    "exclusives": "md",
    "bggId": 465820,                   // active la vérification BGG (joueurs, langues)
    "imagePages": ["repli si la plateforme ne fournit pas d'image : page (og:image) ou URL d'image"],
    "sources": ["URLs consultées"]
  }]
}
```

## Conventions code

- UI en français, mobile-first, dark mode via `prefers-color-scheme`.
- SDK Firebase modular ; écritures sans `await` bloquant (fonctionne hors-ligne, cache IndexedDB).
- Ne jamais commiter : `.env*`, JSON de compte de service, `dist/`.

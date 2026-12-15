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
crowdfunding/_scan               { scannedAt, criteria, platforms, note?, live, count, lastDiff }
families/{fid}/cfRanks/{cid}     { fit: 1–4, name, note?, updatedAt } rang choisi par la famille pour une campagne (4 = Giga fan)
```

Règles : `firestore.rules` (accès aux jeux = membres de la famille). Déploiement des règles : `npm run rules:deploy` (compte de service) ou `npx firebase-tools deploy --only firestore:rules`.

### Schéma d'un jeu

Saisi par l'utilisateur :

| champ | type | note |
|---|---|---|
| name | string | requis |
| status | `'owned' \| 'nearby' \| 'pledged' \| 'wishlist' \| 'watch'` | pledged = soutenu en crowdfunding, en attente de livraison ; nearby = « Chez un proche » (possédé par quelqu'un d'autre, jouable chez lui : onglet **Jouables** avec les possédés, hors envies / veille promos) |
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
| heldBy? | string | statut `nearby` : « possédé par » (Belle-famille, Parents…) |
| expansions? | `{ id, name, owned, wanted?, kind?, thumb?, bggId?, notes? }[]` (wanted = en wishlist) | extensions possédées ou suivies — **jamais modifiées par l'enrichissement** |
| pledge? | `{ platform?, amount?, shipping?, currency?, pledgedAt?, delivery?, addressLock?: 'YYYY-MM-DD', addressOk?, managerUrl?, receivedAt? }` | suivi d'un pledge : rappel d'adresse 30 j avant `addressLock`, `addressOk: false` = à refaire (déménagement) — **jamais modifié par l'enrichissement** |
| dealsIgnore? | string[] | URLs boutique « pas le bon produit » (veille promos) |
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
| deals | `{ at, offers: { shop, title, url, price, regular?, inStock, promo?, promoSince? }[] }` | **CI uniquement** (veille promos), jamais par l'enrichissement |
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
node scripts/games.mjs crowdfunding apply crowdfunding/campaigns.json | crowdfunding list   # écrit le fichier vérifié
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

Onglet **Financements** de la barre du bas (route `/crowdfunding`) : campagnes Kickstarter / Gamefound / Ulule /
BackerKit… dans l'esprit des jeux coups de cœur de l'utilisateur. Collection Firestore **globale** `crowdfunding/{id}`
(lecture : tout compte connecté ; écriture : CI uniquement) + doc `crowdfunding/_scan` (date, critères, nb en cours).

**Règle utilisateur : c'est Claude qui vérifie**, pas un script. Les outils ci-dessous ne font que lire les sources ;
Claude compare, tranche et écrit lui-même les faits dans `crowdfunding/campaigns.json` (avec `verified`). Aucune
mise à jour automatique/planifiée : le workflow ne fait qu'écrire le fichier dans Firestore.

**Jeux de référence** : *Destinies* (aventure narrative guidée par appli, exploration, choix), *Aeon's End*
(deckbuilding coop sans mélange, boss), *Gloomhaven* (campagne dungeon crawler, cartes d'action, legacy).
Retenir : coop / solo, narratif, campagne, dungeon crawler, deckbuilder coop, appli compagnon, legacy.
Écarter : party games, wargames historiques, euros purs, STL/accessoires, JdR papier, duels.
**Thèmes (règle utilisateur)** : **médiéval / fantasy en priorité**, pirates à la limite ; **jamais l'époque actuelle**
(contemporain) ; **pas de futuriste / SF / cyberpunk**. Autres époques (western, 1920…) : `fit: 1` au mieux, signalé dans `why`.

### Rangs de l'utilisateur (Giga fan, coups de cœur choisis)

Dans l'app (fiche d'une campagne → « Ton rang »), la famille peut remplacer le `fit` de Claude : 1 À surveiller,
2 Bon candidat, 3 Coup de cœur, **4 Giga fan** (épinglé en haut, notifications renforcées), avec une **note libre**
(« Fan de l'univers Diablo + jeu coop »). Stocké dans `families/{fid}/cfRanks/{campaignId}` — **jamais** dans
`campaigns.json` : `fit` reste l'avis de Claude, le rang utilisateur prime à l'affichage et pour les notifications.
Lecture : workflow `firebase-admin` → `cf-ranks` (ou `node scripts/games.mjs crowdfunding ranks` en local), lignes
entre `LUDO_RANKS_BEGIN` / `LUDO_RANKS_END` → `tr -d '\n' | base64 -d | gunzip` →
`[{ family, id, name, fit, claudeFit, note, inFile }]`.

**Utilisation pendant la veille (règle utilisateur)** :
- notes + jeux Giga fan / Coup de cœur = **critères de recherche supplémentaires** (univers, licence, éditeur,
  mécaniques) : chercher activement les campagnes qui y répondent (ex. note « univers Diablo » → autres jeux de la
  licence, extensions) et s'en servir pour **affiner le `fit`** des nouvelles campagnes (le citer dans `why`) ;
- un rang **baissé** par l'utilisateur (rang < `claudeFit`) ou une note négative = signal à éviter pour les suivantes ;
- campagne **Giga fan** : revérifier à chaque veille date de lancement, pledges, VF, exclusivités, livraison (chaque
  champ modifié est notifié) ; ne pas la retirer du fichier tant qu'un late pledge / pledge manager est ouvert
  (sinon au plus tôt 3 mois après la fin) ;
- ne pas recopier `fit: 4` dans le fichier (rang réservé à l'utilisateur ; `validateCampaign` n'accepte que 1–3).

### Outils de vérification (lecture seule)

- `node scripts/crowdfunding-check.mjs` : compare chaque fiche du fichier aux plateformes et liste les écarts (`≠`)
  - **Gamefound** : API publique officielle sans auth (`/api/public/projects/getCrowdfundingProject?urlName=`,
    `getActiveCrowdfundingProjects`, `getUpcomingCrowdfundingProjects`) → dates exactes, contributeurs, fonds, objectif,
    devise, abonnés, image officielle (`imgcdn.gamefound.com`). Pas de phase « late pledge » exposée.
  - **Kickstarter** : `/projects/<créateur>/<slug>/stats.json?v=1` (état, contributeurs, montant) + widget d'intégration
    `/widget/card.html?v=2` (fin, devise, %, image). Prélancement = 404 (normal).
- `--radar` : campagnes Gamefound actives / à venir dont la description évoque les jeux de référence, thèmes écartés
  filtrés (`radarMatch`) — **piste à étudier, jamais à publier sans vérification**.
- `--url <url>` : une campagne quelconque. `--json` : sortie brute.
- **BGG** (token seulement en CI) : workflow « Crowdfunding », `mode=check`, `bgg_names` (`A|B|C` → candidats bggId) puis
  `bgg_ids` (`1,2` → joueurs, durée, âge, poids, note, **versions et langues** → VF). Lire les logs du run
  (`gh api repos/<repo>/actions/jobs/<id>/logs`). Déclenchement : `gh api -X POST …/actions/workflows/crowdfunding.yml/dispatches
  -f ref=<branche> -f "inputs[mode]=check" -f "inputs[bgg_names]=…"`.
- **Images** : prendre l'image officielle de la plateforme (URL directe dans `imagePages`) et **la regarder**
  (planche contact via sharp) avant de la retenir ; refuser les visuels qui montrent un autre jeu.

### Procédure

1. Lire `crowdfunding/campaigns.json` (veille précédente) ; `node scripts/crowdfunding-check.mjs` pour les écarts ;
   lire les rangs de l'utilisateur (workflow `firebase-admin` → `cf-ranks`, voir ci-dessus) et en tirer les critères.
2. Chercher les campagnes **en cours**, **à venir** et **late pledge** récents :
   - `node scripts/crowdfunding-check.mjs --radar` (Gamefound complet) ;
   - Kickstarter (pas d'API de liste) : `https://playednow.com/crowdfunding?sort=ending&lang=en&platform=kickstarter`
     (curl OK), `https://boardgamesorted.co.uk/crowdfunding/` (curl OK, « Live now » / « Coming soon ») ;
   - FR : Ulule (catégorie jeux), `gameontabletop.com`, forum cwowd ;
   - éditeurs à surveiller : Lucky Duck Games, Indie Boards & Cards, Cephalofair, Awaken Realms, Monolith,
     Glass Cannon Unplugged, Chip Theory Games, Mythic Games, Lynnvander, Ludus Magnus…
   - pages Gamefound (rendu JS) / Kickstarter / BGG : illisibles en curl → API ci-dessus + WebSearch.
3. Pour chaque campagne retenue : vérifier dates / chiffres (API), `bggId` + langues (workflow check), VF.
   **VF** (`french`) : `yes` = VF dans la campagne ; `later` = VF annoncée (éditeur FR, version FR sur BGG…) ;
   `unknown` ; `no` = VO uniquement confirmé. Détailler dans `frenchNote` (qui, quand, source).
4. **Exclusivités** (`exclusives`) : ce qui ne sera **pas** en boutique (extensions KS-only, all-in, stretch goals) —
   point clé pour l'utilisateur (trauma Destinies : extensions introuvables après la campagne).
5. Renseigner `verified: { at, checks: [quoi + source], unverified: [ce qui reste à confirmer] }` — affiché dans l'app.
6. Écrire `crowdfunding/campaigns.json` (snapshot complet : une campagne absente est supprimée de Firestore).
   Garder les terminées ~1 mois (`ended`, ou `late` si late pledge ouvert), puis les retirer.
7. `node scripts/lib/crowdfunding.test.mjs` (valide aussi le fichier) → commit + push **sur la branche par défaut**
   (la veille suivante part de ce fichier) → workflow « Crowdfunding » (`apply`) : upsert, suppression, images, bilan
   (`_scan.lastDiff` : ajoutés / retirés / nouveaux coups de cœur) puis notification push « Veille crowdfunding à jour ».
   Vérifier le run (`✓ <nom>`, ligne `Bilan :`). Pas de redéploiement de l'app.

**Tâche planifiée** « Veille crowdfunding » (Claude Code, le 1er et le 15 de chaque mois) : lance cette procédure dans une
nouvelle session. Modifiable / désactivable depuis claude.ai/code (tâches planifiées).
8. Récap à l'utilisateur : tableau nom / plateforme / fin / prix d'entrée / VF / exclusivités, + coups de cœur probables.

### Format de `crowdfunding/campaigns.json`

```jsonc
{
  "scannedAt": "2026-12-04",
  "criteria": ["Destinies", "Aeon's End", "Gloomhaven"],
  "platforms": ["Gamefound (API)", "Kickstarter", "BackerKit", "Ulule"],
  "note": "optionnel, affiché dans l'encart « i »",
  "campaigns": [{
    "id": "scoundrels",                 // slug stable [a-z0-9-]
    "name": "Scoundrels", "publisher": "Awaken Realms",
    "platform": "gamefound",            // kickstarter|gamefound|ulule|backerkit|kisskiss|autre
    "url": "https://gamefound.com/…",
    "status": "live",                   // live|upcoming|late|ended (endsAt requis si live)
    "startsAt": "2026-12-01T17:00:00Z", "endsAt": "2026-12-22T19:00:00Z",   // ISO exacts de la plateforme
    "summary": "md, 3–6 lignes, avec tes mots",
    "why": "md : lien avec Destinies / Aeon's End / Gloomhaven",
    "similarTo": ["Gloomhaven"],
    "fit": 3,                           // 3 coup de cœur probable (grande carte), 2 bon candidat, 1 à surveiller
    "theme": "fantasy",                 // medieval|fantasy|pirate|antique|historique|western|horreur|contemporain|futuriste
    "playersMin": 1, "playersMax": 4, "durationMin": 90, "ageMin": 14, "mode": "coop",
    "pledges": [{ "name": "Core", "price": 85, "currency": "EUR", "note": "jeu de base + SG" }],
    "shipping": "texte", "delivery": "2027-12",
    "funded": 2441, "backers": 4432, "raised": "1 220 326 €",
    "french": "yes", "frenchNote": "…",
    "exclusives": "md",
    "bggId": 465820,
    "imagePages": ["URL d'image vérifiée (plateforme de préférence) ou page (og:image)"],
    "sources": ["URLs consultées"],
    "verified": { "at": "2026-12-04", "checks": ["dates, contributeurs (API Gamefound)"], "unverified": ["pledges"] }
  }]
}
```

Posé par `crowdfunding apply` (ne pas l'écrire) : `lastChange: { at, fields }` sur chaque campagne dont un champ suivi
a changé (dates, statut, pledges, VF, exclusivités, livraison, infos de jeu, description ; pas les chiffres de
financement) + `_scan.lastDiff.changed` — affiché « Mis à jour le … » dans l'app et notifié aux Giga fan.

## Notifications push

PWA : `public/push-sw.js` (importé par le service worker Workbox) affiche les notifications. Abonnement par appareil
depuis le menu ☰ > Notifications (iPhone : uniquement l'app installée sur l'écran d'accueil) → `users/{uid}/pushSubs/{id}`.
Clés VAPID créées par la CI au premier lancement : privée dans `config/push` (admin), publique dans `pushConfig/public`.

Workflow **Notifications** (`scripts/notify.mjs`, toutes les heures + juste après chaque veille ; `mode=dry` simulation,
`mode=test` test) — **surveille et alerte seulement, ne modifie aucune fiche** :
- veille crowdfunding à jour : « X nouveaux jeux (dont coup de cœur : …) · Y retirés · Z en cours » ;
- fin de campagne d'un coup de cœur (rang ≥ 3, celui de la famille sinon celui de Claude) ou d'un jeu suivi : J-7, J-3, J-1
  (date de la plateforme) ; jamais pour un jeu déjà pledgé ;
- **Giga fan** (rang 4) : date de lancement annoncée / modifiée (Gamefound : liste « à venir »), veille du lancement,
  « c'est lancé », chaque actualité de l'éditeur (KS `posts.atom`, Gamefound `updateCount`), fin J-14/J-7/J-3/J-1/H-6
  (sauf si pledgé), fiche modifiée lors de la veille (`lastDiff.changed` → libellés « pledges, VF… ») ;
- date de fin modifiée sur la plateforme → notification + ligne `⚠` dans les logs (à revérifier lors de la veille) ;
- pledges : nouvelle actualité (Kickstarter : flux `posts.atom`, détection « verrouillage des adresses » / « pledge
  manager » ; Gamefound : `updateCount`), verrouillage des adresses J-30/J-7/J-1 si non confirmée, adresse à refaire (hebdo).
État (déjà notifié / actus vues) : `notifyState/main`.

## Veille promos (workflow « Promos », `scripts/deals.mjs`, une fois par jour : 5 créneaux planifiés de 5 h 17 à 20 h 09 UTC, le premier qui tourne relève, les suivants s’arrêtent via `--if-stale 18`)

Jeux en **wishlist / à surveiller** : recherche par nom chez **Philibert, BCD Jeux, Ludum, Espritjeu** (pages de
recherche publiques ; parsers dans `scripts/lib/shops.mjs`, testés par `shops.test.mjs` sur des extraits HTML).
Correspondance stricte du nom (mots d'édition seulement en plus, extensions / occasion / accessoires écartés) :
un jeu nommé autrement en boutique n'est pas trouvé plutôt que mal trouvé. Résultat dans `game.deals` (panneau
« Prix en boutique » de la fiche, badge promo sur la carte, filtre « En promo »). Promo = prix barré par la boutique,
ou baisse ≥ 5 % depuis le relevé précédent ; notification push si en stock (une fois par boutique et par prix,
état `notifyState/deals`). Remise fidélité Ludum (« Ludovor ») ignorée. **Play-in** : résultats chargés en JS → non pris
en charge. Mode `name` du workflow (ou `node scripts/deals.mjs --name "…"`) : tester une recherche.
Un parser cassé (boutique refaite) → 0 offre pour cette boutique : mettre à jour le parser + l'extrait du test.

## Conventions code

- UI en français, mobile-first, dark mode via `prefers-color-scheme`.
- SDK Firebase modular ; écritures sans `await` bloquant (fonctionne hors-ligne, cache IndexedDB).
- Ne jamais commiter : `.env*`, JSON de compte de service, `dist/`.

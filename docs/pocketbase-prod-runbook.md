# Runbook prod — cutover et maintenance de PocketBase

Scope: cutover Appwrite → PocketBase en production, promotion du `data.db`
validé, bootstrap de l'instance, validation, rollback et maintenance sur une
base vivante. Lire avant tout geste sur la base de production.
Maintenance: mettre à jour à chaque changement de topologie 1.8, de version
PocketBase, de script de maintenance, de politique de backup ou des
dépendances de routage/cache des pages publiques d'équipes (§ 10). Le pipeline
local (phases A–D, verdicts) reste documenté dans
[`scripts_dev/doc_migrationPb.md`](../scripts_dev/doc_migrationPb.md) ; ce
runbook ne le duplique pas, il ajoute la couche prod.

## 1. Décision et invariants

Décision du 26-11 : le cutover initial **promeut** un `data.db` construit et
validé localement. Le pipeline n'est pas rejoué contre la prod.

- `4-fix-timestamps.ts` tourne sur le build local, avant la copie ; la prod ne
  l'exécute jamais.
- La prod reçoit **un fichier** (`data.db`), pas un run de pipeline.
- Après le cutover, la prod est une base vivante : maintenance chirurgicale,
  API-first, jamais un reset.

| Couche           | Source de vérité             | Transport                |
| ---------------- | ---------------------------- | ------------------------ |
| Schéma           | `pocketbase/pb_migrations/`  | image, appliquée au boot |
| Données          | `data.db` validé             | promotion (copie)        |
| État d'instance  | bootstrap prod               | `_superusers` + `_params` |

`pb_data/` n'est pas un artefact de déploiement : il mélange les trois couches.
On promeut `data.db` seul (plus `storage/` si l'import contient des fichiers),
jamais `pb_data/` en bloc ni `auxiliary.db` (logs et métadonnées de backup).

### Version courante et sources officielles

- **Version courante — source unique** (binaire local `pocketbase/pocketbase`
  et image prod) : **0.41.1** au 26-12-2026. C'est le seul endroit de `docs/`
  où la version courante est énoncée ; à chaque montée de version, ne modifier
  que cette ligne (P4 renvoie ici). Les autres mentions `0.41.1` dans `docs/`
  sont des **mesures historiques datées**, à conserver sauf re-mesure explicite.
- **Dépôt officiel** : https://ganigeorgiev.com/pocketbase/pocketbase/ ;
  releases : https://ganigeorgiev.com/pocketbase/pocketbase/releases. Depuis
  `v0.41.0`, le projet a quitté GitHub (`pocketbase/pocketbase`, dernières
  releases `v0.40.6`) : ne plus y chercher les versions ni les notes de release.
- **Documentation en ligne** : https://pocketbase.io/docs/ — versionnée
  indépendamment du binaire (ex. v0.43.3 vs binaire 0.41.1 au 26-12-2026) :
  vérifier l'écart avant de s'appuyer sur un comportement documenté.

## 2. Préconditions

| #   | Précondition              | Critère                                                                                  |
| --- | ------------------------- | ---------------------------------------------------------------------------------------- |
| P1  | Écritures Appwrite gelées | l'app legacy est en lecture seule ; aucun onglet chargé ne peut encore écrire             |
| P2  | Export Appwrite frais     | `scripts_dev/appwrite-export/*.json` postérieur au gel, exporté du projet Appwrite **prod** (pas du projet de test) |
| P3  | Contenu Hugo synchronisé  | `content/recipe` du repo site ; ack `--content-synced`                                   |
| P4  | Même version PB           | `./pocketbase/pocketbase --version` = version de l'image prod (voir § 1 « Version courante et sources officielles ») |
| P5  | Même commit migrations    | `pocketbase/pb_migrations/` identique local/prod                                         |
| P6  | Backup prod               | backup téléchargeable et taille > 0 — si l'instance n'a jamais démarré, noter le volume vide |
| P7  | Restore drill             | ce backup dézippé dans un `pb_data` jetable démarre et répond 200                        |
| P8  | Secrets prod prêts        | superuser, SMTP, réglages ; aucun secret prod dans le `.env.local` de dev                |
| P9  | Build SPA                 | `VITE_POCKETBASE_URL` injecté à la construction (défaut `localhost:8090`, cf. `svelte-app/src/lib/db-sync/pb.ts`) |

Le restore drill (P7) est le même geste que la boucle de maintenance § 7 : un
backup non restauré n'est pas un backup.

## 3. Construire et valider localement

Base neuve, hors du repo, pour que rien de dev ne parte en prod. Les commandes
partent de la racine du repo.

```bash
mkdir -p /tmp/enka-cutover/pb_data

./pocketbase/pocketbase migrate up \
  --dir=/tmp/enka-cutover/pb_data \
  --migrationsDir=pocketbase/pb_migrations

./pocketbase/pocketbase superuser upsert <dev-email> <dev-password> \
  --dir=/tmp/enka-cutover/pb_data
```

Les deux identifiants sont ceux de `scripts_dev/.env.local` : `migrate.ts`
les vérifie au preflight.

Puis le pipeline managé, sur un port libre (8091 si le PB de dev occupe 8090) :

```bash
PB_URL_OVERRIDE=http://127.0.0.1:8091 \
bun run scripts_dev/migrate.ts \
  --pb-bin=pocketbase/pocketbase \
  --pb-dir=/tmp/enka-cutover/pb_data \
  --content-synced --yes
```

Critères de sortie :

- verdict global VERT, exit 0 ;
- `4-fix-timestamps` avec `Records updated` > 0 (garde de l'orchestrateur) ;
- `validate-migration` : 0 check en échec, 0 écart non-verdicté ;
- rapport de run et logs notés (`scripts_dev/runs/<date>.md`).

Seed du catalogue matériel sur la base neuve, **avant l'empreinte** — sinon
la promotion (§ 4) ne l'emporte pas, la collection `materiel_catalog` étant
hors pipeline de données (vocabulaire dev-curated, ADR 0022 ; le pipeline
résout `catalogRef` par nom exact pendant la transform, la collection doit
exister pour que le graphe la résolve) :

```bash
./pocketbase/pocketbase serve \
  --dir=/tmp/enka-cutover/pb_data \
  --migrationsDir=pocketbase/pb_migrations \
  --http=127.0.0.1:8091 &
bun run scripts_dev/materiel-catalog/import.ts --url http://127.0.0.1:8091
kill %1  # arrêt propre avant l'empreinte
```

Critère : 224 lignes en lecture publique, second jeu sans écriture
(idempotent, upsert par slug). Une base déjà seedée sous le catalogue
précédent se met à jour en rejouant `scripts_dev/materiel-catalog/import.ts`
avant déploiement (upsert par slug et prune des lignes mortes).

Empreinte de l'artefact :

```bash
sha256sum /tmp/enka-cutover/pb_data/data.db \
  | tee /tmp/enka-cutover/data.db.sha256
```

Le `data.db` part de réglages PB par défaut : la promotion n'hérite pas des
réglages dev. Le seul état dev à retirer est le superuser de provisioning (§ 4).

## 4. Promouvoir

1. **Arrêter le service PB de prod** (Dokploy). Critère : `/api/health` ne
   répond plus, le volume n'est plus servi.
2. **Backup prod** s'il existe (instance déjà démarrée). Critère : archive
   téléchargeable, taille > 0.
3. **Copier `data.db`** dans le volume prod, plus `storage/` si le build local
   en contient. Copier après un arrêt propre ; s'il reste des fichiers `-wal`
   ou `-shm`, le fichier seul n'est pas cohérent — refaire un arrêt/checkpoint
   ou passer par le backup intégré. Ne pas copier `auxiliary.db` ni
   `types.d.ts`.
4. **Vérifier l'empreinte** dans le volume : même `sha256` qu'en § 3.
5. **Rotation du superuser** avec le binaire PB de l'image, volume monté :

   ```bash
   pocketbase superuser upsert <prod-email> <prod-password> --dir=<volume-pb_data>
   pocketbase superuser delete <dev-email> --dir=<volume-pb_data>
   ```

6. **Appliquer les réglages prod** (§ 5), puis démarrer le service.
7. **Valider sur la prod** (§ 6).

Le moyen de copie dépend du volume retenu en 1.8 : `docker cp` d'un conteneur
arrêté, conteneur one-off avec le volume monté, ou bind mount. Si le volume
n'est pas accessible depuis l'hôte, les gestes 3 à 5 se font dans un conteneur
one-off bâti sur l'image PB.

## 5. Bootstrap des réglages prod et récupération d'accès

| Réglage                     | Où                  | Valeur / vérification                                                                 |
| --------------------------- | ------------------- | ------------------------------------------------------------------------------------- |
| Superuser prod              | `_superusers`       | compte dédié, mot de passe fort, IP allowlist si possible (`superuser ips`)            |
| Catalogue matériel          | `materiel_catalog`  | seedé au build (§ 3) ; à défaut re-seeder ici : `bun run scripts_dev/materiel-catalog/import.ts --url https://<prod> --allow-remote` (superuser prod en env, jamais le `.env.local` de dev) — critère : 224 lignes en lecture publique, re-jeu sans écriture |
| `appURL`                    | `_params`           | URL publique de la SPA — base des `{APP_URL}` des templates                            |
| `ENKA_BASE_URL`             | env du service      | URL publique de la SPA (liens des hooks ; pour les pages publiques d'équipes : origine canonique exacte de la SPA, apex/www compris, sans slash final — échec fermé 500 si absente/invalide) |
| SMTP                        | `_params`           | hôte, port, auth et expéditeur configurés ; sinon `getSenderAddress()` lève            |
| Batch                       | `_params`           | `{enabled: true, maxRequests: 50, timeout: 3}`                                         |
| Rate limits                 | `_params`           | relever le dev (`GET /api/settings`) et rejouer                                        |
| Templates email             | migrations          | reset/verify pointent vers les routes SPA (`/reset-password`, `/verify-email`) ; OTP en français, `{OTP}` seul, 180 s / 8 chiffres |
| Délivrabilité email         | DNS + `_params`     | SPF/DKIM/DMARC du domaine d'envoi, expéditeur surveillé ; tester Proton, GMX et Riseup avant l'annonce |
| Clés legacy navigateur      | app               | `appwrite-user-*`, `cookieFallback`, `enka-cutover-resolved` conservées pendant la fenêtre de stabilité |
| `ENKA_REVIEW_DIGEST_ENABLED`| env du service      | `1` pour activer le cron du digest                                                     |
| `ENKA_PUBLIC_CONTACT_EMAIL` | env du service      | adresse de contact de l'association (pied de page public, page de confidentialité) ; échec fermé 500 des pages HTML publiques et de l'aperçu si absente/invalide ; doit être égale aux `mailto:` de `svelte-app/public/confidentialite.html` (§ 10) |
| `ENKA_CONTACT_MAIL_DRY_RUN` | env de dev seulement | `1` : aucun SMTP, succès simulé loggé pour la notification et la réponse à une demande de contact ; jamais en prod |
| `TZ`                        | env du service      | `Europe/Paris` (heure murale des crons serveur : digest `0 7 * * *`, purge des demandes `30 3 * * *` ; le prédicat des dates publiques d'événements est indépendant du fuseau du processus) |
| Backups                     | `_params`           | S3/R2 activé, rétention, alerte d'échec (SMTP requis)                                  |
| `VITE_POCKETBASE_URL`       | build SPA           | origine prod injectée au build                                                         |

Les valeurs `_params` vivent dans `data.db` ; les variables d'environnement sont
portées par le service Dokploy. Aucun secret prod dans un fichier versionné.

### 5.1 Récupération d'accès au cutover

Le contrat côté app (détection de l'identité legacy, bandeau, OTP, auto-login,
marqueur `passwordResetRequired`) est dans [`auth-cutover.md`](auth-cutover.md).
Les prérequis ci-dessous sont ceux sans lesquels le parcours échoue en prod.

- **Templates vers la SPA.** La migration repointe le reset vers
  `{APP_URL}/reset-password?token={TOKEN}`, la vérification vers
  `{APP_URL}/verify-email?token={TOKEN}`, et réécrit l'OTP en français avec
  `{OTP}` seul — aucun lien ne porte le code. `{APP_URL}` est l'URL publique de
  la SPA ; les hooks JSVM gardent `ENKA_BASE_URL`.
  Critère : envoyer un reset, une vérification et un OTP depuis la prod, ouvrir
  chaque email sur un téléphone et suivre le lien ou saisir le code.
- **SMTP et délivrabilité.** Hôte, port, auth et expéditeur configurés (sinon
  `getSenderAddress()` lève) ; SPF/DKIM/DMARC du domaine d'envoi en place.
  Tester les domaines réellement utilisés (Proton, GMX, Riseup) : un email de
  récupération en spam fait passer le cutover pour une panne.
- **Rate limits.** Relever les valeurs dev (`GET /api/settings`) et les rejouer
  en prod. Le reset a un cooldown de 2 min par compte ; l'OTP a son propre rate
  limit et un plafond de 10 OTP récents.
- **Dernier export Appwrite.** Exporter aussi tard que possible après le gel
  des écritures (P1/P2). Une adresse changée après l'export enverrait le lien au
  mauvais endroit : garder un chemin support par superuser pour corriger l'email.
- **Fenêtre de stabilité.** Ne pas purger les clés legacy du navigateur
  (`appwrite-user-*`, `cookieFallback`, `enka-cutover-resolved`) et ne pas
  archiver Appwrite avant la fin de la fenêtre. Un onglet legacy peut encore
  s'appuyer sur `cookieFallback` ; le marqueur `enka-cutover-resolved` évite les
  répétitions sans rien supprimer.

### 5.2 Superuser de production — procédure manuelle

Le superuser de prod ne dépend d'aucun script applicatif. Le script dev
`reset-dev-passwords` ne patche que la collection `users`, **jamais
`_superusers`** ; sa liste de comptes et son mot de passe commun restent des
secrets de dev.

1. **Création.** `pocketbase superuser upsert <prod-email> <prod-password>
   --dir=<volume-pb_data>` (ou Admin UI `/_/` → Superusers). Compte dédié, mot
   de passe fort, distinct de tout compte utilisateur.
2. **Rotation.** Rejouer `superuser upsert` avec le nouveau mot de passe, puis
   supprimer le superuser de provisioning avec `superuser delete <dev-email>`.
   Critère : l'auth superuser répond 200 avec le nouveau secret et l'ancien
   échoue.
3. **Conservation des identifiants.** Le couple vit dans le coffre de secrets
   d'équipe (jamais dans le repo, jamais dans `scripts_dev/.env.local`). Le
   `.env.local` de dev ne porte que des comptes locaux.
4. **Accès à l'admin.** `/_/` exposé en HTTPS uniquement ; restreindre les IP
   avec `superuser ips` quand le poste opérateur a une adresse stable. Un accès
   admin public sans allowlist n'est pas une option.
5. **Contrôle post-cutover.** Vérifier : auth superuser 200, count `users`
   conforme au build local, count `passwordResetRequired = true` noté comme
   métrique de rappel, aucun superuser de dev restant, templates et email OTP
   conformes (5.1).
6. **Rollback.** `_superusers` vit dans `data.db` : restaurer le backup restaure
   aussi l'état du superuser. Refaire la rotation après un rollback si le secret
   avait déjà tourné.

## 6. Valider, basculer, rollback

Validation prod, depuis un **worktree/clone dédié** dont
`scripts_dev/.env.local` porte l'URL et le superuser prod (le `.env.local` de
dev reste intact). Ce worktree doit aussi contenir les artefacts du build —
`pb-import/`, `migration-map.json`, `appwrite-export/`, `content/recipe`,
`static/data/` — copiés depuis le worktree de build : `validate-migration`
compare la prod à ces sources, pas à un état antérieur.

```bash
PB_URL_OVERRIDE=https://<prod> bun run scripts_dev/validate-migration.ts
```

Critère : 0 check en échec, 0 écart non-verdicté, échantillon de timestamps
conforme. Puis :

- smoke test API : `/api/health` 200, auth superuser 200, un count `recipes`,
  un count `teams` et le count `materiel_catalog` (224) conformes au build
  local ;
- smoke test SPA : gate click-through post-déploiement (les write paths réels) ;
- vérifier que le build servi pointe bien `VITE_POCKETBASE_URL` prod ;
- purger le cache edge Cloudflare si nécessaire.

**Bascule** : le trafic SPA pointe la prod ; l'app legacy reste en lecture seule
pendant la fenêtre de stabilité. **Rollback** :

| Moment                        | Geste                                                                                     |
| ----------------------------- | ----------------------------------------------------------------------------------------- |
| Avant la bascule clients      | arrêter PB prod, restaurer le backup pré-promotion ; l'app legacy reste la référence       |
| Après la bascule, avant stabilité | restaurer le backup PB (service arrêté), re-valider, puis re-basculer                 |
| Après archivage Appwrite      | plus de retour legacy : rollback = backup PB + rebuild local re-promu                      |

Ne pas archiver Appwrite avant la fin de la fenêtre de stabilité.

## 7. Maintenance sur une prod vivante

La prod vivante ne reçoit que des scripts **chirurgicaux, idempotents,
API-first**. `migrate.ts`, `cleanup-pb` et `3-import-pb` sont des outils de
cutover : ils ne s'exécutent jamais sur une base peuplée.

```mermaid
flowchart TD
    A[Backup PB prod] --> B[Restaurer dans un PB jetable]
    B --> C[Superuser local jetable sur la copie]
    C --> D[Dry-run du script]
    D --> E{Diff conforme a l'attendu ?}
    E -->|Non| F[Corriger le script, prod intacte]
    E -->|Oui| G[Backup frais + apply prod]
    G --> H[Verificateur lecture seule]
    H --> I{Tout vert ?}
    I -->|Non| J[Restaurer le backup]
    I -->|Oui| K[Conserver backup + journal + rapport]
```

1. **Backup prod** (Admin UI `/_/` → Backups, ou API superuser ; S3/R2).
   Critère : clé de backup, taille > 0, téléchargement OK.
2. **Restaurer** l'archive dans un `pb_data` jetable et démarrer un PB local sur
   un port libre, avec `--hooksDir=pocketbase/pb_hooks` du même commit et un
   `--migrationsDir` vide (le schéma est déjà dans `data.db`). Critère :
   health 200.
3. **Superuser local jetable** sur la copie (`superuser upsert`), pour ne pas
   manipuler le secret prod localement. Critère : auth 200.
4. **Dry-run** du script sur la copie (`PB_URL_OVERRIDE` ou
   `PB_DB_PATH_OVERRIDE`). Critère : diff conforme à l'attendu.
5. **Appliquer sur la prod** depuis le worktree prod, après un backup frais.
   Critère : exit 0, journal écrit, compteurs conformes.
6. **Vérifier** en lecture seule (`verify-batch1/2`,
   `validate-migration --only=deletions` si des suppressions ont eu lieu).
   Critère : vert.
7. **Conserver** backup, journal et rapport jusqu'au backup stable suivant.
8. **Rollback** : rejouer le journal si le script le porte, sinon restaurer le
   backup (service arrêté). Critère : health 200 + vérificateur vert.

Règles de la lane :

- dry-run et apply sont deux invocations séparées, sur la même version du code ;
- toute écriture passe par l'API superuser (jamais SQLite direct) : `updated`
  est auto-daté, les tombstones partent, `recipe_revisions` ignore le superuser ;
- une cible non locale se déclare explicitement ; `--allow-remote` seul ne
  suffit pas pour une opération destructive — garde à renforcer (§ 8) ;
- une opération destructive sans dry-run ni backup n'est pas une maintenance,
  c'est un incident.

## 8. Scripts — lane et cible

| Groupe                  | Scripts                                                                                       | Cible autorisée                                                              |
| ----------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Cutover uniquement      | `1-export-appwrite`, `2-transform-data`, `2b/2c/2d`, `3-import-pb`, `4-fix-timestamps`, `migrate`, `phase-e`, `cleanup-pb` | local ; `3` sur une cible **vide** ; jamais une prod vivante ; `phase-e` refuse toute cible distante |
| Validation lecture seule| `validate-migration`, `catalogue/verify-batch1`, `catalogue/verify-lot2`                      | local et prod                                                                |
| Maintenance API         | `prices/import`, `nutrition/import`, `catalogue/execute-amendments`, `catalogue/normalize-recipe-keys` | prod après backup + dry-run ; garde de cible à renforcer                     |
| Dev uniquement          | `seed-demo`, `reset-dev-passwords`, `probe-*` (sauf read-only explicite)                      | local seulement                                                              |
| Artefacts hors DB       | `nutrition/build`, `nutrition/validate`, `prices/` build/curation (hors `import.ts`)           | local, pas de cible PB                                                       |

`4-fix-timestamps` est le seul script du pipeline qui touche `data.db` : il
exige PB arrêté et s'exécute sur le build local. En promotion, il n'a jamais à
tourner en prod. Si un correctif fichier devenait nécessaire sur une prod
vivante, ce serait un dernier recours : arrêt, backup, copie de `data.db`,
correctif local, `PRAGMA integrity_check`, recopie, redémarrage, validation —
avec un conteneur one-off si le volume n'est pas accessible depuis l'hôte.

## 9. Décisions 1.8 encore ouvertes

- **Accès au volume** : volume Docker nommé vs bind mount ; qui exécute la
  copie (Dokploy, hôte, conteneur one-off).
- **Image runtime** : garder l'image PB minimale. Aucun besoin de bun en prod
  pour la promotion ; les scripts API tournent depuis le poste opérateur. Un
  conteneur de maintenance séparé (bun + scripts) reste la solution si un
  correctif fichier live devient nécessaire.
- **Backups** : destination R2, rétention, alerte d'échec, restore drill
  mensuel.
- **Superuser** : compte prod dédié, IP allowlist, rotation après cutover.
- **Réglages** : méthode de bootstrap (Admin UI vs script/migration) et valeurs
  de rate limits relevées sur le dev.
- **SPA** : injection de `VITE_POCKETBASE_URL` au build (défaut
  `localhost:8090`), et vérification du build servi.
- **Garde de cible** : uniformiser le refus des cibles distantes sur les
  scripts destructifs (finding ouvert).

## 10. Pages publiques d'équipes — routage, cache edge et exploitation

Les pages publiques d'équipes (`/cantines`, `/cantines/{slug}`, formulaire et
page merci, `/sitemap.xml`) sont rendues par PocketBase
([`pocketbase_collections.md`](pocketbase_collections.md) § Routes des pages
publiques d'équipes ; flux :
[`pocketbase-flux-metier.md`](pocketbase-flux-metier.md) § Pages publiques
d'équipes — annuaire, formulaire, réponse et rétention). L'infrastructure
Traefik / Cloudflare / Dokploy n'est pas versionnée dans le dépôt : cette
section consigne les prérequis et les gestes d'exploitation, elle ne les
configure pas.

### 10.1 Traefik (Dokploy) — routage vers PocketBase

- Routeurs `Path(/cantines) || PathPrefix(/cantines/)` et `Path(/sitemap.xml)`
  → PocketBase, **prioritaires** sur `/` → Nginx (la SPA). Le préfixe
  `/cantines/` couvre aussi les routes de conversation à jeton
  `/cantines/{slug}/conversation/{token}` (GET/POST) — `no-store`, `noindex`,
  `Referrer-Policy: no-referrer` et CSP ; aucune route SPA ni règle Traefik
  dédiée.
- Ne pas capturer `/cantines-*` (le préfixe `/cantines` seul et `/cantines/`
  seulement ; `/cantines-x` reste SPA ou 404 SPA).
- Aucune route SPA `/cantines` n'existe : la sidebar et le routage client
  n'emmènent jamais par sv-router sur ces chemins.
- `robots.txt` et `confidentialite.html` restent servis par Nginx depuis les
  assets SPA (`svelte-app/public/`).
- `/api/*` (aperçu `GET /api/enka/team-page-preview/{slug}`, réponse `POST
  /api/enka/contact-reply`, crons) reste routé vers PocketBase, hors cache
  edge.
- La conversation à jeton et son POST ne sont jamais cachés : leurs réponses
  portent `Cache-Control: no-store` (et `no-referrer`), à vérifier au smoke
  (`cf-cache-status` ≠ `HIT`) malgré le `PathPrefix(/cantines/)`.

### 10.2 Cloudflare — cache edge et purge

- **Cache Rule** `GET`/`HEAD` sur `Path(/cantines)`, `PathPrefix(/cantines/)`
  et `Path(/sitemap.xml)` : *Eligible*, *Edge TTL* suit l'origine
  (`Cache-Control: public, max-age=60, s-maxage=300` ; `s-maxage` pilote le
  cache edge, la fraîcheur d'un changement publié est bornée à ≤ 5 min).
- `404`, erreurs, `303`, `405` et l'aperçu portent `Cache-Control: no-store`.
  Le 429 porte un `Cache-Control` vide côté PocketBase : vérifier au smoke que
  POST, 404 et 429 ne sont **pas** servis depuis le cache (`cf-cache-status`
  différent de `HIT`). Un 404 non caché rend une première publication visible
  immédiatement.
- `/api/*` reste hors de l'allowlist de cache (aperçu et réponse).
- `robots.txt` (ligne `Sitemap: https://<domaine-prod>/sitemap.xml` — valeur
  actuelle de repli `https://enka-cookbook.app/sitemap.xml`, à figer au
  déploiement) est cachable par défaut : purger `/robots.txt` après toute
  modification ou au déploiement de la ligne. Vérifier que l'origine de cette
  ligne est égale à `ENKA_BASE_URL` (canonical/OG/sitemap) : contrôle manuel au
  déploiement, non couvert par `check-public-contact-email.ts`.

### 10.3 Variables d'environnement et échec fermé

- `ENKA_BASE_URL` — **obligatoire** : origine canonique exacte de la SPA
  (`window.location.origin` en prod, apex/www compris, sans slash final). Elle
  sert aux URLs absolues (canonical, Open Graph, sitemap, liens des emails) et
  le lien public affiché côté SPA est construit depuis `window.location.origin`.
  Absente ou invalide → 500 + log sur `/cantines`, `/cantines/{slug}`,
  `/sitemap.xml` et l'aperçu, et sur `POST /api/enka/contact-reply` en mode
  défaut (bouton/lien vers `/cantines/{slug}/conversation/{token}` requis —
  échec fermé 500, transaction avortée). Exceptions : `POST
  /cantines/{slug}/contact` valide enregistre la demande et redirige en
  relatif même sans elle (notification sautée avec log) ; la page de
  conversation à jeton n'en dépend pas ; l'opt-out `team_pages.replyViaContactEmail = true` (réponse avec `Reply-To = contactEmail`, sans lien) non plus.
- `ENKA_PUBLIC_CONTACT_EMAIL` — **obligatoire** : adresse de contact de
  l'association, portée par le pied de page public (liens Annuaire,
  Confidentialité, email) et le canal de droits. Absente ou invalide → 500 +
  log sur les pages HTML publiques (annuaire, page, 404 attrape-tout, `/merci`,
  re-rendu d'erreurs du POST) et l'aperçu ; le sitemap XML ne rend pas le pied
  de page et n'en dépend pas. Le pied de page ne l'omet jamais silencieusement.
  Elle doit être **égale** à l'adresse recopiée à la main dans
  `svelte-app/public/confidentialite.html` (voir § 10.5).
- `ENKA_CONTACT_MAIL_DRY_RUN=1` — dev seulement : aucun SMTP, succès simulé
  loggé `[contact][dry-run]` pour la notification d'une nouvelle demande, la
  notification d'une réponse visiteur (`réponse visiteur demande=…`) et la
  réponse de l'équipe (`emailOk: true`, statut `answered`). Jamais en prod.
- `ENKA_BORROWER_MAIL_DRY_RUN=1` — dev seulement, **distincte** de
  `ENKA_CONTACT_MAIL_DRY_RUN` : aucun SMTP pour les quatre emails emprunteurs
  (nouvel emprunteur, nouvelle Demande d'emprunt, Invitation d'emprunteur,
  Révocation d'accès emprunteur), log stable
  `[borrower-mail][dry-run] kind=… destinataires=… sujet=… lien=…` ; les
  emails de contact et d'invitation d'équipe restent inchangés (chacun sa
  variable). Jamais en prod.
- `TZ=Europe/Paris` — heure murale des crons serveur (`review_digest`
  `0 7 * * *`, `purge_team_contact_requests` `30 3 * * *`). Le prédicat des
  dates publiques d'événements n'en dépend pas : arithmétique pure Europe/Paris
  (`team-page-events.js::parisTodayKey`), couverte sous plusieurs `TZ`.
- SMTP déjà configuré (SPF/DKIM/DMARC prérequis) : la réponse à une demande
  part avec `From` = expéditeur applicatif (`getSenderAddress()`) ; par défaut
  `Reply-To` = la même adresse d'expédition (no-reply) et un bouton « Répondre
  à l'équipe » vers `/cantines/{slug}/conversation/{token}` ; l'opt-out par
  page (`team_pages.replyViaContactEmail = true`) pose `Reply-To` =
  `team_pages.contactEmail`, retire le bouton et invite à répondre directement
  (jamais de `From` arbitraire). Le jeton de conversation est aléatoire serveur
  (`$security.randomStringWithAlphabet`, 32 alphanumériques) et `hidden` côté
  API.
- **Dev local** : `scripts_dev/pb-dev.sh` source `scripts_dev/.env.local`
  (gitignoré) s'il existe ; lignes attendues localement :
  `ENKA_BASE_URL=http://localhost:5173`,
  `ENKA_PUBLIC_CONTACT_EMAIL=contact@enka-cookbook.app`,
  `ENKA_CONTACT_MAIL_DRY_RUN=1`, `ENKA_BORROWER_MAIL_DRY_RUN=1` (simulation
  locale des emails emprunteurs, distincte de la ligne précédente).

### 10.4 Rate-limit

- Règles `_params.settings.rateLimits.rules` — audience `@guest`, valeurs
  relevées en sonde (à ajuster et à rejouer au bootstrap prod) :
  `{ label: "/cantines", duration: 10, maxRequests: 20 }` et
  `{ label: "/cantines/", duration: 10, maxRequests: 20 }`. Compteurs
  indépendants par label, `/sitemap.xml` épargné ; mesuré : 20 × 200 puis 429.
- Les GET de pages sont absorbés par le cache edge ; la protection réelle porte
  sur le POST du formulaire. Les routes `/cantines/{slug}/conversation/{token}`
  (GET et POST) héritent du préfixe `/cantines/` (label `/cantines/`) : aucun
  compteur dédié, le jeton rare et la borne 16 Ko/2000 caractères limitent le
  POST ; surveiller leurs 429 comme le formulaire.
- Le 429 porte un `Cache-Control` vide : vérifier qu'il n'est pas mis en
  cache. Les GET répétés sur `/cantines` sont absorbés par le cache edge et
  n'atteignent pas le rate-limiter : rejouer une boucle de POST honeypot
  (`website=1` : `303` sans écriture) sur `/cantines/{slug}/contact` jusqu'au
  429, puis relever `cf-cache-status` (≠ `HIT`) et `Cache-Control` vide — le
  POST consomme le compteur `@guest` du label `/cantines/` (attendre la fenêtre
  de 10 s ou purger la clé ensuite) :

  ```bash
  for i in $(seq 1 25); do
    curl -sS -o /dev/null -D - -X POST \
      -H 'Content-Type: application/x-www-form-urlencoded' \
      --data 'senderName=Smoke&senderEmail=smoke-test@example.test&message=x&website=1' \
      https://<domaine-prod>/cantines/<slug>/contact \
      | grep -iE '^HTTP/|^cf-cache-status:|^cache-control:'
  done
  ```

  Note locale : le rate-limit `*:auth` (2 requêtes / 3 s) peut faire échouer
  deux invocations rapprochées de scripts/sondes ; ce n'est pas un bug.

### 10.5 Smoke, contrôle d'égalité d'adresse et modération

- **Smoke HTTP** (`scripts_dev/smoke-public-pages.sh`, exécutable depuis le
  poste opérateur ; la cible prod n'est pas touchée par le run de
  développement) :

  ```bash
  bash scripts_dev/smoke-public-pages.sh \
    --base-url=https://<domaine-prod> --slug=<slug-d-une-equipe-publiee> \
    [--post] [--expect-cf]
  ```

  Vérifie `/cantines`, `/cantines/{slug}` (200, `Content-Type:
  text/html; charset=utf-8`, `Cache-Control: public, max-age=60,
  s-maxage=300`, CSP exacte, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`, aucun `Set-Cookie`,
  canonical, indexable), `/sitemap.xml` (200
  `application/xml; charset=utf-8`, lien équipe), 404 HTML (`no-store`,
  `X-Robots-Tag: noindex`, CSP, « Page introuvable ») ; `--post` : POST
  formulaire → `303 Location: /cantines/{slug}/merci` (`no-store`, `noindex`)
  puis GET `/merci` 200 (`no-store`, `noindex`, confirmation) ; `--expect-cf` :
  2ᵉ GET → `cf-cache-status: HIT` sur `/cantines`, la page et le sitemap, non
  `HIT` sur le POST et le 404. **`--post` crée une vraie demande de contact**
  (nom « Smoke test », email `smoke-test@example.test`) : le réserver à une
  équipe publiée de test et supprimer la demande ensuite. Un run local vert
  avec `--post` sert de preuve de non-régression ; la cible prod reste à
  jouer au déploiement.
- **Contrôle d'égalité de l'adresse de contact** (`scripts_dev/
  check-public-contact-email.ts`) — à consigner et rejouer après **toute
  rotation** de l'adresse :

  ```bash
  ENKA_PUBLIC_CONTACT_EMAIL=<adresse> bun run scripts_dev/check-public-contact-email.ts \
    [--url=https://<domaine-prod>/cantines/<slug>]
  ```

  Compare les `mailto:` de `svelte-app/public/confidentialite.html` (adresse
  présente, unique) à `ENKA_PUBLIC_CONTACT_EMAIL` et, avec `--url`, à
  l'adresse unique du `<footer>` de la page rendue. Sortie `VERDICT` par
  contrôle puis `VERDICT global` ; code de sortie 1 à la moindre divergence.
- **Modération / abus** : retrait plateforme par superuser (`published =
  false` depuis `/_/`, ou suppression du record), tracé par `updated` et les
  logs serveur ; canal de signalement `mailto:` de l'association en pied de
  page et sur `confidentialite.html`. Suppression définitive d'une demande de
  contact : owner depuis le tableau de bord ; rétention automatique à 12 mois
  (`purge_team_contact_requests`, lots de 500 ; déclenchement manuel
  `POST /api/crons/purge_team_contact_requests` → 204).
- **Service worker** : le `sw.js` construit precache `index.html` (entrée
  explicite de `pwaConfig.workbox.globPatterns` dans
  `svelte-app/vite.config.ts`, sans `*.html` : `public/confidentialite.html`
  reste hors precache) en plus des assets et polices —
  `createHandlerBoundToURL("index.html")` dispose de son entrée. La denylist
  `navigateFallbackDenylist` exclut `/cantines`, `/sitemap.xml` et
  `/confidentialite(.html)` du fallback de navigation. Le SW est enregistré à
  chaque chargement (`svelte-app/src/main.ts`) ; un ancien SW est remplacé
  (`registerType: autoUpdate`, `skipWaiting`, `clientsClaim`,
  `cleanupOutdatedCaches`). Constat SvelteKit 3 (sorti 01-10-2026) :
  `$service-worker` supprimé au profit de `$app/service-worker` (projet TS
  séparé), `$app/env`, `$app/manifest`, `$app/paths` ; la SPA reste hors
  SvelteKit (`vite-plugin-pwa` + workbox).
- **Valeurs à confirmer avant publication** (proposées en attendant, à valider
  par l'association) : identité du responsable de traitement (« Enka
  Cookbook ») et adresse de contact (`contact@enka-cookbook.app`), base légale
  (intérêt légitime), durée de conservation (12 mois après dernier échange),
  hébergement dans l'Union européenne, domaine canonique de production
  (`ENKA_BASE_URL` et ligne `Sitemap:` de `robots.txt`). Contenu de
  `confidentialite.html` à recopier dans le dépôt à la main ; aucun placeholder
  en prod.

## Références

- Pipeline local, phases et verdicts : [`scripts_dev/doc_migrationPb.md`](../scripts_dev/doc_migrationPb.md)
- Schéma et règles API : [`pocketbase_collections.md`](pocketbase_collections.md)
- Tombstones et reset : [`adr/0006-delete-semantics-tombstones.md`](adr/0006-delete-semantics-tombstones.md)
- Client PB et URL de build : [`svelte-app/src/lib/db-sync/pb.ts`](../svelte-app/src/lib/db-sync/pb.ts)

# 01 — Backend PB : schéma, règles, garde de suppression, révisions

Type: task · Status: ready-for-agent

Surface : `pocketbase/pb_migrations/`, `pocketbase/pb_hooks/`, `svelte-app/src/lib/types/pb-generated.ts` (regen), `svelte-app/src/lib/types/pb.d.ts` (écho manuel). Design complet : `spec.md` du dossier.

## Contenu

1. Migration additive : `recipes.eventIds` (relation multi → `events`, `cascadeDelete: false`, nullable, `maxSelect: 999`, **sans backfill**), `recipes.forkReason` (select `corriger`|`adapter`, nullable), `recipes.forkNote` (text, nullable).
2. `updateRule` des recettes — forme validée par la sonde du 16-11 sur 0.41.1 (`?~` = any sur traversée à racine multi, `~` = match-all piège, `?=` cassé) :

   ```
   @request.auth.id != ""
   && (@request.auth.id = createdBy
       || permissionWrite ~ @request.auth.id
       || eventIds.guestUsers ?~ @request.auth.id
       || eventIds.teams.members ?~ @request.auth.id)
   && (@request.auth.id = createdBy
       || (@request.body.createdBy:changed = false
           && @request.body.permissionWrite:changed = false
           && @request.body.eventIds:changed = false))
   ```

   `permissionWrite` garde son `~` (champ direct du record). `createRule`/`deleteRule` inchangés. Fix latent au passage : règles `events` utilisant `teams.members ~` → `?~` (racine multi = match-all latent ; 0 event multi-équipes en base).
3. Hook garde de suppression recette (JSVM, ES5) : refus (400 + message clair) si référencée dans `meals` d'un event `proposition`/`confirmed` — **fail-closed sur toute autre valeur de statut** ; tolérance `archive`/`canceled` (refs cassées assumées). Scan des events (volume trivial) ; la normalisation `meals` reste la dépendance backlog, pas tirée ici.
4. Collection `recipe_revisions` : `recipeId` (relation requis), `userId` (relation), `snapshot` (json — **contenu seul** : exclut `createdBy`, `permissionWrite`, `eventIds`), `created`. Écrite par hook après succès d'update (identité serveur, attribution fiable) ; le revert crée aussi une révision. Règles : lecture auth, écriture `null` (serveur seul). **Hors sync** — pas de registre, pas de tombstone (ADR 0006) ; lecture à la demande (ADR 0013).
5. Types : `bun run generate-types` **puis** répercuter les champs à la main dans `pb.d.ts` (generate-types ne touche pas les record types applicatifs — `docs/svelte-app.md` § Typage).

## Tests — sonde matrice jetable (pattern `.scratch/probes/`)

Instance isolée (binaire du projet, data `/tmp`), `--migrationsDir` sur copie `/tmp` (pièges AGENTS.md). Cas :

- updateRule : any vs match-all sur events multi ; gardes `:changed` avec envoi du record complet ; révocation par retrait d'un `eventIds` ; création pré-remplie `eventIds` (baseline : `pb-rules-probe.ts` du 16-11, à rejouer étendu).
- Hook suppression : refus + message sur `proposition`/`confirmed` ; autorisé sur `archive`/`canceled`.
- Hook révisions : attribution `userId`, snapshot sans les champs de droits.
- Suppression d'un event référencé par `eventIds` → 204 + champ nettoyé (relation non requise, confirmé par sonde le 16-11).

## Acceptation

- Un participant d'un event lié met à jour un champ de contenu → 2xx ; il change `createdBy`/`permissionWrite`/`eventIds` → refus.
- L'auteur retire un event lié → l'écriture suivante du participant est refusée.
- Suppression d'une recette référencée par un event `proposition`/`confirmed` → 400 avec message ; `archive`/`canceled` → autorisée.
- Chaque update de contenu crée une révision attribuée dont le snapshot n'embarque pas les droits ; le revert aussi.
- Boot frais vert (auto-migrations PB 0.41 sous surveillance).

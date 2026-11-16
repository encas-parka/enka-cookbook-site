# Spec — Suppression de compte, lot 1 : socle serveur

Status: ready
Source : `.scratch/tracker/backlog/26-11-14_debt_suppression-compte.md` (périmètre élargi,
relevé du 14-11 complété par l'inventaire du 15-11).
Périmètre : **serveur uniquement**. Le parcours UI est le lot 2.

## Décisions actées

| Sujet | Décision |
| --- | --- |
| Parcours | self-service depuis la page compte ; le lot 1 livre le socle que l'UI consommera |
| Conservation | l'historique collectif survit, l'identité disparaît ; les **noms** sont préservés |
| Relations `users` | laissées au nettoyage implicite de PocketBase (nullification des mono, retrait des multi) |
| Écart assumé | PB nettoie **sans bumper `updated`** → les records dont l'affichage change sont re-sauvés |
| Réversibilité | suppression immédiate, sans état intermédiaire |
| Ancrage | hook `onRecordDelete` sur `users` (model hook, transactionnel, couvre `$app.delete`) |
| Prêts | bloquant si prêt actif (`asked`/`accepted`) et `responsibleId` **ou** `borrowerUser` = compte |
| Dernier owner | bloquant tant qu'aucun successeur n'est désigné ; équipe à membre unique = suppression de l'équipe |
| Matériel possédé | avertissement seul, aucune action |
| `notifications` | collection supprimée (`1794778075_deleted_notifications.js`) ; purge retirée du hook event |
| `contributors` | l'email est effacé à l'attachement d'une entrée à un compte, et purgé à la suppression |

## Étapes

### 1. Migration `recipe_reviews.createdBy`

Créer `pocketbase/pb_migrations/<timestamp>_recipe_reviews_createdby_optional.js`
(timestamp > `1794778075`) qui rend `createdBy` non requis, avec `cascadeDelete: false`
conservé. Le `down` rétablit `required: true` (assumé : il échoue si des avis anonymes
existent).

`createRule` exige déjà `@request.body.createdBy = @request.auth.id` : l'optionalité
n'ouvre aucun chemin de création sans auteur. Ne pas toucher aux règles.

Puis, depuis `svelte-app/` : `bun run generate-types`.

*Fini quand* : un avis anonyme (`createdBy = ""`) peut être enregistré par `$app`, et
`RecipeReviews.createdBy` est optionnel dans `src/lib/types/pb-generated.ts`.

### 2. Décision pure — `pocketbase/pb_hooks/lib/account-deletion.js`

Même forme que `lib/materiel-delete-guard.js` : ES5 (`var`, pas d'arrow), sans état,
CommonJS, `require(__hooks + "/lib/account-deletion.js")` **dans** le handler. Importer
`ACTIVE_STATUSES` depuis `lib/materiel-delete-guard.js` — source de vérité unique de
« prêt actif ».

Exporter une fonction unique qui tranche, alimentée par des faits collectés par l'appelant :

```
decideAccountDeletion({
  userId,            // id du compte supprimé
  loans,             // [{ id, status, responsibleId, borrowerUser, eventName, responsibleName }]
  teams,             // [{ id, name, owners: string[], members: string[] }]
})
→ { action: "refuse", blockers: [{ kind, id, label }] }
| { action: "proceed",
    teamDeletes: string[],                                  // équipes à supprimer
    teamUpdates: [{ id, owners, members }],                 // équipes à re-sauver
    loanBlockers: [] }                                      // toujours vide ici
```

Règles de décision, dans cet ordre :

1. `loan.status` ∈ `ACTIVE_STATUSES` et (`responsibleId` ou `borrowerUser` = `userId`)
   → bloqueur `kind: "active_loan"`.
2. `userId` ∈ `team.owners` et `owners.length === 1` :
   - `members.length === 1` → `teamDeletes`.
   - sinon → bloqueur `kind: "team_without_successor"` (le parcours désigne un successeur
     par une écriture normale sur `teams` ; le hook revérifie).
3. Sinon → `teamUpdates` avec `owners` et `members` sans `userId`.
4. `teamUpdates` dont `members` devient vide → `teamDeletes`.

`label` est le texte que l'UI affichera : nom d'équipe, ou libellé lisible du prêt
(`eventName` sinon `responsibleName` sinon l'id).

*Fini quand* : chaque règle ci-dessus a un test, y compris l'équipe à membre unique et le
prêt dont seul `responsibleId` porte le compte (cas des lignes héritées où `borrowerUser`
est vide).

### 3. Hook et route — `pocketbase/pb_hooks/account-deletion.pb.js`

Deux points d'entrée dans un seul fichier.

**`onRecordDelete("users")`** — collecte les faits (`$app.findRecordsByFilter` sur
`materiel_loan` et `teams`), appelle `decideAccountDeletion`, puis :

- `refuse` → `throw new BadRequestError(message)` avec les libellés des bloqueurs. La
  transaction annule tout, rien n'est commité.
- `proceed` → appliquer dans cet ordre, puis `e.next()` :
  1. `teamDeletes` → `$app.delete(team)` (la cascade existante s'applique).
  2. `teamUpdates` → `$app.save(team)` (bump `updated` → `teams-resync-events` publie
     `team_left`).
  3. Scrub des snapshots : pour chaque `events` où `guestUsers` contient `userId` ou où
     `contributors` contient une entrée `id === userId` — retirer l'id de `guestUsers`,
     retirer l'entrée de `contributors` (un participant sans compte redevient une entrée
     email si elle existe, sinon disparaît), puis `$app.save(event)`.
  4. Log `$app.logger().info(...)` : équipes supprimées, équipes mises à jour, events
     nettoyés.

Les snapshots de noms (`recipe_reviews.authorName`, `locks.userName`,
`materiel_loan.responsibleName`/`ownerName`, `purchases.who`, `products.who`,
`event_materiel.who`) restent intacts : ils portent l'historique, jamais d'email en
production.

**`routerAdd("GET", "/api/enka/account-deletion-audit", …, $apis.requireAuth())`** —
collecte les mêmes faits pour `e.auth.id`, renvoie
`{ blockers: [{ kind, id, label }], warnings: [{ kind: "owned_materiel", id, label }] }`.
Les avertissements listent les `materiel` dont `ownerUser = e.auth.id` et les équipes qui
seront supprimées par `teamDeletes`.

*Fini quand* : supprimer un compte avec prêt actif renvoie 400 et ne supprime rien ;
supprimer un compte sans bloqueur renvoie 204 et laisse les avis, les recettes et les
événements en place.

### 4. Email des `contributors`

Dans `pocketbase/pb_hooks/join-event.pb.js`, branche « entrée existante rattachée »
(≈ `:186-197`) : supprimer la clé `email` de l'entrée quand elle vient d'être rattachée à
un id de compte. La branche de dédoublonnage par email (≈ `:168-171`) continue de
fonctionner pour les invitations encore en attente.

*Fini quand* : après un `join-event`, l'entrée du participant ne contient plus `email`, et
une invitation par email non encore acceptée garde la sienne.

### 5. Filtre d'import

Dans `scripts_dev/2-transform-data.ts`, la valeur de `who` est recopiée telle quelle
(`:775`, `:942`, `:972`, `:1004`, `:1200`). Ajouter une résolution email → nom avant
écriture, en réutilisant l'index déjà construit (`migrationMap.users`, `findUserByEmail`
≈ `:186`) :

- `products.who` (tableau) : remplacer l'email par le nom résolu, retirer l'entrée si
  l'email est inconnu.
- `purchases.who`, `event_materiel.who` (textes) : remplacer par le nom résolu, sinon
  `null`.
- `events.contributors` : retirer la clé `email` des entrées importées ; résoudre
  aussi `name` (l'export Appwrite y met parfois un email) via `resolveWhoName` —
  nom d'affichage si le compte est connu, clé retirée sinon (fuite révélée par le
  check `noEmailInImportSnapshots` du validateur, 16-11).

*Fini quand* : aucun import produit ne contient d'email dans ces champs, et les noms
résolus sont conservés.

### 6. Bypass superuser des avis

Dans `pocketbase/pb_hooks/reviews.pb.js`, `onRecordUpdateRequest` (`:53-73`) : laisser
passer la requête quand `e.hasSuperuserAuth()`, pour que l'Admin UI puisse anonymiser un
avis à la main. Le protocole du hook `users` passe par `$app.save` (model hook) et n'est
pas concerné.

*Fini quand* : un update d'avis par superuser avec `createdBy` vidé est accepté ; un update
par le client reste réécrit depuis `original()`.

### 7. Tests et probe

- Test unitaire du helper, sur le modèle de
  `svelte-app/src/lib/db-sync/__tests__/materiel-delete-guard.test.ts`.
- `scripts_dev/probe-account-deletion.ts`, sur le modèle de
  `probe-t19-materiel-delete.ts` : refuse une cible non locale, crée ses comptes/équipes/prêts
  avec un suffixe, et vérifie les critères ci-dessous, puis nettoie.

*Fini quand* : `cd svelte-app && bun run test` passe, et la probe imprime un verdict vert
sur les huit critères d'acceptation.

### 8. Documentation durable

- `docs/adr/0014-suppression-de-compte.md` : décision, alternatives écartées (délai de
  grâce, cascade delete, tombstone `users`), conséquences (bump `updated` explicite,
  noms conservés, emails purgés).
- `docs/pocketbase_collections.md` : politique des relations `users`, ligne du nouveau
  hook dans le tableau des hooks, `recipe_reviews.createdBy` optionnel.
- `docs/svelte-app.md` : paragraphe « parcours compte » (le lot 2 s'y rattachera).

*Fini quand* : les trois docs décrivent l'état livré, et le lien vers cette spec est
remplacé par le chemin de l'ADR.

## Critères d'acceptation

1. Un avis survit : `createdBy` vidé, `authorName` intact, `recipe_stats` inchangé,
   l'auteur de la recette peut toujours modérer.
2. Un client normal ne peut ni créer un avis sans `createdBy`, ni réécrire un avis anonyme.
3. Prêt actif comme responsable ou emprunteur → `DELETE` refusé, message nommant le prêt.
4. Dernier owner sans successeur → refus ; équipe re-sauvée après désignation → passe.
5. Seul membre d'une équipe → équipe supprimée avec sa cascade.
6. Records re-sauvés : `updated` bumpé, `team_left` reçu par les clients connectés.
7. Second passage du hook sans effet ni erreur.
8. Suppression d'un événement fonctionne (plus de requête sur `notifications`).

## Conventions de travail

- Shell dans `svelte-app/` : passer le workdir de l'outil, jamais un `cd`.
- Avant commit : `bun fmt <fichiers modifiés>`, puis `bun run check:app`, puis
  `bun run test` depuis `svelte-app/`. Logs dans `/tmp/agents/`.
- Commit chemin-scopé : `git commit --only -- <chemins>`, puis vérifier
  `git show --stat HEAD`.
- Ne pas toucher : `docs/`, hors les trois fichiers de l'étape 8 ; le client Svelte
  (lot 2) ; le schéma des autres collections.

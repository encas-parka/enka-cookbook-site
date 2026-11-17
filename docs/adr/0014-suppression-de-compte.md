# ADR 0014 — Suppression de compte : l'historique collectif survit, l'identité disparaît

> Statut : accepté (16-11-2026). Complète l'ADR 0010 (relations vs références
> faibles), l'ADR 0006 (tombstones réservées aux collections synchronisées) et
> l'ADR 0013 (avis ; sa limite « politique de suppression à trancher » est levée).

## Contexte

L'app n'offre aucun moyen de supprimer son compte : les données d'un compte
parti restent visibles et son email continue de circuler dans des snapshots. Le
parcours est **self-service** depuis la page compte, et la règle de collection
`users.deleteRule = id = @request.auth.id` autorise déjà l'appel direct.

Trois contraintes bornent la solution :

- **L'historique collectif survit, l'identité disparaît.** Un événement passé,
  un prêt terminé, une dépense doivent garder leur sens après le départ d'un
  participant ; en revanche l'identité (compte, email) ne doit plus être
  rattachable. Les **noms** restent : ce sont eux qui portent l'affichage
  (`recipe_reviews.authorName`, `materiel_loan.responsibleName`/`ownerName`,
  `purchases.who`, `products.who`, `event_materiel.who`, `locks.userName`). En
  production ces champs ne contiennent jamais d'email (filtre d'import, étape
  ci-dessous) : vider un nom détruirait l'historique sans gagner d'anonymat.
- **Le cycle de vie des emprunts fait foi.** Un prêt `asked`/`accepted` dont le
  compte est responsable **ou** emprunteur rend la sortie impossible tant qu'il
  n'est pas clos : sans cela un matériel prêté deviendrait orphelin et le
  partenaire perdrait sa trace.
- **L'autorité d'équipe ne doit pas disparaître silencieusement.** `owners` est
  la seule source des droits (migration `1793930000_teams_owners.js`) : le
  dernier owner doit désigner un successeur avant de partir. Une équipe dont le
  compte est le seul membre n'a plus de sens : elle est supprimée avec sa
  cascade.

## Décision

1. **Ancrage serveur : `onRecordDelete("users")`**, model hook transactionnel
   (`pocketbase/pb_hooks/account-deletion.pb.js`). Il couvre l'API self-service,
   l'Admin UI et tout `$app.delete` — un contrôle côté client serait
   contournable. La décision vit dans `lib/account-deletion.js` (pure, testée
   par `account-deletion.test.ts`) ; la collecte des faits et le scrub dans
   `lib/account-deletion-facts.js` (app-aware, sans état).
2. **Refus métier, transaction annulée** (`BadRequestError`, delete 400, rien
   n'est commité) :
   - prêt actif (`ACTIVE_STATUSES` de `lib/materiel-delete-guard.js`, source de
     vérité unique) dont `responsibleId` **ou** `borrowerUser` porte le compte
     → bloqueur `active_loan`, libellé = `eventName`, sinon `responsibleName`,
     sinon l'id ;
   - dernier owner d'une équipe qui garde d'autres membres → bloqueur
     `team_without_successor`, libellé = nom d'équipe. Le parcours désigne un
     successeur par une écriture normale sur `teams` (les règles owner-only et
     `teams-owners-guard` s'appliquent) ; le hook revérifie au delete.
3. **Sortie autorisée, appliquée dans cet ordre** :
   - équipes dont le compte est le seul membre (après retrait : `members`
     vide) → `$app.delete(team)`, la cascade `teams` existante s'applique ;
   - autres équipes → re-sauvegarde sans le compte dans `owners` et `members`.
     Le save bumpe `updated` : `teams-resync-events` publie `team_left` aux
     clients connectés et le delta-sync des membres restants voit la ligne ;
   - snapshots `events` : retrait de l'id de `guestUsers` (relation multi) et de
     l'entrée `contributors` qui porte `id === userId`. Un participant sans
     compte redevient une entrée email si elle en porte une, sinon l'entrée
     disparaît ; `contributors` est du JSON, non requêtable côté serveur, donc
     les événements sont balayés page par page (999 par page) et seuls les
     events modifiés sont sauvés (second passage = aucun bump) ;
   - enfin `e.next()` : PocketBase supprime le compte et nettoie les relations
     restantes (`users` est référencée par de nombreuses collections).
4. **`recipe_reviews.createdBy` devient optionnel** (migration
   `1795000000_recipe_reviews_createdby_optional.js`), `cascadeDelete: false`
   conservé : sans cela le nettoyage de relation échoue (`required`), et l'avis
   disparaîtrait avec le compte. `authorName` reste le snapshot d'affichage et
   `recipe_stats` n'est pas recalculé (aucun hook d'avis ne tourne sur le
   nettoyage). La règle `create` exige toujours
   `@request.body.createdBy = @request.auth.id` : l'optionalité n'ouvre aucun
   chemin de création sans auteur. L'index unique `(recipe, createdBy)` devient
   **partiel** (`WHERE createdBy != ''`) : sans cela, deux avis anonymisés sur
   la même recette violeraient l'unicité et feraient échouer la suppression du
   second compte. L'invariant « un avis par (recette, compte) » est conservé
   pour les avis rattachés.
5. **Superuser : l'Admin UI peut anonymiser un avis à la main.**
   `onRecordUpdateRequest` de `reviews.pb.js` laisse passer `e.hasSuperuserAuth()`
   avant de réécrire `createdBy`/`recipe`/`authorName`. Le protocole de
   suppression passe par `$app.save` (model hook) et n'est pas concerné ; un
   client normal reste réécrit depuis `original()`.
6. **Les emails quittent les entrées rattachées à un compte.** `join-event`
   n'écrit plus `email` sur l'entrée d'un participant authentifié et supprime la
   clé quand elle rattache une invitation existante à un `id` de compte ; une
   invitation encore en attente (aucun id de compte) garde son email. Le filtre
   d'import (`scripts_dev/2-transform-data.ts`) résout email → **nom** sur
   `products.who` (tableau), `purchases.who` et `event_materiel.who` (textes),
   et sur `events.contributors` : clé `email` retirée, `name` email résolu en nom
   d'affichage (ou retiré si le compte est inconnu de la map — le RSVP reste porté
   par `id`/`status`/dates). La purge prime sur la conservation d'un éventuel
   nickname contenant `@` sans compte correspondant : aucun cas observé dans
   l'export, à réévaluer si la donnée source en contient un.
   `validate-migration.ts` vérifie l'absence de `@` (`noEmailInImportSnapshots`)
   **et** la conservation des noms résolus (`namesPreservedInImportSnapshots`)
   dans ces quatre snapshots de la sortie du transform.
7. **Route d'audit `GET /api/enka/account-deletion-audit`** (`$apis.requireAuth()`)
   : mêmes faits pour `e.auth.id`, sans écriture, renvoie
   `{ blockers: [{ kind, id, label }], warnings: [{ kind, id, label }] }`. Les
   avertissements listent le matériel possédé (`ownerUser`, `kind:
"owned_materiel"`, aucun geste au delete) et les équipes qui seront
   supprimées (`kind: "team_deleted"`). Le lot 2 (UI) consomme ce contrat ;
   les deux avertissements sont renvoyés dans les branches `refuse` comme
   `proceed` — la décision calcule les suppressions d'équipe avant de refuser,
   l'UI peut donc annoncer ce qui partira une fois les bloqueurs résolus.
8. **Collection `notifications` supprimée** (`1794778075_deleted_notifications.js`) :
   aucun hook ne la requête plus, la suppression d'événement fonctionne sans
   purge dédiée. Aucune tombstone `users` : `users` n'est pas une collection
   synchronisée, il n'y a pas de ligne locale à purger — la session locale est
   purgée par l'UI (`purgeLocal`), lot 2.

## Alternatives rejetées

- **Délai de grâce (soft delete + purge par cron)** : ajoute un état
  intermédiaire (« en attente de suppression ») à bloquer au login, un cron et
  une annulation, pour une réversibilité que le produit ne demande pas. La
  décision actée est une suppression immédiate.
- **`cascadeDelete: true` sur les relations `users`** : détruirait l'historique
  collectif (événements, prêts, avis, achats d'un membre) pour satisfaire un
  besoin d'identité. PocketBase nettoie déjà les références sans cascade.
- **Tombstone `users`** : `users` n'est pas dans le registre de sync ; une
  tombstone porterait l'identité supprimée et demanderait un mapping client pour
  rien. Le canal `deletions` reste réservé aux collections synchronisées.
- **Bloquer la suppression quand le compte possède du matériel** : le matériel
  possédé garde son snapshot (`ownerName`) et la trace d'équipe ; un
  avertissement suffit, l'UI décide de l'affichage.
- **Supprimer les avis du compte** : perte d'historique collectif et de la note
  moyenne des recettes. L'anonymisation conserve `authorName`, la note et
  `recipe_stats`.
- **Garder l'email dans `contributors`** : l'email redevient une clé
  d'identification du participant supprimé, et le filtre d'import ne peut plus
  garantir « aucun email dans les snapshots ».

## Conséquences

- **La nullification d'une relation mono bumpe `updated`** (mesuré le
  16-11 sur PB 0.41.1 : un avis anonymisé voit son `updated` avancer, sans
  qu'aucun hook d'avis ne tourne et sans que `recipe_stats` bouge) : les
  clients ratissent la ligne par delta-sync, sans re-sauvegarde. La mesure ne
  couvre pas le retrait d'un id dans une relation **multi** —
  `cascade-delete-teams.pb.js` a mesuré l'inverse le 06-10 pour
  `events.teams` (« sans bump de `updated` »), hypothèse qui reste la plus
  prudente pour les multi. La re-sauvegarde explicite des équipes reste donc
  nécessaire : elle porte la sortie de `owners` et le signal `team_left`.
- `docs/pocketbase_collections.md` fait foi pour le schéma : `createdBy`
  optionnel, index partiel, ligne `account-deletion.pb.js` dans le tableau des
  hooks ; `docs/pocketbase-flux-metier.md` pour la politique des relations
  `users` (§ Suppression de compte).
- **Emails purgés** : `join-event` ne les écrit plus sur une entrée rattachée,
  le scrub de compte les retire des entrées sans compte seulement si l'entrée
  désigne un compte, et l'import ne produit plus d'email dans
  `products.who`/`purchases.who`/`event_materiel.who` ni dans
  `events.contributors`.
- **Limites assumées** : 999 prêts/équipes par compte (même plafond que les
  cascades existantes) ; le balayage des événements est complet (le JSON
  `contributors` n'est pas requêtable) pour un compte supprimé, coût acceptable
  à l'échelle du collectif ; une écriture SQL directe (console superuser)
  contourne les hooks ; la suppression d'un membre d'équipe dont le compte
  possède des prêts actifs est refusée — la sortie d'équipe volontaire
  (`leave-team`) garde son propre chemin.
- **Conditions de réouverture** : besoin d'une réversibilité (délai de grâce,
  export de données avant suppression) ; comptes à volume de prêts/équipes
  dépassant 999 ; besoin d'auditer les suppressions (journal d'identités) ;
  suppression différée imposée par un cadre légal.

# ADR 0006 — Suppressions : tombstone `deletions` unique + filet de purge par diff

> Statut : accepté (01-11-2026). Décisions verrouillées au grilling
> « Sémantique des suppressions » ; implémentation séquencée dans le spec de
> l'effort sync (`26-11-01`), phase E4. S'appuie sur la recherche
> « Patterns PocketBase pour les suppressions » (PB v0.37.5 ↔ v0.41.1 vérifié).

## Contexte

PocketBase n'a **aucun mécanisme natif de tracking des deletes** : hard-delete
seul, SSE sans replay, rien dans le delta `updated >= curseur` (ADR 0001) qui
ne voit jamais un record supprimé. Un delete pendant une coupure SSE laisse
donc des lignes fantômes locales, y compris après reload — le fetch complet de
session ne prune pas les absents. Les hooks cascade serveur amplifient le trou :
un delete racine purge jusqu'à 7 collections invisiblement pour un client
déconnecté (`cascade-delete-event.pb.js`, `cascade-delete-teams.pb.js`).

Par ailleurs deux sémantiques de suppression cohabitent : soft-delete par champ
(`deleted: bool` sur `materiel`, `products`, `purchases` ; `status: "deleted"`
sur `recipes`) alors que les `deleteRule` autorisent le hard delete.

## Décision

1. **Le hard delete reste légitime** pour `events`, `event_materiel`,
   `materiel_loan`, `teamdocs` (+ cascades serveur). Dérogations :
   `purchases` garde son soft `status: "deleted"` (c'est un état du cycle
   d'achat, pas une suppression) ; `materiel` et `recipes` sont **unifiés en
   hard + tombstone**, y compris le delete unitaire membre (safe : snapshots
   `materielName` dans les prêts, retour undefined-safe ; fallback
   « Recette inconnue » équivalent à une purge). Les options lib
   `softDelete: true` (materiel) et `softDeleteRecipe` meurent.
2. **Collection tombstone `deletions` unique** : `targetCollection` +
   `targetId`, transporteurs de grant normalisés — `users` (multi-relation,
   valeurs figées au delete, y compris invités), `teams` (multi-relation,
   valeurs figées), `event` (relation `events`, traversal temps réel),
   `publicData` (bool). Pas de JSON de grant : pas de traversal relationnelle
   depuis un json.
3. **La logique de grant vit dans LA règle API (pôle déclaratif)**, pas en JS
   dupliqué par hook — sept migrations de durcissement de règles dans
   l'historique du repo, c'est sept chances de drift invisible au pôle hooks :

   ```
   @request.auth.id != "" && (
       users ~ @request.auth.id
    || (event != "" && (event.teams.members ~ @request.auth.id
                    || event.guestUsers ~ @request.auth.id
                    || event.createdBy = @request.auth.id))
    || teams.members ~ @request.auth.id
    || publicData = true
   )
   ```

4. **Hooks `onRecordAfterDeleteSuccess` post-commit** par collection syncée
   (pas de tombstone fantôme sur rollback ; les cascades existantes produisent
   automatiquement les tombstones enfants). Exclusions : `locks` (éphémère),
   `ingredients`/`categories` (delete impossible hors superuser), pas de hook
   sur `teams` (non syncée — les tombstones des enfants syncés rattrapent).
   **Cron de purge 90 j** (aligné `epochFilter`). Collection authentifiée
   (pas de lecture anonyme de « ce record a été supprimé »).
5. **Côté client, un canal central dans la lib db-sync** : la lib possède sa
   propre collection sync sur `deletions` (participant du registre, ADR 0005) ;
   à chaque tombstone reçue, purge de `targetId` dans la table résolue par
   `targetCollection`. Zéro couplage des stores — la lib dépend de son
   schéma, pas des stores.
6. **Filet : primitive `reconcile()` lib-internal**, exécutée par la lib
   (jamais par les stores) après chaque fetch complet **exhaustif par
   construction** — session full des collections `sessionCursor`, fetch
   complet d'event dans la fenêtre `epochFilter` : purge des lignes locales
   absentes de la réponse, exclusions explicites (produits virtuels). Elle
   couvre ce que les tombstones ne peuvent pas voir : membre parti avant le
   delete, rétrécissement de grant (`team_left`, retrait `guestUsers`,
   fantômes d'une team ensuite supprimée — la règle, évaluée en temps réel,
   exclut les partis), échec post-commit de la tombstone, absence > 90 j.

   **Révision (04-11-2026, ADR 0008 — périmètre de purge)** — le critère
   n'est pas « exhaustif » mais **le périmètre réellement interrogé** : l'appel
   de fetch déclare un prédicat (`reconcileFilter`) et seules les lignes qui le
   satisfont sont purgeables. La borne `epochFilter` des events et ce
   prédicat partagent la même valeur ; un event local hors fenêtre survit
   donc à une passe bornée.

## Alternatives rejetées

- **Soft-delete généralisé** (flag `deleted` partout) : invasif (règles API et
  UI de chaque collection), conflits UNIQUE à l'import, et la trace « supprimé »
  pollue les règles — rejeté par la recherche ; les unifications materiel/
  recipes réduisent le soft à `purchases` où il est sémantique.
- **Réconciliation seule** (purge par diff à chaque fetch complet, sans
  tombstones) : ne couvre que les fenêtres fetchées — intra-session, un delete
  hors fenêtre reste fantôme jusqu'au prochain fetch exhaustif ; les
  tombstones donnent le temps réel, le diff donne le filet.
- **Hooks résolvants** (logique de grant en JS par hook au lieu de la règle) :
  duplication du grant en deux langages, drift garanti — la règle déclarative
  unique est la source.
- **Soft-delete serveur sur `events`** (cascade douce) : toucherait toutes les
  règles et toutes les requêtes pour économiser des tombstones déjà
  mécaniques.

## Conséquences

- Un client déconnecté rattrape tout delete (racine ou cascade) à la
  reconnexion : tombstone dans le delta, purge immédiate ; le filet ferme les
  cas hors portée des tombstones.
- **Reset de données :** un wipe suivi d'un ré-import avec les mêmes ids
  déterministes doit vider `deletions` (`cleanup-pb.ts`). Une tombstone ne
  porte pas d'incarnation : un id recréé resterait « supprimé » pour les
  clients tant que le journal n'est pas nettoyé. `validate-migration.ts`
  vérifie qu'aucune tombstone ne vise un record vivant.
- Toute **nouvelle collection** syncée doit s'inscrire au mécanisme : hook
  `deletions` avec transporteurs remplis, clause de règle vérifiée,
  inscription au registre — checklist d'authoring (section `deletions` dans
  `docs/pocketbase-flux-metier.md`), sinon la collection ne propage pas ses
  deletes aux clients déconnectés.
- Coût d'écriture : un delete = N tombstones (cascade) ; horizon de purge
  borné (90 j) — un absent plus long que l'horizon dépend du filet.
- Les unifications imposent deux one-shots (hard-delete des rows
  `materiel.deleted = true` et `recipes.status = "deleted"`) avant la mort des
  chemins soft côté client.

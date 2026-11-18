# ADR 0006 — Suppressions : tombstone `deletions` unique + filet de purge par diff

> Statut : accepté (01-11-2026). Décisions verrouillées au grilling
> « Sémantique des suppressions ».

> Règle opérante : `docs/pocketbase_collections.md` § Modèle de règles API et
> § Checklist — ajouter une collection au sync ; `svelte-app/src/lib/db-sync/README.md`
> § Canal des suppressions et § Invariants d'écriture du fetch.

## Contexte

PocketBase n'a **aucun mécanisme natif de tracking des deletes** : hard-delete
seul, SSE sans replay, rien dans le delta `updated >= curseur` (ADR 0001) qui ne
voit jamais un record supprimé. Un delete pendant une coupure SSE laisse donc
des lignes fantômes locales, y compris après reload — le fetch complet de session
ne prune pas les absents. Les hooks cascade serveur amplifient le trou : un delete
racine purge jusqu'à 7 collections invisiblement pour un client déconnecté.

Par ailleurs deux sémantiques de suppression cohabitent : soft-delete par champ
alors que les `deleteRule` autorisent le hard delete.

## Décision

Quatre arbitrages. La règle API littérale, les hooks post-commit, le cron de
purge, le canal client et le `reconcileFilter` sont intégralement dans
`docs/pocketbase_collections.md` et le README db-sync.

1. **Le hard delete reste légitime**, avec tombstone. `purchases` garde son soft
   `status: "deleted"` parce que c'est un état du cycle d'achat, pas une
   suppression ; `materiel` et `recipes` sont unifiés en hard + tombstone. Un
   soft-delete généralisé aurait envahi les règles et l'UI de chaque collection.
2. **Une collection tombstone unique, `deletions`**, avec des transporteurs de
   grant normalisés (`users`, `teams`, `event`, `publicData`) et aucun JSON de
   grant : un json ne se traverse pas en relation dans une règle API.
3. **La logique de grant vit dans LA règle API**, pas en JS dupliqué par hook.
   Sept durcissements successifs de règles dans l'historique sont sept chances de
   drift invisible au pôle hooks. Les hooks ne font qu'inscrire la tombstone
   après commit ; la purge est bornée à 90 jours et la collection est
   authentifiée — personne ne doit lire « tel record a été supprimé » anonymement.
4. **Un filet `reconcile()` possédé par la lib**, jamais par les stores : après
   chaque passe, seules les lignes autorisées par le prédicat déclaré par
   l'appelant sont purgeables. La révision du 04-11 (ADR 0008 — périmètre de
   purge) remplace le critère « exhaustif » par « périmètre réellement interrogé »
   : un event hors fenêtre `epochFilter` survit à une passe bornée.

Le canal client central dans la lib dépend de son propre schéma, pas des stores.

## Alternatives rejetées

- **Soft-delete généralisé** : invasif (règles et UI de chaque collection),
  conflits UNIQUE à l'import, et la trace « supprimé » pollue les règles.
- **Réconciliation seule** : ne couvre que les fenêtres fetchées ; un delete hors
  fenêtre reste fantôme jusqu'au prochain fetch exhaustif. Les tombstones donnent
  le temps réel, le diff le filet.
- **Hooks résolvants** : duplication du grant en deux langages, drift garanti.
- **Soft-delete serveur sur `events`** : toucherait toutes les règles et toutes
  les requêtes pour économiser des tombstones déjà mécaniques.

## Conséquences

- Un client déconnecté rattrape tout delete (racine ou cascade) à la
  reconnexion ; le filet ferme les cas hors portée des tombstones.
- Un wipe suivi d'un ré-import avec les mêmes ids doit vider `deletions` : une
  tombstone ne porte pas d'incarnation, un id recréé resterait « supprimé ».
- Toute nouvelle collection syncée s'inscrit au mécanisme : hook, clause de
  règle, registre — la checklist d'authoring est dans
  `docs/pocketbase_collections.md` § Checklist — ajouter une collection au sync.
- Coût d'écriture : un delete = N tombstones (cascade) ; horizon de purge borné
  à 90 jours, au-delà duquel le filet prend le relais.

# ADR 0008 — Contrat du moteur de fetch : file sérialisée, génération d'identité, upsert conditionnel et périmètre de reconcile

> Statut : accepté (03-11-2026). Complète l'ADR 0001 (curseurs de session) et
> l'ADR 0006 (tombstones et purge par diff) sur le point où ils se rencontrent :
> un fetch « exhaustif » n'est pas nécessairement complet pour toute la table.

> Règles opérantes : `svelte-app/src/lib/db-sync/README.md` § Invariant du
> curseur de session et § Invariants d'écriture du fetch.

## Contexte

Le moteur de fetch (`runFetch` dans `pb-collection.ts`) est traversé par plusieurs
écrivains : le full de session, la revalidation delta, le handler SSE, la purge par
diff et l'écriture du curseur. Quatre défauts en découlent.

**Deux fetchs peuvent se contredire.** Les stores protègent leurs appels par un gate
qui **joint** l'opération en vol. Un `syncInitial` (full) qui arrive pendant un delta
joint donc le delta : il ne rattrape pas les records devenus visibles sans mutation
(élargissement de grant), qui sont précisément sa raison d'être. `initialFetch` échappe
au gate, et `resetCursor` n'est pas sérialisé avec les fetchs : un curseur écrit par un
fetch en vol peut annuler un reset.

**Un fetch peut écrire après la purge d'identité.** `runFetch` n'a aucune garde
d'identité. Un fetch parti avec le token de A peut se terminer après le logout et
écrire ses lignes **et son curseur** dans la session suivante. Les gardes `uid` des
stores sont post-fetch : elles protègent l'état mémoire, pas la table Dexie que lisent
les ponts.

**Une réponse périmée peut écraser ou ressusciter.** L'upsert est inconditionnel : une
réponse capturée avant une écriture confirmée ramène une valeur plus vieille. Et une
réponse capturée avant une suppression ré-insère une ligne qu'une tombstone venait de
purger ; la tombstone étant marquée consommée, le drain ne la re-tue pas.

**La purge par diff sort de son périmètre.** `reconcileLocalRows` compare la réponse à
**toute la table locale**. Or le full des events est borné par `epochFilter`
(`dateEnd >= now − 90 j`) : les events terminés depuis plus de 90 jours, absents de la
réponse par construction, sont purgés. `exhaustive` ne signifie que « curseur absent »,
pas « réponse complète pour toute la table » — contrairement à ce que suppose l'ADR 0006.

Deux décisions annexes en dépendent : le curseur est un repère haut qui peut reculer
(re-fetch redondant, jamais dangereux), et deux collections échappent au moteur
(`recipes` pour les deletes publics, `teams` syncée à la main).

## Décision

1. **File sérialisée par collection et par scope**, dans la lib, couvrant
   `initialFetch`, `revalidate` et `resetCursor`. Les gates de stores sont retirés :
   rejoindre et mettre en file sont deux sémantiques incompatibles, et seule la file
   empêche un full d'être annulé par un delta.
2. **Génération d'identité par collection.** `clearLocal()` l'incrémente
   synchroniquement avant toute opération Dexie ; `runFetch` la capture au départ et la
   revérifie **dans la transaction d'écriture**, avant tout upsert, purge ou curseur.
   Génération changée : transaction abandonnée, aucune écriture. Même vérification dans
   le handler SSE. Un `AbortController` reste possible pour la bande passante, jamais
   comme garantie.
3. **Upsert conditionnel.** Un record **strictement** plus vieux que la copie locale est
   ignoré (`existing.updated > incoming.updated`). L'égalité passe : le replay frontière
   `>=` de l'ADR 0001 est préservé, une mutation à la même milliseconde est écrite — sauf
   quand la copie locale porte une révision locale (`_rev > 0`) : elle affiche une écriture
   optimiste non confirmée, que le replay frontière écraserait avec les champs serveur
   (ADR 0009 §3). Le curseur avance quand même, il se calcule sur la réponse.
4. **Précédence de la tombstone.** Dans la transaction d'écriture, les tombstones de la
   collection cible sont lues et les upserts de leurs ids sont ignorés. Une tombstone
   écrite après le début de la transaction est appliquée par le drain après le commit
   (Dexie sérialise). Le miroir `deletions` est la source : une tombstone reçue en direct
   y est inscrite **avant** la purge de sa cible, sinon une réponse de fetch en vol ne la
   verrait pas. Le handler temps réel applique les deux règles sans transaction
   englobante (le teardown d'identité doit pouvoir s'intercaler) : il relit les tombstones
   après son écriture et annule la ligne si l'une s'est couchée entre-temps.
5. **Curseur monotone.** `max(existant, capToClientClock(maxUpdated(records)))`, écrit
   dans la même transaction. Un recul est toujours sûr mais jamais utile. `resetCursor`
   et `clearLocal` restent des **suppressions** de curseur, non concernées.
6. **Périmètre de reconcile déclaré par l'appel de fetch** (`reconcileFilter`), avec la
   **même** valeur de borne que l'`epochFilter`. Seules les rows qui satisfont le
   prédicat sont purgeables. La règle d'ADR 0006 devient : on ne purge que dans le
   périmètre réellement interrogé.
7. **Un déclencheur arrivé pendant une passe de resync est rejoué une fois** (raison la
   plus récente, `forceReconnect` en OU). Un déclencheur arrivé pendant le rejeu est
   droppé : borne à deux passes, pas de boucle `PB_CONNECT`.
8. **Deux exceptions assumées au moteur.** `recipes` reçoit un `sessionCursor` : full au
   début de session + TTL 24 h, `reconcile` actif, pour rattraper les suppressions
   publiques qu'un visiteur ne peut pas lire dans `deletions` (règle serveur
   authentifiée). `teams` reste synchée à la main (full + purge Dexie + relance sur
   `team_left`/`team_joined`) : en faire un participant du moteur exigerait un hook
   `transform`record brut → forme enrichie, qui n'existe pas.

> **Post-scriptum (07-11-2026).** L'exception « `teams` synchée à la main » est
> levée par l'ADR 0012 : `teams` est un participant ordinaire de
> `createSyncCollection` (table brute `db.teams`, `sessionCursor: true`,
> `reconcile` par défaut). Le hook `transform` supposé nécessaire ne l'est pas —
> la vue est dérivée côté store (`bridgeToMap` + `$derived`) et la table reste le
> record serveur. Le texte ci-dessus reste l'histoire de la décision ; `recipes`
> demeure l'unique exception au moteur visée ici.

## Alternatives rejetées

- **Gate qui joint** : un full annulé par un delta ne remplit pas sa fonction, et
  personne ne le voit.
- **`AbortController` comme garantie** : une réponse peut être déjà reçue et en cours de
  traitement ; la vérification doit être au dernier point avant l'écriture.
- **Purger la table entière** : détruit l'historique hors fenêtre (F3).
- **Désactiver `reconcile` sur les collections bornées** : perd le filet de révocation
  de grant (`team_left`), contraire à ADR 0006.
- **Canal tombstone public** : exige une migration de règle et expose anonymement
  l'existence des suppressions ; l'option reste ouverte si le volume recipes le justifie.
- **`teams` comme participant complet sans `transform`** : la table stocke une forme
  enrichie, pas le record brut ; la faire entrer au moteur changerait la forme affichée.
- **`bulkPut` + diff** : incompatible avec l'upsert conditionnel ; sortir de la boucle
  par record contredirait la décision 3.

## Conséquences

- Une réponse périmée ne fait plus régresser le cache, ne ressuscite plus une ligne
  supprimée, et ne peut plus écrire après une purge d'identité.
- Les élargissements de grant (join d'équipe, invitation) sont réellement rattrapés : le
  full de session n'est plus avalé par un delta en vol.
- Un visiteur rattrape les suppressions publiques au début de chaque session ; une
  suppression survenue pendant une longue session visiteur attend le TTL ou le boot.
- Coûts assumés : un full `recipes` par session, une lecture de tombstones par fetch, et
  la sérialisation de deux fetchs d'une même collection (un full lent retarde un delta).
- `teams` reste une mécanique à part, à répliquer à la main à chaque évolution du
  moteur.
- Le curseur monotone ferme le recul par une passe (une réponse de records anciens
  n'abaisse plus le repère), au prix du cas hérité : un curseur déjà au-dessus de
  l'horloge courante n'est plus guéri par un full — la garde anti-poison d'ADR 0001 §5
  agit à l'écriture, pas au rattrapage. La sortie est la primitive
  `resetCursor(scopeKey?)` de la collection, exposée au niveau store par la capacité
  `resetCursorAndSync` du registre pour `events`, `teamdocs` et `materiel` /
  `materiel_loan` (`teams` refait un full, sans curseur) ; `products`, `purchases`,
  `recipes` et les collections event-scoped n'ont **pas** de reset ciblé — leur
  guérison passe par une purge d'identité (`clearLocal`). Dette assumée : aucun reset
  générique n'est exposé.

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

Trois arbitrages portent les quatre défauts du contexte. Le détail opérant —
formules, ordre des lectures, cas limites — est intégralement dans le README
cité en tête : cet ADR enregistre le choix et sa raison, pas la manière.

1. **Une file sérialisée par collection et par scope, à la place du gate qui
   joint.** Rejoindre et mettre en file sont deux sémantiques incompatibles : un
   full avalé par un delta ne rattrape pas les élargissements de grant, et un
   reset peut être annulé par une écriture de curseur en vol.
2. **La garde d'identité au dernier point avant d'écrire.** Une réponse peut être
   déjà reçue et en cours de traitement : seule la vérification dans la
   transaction d'écriture garantit qu'une purge survenue entre-temps n'écrit
   rien. Un `AbortController` ne peut jouer ce rôle.
3. **Un périmètre de purge déclaré par l'appelant, aligné sur l'`epochFilter`.**
   `exhaustive` veut dire « curseur absent », pas « table entière » ; on ne purge
   que ce que la passe a réellement interrogé, sinon l'historique hors fenêtre
   disparaît.

Le reste — upsert conditionnel et `_rev`, précédence de la tombstone, curseur
monotone, rejeu borné des déclencheurs, exception `recipes`, couverture des
resets — vit dans le README. Ce ne sont pas des décisions supplémentaires : ce
sont les conséquences d'écriture des trois arbitrages.

> **Amendement 07-11-2026.** L'exception « `teams` synchée à la main » est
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
  par record contredirait ce choix.

## Conséquences

- Une réponse périmée ne fait plus régresser le cache, ne ressuscite plus une ligne
  supprimée, et ne peut plus écrire après une purge d'identité.
- Les élargissements de grant (join d'équipe, invitation) sont réellement rattrapés : le
  full de session n'est plus avalé par un delta en vol.
- Un visiteur rattrape les suppressions publiques au début de chaque session ; une
  suppression survenue pendant une longue session visiteur attend le TTL ou le boot.
- Coûts assumés : un full `recipes` par session, une lecture de tombstones par fetch, et
  la sérialisation de deux fetchs d'une même collection (un full lent retarde un delta).
- Le curseur monotone ferme le recul par une passe, au prix du cas hérité du
  curseur déjà trop haut : la garde anti-poison agit à l'écriture, pas au
  rattrapage. Couverture des resets et dette : README.

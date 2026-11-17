# ADR 0001 — Curseurs de session : delta intra-session, rattrapage complet à chaque début de session

> Statut : accepté (20-10-2026). Consolidée le même jour — révision de la
> première version, jamais publiée ; le commit `01b5f6fa` implémente le
> sous-ensemble qui reste valable.

> Règle opérante : `svelte-app/src/lib/db-sync/README.md` § Invariant du
> curseur de session.

## Contexte

La couche pb-sync synchronise PocketBase → Dexie par delta `updated >= since`,
curseur persisté par collection/scope dans `syncMeta`
([pb-collection.ts](../../svelte-app/src/lib/db-sync/pb-collection.ts)). Le
delta économise ~99 % du volume de revalidation mesuré (1,9 MiB / ~690 records
en full contre 0–3 records en delta) et surtout ~690 écritures IndexedDB par
revalidation (orchestrateur : retour d'onglet > 30 s, reconnect SSE, online —
`src/main.ts`, `App.svelte`).

Deux classes de bugs lui sont inhérentes :

- **Classe A — élargissement d'autorisation** : un record devient visible
  sans être modifié (join d'event par share link, join d'équipe, invitation).
  Son `updated` précède le curseur → aucun delta ne le ramène, et le SSE ne
  pousse que les changements : trou silencieux. Constaté en production de dev
  (P12, click-through 20-10) ; le même mécanisme rendait les données d'une
  équipe rejointe invisibles pour les caches établis. Et le message SSE
  `team_joined` n'est pas rejoué : un join survenu pendant une déconnexion
  n'est rattrapé par aucun signal.
- **Classe B — curseur empoisonné** : un `updated` futur (dérive d'horloge
  serveur, puis correction NTP) hisse le curseur au-dessus du présent — tous
  les records écrits après correction passent sous le curseur : trou
  permanent.

Le principe : un curseur delta n'est sain que si l'ensemble visible n'évolue
que par mutation. Un changement d'autorisation fait évoluer l'ensemble visible
par inclusion de records intouchés — aucun timestamp ne peut le voir.

## Décision

Trois arbitrages. La répartition par collection, les formules du plafond, la
borne `epochFilter` et la procédure de backfill sont dans le README db-sync
§ Invariant du curseur de session et § Invariants d'écriture du fetch, et dans
`docs/pocketbase_collections.md` § Règle de maintenance.

1. **Le delta reste le régime intra-session ; le full repart de l'époque à
   chaque début de session** pour les collections dont le grant est dynamique.
   Le curseur persisté n'est pas lu au boot : c'est le seul moyen de rattraper
   un élargissement d'autorisation, qu'aucun timestamp ne peut exprimer. Le
   reset ciblé sur un élargissement connu en est le pendant en session.
2. **Filet TTL de 24 h** : une session laissée en arrière-plan repasse par un
   fetch complet au prochain déclenchement, pour les `team_joined` manqués. Le
   TTL seul laisserait les mutations des déconnexions SSE non rattrapées.
3. **Garde anti-poison et borne de population comme principes** : le curseur
   plafonné à l'horloge client ne peut qu'abaisser le repère — au pire un
   re-fetch, jamais un trou — et seule la population initiale est bornée,
   jamais le delta. Formules et valeurs sont dans le README.

Le coût assumé est un full par session — ~173 KiB, 2 à 3 fois par jour — contre
~690 écritures IndexedDB par revalidation en delta pur.

## Alternatives rejetées

- **Full-refetch systématique à chaque revalidation** : ~1,9 MiB / ~690
  écritures IDB par retour d'onglet (~36 MiB/jour à 20 retours), dominé par
  `recipes` dont le curseur est pourtant sain.
- **Curseurs par équipe** (scope = `teamId`) pour materiel/loans/teamdocs :
  invariant structurellement respecté, mais granularité bimorphique de
  teamdocs (grants équipe ET event), énumération des scopes à maintenir et
  séquencement boot (teams avant le reste) — complexité hors proportion des
  volumes ; option de repli si les volumes croissent. Le split `event_docs`
  ferait de la dimension event une collection scopée à part.
- **TTL seul (sans reset de session)** : le TTL-gate du resync laisserait
  les mutations manquées pendant les déconnexions SSE non rattrapées —
  inacceptable pour la fraîcheur critique (materiel/loans à la création de
  prêt, documents à l'édition).
- **Fetch à l'accès (par page/composant)** : suppose une carte
  « page → collection » à maintenir (teamdocs est consommé par les blocs
  d'event, loans par le modal d'import) — savoir implicite qui pourrit.
  Déjà esquissé par ailleurs : `ingredients`/`categories` vivent hors
  orchestrateur (sync initiale seule).
- **Curseur sur `created`** : les records anciens qui deviennent visibles ont
  un `created` ancien — aucun rattrapage ; et un delta sur `created` raterait
  les modifications d'enregistrements antérieurs au curseur.

## Conséquences

- Le full de session est le point de rattrapage universel : tout élargissement
  survenu pendant l'absence est couvert sans câblage nouveau ; en session,
  chaque élargissement connu appelle `resetCursor` au point client concerné.
- **Amendé par ADR 0008 — upsert conditionnel** : le replay frontière `>=`
  reste préservé (égalité écrite), seul le strictement plus vieux est sauté.
- Le stale « invisible » n'existe pas en session : le statut est une projection
  d'observations (ADR 0007 — statut honnête SSE/HTTP), et le bail d'édition
  garde l'écrasement hors d'atteinte (`docs/ui-conventions.md`, bail d'édition).

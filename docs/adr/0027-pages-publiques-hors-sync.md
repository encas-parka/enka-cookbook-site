# ADR 0027 — Pages publiques et demandes de contact hors moteur de sync ; accès public par routes seules

> Statut : accepté (24-12-2026). La règle opérante vit dans
> [`pocketbase_collections.md`](../pocketbase_collections.md) § Collection
> `team_pages` et § Collection `team_contact_requests`, et dans
> [`svelte-app.md`](../svelte-app.md) § Architecture — 3 couches offline-first.
> Cet ADR enregistre l'arbitrage et le coût des options écartées.

## Contexte

Le moteur de sync offline-first (`svelte-app/src/lib/db-sync`) réplique les
collections applicatives dans le Dexie de chaque membre, avec curseurs delta,
temps réel et tombstones `deletions`. Les pages publiques et les demandes de
contact introduisent deux natures de données : un contenu d'équipe édité
rarement par ses owners (`team_pages`), et des messages de visiteurs anonymes
portant nom, email et texte libre (`team_contact_requests`), lus par les
membres de l'équipe dans le tableau de bord. Répliquer le second dans le cache
local de chaque membre contredirait la minimisation des données ; le volume
faible et l'absence de besoin hors ligne ne justifient pas d'élargir le
registre de sync (et son test d'architecture, 13 collections + 2 participants).

## Décision

1. **Hors moteur de sync.** Ni `team_pages` ni `team_contact_requests` ne sont
   inscrites au registre (`register-sync-stores.ts`, `architecture.test.ts`
   inchangé), ni en table Dexie, ni en tombstones, ni en temps réel. L'accès
   passe par des services directs (`services/pb-team-pages.ts`,
   `services/pb-contact-requests.ts`) et deux stores à cache mémoire court
   (`TeamPageStore.svelte.ts`, `ContactRequestsStore.svelte.ts`, TTL 60 s par
   équipe, invalidation après écriture, cache vidé au changement d'identité
   via `setIdentity`/`clearIdentity`, résultat en vol d'une identité quittée
   ignoré) — patron des avis (ADR 0013).
2. **Aucune règle API anonyme.** La lecture publique passe exclusivement par
   les routes serveur HTML ; `team_pages` est lisible/inscriptible par les
   owners seuls (`list`/`view`/`update` owners, `create` owners via
   `@request.body.team.owners ~`, `delete: null`) ; `team_contact_requests`
   est créée uniquement par la route POST publique (`create: null`), lue par
   les membres (`team.members ~`), son statut avance par update partiel gardé
   par `:changed` (champs du visiteur et `replies` figés côté API), les owners
   seuls suppriment. `delete: null` sur `team_pages` : masquer (`published =
   false`) plutôt que supprimer, les réponses relisant l'équipe.
3. **Réponses append-only dans la demande.** `replies` est un json
   `{ at, byName, body, emailOk }[]` sans identifiant utilisateur ni email
   (aligné ADR 0014), écrit uniquement par la route `POST /api/enka/contact-reply`
   (session + membre) dans une transaction qui envoie l'email puis ajoute
   l'entrée et pose `answered` ; un échec d'envoi avorte la transaction, aucune
   écriture. Effacement réel : suppression de la demande par un owner et cron
   de rétention quotidien (12 mois sur `updated`).

## Alternatives rejetées

**Synchroniser `team_pages` comme une collection de sync.** Rejetée : second
participant au registre et au test d'architecture pour un contenu édité par
une poignée d'owners, sans usage hors ligne ; la lecture publique ne passe
pas par l'API de toute façon.

**Synchroniser `team_contact_requests` comme les autres collections.** Rejetée :
répliquerait les emails et messages de visiteurs dans le Dexie de chaque
membre (minimisation), exigerait une tombstone et un canal de suppression pour
un volume rare, et exposerait ces données à la purge d'identité du cache.

**Ouvrir `team_pages` en lecture anonyme par l'API (avec filtrage client du
brouillon).** Rejetée : le brouillon et `contactEmail` seraient dans le payload
public ; l'allowlist de cache API et le filtrage client ne sont pas une
autorité ; la route HTML reste l'unique surface anonyme.

**SSE/temps réel sur les demandes.** Rejeté : un participant et une portée de
souscription de plus pour un événement rare (une demande), sans bénéfice
produit en v1 ; le TTL court et la relecture forcée suffisent.

## Conséquences

- Pas de lecture hors ligne ni de temps réel pour ces deux collections ; un
  écran chargé garde un résultat en cache au plus 60 s ou jusqu'à l'action
  suivante (relecture forcée après écriture).
- Un changement de contenu d'une page depuis un autre appareil n'est visible
  qu'après expiration du TTL ou réouverture.
- La purge d'identité est explicite dans les composants (`setIdentity` depuis
  `userId`) — ils sont le point d'écriture unique de l'identité du store.
- La suppression d'une demande est définitive (pas de corbeille) ; la
  rétention de 12 mois suit l'autodate `updated` (rafraîchi à toute écriture,
  y compris un changement de statut).
- Toute future donnée qui doit être hors ligne ou temps réel ne prend pas ce
  modèle : elle rentre dans le moteur de sync avec tombstones.

## Conditions de réouverture

- **Besoin hors ligne ou temps réel sur les demandes de contact** : la
  collection rentre au registre de sync avec tombstones et purge d'identité,
  revoir la minimisation (le message visiteur serait en cache local).
- **Préférence de notification par équipe ou volume élevé** : revoir le schéma
  (curseurs, destinataires) et le cron de rétention.
- **Suppression de la page publique par son owner (et non masquage)** : la
  conséquence sur les réponses qui lisent `contactEmail` et le nom d'équipe
  doit être arbitrée (instantané vs refus).
- **Modération/autorité superuser outillée par l'API** : la gestion passe
  aujourd'hui par la console ou le superuser ; une surface dédiée devient un
  autre contrat d'accès.

## Amendement 24-12-2026 — formulaire de contact enrichi

Quatre champs optionnels sont ajoutés à `team_contact_requests` (`requestType`,
`eventDate`, `eventCovers`, `eventLocation`, migration
`1797800500_team_contact_request_type.js`) pour distinguer « Proposition
d'événement » d'« Autre demande » et recueillir la date (requise pour un
événement), le nombre de couverts et le lieu (facultatifs). La décision reste
inchangée : collection hors moteur de sync, aucune règle API modifiée. Ces
quatre champs sont écrits par la route publique et ne figurent pas dans la
clause `:changed` de l'`updateRule` — contrairement aux champs du visiteur
antérieurs, un update API par un membre peut les modifier.

## Amendement 25-12-2026 — SSE « signal de refetch » sur les demandes de contact

La condition de réouverture n°1 est honorée pour les demandes de contact : un
signal SSE est ajouté, sans réplication ni table locale.

- Une **déclaration de session** au superviseur unique (ADR 0011) sur le topic
  `team_contact_requests/*`, armée depuis `ContactRequestsStore.load` (chemin
  de données du store, pas un participant du registre), écoutant `create` **et**
  `update` (le visiteur et l'équipe ajoutent des messages au fil `messages`,
  ADR 0031).
- Le handler ne traite pas le payload : il lit l'équipe du record et appelle
  `contactRequestsStore.load(teamId, { force: true })`, uniquement si l'équipe
  a déjà une entrée en cache (`isLoaded`). Une équipe jamais consultée reste au
  TTL de son premier `load`. La déclaration est retirée à la fermeture de
  session par `resetSessionRealtime`.
- La minimisation de l'ADR est préservée : aucun message visiteur en Dexie,
  aucune tombstone, aucun participant au registre.
- Alternatives rejetées : la réplication via le moteur de sync (Dexie +
  tombstones, réouvre la minimisation) et le polling.

Le reste de la décision — hors sync, pas de lecture hors ligne — est inchangé.

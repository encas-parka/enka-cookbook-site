> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: decision-archi · Urgence: someday · Source: run 26-11-01 (analyse ticket 14, C6 famille) · Ancre: EventsStore.svelte.ts:600 (serialized.teams), EventsStore.svelte.ts:617 (serialized.guestUsers)

## Constat

`events.teams` et `events.guestUsers` sont des **multi-relations PB** (tableaux d'ids) écrits en RMW tableau entier via `inviteParticipants` / le flux d'invitation. Deux organisateurs qui invitent des équipes/invités à quelques secondes d'écart → perte de la première écriture (famille C6, même mécanique que `contributors`/`meals`, non listée par le spec).

Deux complications qui écartent `mergeByKey` :

- items = chaînes (pas d'objets clés) — la stratégie union par clé ne s'applique pas telle quelle ;
- écriture destructrice réelle venue du serveur : la cascade de suppression d'une team **retire l'id** de `events.teams` (bump `updated`) — un payload local périmé ressusciterait une team morte. Union additive inadaptée sans sémantique de tombstone.

Impact réel mais sans incident constaté à ce jour (invitations concurrentes = flux rare).

## Reco

Hooks serveur transactionnels sur `events` (union/normalisation des multi-relations côté serveur, en réserve dans le spec §10), **ou** bascule vers des collections à lignes si l'accueil/invitation devient très concurrent. Décider au premier incident ou si le flux d'invitation devient central. Aucun fichier/lot du run 07-15 ne couvre ce périmètre.

## Comments

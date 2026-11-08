# Ticket — checkbox « Envoyer un email de notification aux membres » sans effet

Status: resolved

> Promu du backlog le 08-11 (ex-entrée `26-10-12_debt_c5-checkbox-email-membres`,
> source triage 26-10-12). Décision produit attendue : **câbler** ou **retirer**.
> L'entrée backlog a été supprimée à la promotion : ce fichier est la seule trace.

## Mandat agent

Instruire les deux options jusqu'à un diff prêt (proposition, sans commit) :
coût réel, fichiers touchés, tests à ajouter. **La décision A (câbler) / B
(retirer) reste au mainteneur** — c'est un arbitrage produit (notifier ou non
les membres d'équipe à la création), pas un choix technique.

## Contexte (vérifié dans le code le 08-11)

`EventCreatePage` affiche une checkbox « Envoyer un email de notification aux
membres des équipes » (`svelte-app/src/lib/routes/EventCreatePage.svelte:451-458`)
liée à `sendEmailToExistingMembers` (`:44`, valeur initiale `true`). Cet état
n'est **lu nulle part** ailleurs dans le code : la promesse de l'UI est fausse.

La création passe par
`eventsStore.createEventWithTeams(eventData, selectedTeams, submissionKey)`
(`EventCreatePage.svelte:197-201` → `EventsStore.svelte.ts:717-751`) : le record
est créé avec `teams: data.teams`, le lien de partage est assuré en
fire-and-forget (`#ensureEventShareLink`, `:693-702`), et **aucun email ne
part**. Le commentaire `EventCreatePage.svelte:193-195` documente l'écart
(« actuellement sans effet »).

Équipes : `selectedTeams` part **deux fois** — dans `eventData.teams`
(`:186`) et comme second paramètre `teamIds` (`:199`), que le store n'utilise
que pour un `console.log` (`EventsStore.svelte.ts:744-746`).

## Ce qui existe déjà côté envoi — réutiliser, ne pas réinventer

Route custom `POST /api/enka/send-emails`
(`pocketbase/pb_hooks/send-emails.pb.js`), template unique
`invitation_to_event` :

- body `{ template, recipients: [{ userId?, email?, shareLinkId }] }` ;
- `shareLinkId` doit appartenir à l'appelant (`createdBy = auth`, refus
  fail-closed) et être `isActive` avec `link_type = "event"` ;
- le contenu (nom, description, dates) est **relu côté serveur** depuis l'event
  cible du lien — le client n'envoie aucun contenu (pas de spam arbitraire) ;
- réponse `200` dans tous les cas, `{ results: [{ email, ok, error? }] }` par
  destinataire ; un destinataire connu part par `userId` — le serveur résout
  l'email (`users.emailVisibility = false` interdit la lecture côté client).

Client : `EventsStore.inviteParticipants` (`:973-1165`) fait déjà tout le
travail (contributors + `guestUsers` + `teams`, get-or-create du lien, puis
expédition groupée fire-and-forget `:1110-1162`, avec toast de résultat
partiel). Son option **`notifyUserIds`** (`:960-971, 1114`) est exactement le
canal « notifier sans écrire » : pour des membres d'équipe déjà autorisés par la
relation `teams`, c'est le bon véhicule (aucun RSVP à créer).

Membres d'équipe côté client : `teamsStore.getTeamById(teamId)?.members`
(`TeamsStore.svelte.ts:180-184` ; lignes enrichies `{ id, userId, name }` via
`expand.members`, `:58-80`). Aucun fetch supplémentaire, aucun email lisible.

## Pièges à traiter dans l'implémentation (relevés dans le code)

1. **Double envoi en re-soumission.** `createEventWithTeams` passe par
   `createWithIntent` (`:737`), qui après un échec ambigu **relit et retourne le
   record existant sans dire s'il l'a créé** (`db-sync/intent-key.ts:210-226`).
   Un envoi posté après cet appel repartirait si l'utilisateur re-soumet avec la
   même `submissionKey`. Deux issues : (a) option `onCreated?: () => void` sur
   `createWithIntent`, invoquée seulement dans la branche `try` — compatible
   avec les ~15 appelants existants ; (b) garde mémoire keyée par
   `submissionKey` (le contrat de la clé est déjà « une par session de
   formulaire », `EventsStore.svelte.ts:709-715`).
2. **`inviteParticipants` réécrit l'event** (étape 3, `:1084-1088`) même quand
   seuls `notifyUserIds` sont fournis — pas faux, mais un update inutile
   immédiatement après la création. Extraire l'expédition (étapes 4-5,
   `:1090-1162`) en un helper privé `#sendInvitationEmails(eventId, { userIds,
   emails })` consommé par les deux chemins supprime la réécriture.
3. **S'exclure soi-même.** Les membres d'une équipe incluent son créateur
   (`createTeam` pose `members: [userId]`, `TeamsStore.svelte.ts:433-441`) : le
   notifier produirait un email à l'auteur de l'event.
4. **Échec partiel.** Le hook renvoie `ok: false` par destinataire (membre sans
   email, lien refusé). Le retour doit rester informatif (`x/y envoyé(s)`),
   jamais bloquant : l'event est créé et l'accès est déjà porté par `teams`.
5. **Pas de garde d'écriture ici** : l'envoi suit une création déjà acceptée
   (`allowWrite()` est appelé dans `handleSave`, `EventCreatePage.svelte:212`).

## Décision attendue (mainteneur — aucune décision produit sans lui)

- **A. Câbler le flag** (recommandation). Diff borné : helper d'expédition
  extrait, résolution des membres des équipes cochées (hors soi-même), garde
  anti-double-envoi, suppression du commentaire `:193-195`, et un **test
  composant** sur le contrat de la page (écriture + flag relevé, ADR 0004).
  Le défaut `true` de la checkbox devient vrai.
- **B. Retirer la checkbox** (`:44`, `:451-458`, commentaire `:193-195`).
  3 lignes de diff, UI honnête ; l'invitation email reste un geste explicite
  avec confirmation (`PermissionsManager.svelte:783-792` +
  `validateInvitations`).

Recommandation : **A**. L'infrastructure d'envoi et le lien de partage
existent déjà, et une équipe invitée à un événement a besoin de le savoir — le
défaut `true` exprime déjà cette intention produit.

## Livrable

Décision consignée ici (option A ou B), puis implémentation dans le même lot :
`bun fmt` sur le périmètre, `bun run check:app`, tests ciblés puis suite
complète une fois, click-through création d'event avec deux navigateurs
(expéditeur + destinataire ; en dev, vérifier les logs du mailer / SMTP).

## Décision (08-11)

Option **A — câbler le flag** retenue par le mainteneur.

Implémentation :

- `teamMemberUserIds` (`$lib/utils/team-invitation-selection.ts`) résout les
  membres des équipes cochées, dédupliqués et hors organisateur ; test unitaire
  ajouté.
- `createEventWithTeams` accepte `{ notifyUserIds }`, expédie via le helper
  privé `#sendInvitationEmails` extrait de `inviteParticipants` (aucune
  réécriture de l'event), et garde l'envoi par clé de soumission : une
  re-soumission réconciliée rattrape le lot manqué, une seconde soumission du
  même formulaire ne le renvoie pas.
- Test composant `routes/__tests__/EventCreatePage.email-flag.test.ts` : case
  cochée par défaut, membres hors organisateur ; décochée → liste vide.
- Fait durable consigné dans `docs/pocketbase_collections.md` § flux
  d'invitation RSVP.
- Gate de la passe : `.scratch/clickthrough/26-11-08_event-create-email.md` —
  à jouer **après le déploiement 1.8** (SMTP prod + `ENKA_BASE_URL`), pas en
  dev. Indexé dans `.agents/plans/0_migration-overview.md` § Gates
  post-déploiement et dans `.agents/plans/README.md`.

## Liens

- `svelte-app/src/lib/routes/EventCreatePage.svelte:44, 186, 192-201, 451-458`
- `svelte-app/src/lib/stores/EventsStore.svelte.ts:693-702, 709-751, 960-1165`
- `pocketbase/pb_hooks/send-emails.pb.js` (route, contrat, refus fail-closed)
- `pocketbase/pb_hooks/lib/mailer.js` (envoi groupé BCC)
- `svelte-app/src/lib/db-sync/intent-key.ts:210-226` (`createWithIntent`)
- `svelte-app/src/lib/stores/TeamsStore.svelte.ts:58-80, 180-184, 433-441`
- `docs/adr/0004-component-tests-ui-contracts.md` (test composant requis)
- `docs/svelte-app.md` § Canons de vérification (harness, pièges jsdom)

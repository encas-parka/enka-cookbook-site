# ADR 0028 — Événements publiés : opt-in par événement, champs publics distincts, aucun repli dynamique

> Statut : accepté (24-12-2026). La règle opérante vit dans
> [`pocketbase_collections.md`](../pocketbase_collections.md) § Champs publics
> des événements (`events`) et dans
> [`pocketbase-flux-metier.md`](../pocketbase-flux-metier.md) § Pages publiques
> d'équipes — annuaire, formulaire, réponse et rétention. Cet ADR enregistre
> l'arbitrage et le coût des options écartées.

## Contexte

Les équipes voulaient annoncer sur leur page publique les événements futurs
confirmés auxquels elles participent. Or un événement porte des champs internes
(description, lieu du service, dates de préparation, repas, registre des
participants, invités) qui ne sont pas destinés au public : le lieu du service
n'est pas forcément le lieu où l'on cuisine, et l'organisation encadre
l'événement public d'un jour en amont ou en aval. Le droit d'écriture existe
déjà via `events.updateRule` (créateur, `guestUsers`, membres d'une équipe
rattachée) ; le registre RSVP `contributors` n'est pas un canal d'accès.

## Décision

1. **Opt-in par événement + champs publics distincts.** `events.listedPublicly`
   (bool, défaut effectif faux) et quatre champs publics : `publicDescription`
   (text ≤ 2 000), `publicDateStart` (date, requis pour publier),
   `publicDateEnd` (date, optionnel, ≥ début), `publicLocation` (text ≤ 200).
   Aucune règle API nouvelle : ces champs suivent `events.updateRule` ; le hook
   `events-public-fields.pb.js` (`onRecordValidate`) refuse `listedPublicly =
   true` sans date de début publique, une fin antérieure au début et les textes
   hors bornes (`BadRequestError` → 400).
2. **La page publique ne lit que le nom + ces quatre champs.** Jamais
   `description`, `location`, `dateStart`, `dateEnd`, `meals`, `contributors`,
   `guestUsers`, `createdBy`, `minContrib`, les documents ou le matériel ;
   aucun lien vers `/event/:id`. **Aucun repli dynamique** : un champ public
   vide n'affiche rien — jamais de reprise de la valeur interne. Le
   pré-remplissage de la modale à la coche est un **snapshot en
   copie** des valeurs internes, sans lien : éditer l'événement interne ne
   change pas la version publique, et réciproquement.
3. **Prédicat public pur** (`lib/team-page-events.js`) : visible si
   `status === "confirmed"` **et** `listedPublicly === true` **et**
   `publicDateStart` non vide **et** fin effective publique (`publicDateEnd`
   sinon `publicDateStart`) ≥ jour courant à **Europe/Paris** (arithmétique
   CET/CEST pure, indépendante du fuseau du processus ; requête PocketBase
   grossière `status = "confirmed" && listedPublicly = true && publicDateStart
   != ""` puis filtre JS). Décocher `listedPublicly` retire l'événement sans
   vider ses champs publics.
4. **Portée** : bloc « Nos prochaines cantines » sur chaque page d'équipe
   publiée rattachée (`events.teams`), `<lastmod>` du sitemap = max des
   `updated` des événements publiés visibles. Pas d'agenda public commun, pas
   de flux d'abonnement, pas de JSON-LD `Event`.

## Alternatives rejetées

**Afficher les champs internes de l'événement.** Rejetée : fuite du lieu du
service, des dates internes, des repas et des participants ; impossible de
distinguer ce qui est public sans champ dédié.

**Repli dynamique champ public vide → champ interne.** Rejeté : une édition
interne après l'opt-in fuiterait silencieusement dans le public ; l'absence
doit rester l'absence.

**Lien ou composant événement pointé (lien vers `/event/:id`, rendu client).**
Rejeté : les champs internes et l'identité des participants ne doivent pas
être exposés ; la page publique reste un document serveur autonome.

**Collection `public_events` séparée.** Rejetée : duplication à maintenir,
risque de dérive avec l'événement réel, perte du lien aux équipes pour le
filtre multi-équipes ; les champs cohabitent sur le même record.

**Agenda public inter-équipes ou JSON-LD `Event`.** Rejeté en v1 : les équipes
sont dispersées en France et le besoin est local à chaque page ; l'expérience
événementielle Google ne couvre pas la France et exige une page-feuille par
événement grand public.

## Conséquences

- Deux jeux de champs coexistent sur un événement ; la modale d'édition copie
  les valeurs internes au premier remplissage puis vit sa vie (mention
  affichée que les valeurs copiées ne suivront plus l'événement interne).
- Deux étages distincts (arbitrage 24-12-2026) : le droit d'édition produit
  est « créateur + participants confirmés » (`EventsStore.svelte.ts::canUserEditEvent`,
  appliqué par la modale d'édition, le partage, `listedPublicly` et les champs
  publics) ; `events.updateRule` est une garde serveur grossière de visibilité
  héritée d'ADR 0002 (créateur, `guestUsers`, membres d'une équipe rattachée).
  Un invité ou membre non confirmé qui forge une requête API passe encore la
  garde serveur ; un contributeur `accepted` hors canal de visibilité voit
  l'UI éditable et sera refusé par le serveur (cas limite documenté).
  `eventIsEditableByUser` (`recipe-share-view.ts`) gouverne le grant de
  recette par audience, pas l'édition d'un événement.
- Les dates publiques sont des journées locales Europe/Paris calculées par
  arithmétique pure, indépendante du fuseau du processus (tests sous plusieurs
  `TZ`) ; `TZ=Europe/Paris` reste requis pour l'heure murale des crons serveur
  (dont la purge de rétention).
- Un événement rattaché à plusieurs équipes publiées apparaît sur chacune ;
  dépublicer une équipe le retire de sa page seulement.

## Conditions de réouverture

- **Affichage du lieu ou des dates internes demandé** : la séparation des
  champs publics tombe, revoir le modèle et la validation.
- **Agenda public inter-équipes, recherche ou abonnement** : une surface
  dédiée et un modèle de flux sont à créer ; le bloc local ne suffit plus.
- **Rich snippets événementiels requis** (JSON-LD `Event`) : exigerait une
  page-feuille par événement et une révision du rendu public.
- **Refus serveur d'un invité non confirmé exigé par le mainteneur** : rouvre
  ADR 0002 et exige une autorité RSVP serveur (route ou hook de contrôle,
  `contributors` JSON non traversable), la mise à jour des 5 collections
  sœurs (`event_materiel`, `event_todos`, `products`, `purchases`, `teamdocs`)
  et la préservation de l'écriture du passage `invited → accepted` par
  l'invité ; `events.updateRule` suit alors ce périmètre et l'opt-in public
  suit sans autre changement.
- **Brouillon séparé du publié pour les événements** : les champs publics
  actuels ne portent pas de cycle brouillon/public en deux états.

## Amendement 24-12-2026

Le bloc « Nos prochaines cantines » devient conditionnel au toggle
`team_pages.publicEventsEnabled` (bool, défaut effectif vrai : posé à vrai par
le hook de création sauf envoi explicite de faux, backfill à vrai sur les pages
existantes par la migration `1797800600_team_pages_summary_events_toggle.js`).
Toggle faux : la section est absente de la page publique, aucun événement n'est
chargé pour elle et `events.updated` n'entre plus dans le `<lastmod>` du
sitemap. Toggle vrai sans événement : la section reste rendue avec la phrase
« Aucun événement confirmé à venir pour le moment. ». Le prédicat public par
événement (`isPublishedEvent` : statut confirmé, `listedPublicly`, date de début
publique et fin effective ≥ jour courant Europe/Paris) et les champs publics
distincts restent inchangés ; le toggle ne filtre aucun événement, il masque le
bloc entier.

## Amendement 27-12-2026 — opt-in par équipe

L'opt-in public d'un événement passe d'un booléen global à une liste
d'équipes : `events.publicTeams`, snapshot JSON `[{ id, name }]` (migration
`1797801100_events_public_teams.js`). Une page publique n'affiche l'événement
que si l'`id` de son équipe figure dans `publicTeams`
(`lib/team-page-events.js::isPublicTeam`) — l'intersection avec `events.teams`
ne suffit plus. `publicTeams` n'est pas borné à `events.teams` : un membre
publie un événement sur la page de son équipe sans qu'elle soit invitée à
l'événement.

- **Éligibilité UI** : une case par équipe de l'utilisateur actif dont la page
  publique est activée (`published && publicEventsEnabled`). `team_pages`
  devient lisible par les **membres** de l'équipe (`listRule`/`viewRule` =
  `team.members ~ @request.auth.id`, migration
  `1797801200_team_pages_members_can_read.js`), l'édition reste aux owners.
- **Pourquoi un snapshot** : le badge « Page publique : <nom> » s'affiche pour
  tous les participants de l'événement, y compris les non-membres de l'équipe ;
  `teams.listRule` ne rend une équipe qu'à ses membres, donc le nom doit être
  porté par l'événement.
- **Durcissement serveur** (`events-public-fields.pb.js`, étendu) : le hook
  normalise `publicTeams` (entrées `{ id }` texte dédoublonnées, `name` forcé
  depuis le record `teams`, équipe inconnue retirée, 50 entrées max), puis
  force `listedPublicly = publicTeams.length > 0` (la valeur client est
  ignorée). Les bornes des textes publics restent portées par le schéma
  (`max` 2000 / 200), pas par le hook.
- **Miroir `listedPublicly`** : conservé comme booléen dérivé côté serveur, il
  porte le filtre grossier `PUBLISHED_EVENTS_FILTER` (un filtre PocketBase sur
  JSON n'est pas fiable) ; le rendu filtre ensuite par `id` présent dans
  `publicTeams`.
- **Rendu** : `/cantines/{slug}`, le sitemap (`<lastmod>`), l'aperçu et le
  re-rendu du formulaire de contact listent l'événement pour une équipe dont
  l'`id` est dans `publicTeams` seulement.
- **Backfill** : les événements `listedPublicly = true` reçoivent une entrée par
  équipe de leurs `events.teams` (l'intersection qui pilotait le rendu ; une
  équipe introuvable est ignorée ; sans équipe, le miroir retombe à faux).

Amendement — aperçu retiré le 28-12-2026.

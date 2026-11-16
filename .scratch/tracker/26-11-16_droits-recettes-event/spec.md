# Spec — Droits d'écriture des recettes par events liés

Status: ready-for-agent · Date: 2026-11-16
Source : conversation design du 16-11 (analyse de surface + sonde PocketBase 0.41.1). Conventions tracker : docs/agents/issue-tracker.md.

## Problem Statement

De nombreux utilisateurs n'utilisent l'app que lorsqu'ils participent à un événement auquel ils ont été invités. Ils y créent des recettes pour cet event, souvent négligées (le mode brouillon l'assume), sans intention de réutilisation ni de contribution au catalogue. Or une équipe de plusieurs personnes s'organise autour de ces recettes : les participants qui les relisent seraient légitimes à les améliorer directement, sans demander à l'auteur d'appliquer chaque correction.

Aujourd'hui ce parcours est impossible :

- seule la recette décide qui écrit (auteur + liste manuelle de collaborateurs), ce partage est quasi inutilisé (12 recettes avec un vrai collaborateur sur 456) et invisible ;
- depuis l'onglet Recettes d'un event, on ne peut même pas ouvrir la fiche d'une recette ;
- le seul geste de modification ouvert à un non-auteur est la duplication « version alternative », qui produit un fork public : pollution du catalogue, confusion sur la version à mettre dans l'event ;
- 38 % des recettes utilisées dans des events n'ont plus d'auteur (import) : personne ne peut ni les éditer ni consentir à leur édition.

## Solution

La recette adopte un modèle wiki **circonscrit aux events liés** : un nouveau champ `eventIds` (relation multiple vers les events), contrôlé par l'auteur. Les participants de tout event lié peuvent modifier la recette ; l'auteur ajoute et retire des events de la liste ; personne d'autre ne gère le partage, et l'appropriation d'une version personnelle reste le rôle de la duplication.

Trois chemins d'entrée, tous à consentement explicite :

1. **Création contextualisée (P1)** — une recette créée depuis la page d'un event naît avec l'event lié (option pré-cochée, wording clair) et ajoutée au menu en « non datée ».
2. **Lien explicite (rattrapage)** — l'auteur lie sa recette à un event en cours ou à venir auquel il participe ; l'ajout au menu est fait au passage.
3. **Fork d'event (P5)** — un participant qui ne peut pas éditer une recette utilisée par son event (sans auteur, auteur absent ou non participant) la fork en un flux unique depuis les pages event ; le fork devient la recette de l'event (référence du menu réécrite), l'original reste intact.

Un historique attribué avec revert (collection serveur dédiée, volet 3) accompagne l'ouverture des droits : c'est le contrôle compensatoire qui rend acceptable l'absence de révocation fine côté participants.

Sémantique fondatrice : le **consentement** (`eventIds`, écrit par l'auteur) est distinct de l'**usage** (le menu `meals`, écrit par les participants). L'usage n'accorde jamais de droit — sinon un participant pourrait élargir unilatéralement le cercle d'édition en ajoutant la recette au menu d'un event qu'il contrôle.

## User Stories

1. En tant que participant d'un event, je veux créer une recette depuis la page de l'event, afin qu'elle naisse dans le contexte de l'équipe.
2. En tant que créateur d'une recette depuis un event, je veux une option de partage pré-cochée libellée en langage clair (« les participants de cet event pourront modifier cette recette »), afin que le partage soit éclairé et sans friction.
3. En tant que créateur d'une recette depuis un event, je veux qu'elle soit ajoutée automatiquement au menu en « non datée », afin qu'elle apparaisse dans l'event sans décision de repas prématurée.
4. En tant que créateur d'une recette depuis un event, je veux un geste retour vers l'event, afin de ne pas perdre mon contexte.
5. En tant qu'auteur d'une recette, je veux lier ma recette à un event en cours ou à venir auquel je participe, afin d'ouvrir l'édition à ses participants après coup.
6. En tant qu'auteur, je veux que le lien ajoute la recette au menu de l'event en « non datée », afin qu'elle soit visible immédiatement.
7. En tant qu'auteur, je veux voir la liste des events liés d'une recette et en retirer un, afin de garder une révocation ciblée (erreur de lien, changement de plan).
8. En tant qu'auteur, je veux que seul l'auteur puisse modifier les events liés, la liste de partage et l'auteur de la recette, afin que les droits ne soient pas détournés.
9. En tant qu'éditeur non-auteur, je veux pouvoir modifier le contenu, l'état brouillon et le flag « testée », afin que la recette reste à jour et que la publication soit collaborative.
10. En tant que participant, je veux des liens de l'onglet Recettes de l'event vers les fiches recettes, afin de consulter la version réellement prévue.
11. En tant que participant, je veux une affordance d'édition sur les cartes recette de l'event, afin de savoir où corriger.
12. En tant que lecteur d'une fiche, je veux voir qui peut éditer (auteur, collaborateurs, events liés), afin de savoir si j'édite ou je fork.
13. En tant que participant arrivé depuis un event, je veux le contexte event sur la fiche avec geste retour, afin de garder mes repères.
14. En tant que participant ne pouvant pas éditer une recette utilisée par mon event, je veux la forker pour l'event en un flux unique, afin que l'équipe corrige une version qui nous appartient.
15. En tant que forkteur, je veux une modale qui demande la raison (corriger / adapter) avec description libre optionnelle, afin que les forks soient lisibles et classables.
16. En tant que forkteur « adapter », je veux des cases optionnelles (version végé/végan, autre saison) qui pré-remplissent les champs correspondants du fork, afin d'éviter une taxonomie parallèle.
17. En tant que forkteur, je veux que l'event référence le fork immédiatement (menu réécrit), afin que tout le monde voie et édite la même version.
18. En tant que forkteur, je veux un label `v{n}-ev-{event}`, afin de garder l'ordre des alternatives et l'origine event visible.
19. En tant que participant, je veux qu'on me propose le fork existant s'il y en a déjà un pour cet event, afin d'éviter les doublons.
20. En tant qu'auteur original, je veux que ma recette reste intacte quand quelqu'un la fork pour un event, afin de conserver ma version.
21. En tant qu'utilisateur qui duplique depuis la fiche, je veux passer par la même modale de raison, afin que toute création de version soit motivée.
22. En tant que participant d'un event lié, je veux éditer la recette (contenu, brouillon, testée), afin de corriger collectivement.
23. En tant que collaborateur manuel (liste de partage existante), je veux conserver mon droit actuel, afin que le modèle existant continue de fonctionner.
24. En tant qu'auteur, je veux que la règle serveur bloque toute écriture de l'auteur, de la liste de partage ou des events liés par un non-auteur, afin que l'ouverture des droits ne soit pas exploitable.
25. En tant qu'auteur, je veux que le retrait d'un event lié révoque immédiatement les participants de cet event, afin de garder une révocation réelle.
26. En tant qu'auteur, je veux que la suppression soit refusée avec message clair si la recette est référencée par un event en cours ou à venir, afin de ne pas casser les menus vivants.
27. En tant qu'auteur, je veux un avertissement dans la modale de suppression listant les events concernés, afin d'être dissuadé avant le refus serveur.
28. En tant qu'auteur, je veux pouvoir supprimer une recette référencée seulement par des events passés ou archivés, afin que les refs cassées historiques restent tolérables.
29. En tant qu'auteur, je veux chaque modification attribuée (qui, quand), afin de faire confiance à l'édition partagée.
30. En tant qu'auteur, je veux consulter les révisions et revenir en arrière en un geste, afin de garder la maîtrise du texte.
31. En tant qu'éditeur, je veux qu'un revert ne restaure que le contenu (jamais les droits ni les events liés), afin qu'un revert ne réouvre pas des accès anciens.
32. En tant que participant ayant quitté un event, je veux que ma copie locale lisible ne soit pas marquée supprimée quand une écriture est refusée, afin de ne pas perdre le contenu consultable (ticket de vérification).
33. En tant que lecteur du catalogue, je veux voir sur les alternatives leur raison de fork et leur event d'origine, afin de choisir la bonne version.
34. En tant que visiteur anonyme, je veux que rien ne change (brouillons filtrés en liste, lecture publique), afin que l'existant reste stable.

## Implementation Decisions

### Schéma

- `recipes.eventIds` : relation multiple vers `events`, `cascadeDelete: false`, `maxSelect` large (999). Champ additif, nullable, **sans backfill** (l'origine est inconnue pour l'existant ; vide = comportement actuel). Migrabilité triviale, aucun changement de transform d'import.
- `recipes.forkReason` : select (`corriger`, `adapter`), nullable. `recipes.forkNote` : text, nullable. Ces champs sont posés pour la lisibilité des forks et débloquent plus tard notification de l'auteur original et classification des alternatives.
- Régénération des types générés après migration **et répercussion manuelle des champs dans `pb.d.ts`** (generate-types ne touche pas les record types applicatifs — piège documenté dans docs/svelte-app.md § Typage). `recipes` reste au registre de sync inchangé (champ additif) ; `recipe_revisions` (volet 3) est **hors sync** (pas de registre, pas de tombstone).

### Règles API

- `updateRule` — forme **validée par la sonde** sur le binaire 0.41.1 (le snippet vient de la sonde `pb-rules-probe` ; `?~` = any sur traversée imbriquée, `~` = match-all piège, `?=` cassé) :

```
@request.auth.id != ""
&& (@request.auth.id = createdBy
    || permissionWrite ~ @request.auth.id
    || eventIds.guestUsers ?~ @request.auth.id
    || eventIds.teams.members ?~ @request.auth.id)
&& (@request.auth.id = createdBy
    || (@request.body.createdBy:changed = false
        && @request.body.permissionWrite:changed = false
        && @request.body.eventIds:changed = false))
```

  Les gardes sont compatibles avec l'envoi du record complet par le client (valeurs inchangées → `:changed = false`, mesuré). `permissionWrite` garde son `~` (champ direct du record, pas une traversée imbriquée).
- `createRule` inchangé (garde d'identité) : une création peut pré-remplir `eventIds` (validé — c'est ce qui porte P1 et le fork).
- `deleteRule` inchangé (créateur) + garde serveur ci-dessous.
- Correction au passage dans la même migration : les règles existantes des events utilisant `teams.members ~` passent en `?~` (sémantique match-all latente sur events multi-équipes ; 0 event multi-équipes en base aujourd'hui).

### Garde de suppression

- Hook sur la requête de suppression de recette : refus avec message clair si la recette est référencée dans le menu d'un event de statut `proposition` ou `confirmed` (même ensemble d'acceptation que la route de join) — **fail-closed : toute autre valeur de statut est refusée**. Les events `archive`/`canceled` tolèrent les refs cassées (position produit assumée). La valeur `locked` est supprimée du select par migration (16-11, 0 occurrence en base), il n'y a plus de cas à traiter.
- L'implémentation scanne les events (volume trivial à l'échelle actuelle) ; la normalisation de `meals` reste la cure structurelle — dépendance tracée au backlog, pas tirée dans ce chantier.
- La modale de suppression avertit avant (liste des events concernés) afin de dissuader.

### Sémantique de partage

- L'auteur gère la liste des events liés (ajout, retrait) ; le retrait révoque immédiatement les participants de l'event (mesuré). Le retrait d'un event supprimé est automatique : PocketBase nettoie le champ relation à la suppression de la cible (mesuré), l'accès meurt sans dangling.
- Les non-auteurs ne peuvent toucher ni `createdBy`, ni la liste de partage, ni `eventIds` (gardes `:changed`) ; ils peuvent tout éditer du contenu, y compris `draft` et le flag « testée » (publication collaborative assumée).
- Le menu n'accorde jamais de droit ; la réécriture d'une référence de menu (fork) passe par le garde de verrou event existant.

### Parcours

- **P1 (création contextualisée)** : la page de création accepte un contexte event ; à la création, `eventIds` posé si l'option pré-cochée est laissée active (désactivable), et entrée de menu « non datée » ajoutée à l'event. Geste retour vers l'event.
- **Lien explicite (rattrapage)** : depuis la fiche ou l'éditeur, l'auteur choisit un event en cours/à venir où il participe (liste réutilisant la sélection d'events existante) ; le lien pose `eventIds` et ajoute l'entrée de menu non datée.
- **Fork (P5)** : affordance d'édition sur les cartes recette des pages event ; si le participant n'a pas le droit d'éditer, le flux de fork s'ouvre : modale unifiée (raison `corriger`/`adapter`, description libre, cases optionnelles pour « adapter » pré-remplissant `regime` et `saison` du fork), création avec `createdBy = forkteur`, `eventIds = [event]`, `rootRecipeId` = racine de la source, brouillon par défaut (forcé si non testée, règle existante), `versionLabel` = `v{n}-ev-{nom d'event tronqué}` (n = numéro dans le groupe de la racine) ; puis réécriture de la référence du menu vers le fork. Détection d'un fork existant pour le couple (racine, event) avant création — la course résiduelle est de la même classe que la course get-or-create des liens de partage déjà tracée : acceptable.
- **Duplication classique** : passe par la même modale de raison (pré-sélection différente) ; convention de label actuelle conservée hors contexte event. La validation d'unicité titre+version est adaptée (suffixe automatique ou message explicite) car deux forks du même event peuvent partager le titre.

### Visibilité

- Liens de l'onglet Recettes de l'event vers les fiches ; affordance d'édition sur les cartes ; contexte event sur la fiche avec geste retour (convention `PageBack`).
- Sur la fiche : qui peut éditer — auteur, collaborateurs, chips des events liés (l'UI lit `eventIds`, elle ne recopie pas).
- Wording de partage en langage non technique partout (« les participants des events liés peuvent modifier cette recette »).

### Historique (volet 3)

- Collection `recipe_revisions` : `recipeId` (relation), `userId` (relation), `snapshot` (json, **contenu seulement** — exclut `createdBy`, la liste de partage et `eventIds`), `created`. Écrite par un hook après succès d'update (l'identité est disponible côté serveur, attribution fiable) ; contrainte JSVM ES5.
- Lecture à la demande dans l'éditeur/fiche, sur le précédent des avis de recettes (cache TTL, pas de Dexie, pas de SSE, pas de tombstone).
- Revert = update normal des champs de contenu uniquement (ne peut jamais restaurer des droits anciens) ; le revert crée lui-même une révision.
- Rétention : tout conserver initialement (volume faible), fenêtre de rétention à redécider plus tard.

### Sync (ticket de vérification)

- Comportement **confirmé par le contrat actuel** (README db-sync § flux CRUD : un 404 au push — record absent ou rejet de règle, PB répond 404 dans les deux cas — lève `RecordDeletedError` et purge la ligne locale, testé) : un participant qui perd l'accès (départ d'event, retrait par l'auteur) se fait purger sa copie locale lisible. Traitement cible : sur 404 au push d'un `update`, re-fetch — record trouvé → perte d'accès en écriture (copie conservée, canal silencieux ADR 0009) ; 404 au fetch → purge (vrai delete, comportement conservé ; le même discriminant traite uniformément les collections où view ≡ update).
- Coût connu des gardes `:changed` avec envoi du record complet : une écriture portant un `eventIds` périmé (l'auteur vient de lier/retirer un event) est refusée jusqu'au refetch — fenêtre faible, le delta sync rattrape au bump `updated`. À couvrir par le même ticket.

## Testing Decisions

- Ne tester que le comportement externe : statuts et effets API pour les règles et hooks, contrats observables pour les composants (état dérivé à conséquence, dirty/save) ; jamais les détails d'implémentation.
- **Seam stores** (vitest) : orchestration du fork (champs dérivés, réécriture de menu sous verrou, détection de fork existant), du lien recette↔event, dérivation du droit d'éditer, calcul du label. Prior art : tests RSVP du store d'events.
- **Seam composants** (vitest + jsdom, gate ADR 0004) : modale de fork (raison, note, pré-remplissage régime/saison, émission de l'intention de création), bannière de création contextualisée (option pré-cochée, intention de création), section partage (chips, retrait réservé auteur). Prior art : canon des tests composants de la doc app.
- **Seam règles + hooks PocketBase** (sonde matrice jetable, pattern `.scratch/probes/`) : matrice updateRule (any vs match-all sur multi-events, gardes, révocation par retrait, création pré-remplie), hook de suppression (refus + message, tolérance archived/canceled), hook de révisions (attribution, snapshot contenu uniquement), suppression d'un event référencé par `eventIds` (attendu 204 + champ nettoyé — non requis, confirmé par sonde le 16-11). Isolation des sondes : cf. pièges AGENTS.md (`--migrationsDir`). Prior art : matrices de règles/hooks de la phase 1 ; la sonde du 16-11 est la baseline verte de la forme de règle, à rejouer étendue.
- Migrations : aucune nouvelle collection syncée (pas de changement du test d'architecture) ; régénération des types incluse dans la vérification.

## Out of Scope

- Garde sur l'update des liens de partage (entrée backlog dédiée du 16-11, quick-win séparé).
- Normalisation de `meals` en collections à lignes (backlog 26-11-01) — dépendance notée pour le hook de suppression et la réécriture de menu.
- Notification email à l'auteur original lors d'un fork (débloqué par `forkReason`/`forkNote`, plus tard).
- Flux de suggestions façon revue de code (le « paquet C » de la discussion).
- Confidentialité serveur des brouillons (commodité UI assumée).
- Tokens d'accès : rejeté pour les recettes ; emprunts de matériel = chantier séparé (motif redemption, pas autorité par requête).
- Révocation fine pilotée par les participants (modèle assumé : duplication pour s'approprier).
- Images de recettes (backlog existant).

## Further Notes

- Mesures de base au 16-11 : 456 recettes, 42 events, 262 recettes utilisées en event (73 dans 2 à 9 events, 99 sans auteur, 73 brouillons), 12 recettes avec un vrai collaborateur, 0 event multi-équipes (le fix `teams.members` est latent).
- Faits de sonde à respecter (0.41.1) : `~` sur traversée imbriquée à racine multi = match-all ; `?~` = any ; `?=` ne matche rien ; gardes `:changed` compatibles avec l'envoi du record complet ; le champ relation **non requis** est nettoyé à la suppression de la cible (mono → nullify, multi → retrait d'id ; requis → 400 — ADR 0010 corrigé en conséquence) ; une création peut pré-remplir `eventIds`.
- ADR à respecter : 0010 (`eventIds` est une relation parce qu'une règle la traverse), 0006 (hors sync, pas de tombstone pour les révisions ; recettes inchangées), 0004 (gate tests composants), 0013 (précédent lecture à la demande).
- Découpage en tickets (revu 16-11 par surfaces de modification, voir `issues/`) : 01 backend PB (migration + règles + garde + révisions serveur + types) ; 02 sync db-sync (404 d'update ≠ suppression) ; 03 stores & orchestration (canEdit, fork, lien, menu) ; 04 UI event (P1, cartes, modale fork) ; 05 UI fiche (partage, historique, suppression).

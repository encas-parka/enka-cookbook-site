# Conventions UI/UX — svelte-app

Conventions de chrome (navbar, retour, formulaires d'édition) pour garder des
pages cohérentes entre elles et entre breakpoints. Toute nouvelle page ou
composant de chrome se conforme à ce doc ; tout changement de convention se
écrit ici dans la même session.

Sources externes synthétisées : guidelines UX (back prédictible — sévérité
haute ; breadcrumbs inutiles sous 3 niveaux de profondeur), WCAG 2.2 AA
(cible ≥ 24 px CSS, écarts ≥ 8 px, viser 44 px sur mobile).

## Archétypes de pages et chrome

| Archétype                    | Chrome                                     | Back ?               | Exemples                                                                   |
| ---------------------------- | ------------------------------------------ | -------------------- | -------------------------------------------------------------------------- |
| Liste top-level              | navigable depuis le header (menu, onglets) | non                  | `LoansPage`, `RecipesListPage`, `MaterielPage`, `DocumentListPage`         |
| Drill-in (dossier / édition) | actions contextuelles en navbar            | **oui**              | `LoanEditPage`, `RecipeEditPage`, `CreateDocumentPage`, `EditDocumentPage` |
| Page event à onglets         | barre interne (`EventTabs`)                | non (chrome interne) | `EventEditPage`, `EventRecipesPage`                                        |

La barre `EventTabs` est rendue par `EventLayout`, au-dessus des panneaux
latéraux contextuels : elle occupe toute la largeur de la page, y compris
au-dessus d'une sidebar. La barre matériel (`MaterielTabs`, Inventaire /
Réservation) suit le même chrome accent et le même placement. Sous `md`, la
barre event est masquée : le dropdown central de la navbar reste le sélecteur
de section. Ce sélecteur (event comme matériel/réservations) reprend alors le
chrome accent des onglets — bouton `btn-soft btn-accent` — pour porter le
rappel de la navigation masquée. Au-dessus de `md`, il reste `btn-ghost`, la
barre étant visible. Le nom d'événement qu'il
préfixe prend la largeur laissée par `navbar-center` (`min-w-0` + `truncate`,
via `rootClass` d'`ActionMenu`), sans plafond fixe. Sous `md`, `navbar-start` et
`navbar-end` passent en `grow-0` : le centre prend l'espace restant et le
libellé du sélecteur n'est pas tronqué par un tiers de barre.

Toutes les pages à leftBar partagent la même mécanique, quel que soit le
domaine (event ou matériel) : `LeftPanel` en mode `sticky` dans une rangée
`flex` sans `gap`, colonne de contenu `flex-1 min-w-0` portant `PageContent`.
Le panneau garde `p-4 pb-28` — le vide en bas évite qu'un dernier bouton ne
paraisse collé au bord.

La liste des réservations suit la même rangée : `LoanFilters` en leftbar
(statut, responsable, retours avec pertes/casses) et cartes dans la colonne
`work`.

### Largeurs : deux familles, un cadre

[`PageContent`](../svelte-app/src/lib/components/ui/PageContent.svelte) porte
le centrage, la gouttière `p-4 pb-20` et le palier de largeur. Le palier suit
l'archétype de contenu, jamais les données affichées :

| Palier    | Classe      | Usage                                                     |
| --------- | ----------- | --------------------------------------------------------- |
| `reading` | `max-w-5xl` | rédaction et lecture longue (documents)                   |
| `work`    | `max-w-6xl` | listes, colonnes, pages à leftBar                         |
| `wide`    | `max-w-7xl` | fiche recette : sections larges, sans leftBar             |
| `full`    | aucun max   | surfaces extensibles : calendrier, affiches, futur kanban |

Règle : une page sans leftBar pose `PageContent` directement dans sa racine ;
une page avec leftBar le pose dans `flex-1 min-w-0`. Le mode d'affichage
décide du palier (ex. Tâches : liste = `work`, kanban = `full`), pas le
nombre de colonnes rendues.

Exception assumée sur `EventRecipesPage` : le calendrier — et lui seul — peut
sortir au-dessus de la rangée pour disposer de toute la largeur. Le header de
page (titre, stats, documents, filtre actif) reste dans la colonne de contenu,
aligné sur les recettes, comme sur les autres onglets event.

La fiche recette pratique ce palier : sans leftBar, elle pose `PageContent
width="wide"` directement et réserve `lg:pr-16` pour la gouttière du rail
d'ancres fixe (`RecipeSectionNav`). Le `scroll-margin-top` de ses ancres et le
haut de la bande d'observation du scroll-spy lisent la même constante en
pixels (`ANCHOR_SCROLL_MARGIN_PX`) : les deux côtés suivent la navbar sans
dériver l'un de l'autre quand la taille racine fluide change.

### Fiches et formulaires

- Une fiche de consultation ou de validation place son contexte (guide,
  équipe, responsable, période) dans une **N1 distincte** du contenu ; le
  contenu (groupes, notes) vit dans sa propre N1.
- Les titres de section portent `mb-4` : le `card-body` de DaisyUI n'espace
  que de `0.5rem` (8 px), insuffisant entre un titre et son contenu.
- Une `LeftPanel` de filtres n'est montée que si la surface filtre une liste
  modifiable. Une fiche figée (retour effectué, date de fin passée) n'affiche
  pas de filtres : il n'y a rien à filtrer. Le dossier d'emprunt applique la
  règle aux items : la leftbar disparaît dès qu'ils sont figés.
- **Dossier d'emprunt piloté par la phase** : la vue par défaut est la
  réservation avant et le jour du début, la fiche de retour ensuite. Les gestes
  de retour (ajuster la date, annoncer un retard) restent des boutons en L3 du
  header ; la bascule vers l'autre vue est une rangée découvrable sur sa propre
  ligne sous le header ; les onglets internes « Réservation / Fiche de retour »
  ont disparu. La phase affichée (En attente, À venir, En
  cours, En retard, Retourné, Annulée) est dérivée, jamais un statut persisté.
- Dans une rangée `flex-wrap` de groupes, la largeur minimale se pose en
  `min-w-0 sm:min-w-sm` : deux colonnes à partir de `sm`, sans débordement
  sur mobile ni dans les parents non flex.

## Header de page

Un seul contrat pour les pages drill-in et les onglets event : **N0**, trois
rangées, jamais une carte.

```text
[ PageBack (drill-in) ]
[ L1 — titre h1 + badge de statut ......... dates à droite ]
[ L2 — contexte : stats / compteur / responsable + équipe ]
[ L3 — actions de page, alignées à droite ]
```

- **L1 — identité.** Le `h1` nomme l'objet, pas le chrome :
  - page event : nom de l'event ;
  - dossier emprunt lié à un event : nom de l'event (résolu depuis
    `eventsStore`, fallback `loan.eventName`), sinon « Réservation de
    matériel » ;
  - page drill-in sans event : nom de la page.
    Un seul badge de statut. Badge et dates forment un bloc aligné à droite :
    la date (lorsqu'elle existe), puis le badge à sa droite. Le titre garde la
    priorité de wrap ; le bloc badge/dates passe à la ligne. Les dates sont
    formatées par `formatDateRange` (année affichée si différente de l'année
    courante ou si la période change d'année), en `text-base font-medium`
    (jamais `text-sm opacity-70`).
- **L2 — contexte.** Une rangée de méta en lecture seule : `EventStats` pour
  Products / Recipes / Edit, compteur pour Documents / Todos / Materiel,
  responsable + équipe pour le dossier emprunt. Si la rangée dépasse une ligne
  desktop, ce n'est plus du header : le bloc descend dans une carte N1.
- **L3 — actions de page.** Alignées à droite, `flex-wrap`, taille `btn`
  normale (pas `btn-sm`), un seul primaire. Le split avec le reste du chrome :
  - navbar : actions globales persistantes (enregistrer, exporter, imprimer) ;
  - L3 : actions locales de page (créer un document, basculer la vue,
    annoncer un retard) ;
  - contenu / carte N1 : actions de contenu (ajouter un produit, achats,
    filtres).
- **Surfaces.** Le header est N0 : ni fond `base-100`, ni bordure. Si une
  synthèse interactive existe (Products), elle vit dans une carte N1 sous le
  header. Pas de N1 dans N1 : un composant déjà carté (`SummaryBar`) descend en
  N2/rangée, et ses `btn-soft` deviennent `btn-outline`/`btn` sur `base-200`.
- **Chargement et impression.** Le header suit l'état de chargement de la page
  (squelette quand la page en a un) ; `print:hidden` sur le header interactif,
  blocs `print-only` conservés pour les pages qui impriment (Products, Materiel).
- **Composant.** `PageHeader.svelte` (N0, `mb-10`, snippets `badge`, `meta`,
  `actions`, `titleSnippet` pour le titre éditable) ; `PageBack` reste
  au-dessus, hors du header.

Listes top-level : le titre reste porté par le chrome (navbar/onglets), pas de
header N0 — archétype distinct.

## Geste retour

Un composant, posé au-dessus du titre de la page :

```svelte
<PageBack
  label="Retour aux réservations"
  go={goBack}
  disabled={busy || saving}
/>
```

- **Tous breakpoints** : bouton libellé (`ArrowLeft` + texte,
  [PageBack.svelte](../svelte-app/src/lib/components/ui/PageBack.svelte)),
  au-dessus du titre. C'est un _up_ vers le parent canonique, pas un _back_
  temporel (réservé au navigateur et au geste système) : le libellé nomme la
  destination (jamais « Retour » seul) et rend le geste prévisible quel que
  soit le point d'entrée — dashboard, liste ou lien profond.
- **La navbar ne porte jamais le geste** — ni desktop ni mobile : un chrome
  dont le geste dépendrait de la page poserait « retour vers où ? ». La barre
  d'actions mobile n'en fait pas exception : elle reprend les actions de navbar
  et le panneau, pas la navigation ; seule la page connaît son parent.
- **`go` passe par `navigate()` vers le parent canonique** — jamais
  `history.back()` (imprévisible après un lien profond ou un refresh).
  Le guard `UnsavedChangesGuard` intercepte alors automatiquement la sortie
  si `dirty`.
- **Pas de bouton « Annuler » de formulaire** : un bouton qui « annule » sans
  modification est trompeur ; le back le remplace. Les actions destructrices
  contextuelles (ex. « Annuler la réservation ») restent près de leur
  contexte, dans la page.
- **Exception pages documents** : `PageBack` n'y est pas posé. Le
  [`LeftPanel`](../svelte-app/src/lib/components/ui/LeftPanel.svelte) affiche
  le menu de tous les documents de l'équipe ou de l'événement
  ([`DocumentsPageShell`](../svelte-app/src/lib/components/documents/DocumentsPageShell.svelte)),
  en lecture, création, édition et liste. « Voir tout » couvre le retour vers
  la liste, le document courant est marqué `aria-current="page"`, et les
  sorties depuis un brouillon sale passent par `UnsavedChangesGuard`.
  `DocumentModeSwitch` (« Lire » / « Éditer ») remplace « Éditer » dans la
  navbar des pages de lecture.

## Formulaires d'édition

- **Saisies numériques** : tout `input[type="number"]` focusable porte
  `{@attach selectOnFocus}`
  ([selectOnFocus.svelte.ts](../svelte-app/src/lib/attachments/selectOnFocus.svelte.ts)) :
  le contenu est sélectionné au focus, pour taper par-dessus la valeur
  existante. Les champs désactivés (non focusables) en sont dispensés. Le
  retrait des steppers natifs (`.qty-input`) est orthogonal.
- **Lignes d'interrupteur** : `label.toggle-row` + `input.toggle` + libellé
  `.toggle-row-label` (classes dans `app.css`, `@layer components`). La ligne
  porte `flex items-center gap-3` et `text-sm`, le libellé passe en
  `opacity-70` quand la case est décochée (jamais l'interrupteur : son état se
  lit déjà). La classe existe parce que `.fieldset` (daisyUI) impose
  `font-size: 0.75rem` à **tous** ses descendants : sans elle, un toggle dans
  un `fieldset` affiche un libellé `text-xs`. Références :
  `TeamPublicPageFields.svelte`, `TeamPublicPageAppearance.svelte`,
  `TeamPublicPageEdit.svelte` (carte de publication).
- **Icône dans un champ** : `<label class="input flex items-center gap-2">`
  + icône `h-4 w-4 opacity-50` + `<input class="grow">` — canon
  `UserPage.svelte`. Réservé aux champs dont l'icône lève une ambiguïté
  (ville, email de contact) ; un champ qui porte déjà une loupe
  (`AutocompleteInput`) ne s'en double pas.
- **Ajout d'ingrédient (éditeur de recette)** : la sélection dans la recherche
  n'insère pas la ligne directement — elle ouvre la modale de quantité
  ([`IngredientQuantityModal.svelte`](../svelte-app/src/lib/components/recipeEdit/IngredientQuantityModal.svelte)),
  qui porte quantité, unité et note (toutes facultatives). Dialogue centré
  aussi sur mobile (`fullscreenOnMobile={false}` : saisie brève, pas du travail
  de page). Entrée valide (même
  à quantité 0), Échap / croix / Annuler n'insèrent rien, gardent la saisie dans
  la recherche et rendent le focus au champ ; la validation vide la recherche
  et rend aussi le focus. Les unités imprécises (« unité », « au goût »)
  affichent un micro-conseil à la sélection. Le champ quantité filtre la frappe
  et le collage aux chiffres et au séparateur décimal (un `[type=number]` seul
  laisse passer des lettres selon le navigateur). La carte et la modale
  partagent les mêmes champs (`IngredientQuantityFields`,
  `IngredientNoteField`) et les mêmes helpers (`ingredient-fields.ts`).
  Contrat :
  [`RecipeIngredientsEditor.test.ts`](../svelte-app/src/lib/components/recipeEdit/__tests__/RecipeIngredientsEditor.test.ts).
- **`dirty` en `$derived`** : signature JSON de l'état vs `baseline`
  d'ouverture — canon
  [LoanReturnForm.svelte](../svelte-app/src/lib/components/teamMatos/loan/LoanReturnForm.svelte).
  Jamais l'effet + recapture manuelle : l'effet ne re-court qu'aux
  changements de champs, une baseline recapturée après save y restait
  invisible et `dirty` restait à `true` (bug LoanForm corrigé — le guard
  demandait confirmation après un enregistrement réussi).
- La baseline initiale se capture **après le remplissage du formulaire**
  (ordre de déclaration des effets), et se recapture après un save sans
  changement de route ; le `$derived` rend ces recaptures fiables.
- **Save désactivé tant que `!dirty`, jamais masqué** en édition :
  `disabled={!valid || busy || !dirty}` — canon
  [EventEditPage.svelte](../svelte-app/src/lib/routes/EventEditPage.svelte).
  En création, `valid` suffit (le formulaire vierge est invalide). Dans le
  dock, un bouton possible ne se masque pas selon un état transitoire
  (`dirty`) : il reste visible et passe `disabled`, pour que la barre ne se
  recompose pas à chaque frappe.
- **Sortie d'édition sans écrire** : un bouton Annuler (`XCircle` + libellé,
  `btn-ghost btn-sm`) vit à côté de Save dans les deux surfaces. Il rend le bail
  et ramène en aperçu ; il confirme (`ConfirmModal` warning) seulement si le
  brouillon est sale, et remet alors les champs à la version persistée.
  Référence : `EditDocumentPage` / `EventDocumentEditPage` ; pendant du modèle
  inline d'`EventEditPage`.
- **Passage en aperçu dans le panneau** : basculer en aperçu commite le brouillon
  sale (écriture, toast, puis verrou rendu) ; en cas d'échec (hors ligne,
  validation, serveur), l'aperçu s'ouvre quand même avec le brouillon et le
  verrou conservés. Un autosave en vol diffère la demande (`pendingManualSave`).
- **Pages documents — ordre de tab, tags et bascule Lire/Éditer** :
  [`MarkdownEditorAdvanced`](../svelte-app/src/lib/components/MarkdownEditorAdvanced.svelte)
  porte `role="toolbar"` avec [`rovingTabindex`](../svelte-app/src/lib/attachments/rovingTabindex.svelte.ts) :
  un seul arrêt Tab pour toute la toolbar, puis `ArrowLeft`/`ArrowRight`,
  `Home`/`End`. Les tags sont placés **sous le titre** via le snippet `between`
  de `DocumentEditorForm` et forment un seul arrêt Tab (`rovingTabindex`) ;
  le vocabulaire reste propre à chaque domaine (« Lier aux pages » côté
  événement, « Tags » côté équipe). L'ordre Tab est donc titre → groupe de tags
  → toolbar → zone d'édition. La bascule
  [`DocumentModeSwitch`](../svelte-app/src/lib/components/documents/DocumentModeSwitch.svelte)
  (`btn-group` de `btn-sm`) est collée en haut à droite de l'éditeur via
  `toolbarActions` et de l'aperçu via `headerActions` ; « Éditer » disparaît de
  la navbar en lecture. « Lire » depuis l'édition suit le même contrat que
  `requestCancelEdit` : confirmation si le brouillon est sale, puis retour à la
  lecture sans écrire — « Enregistrer » reste le seul chemin d'écriture.
  Après une création réussie, la page navigue vers la lecture (aperçu), sans
  prendre le bail.
- **Création de document dans le panneau** (pages événement) : le bouton
  Nouveau du panneau et celui du bloc de page ouvrent la surface en mode
  création (`documentsAccess.startCreate()`), sans route. Le formulaire occupe
  le corps (modale sur mobile), pré-coché sur le tag de la page ; le pied
  partagé porte Annuler / Créer (`DocumentsEditActions.submitLabel`). Aucun
  bail : le document n'existe pas encore ; `createEventDocument` sous une clé
  d'intention par ouverture du formulaire. Toute sortie passe par la garde du
  brouillon (`DocumentDraftConfirm`). En cas de succès, le nouveau document est
  sélectionné et l'aperçu revient. La route `/event/:id/document/create` reste
  pour la page de liste des documents.
- **Guard sur toute surface d'édition** : `UnsavedChangesGuard` avec
  `shouldProtect` branché sur le `dirty` de l'onglet actif.
- **Bail d'édition** : une page d'édition (recette, document d'équipe, document
  d'event, événement) écrit sous un bail
  ([`edit-lock.svelte.ts`](../svelte-app/src/lib/locks/edit-lock.svelte.ts)).
  Toute écriture capture `token()` avant et revérifie `holds(token)` après
  chaque `await` qui la précède : sans bail vivant, aucune écriture. Un échec
  d'acquisition ou de libération est fail-closed — lecture seule, reprise
  explicite par `begin()`, jamais de reprise automatique. **Le bail suit le
  brouillon** : il est pris au premier changement effectif, jamais au focus ni
  au dépliage d'une carte, et rendu dès que le brouillon redevient propre — y
  compris après enregistrement ou autosave réussi. Un brouillon sale existe
  toujours sous bail ; une perte de bail non volontaire (`other`/`error`) ou un
  refus d'acquisition réinitialise le brouillon depuis la valeur persistée.
  L'autosave n'écrit que pendant une période sale et rend le bail après un
  succès. Le contrat opérant de la primitive est détaillé ci-dessous.
  **Contrat de la primitive.** `createEditLock` possède l'observation et le bail.
  C'est un module de runes sans `$effect` interne : ses horloges sont des
  `setInterval` qu'il possède et nettoie. Tout transport passe par `locksService`,
  jamais le SDK ; l'exemption `locks` du périmètre realtime reste ancrée dans le
  service. La primitive ne connaît ni toast, ni barre de statut, ni routing.
- **Sortie d'un repas en édition inline** (`EventEditPage`) : un épisode de
  carte appartient à la page, qui possède `editingMealIndex` ; la carte ne mute
  jamais son propre état d'édition (prop en lecture, callbacks
  `onEditToggle`/`onEditDone`). `valider` ou l'ouverture d'une autre carte
  commite le brouillon sale par le même chemin que « Enregistrer » (`handleSave`) ;
  un refus (validation, réseau, hors ligne) laisse la carte ouverte et
  n'effectue pas la bascule. Un repli subi (droits perdus, takeover, hors ligne :
  carte devenue `disabled`) vide l'état d'édition sans écriture. Le bail n'est
  jamais pris à l'entrée d'une carte : il suit le brouillon. Sur la page de
  création (`EventCreatePage`), formulaire de création, `valider` replie la
  carte sans écrire : le submit crée l'événement.

- **Observation et bail.** L'observation (`getLock` puis `subscribeToLock`)
  démarre à la création, vit jusqu'à `destroy()` et porte l'état (`unknown`,
  `free`, `mine`, `other`) : elle ne décide jamais d'acquérir. Le bail est une
  session ouverte par `begin()`, fermée par `end()`, avec son heartbeat et son
  jeton ; il continue d'observer après `end()` sans jamais se relancer.
- **Générations et terminalité.** Chaque `begin()` incrémente une génération, et
  `end()` l'incrémente aussi : une acquisition en vol ne peut pas rouvrir un bail
  fermé. Toute complétion asynchrone capture génération et drapeau `destroyed`
  avant son `await` et ne projette son résultat que s'ils sont inchangés.
  `destroy()` est terminal et synchrone : drapeau posé, génération incrémentée,
  heartbeat arrêté, désinscription et release enfilé sans être attendu. Une
  acquisition obsolète qui a obtenu le verrou le rend en best-effort **dans la
  même opération sérialisée**, sans démarrer de heartbeat.
- **File sérialisée par instance.** Acquisition, refresh et release passent par
  une file propre à l'instance : un release d'`end()` s'exécute après un refresh
  en vol, un `begin()` suivant attend le release de la session qu'il remplace,
  et une acquisition périmée ne libère jamais le verrou d'une session plus
  récente. La génération décide de l'application de l'état ; la file ordonne le
  réseau — les deux sont complémentaires. Une file ne couvre pas deux instances :
  c'est le release conditionnel qui empêche une ancienne session d'effacer un
  verrou rafraîchi depuis.
- **Heartbeat.** Un seul par session, à `LOCK_HEARTBEAT_MS` (240 000 ms pour un
  TTL serveur de 7 minutes). Une erreur de heartbeat ne ferme pas le bail : le
  TTL est le filet. Un refresh ramenant le verrou d'autrui, ou une observation
  passant à `other`, ferme le bail (`other`), tue le jeton et arrête le heartbeat
  sans voler le verrou. Une observation passant à `free` sans `end()` ferme en
  `error` (fail-closed). Un échec d'acquisition ne déclenche qu'une seule
  réconciliation `getLock`, puis aucune reprise automatique : seul un `begin()`
  explicite retente. `refresh()` est idempotent (no-op si le dernier acquire
  réussi date de moins de `LOCK_HEARTBEAT_MS`). Les pages l'appellent au retour
  de visibilité et avant une écriture, pour découvrir un takeover avant
  l'écrasement.
- **Smart lock.** `enabled() === false` déclare une ressource mono-éditeur :
  `begin()` rend `held` sans réseau, `refresh()`/`end()` sont des no-op réseau et
  l'observation n'est pas armée. `enabled()` est relu à chaque `begin()` ; un
  changement en cours de session ne convertit pas rétroactivement le bail. La
  primitive mémorise `sessionIsRemote` : `end()` et `destroy()` rendent le verrou
  sur ce drapeau même si `enabled()` est devenu faux entre-temps. Dès le premier
  `begin()` réseau, l'observation est armée une seule fois et vit jusqu'à
  `destroy()` ; sa lecture initiale est sérialisée avec les mutations du bail.
- **`ReleaseOutcome`.** `releaseLock(resourceId, userId, expectedUpdated?)`
  rend un résultat et ne lève plus. La ligne est lue avant écriture : absent ou
  détenu par un autre → `{ok:true, freed:false}` sans retry ; `updated` divergent
  → `{ok:true, freed:false}` ; succès → `{ok:true, freed:true}` ; réseau/5xx →
  `{ok:false, reason:"network"}` ; 401/403 → `{ok:false, reason:"denied"}` ;
  autre → `{ok:false, reason:"unknown"}`. Un release réussi vide `userId` et
  remet `expiresAt` à l'époque : le record est conservé, pas supprimé.
- **Fin de session.** `end()` ferme d'abord, rend ensuite : génération
  incrémentée, état `idle`, jeton invalidé, heartbeat arrêté et
  `remoteUpdated` consommé avant l'appel réseau ; le `ReleaseOutcome` est rendu à
  l'appelant. Un release lent ou en échec ne laisse jamais la page en état
  « tenue » et ne déclenche aucune reprise.
- **Cible d'un geste discret.** La cible d'un geste discret (ex. assignation de
  date d'une recette) est capturée avant l'`await` de l'acquisition du bail :
  la fermeture de la modale vide l'état d'ouverture immédiatement et l'écriture
  en vol garde sa cible. La fermeture d'une modale appartient à `onClose` : une
  autre modale ouverte pendant l'acquisition n'est pas refermée par le handler.

- **Écriture hors formulaire sur une entité verrouillable** (ex. putaside d'une
  recette vers un event) : lire le verrou d'édition
  (`locksService.getLock`) et refuser si un autre utilisateur le détient
  (`ResourceLockedError`, feedback toast) — sinon le save du formulaire écrase
  l'écriture. Un verrou illisible (réseau) n'empêche pas l'écriture : elle est
  online-only et échouera d'elle-même.

- **Encart de contexte event (éditeur de recette)** :
  [`RecipeEventContextBand.svelte`](../svelte-app/src/lib/components/recipeEdit/RecipeEventContextBand.svelte)
  en tête de formulaire, affiché seulement pour un événement vivant
  (`isEventLiveOrUpcoming` : `proposition`/`confirmed`, `dateEnd` aujourd'hui
  ou plus tard) **et** une recette liée, dans le brouillon ou en persisté ;
  cinq états (persisté × brouillon × présence au menu), dont l'avertissement
  « lié sans menu ». Ancre vers `#recipe-sharing`, libellée « Gérer les
  droits » pour l'auteur et « Voir les droits » sinon. Aucune action d'écriture
  dans l'encart : l'état « lié sans menu » se signale, il ne se répare jamais
  implicitement. Contrat détaillé :
  [`RecipeEventContextBand.test.ts`](../svelte-app/src/lib/components/recipeEdit/__tests__/RecipeEventContextBand.test.ts).
- **Libellés de la gouvernance recette** : « droit d'édition » nomme les
  personnes qui peuvent modifier (auteur, collaborateurs, audience des
  événements liés) ; « ajout au menu » nomme l'usage, sans droit. Les surfaces
  disent « Droits d'édition » et « Ajouter au menu d'un événement » — jamais
  « Partage et modifications », « Éditeurs » ni « Ajouter à un événement ».
  Vocabulaire : [GLOSSARY.md](../GLOSSARY.md) § Recettes — droits et versions.
- **Historique et comparaison** : la section s'intitule « Historique des
  modifications », repliée par défaut, et forme une seule carte : le repli est
  son en-tête, le corps vit derrière un filet, chaque version passée tient sur
  une rangée (« Remplacée le … par … », date relative, action « Comparer » avec
  icône œil). Le panneau de comparaison est un frère redimensionnable du
  contenu (desktop) : une carte de la hauteur de son contenu, plafonnée au
  viewport et scrollable ; plein écran sur mobile. Son en-tête sticky porte le
  badge « Version historique », la date de remplacement, l'auteur et le bouton
  retour. À l'ouverture en desktop, la fenêtre revient au sommet de la fiche
  pour aligner les deux colonnes ; changer de version ramène le panneau à son
  sommet. Les ingrédients différents sont surlignés en jaune pâle ; les
  préparations portent un badge « modifié » sur leur légende. Le revert est
  dans le panneau, jamais dans la liste.

## Écriture hors ligne

- **Refus au geste, pas grisage par défaut** : un handler d'écriture appelle
  `allowWrite()` ([write-guard.svelte.ts](../svelte-app/src/lib/utils/write-guard.svelte.ts))
  en tête. Hors ligne, le geste est refusé avec le toast unique « Connexion
  requise pour enregistrer » et rien n'est écrit. Un bouton `disabled` sans
  explication se confond avec un défaut de droits — et n'est pas focusable
  (plancher WCAG 2.2).
- **Miroir réactif de la connectivité** : le module projette `state.network`
  dans un `$state` pour rester réactif là où la garde est lue dans un
  `$derived`. `presence.status` est une projection réseau pure ; le statut
  affichable qui priorise `expired` est composé dans `StatusBarStore` — la
  garde lit `state.network`, jamais ce statut. Seul `offline` refuse,
  `unreachable` est tenté.
- **Exception : les modes d'édition.** Une carte ou une page qui _entre_ en
  édition grise son entrée quand `isOnline()` est faux, parce que le submit
  serait un échec garanti (`canEdit` / `canUserEdit` des cartes matériel, page
  affiche d'event, autosave d'un document). C'est le seul usage légitime de
  `isOnline()` dans un `$derived`.
- **Exception : marqueur personnel à file dédiée.** Un geste qui ne touche
  qu'à une donnée d'identité — typiquement un favori de recette — n'appelle pas
  `allowWrite()` : l'état local est la source de vérité jusqu'au rejouage, et
  une file idempotente propre au marqueur porte l'opération au retour réseau.
  Ce régime reste hors moteur de sync, sans verrou ni écriture collaborative.
  La convergence est assumée aux points de resynchronisation (boot, login,
  refresh du jeton, TTL), sans signal UI intermédiaire. Il ne s'étend à aucune
  entité partagée (recette, event, matériel, emprunt).
- **Exception : initialisation idempotente d'ouverture.** Un appel d'ouverture
  qui ne fait que lire-ou-créer la ligne de réglages par défaut de l'appelant,
  sans contenu utilisateur et sans écriture si elle existe, n'appelle pas
  `allowWrite()` ; hors ligne il échoue et l'erreur reste inline (état +
  relance), sans toast de refus d'écriture. Instance :
  `TeamBorrowersStore::ensure` (POST `borrower-settings` `ensure`, idempotent
  sur ligne existante) via `TeamBorrowersPanel::refreshAll` et
  `BorrowerLinkModal::runEnsure`.
- **« Hors ligne » = le réseau local, pas le serveur.** `isOnline()` lit
  l'évidence réseau de `presence` (propriétaire unique de la connectivité,
  cf. [GLOSSARY.md](../GLOSSARY.md) § Connectivité). Un serveur injoignable ne
  bloque pas le geste : l'écriture est tentée — l'évidence peut être périmée,
  et l'écriture est la meilleure sonde ; l'échec est couvert par le rollback du
  moteur et le canal d'erreur d'action.
- **La règle n'est pas imposée par le moteur.** `pb-collection` reste hors de
  la garde (ADR 0009 — hors ligne en lecture seule) : un handler oublieux n'est pas bloqué
  structurellement — il écrit en optimiste, échoue et rollbacke. C'est une
  **politesse d'UX, pas un invariant de données** : elle vit au geste, où le
  message tombe au bon moment. Le filet d'un oubli est le rollback + le test
  composant exigé par la doctrine de test (`docs/svelte-app-testing.md`).

## Actions navbar

- Le header de page porte les **actions locales** (L3) ; la navbar garde les
  actions globales et persistantes (enregistrer, exporter, imprimer). Le
  contenu porte les actions de contenu. Voir § Header de page.
- **Une source par surface, avec repli.** La page déclare `actions` pour le
  header (≥ 1024 px) et, quand le mobile doit différer, `dockActions` pour la
  barre basse (< 1024 px, § Chrome bas). Sans `dockActions`, la barre reprend
  `actions` : une page qui ne diverge pas n'a rien à changer. Chaque surface a
  sa source ; le handler reste unique, mais un même bouton peut apparaître
  dans les deux snippets (header et barre).
- **Garde d'estampille aux deux surfaces.** `NavBarStore.setConfig` estampille
  la config avec le chemin courant ; `actions`, `dockActions` et `dockSearch`
  restent indisponibles tant que l'estampille diffère du chemin poussé par la
  coquille (`setCurrentPath`). Une config périmée ne rend rien, ni dans le
  header ni dans la barre. Le header ne lit jamais `dockActions` ; la barre
  passe par `navBarStore.dockActions`, repli inclus.
- **Une source seulement si elle rend une action visible.** Une page ne pose
  `actions` (ou `dockActions`) que si son snippet produirait au moins un item
  rendu (compte authentifié, fiche chargée…). La barre se décide sur la
  présence de la source, pas sur son contenu : un snippet conditionnel vide
  monte une barre vide.
- Ordre stable : panneau contextuel s'il existe, bouton « Inviter » sur une
  page d'événement (§ Chrome bas), puis actions contextuelles/export à gauche,
  action primaire à droite.
- **Libellé visible pour les actions qui engagent** : créer, enregistrer,
  valider, dupliquer, annuler. En header comme en barre, elles gardent icône +
  texte.
- **Icône seule nommée pour les utilitaires et les déclencheurs de panneau** :
  exporter, imprimer, bascule de vue, favori, « Plus d'actions ». Le nom
  accessible (`aria-label` nominatif) est obligatoire ; un tooltip ne le
  remplace pas. Une bascule porte en plus `aria-pressed`. Le tooltip est
  requis sur ces contrôles des chromes : `top` dans la barre basse, `bottom`
  dans le header (invariant 11, § Surfaces et profondeur).
- **Le marqueur `data-dock-icon` porte la distinction.** La page le pose sur le
  bouton utilitaire (ou sur le `<summary>` d'un `ActionMenu` via sa prop
  `triggerAttrs`) ; seule la portée `.page-action-dock` l'interprète (§ Chrome
  bas). Le même snippet reste libellé dans le header : le marqueur décrit la
  barre, pas l'action. Le libellé à masquer doit être un `<span>` enfant direct
  du bouton marqué (règle `.page-action-dock [data-dock-icon] > span`).
- Menus d'action : `ActionMenu` (§ Menus d'actions). En barre, le burger
  s'ouvre **vers le haut**, ancré au bord droit — règle du conteneur de barre ;
  un menu ancré à son déclencheur demande `anchor="trigger"` (fiche recette).
- **Export et impression : trois types de surface.** Le jeu d'actions se déduit
  de l'archétype de la page, pas du domaine :
  - **liste ou fiche de lecture** — export texte, plus CSV pour les tableaux,
    et impression quand la page est construite pour le papier
    (`EventProductsPage`, `EventMaterielPage`, fiche recette, pages de lecture
    de document `EventDocumentPage` / `TeamDocumentPage` : export Markdown +
    `PrintButton`, boutons `print:hidden` et bordure `print:border-0` sur
    l'aperçu) ; l'onglet
    Recettes d'un événement (`EventRecipesPage`) expose l'export Markdown (et
    chaque carte, celui de son occurrence) en plus de l'impression, sur le même
    périmètre filtré ; le catalogue recettes ne porte ni l'un ni l'autre
    (décisions produit) ;
  - **livrable visuel** — impression seule, un export texte n'aurait pas
    d'usage (`EventPosterPage`, « Imprimer tout ») ;
  - **formulaire ou éditeur** — export de secours seul (Markdown), l'objet
    édité n'est pas un document à distribuer (`EditDocumentPage`,
    `EventDocumentEditPage`, `LoanEditPage`, plan de menus d'`EventEditPage`).
- **Utilitaires du header : cercles `secondary` icône-seule.** Exporter et
  imprimer sont partout des cercles `btn btn-soft btn-secondary
  border-secondary/40 btn-circle btn-sm`, `aria-label` nominatif + tooltip
  `bottom` : `ExportButton` en mode `iconOnly` (export isolé), `ExportMenu` en
  mode `iconOnly` (menu d'export), `PrintButton` (impression). La peau est une
  seule constante (`header-utility.ts`) : export et impression ne divergent
  jamais. L'accent plein reste aux actions qui engagent (Créer, Enregistrer,
  Valider, Modifier). Dans la barre mobile, l'export garde sa variante
  `outline` `primary` via `dockIcon` (l'accent y reste au CTA) et vit dans
  l'overflow du burger. Les pages d'édition composent leurs deux surfaces par
  un snippet commun `pageActions(surface)` : `header` rend le cercle, `dock`
  le bouton marqué.
- **Feedback et libellés d'export.** `downloadFile` est le seul écrivain du
  toast de fichier : le message porte le nom et l'issue réelle (`Fichier
  « <nom> » partagé` / `téléchargé`) ; une annulation n'affiche rien. Pour un
  lien, `copyLink` est la source unique du toast de copie (succès ou échec),
  utilisée par le bouton Copier et par le repli de `shareLink` ; la feuille
  native, elle, ne notifie pas. Les appelants ne composent aucun message. Libellés : menu du header
  `Texte (Markdown)` / `CSV (Excel)` ; menu de la barre `Exporter en Markdown`
  / `Exporter en CSV (Excel)` — préfixé, le menu y cohabite avec « Imprimer »
  et les ajouts.
- Spinner sur le primaire en cours (`loading loading-sm loading-spinner`).
- Cibles tactiles : ≥ 24 px CSS (plancher WCAG 2.2 AA), 44 px visés ; les items
  marqués de la barre sont des carrés de 44 px. `gap-2` minimum entre cibles
  adjacentes.

## Responsive

- **Bascule du chrome à `lg` (1024 px)** : au-dessus, le header porte
  `actions` ; en dessous, la barre basse rend `dockActions` (ou `actions` par
  repli, § Actions navbar). C'est le seuil du panneau latéral
  (`globalState.isDesktop`, aside ↔ drawer) : un seul seuil pour le chrome,
  sans zone morte où le drawer existerait sans déclencheur. Le menu utilisateur
  reste dans le header à toutes les largeurs. La bascule est une affaire de
  classes CSS (`lg:flex` / `lg:hidden`), pas de `globalState.isMobile` —
  réservé aux comportements, jamais au placement.
- **La barre d'actions basse est une surface de chrome autorisée** : un geste
  peut entrer par elle — action de navbar, déclencheur de panneau, invitation,
  recherche, bascule de vue, favori, overflow. Hors ces gestes, la densité du
  header mobile reste figée : un nouveau geste passe par le contenu (bouton
  `PageBack` dans la rangée du titre, CTA dans la page).
- Le dropdown contextuel central (onglets event, section matos) est un
  sélecteur de section, pas un geste de retour.

## Impression

La table de vérité du média papier est le bloc `@media print` de
`svelte-app/src/app.css` : les cartes doivent se fragmenter entre pages, et
Chromium ne coupe pas proprement un conteneur `grid`. La règle y neutralise
donc **tout `.grid`** en `display: block !important` (avec `overflow: visible`
partout et `min-height: 0` sur les écrans pleins).

La marge papier vient de `@page { margin: 1cm }` : c'est la seule marge de
haut de page. Le cadre `PageContent` annule tout son padding en impression
(`print:pt-0 print:px-0 print:pb-0`) et la carte annule le `padding-top` de son
`card-body` (`print:pt-0`) — le `padding-top` d'un bloc n'apparaissant qu'au
premier fragment, sans cela la première page démarre plus bas que les
suivantes. Aucune règle du bloc `@media print` ne doit surcharger un espacement
d'utilité Tailwind en `!important` : c'est ainsi que `.space-y-10 > * + *`
imposait 40 px de marge haute à la première carte, contre le `print:space-y-0`
demandé par la page.

Conséquences pour une mise en page imprimée :

- Une colonne en `grid` s'empile en impression : ses `print:grid-cols-*` et
  `print:col-span-*` sont du CSS mort. Une mise en page à colonnes qui doit
  survivre à l'impression passe par `flex` — `print:flex-row` et largeurs
  `print:w-<fraction>` — comme la carte recette d'event (`EventRecipeCard`) et
  la fiche recette (`RecipeDetailPage`).
- Une ligne à deux champs côte à côte (« nom : quantité ») se pose en `flex
  flex-wrap` : nom `min-w-0` (bloc `flex min-w-0 flex-wrap`, libellé
  `truncate`), quantité `min-w-0 flex-auto` — sa base `auto` la fait passer
  sous le nom quand la ligne ne tient plus (`flex-1`, base 0, la laisse sur
  la même ligne et l'écrase). Jamais en `grid grid-cols-[auto_1fr]` : cf.
  `RecipeIngredientsList`. Les `fieldset` d'une colonne portent `min-w-0`
  (`Fieldset.svelte`) : leur `min-width: min-content` par défaut les élargit
  au-delà de la colonne au lieu de rétrécir.
- `print:hidden` retire ce qui n'a pas de sens sur papier (chrome, actions,
  surfaces interactives) ; `print-only` fait l'inverse. `print-xs`,
  `print-xxs`, `print-sm` réduisent un sous-arbre par `zoom`.
- **Le papier n'imprime que le DOM monté.** Une liste en pagination
  progressive (lazy loading par sentinelle, `slice(0, currentPage * pageSize)`)
  ne livre à `window.print()` que la tranche visible à l'écran : un geste
  d'impression doit d'abord monter tout le périmètre filtré, puis replier.
  Motif : `EventRecipesPage` — un drapeau `printExpanded` qui élargit la
  dérivation rendue, `await tick()` avant `window.print()`, repli sur
  `afterprint`. Le périmètre imprimé égale alors celui de l'export Markdown
  (même sélection filtrée).
- La marge papier vient de `@page { margin: 1cm }` : c'est la seule marge de
  haut de page. Le cadre `PageContent` annule tout son padding en impression
  (`print:pt-0 print:px-0 print:pb-0`) et la carte annule le `padding-top` de
  son `card-body` (`print:pt-0`) — le `padding-top` d'un bloc n'apparaissant
  qu'au premier fragment, sans cela la première page démarre plus bas que les
  suivantes. Aucune règle du bloc `@media print` ne doit surcharger un
  espacement d'utilité Tailwind en `!important` : c'est ainsi que
  `.space-y-10 > * + *` imposait 40 px de marge haute à la première carte,
  contre le `print:space-y-0` demandé par la page.

## Icône + texte (alignement optique)

Dans un bloc `flex items-center`, l'icône et le texte sont centrés sur le
centre de leurs **boîtes**. Avec un leading serré (`text-sm`, dont le
leading par défaut est 1.25), le centre visuel des minuscules se trouve
2–3 px au-dessus du centre de la line-box : l'icône paraît alors plus basse
que le texte. Avec un leading généreux (`text-base` à 1.5, ou le padding
vertical d'un bouton), le demi-interligne recentre le glyphe et le problème
disparaît.

Règle pour les rangées compactes (icône ≤ 14 px, texte `text-sm` ou moins,
leading ≤ 1.25) : passer l'icône en `size={14}` et ajouter
`-translate-y-0.5` (2 px). Ne pas compter sur `align-middle` : il aligne sur le
milieu de la x-height et varie selon la police.

Si la rangée devient multiligne ou que le leading est relevé (≥ 1.5),
retirer le nudge. Les icônes ≥ 16 px à côté de `text-sm` ne sont
généralement pas concernées (pas de nudge, à valider à l'œil).

## Chrome bas (barre d'actions mobile)

Sous `lg` (1024 px), la barre rend les actions de la navbar, le déclencheur de
panneau et, sur une page d'événement, le bouton d'invitation. Elle est montée
par la coquille
([`PageActionDock`](../svelte-app/src/lib/components/ui/PageActionDock.svelte)),
**sœur** du conteneur de contenu : jamais dans le header, qui est transformé et
masqué au scroll (un descendant `fixed` y serait positionné relativement).

**Modale jamais dans le chrome.** Un composant rendu par un snippet
`actions`/`dockActions` ne porte pas de modale : `ModalContainer` rend toujours
son `<div class="modal">` (même fermé), qui devient alors enfant direct du
header ou de `.page-action-dock__actions` — les règles du dock
(`> :global(:not(.btn))` : `flex`, `align-items: stretch`, `gap`) s'appliquent à
lui et le contexte d'empilement `z-40` de la barre l'emporte sur le `z-index`
local de la modale (sous le header `z-1000`). Le bouton déclencheur vit dans le
snippet ; l'état d'ouverture et la modale vivent au niveau de la page ou du
panneau.

**Contrat de config.** `NavBarStore` porte trois clés lues par la barre :
`actions` (header), `dockActions` (barre, repli `?? actions`) et `dockSearch`
(recherche intégrée). Toutes passent par la même garde d'estampille de chemin
(§ Actions navbar). Il n'y a plus de mode de rendu (`dockMode` supprimé) : la
barre est toujours pleine. Le header ne lit que `actions`. La page compose le
contenu ; la barre le positionne.

**Ce que la barre rend.** Aucune source (ni panneau, ni invitation, ni
recherche, ni action) → rien. Sinon, dans l'ordre : déclencheur de panneau,
bouton « Inviter » quand un éditeur est enregistré pour l'événement courant,
magnifier si `dockSearch`, puis le snippet `dockActions`. La barre est toujours
pleine largeur, ses items libellés se partagent la place, le primaire reste à
droite et l'overflow se pousse au bord droit. Panneau seul (sans invitation,
action ni recherche) → déclencheur compact à gauche, libellé visible : c'est sa
seule matière, un item unique pleine largeur se lirait comme un CTA.

**Hiérarchie des items.** Les `.btn` du snippet sont normalisés en colonne
icône + libellé, cible ≥ 44 px. Un item marqué `data-dock-icon` devient un
carré de 44 px, libellé masqué au visuel, nom accessible conservé ; la règle
vit dans la portée `.page-action-dock`, le header garde donc son libellé. Un
item icône seule (marqué ou non) porte le tooltip `top` (invariant 11). Le
déclencheur de panneau est une icône nommée dans la barre pleine ; la variante
panneau seul (`--panel`) garde son libellé. Effet transversal assumé : toute
page avec panneau (`EventEditPage`, `EventCreatePage`, `RecipesListPage`,
`LoansPage`, `MaterielPage`, `LoanEditPage`) affiche un déclencheur icône.
`role="toolbar"` nomme la barre mais n'implémente pas la navigation aux
flèches : les items restent tabbables dans l'ordre DOM (panneau → invitation →
recherche → actions).

**Menu d'overflow.** La barre ne fournit pas de primitive d'overflow : la page
compose son `ActionMenu` (`label="Plus d'actions"`) **dans `dockActions`**, et
la barre le pousse **au bord droit** — c'est toujours le dernier item. Le
déclencheur porte le marqueur `data-dock-overflow` via `ActionMenu.triggerAttrs`
(`triggerAttrs={{ "data-dock-icon": "", "data-dock-overflow": "" }}`) ; la barre
l'aligne à droite (`margin-inline-start: auto`) et le traite en carré
(`summary[data-dock-icon]`). Le menu **vit dans le top layer** via la Popover
API (attribut `popover="manual"`, piloté par `showPopover()`/`hidePopover()` à
l'ouverture) : il passe **au-dessus** des flottants `z-30` (ScrollToTop,
`StatusBar`, chip de filtres) sans élever le `z` de la barre. Il est ancré
**au bord droit de l'écran et ouvert vers le haut**
(`position: fixed; right: 0.5rem; bottom: calc(var(--dock-h) + 0.25rem)`,
`max-width: calc(100vw - 1rem)`) : toujours entièrement visible, quel que soit
l'emplacement du déclencheur. `dismissable` garde la fermeture au clic extérieur
et à Échap, avec retour du focus au `<summary>`. Le header desktop garde son
`dropdown-end` relatif et ouvre vers le bas. Les entrées du menu restent
libellées. L'impression des pages utilitaires et de la fiche recette vit dans
cet overflow ; le header desktop garde son bouton. Le menu peut aussi porter les
actions secondaires de page : ajout d'item et import d'équipe sur
Matériel — l'ajout de matériel a sa voie unique dans la rangée principale. Les pages d'édition font l'inverse : l'export est une icône seule dans
la barre, le libellé reste dans le header.

**Primaire collé à l'overflow.** Une page qui porte à la fois une action
primaire et le burger marque son primaire `data-dock-primary` (via
`ActionMenu.triggerAttrs`, à côté de `data-dock-icon`). La barre pose alors
l'espace libre **avant** lui (`margin-inline-start: auto`) et neutralise le
`margin-inline-start: auto` du burger qui le suit : l'accent reste collé à
l'overflow au bord droit au lieu de flotter au milieu du dock. Rangée de la
fiche recette : `[Favori][Partager] … [Modifier][⋮]`. Sans primaire marqué,
l'overflow reste seul poussé au bord droit.

Sur la page Matériel, l'ajout d'item passe par la rangée « Ajouter du matériel »
en haut de page — doublée sur mobile par l'action de dock « Ajouter matériel »
— et l'overflow ne porte plus d'action « Catalogue » séparée : la modale unique
couvre les deux.

**Ancrage au déclencheur (`anchor="trigger"`).** `ActionMenu` sait poser son
menu en top layer au déclencheur plutôt qu'au bord droit : `anchor="trigger"`
active le popover et un attachment
([`popover-anchor`](../svelte-app/src/lib/attachments/popover-anchor.svelte.ts))
qui mesure le `<summary>` et le menu au rAF suivant `showPopover()`, puis
applique `position: fixed` avec les coordonnées dérivées de
[`popover-position`](../svelte-app/src/lib/utils/popover-position.ts) —
alignement `start`, clamp horizontal à la marge de la fenêtre, flip vertical
vers le bas quand le haut manque de place. Un `resize` remesure. Le menu porte
alors `data-dock-anchor="trigger"` et la barre ne lui applique plus l'ancrage
bord droit (réservé à `summary[data-dock-overflow]`) ; seul le
`max-width: calc(100vw - 1rem)` reste commun. Usage : le menu « Modifier » de
la fiche recette.

**Invitation partagée.** Le bouton « Inviter » est un **slot transverse**, pas
une action de page : `EventLayout` l'enregistre une fois pour toute la branche
`/event/:id` dans `eventShareStore` (id d'événement, droit d'édition, identité
de session), la barre le lit et la modale en tire son contenu. Aucune page
d'événement ne le monte, et aucune route hors `/event/:id` ne l'affiche
(l'invitation des membres d'une équipe, sur le dashboard, est un autre geste).
Rendu : icône `UserPlus` seule, `aria-label="Inviter"`, `data-dock-icon` (carré
de 44 px, libellé masqué par la règle de barre), placé après le déclencheur de
panneau et avant le magnifier ; le mode recherche remplace tout le dock, bouton
compris. Garde : le bouton n'existe que si `canUserEditEvent(eventId,
globalState.userId || "")` est vrai — créer le lien est une écriture — et
l'ouverture de la modale est un no-op sans ce droit. La modale
(`ModalContainer` `md`, titre « Inviter ») porte une alerte info qui explique à
quoi sert le lien, le ou les liens `/join/<linkId>` avec **Copier** et
**Partager**, et les états de chargement et d'erreur ; elle recharge à chaque
ouverture (le lien est créé à la première demande) et **ne régénère rien** —
aucune surface de régénération n'est active. L'explication, les liens, la copie
et le partage sont l'implémentation unique `ShareLinkBlock`, réutilisée telle
quelle par le fieldset « Lien de partage » des réglages d'édition ; Copier et
Partager délèguent leurs toasts à `copyLink` / `shareLink`, aucun composant n'en
compose.

**Recherche intégrée au dock.** `dockSearch: { placeholder, ariaLabel?, value:
() => string, onInput: (value) => void }`. La barre rend le magnifier (nommé
`ariaLabel ?? "Rechercher"`, marqué `data-dock-icon`) et possède un **mode
recherche** : un tap **remplace** le contenu du dock par
`[←][ListSearchInput][X]`, à la même hauteur (`--dock-h` inchangé), et
focalise l'input. Le bouton `←` (icône `ArrowLeft`, nommé « Quitter la
recherche ») revient au dock normal **en conservant la requête** (la liste
reste filtrée) et rend le focus au magnifier ; **Échap** fait de même. Le **X**
de `ListSearchInput` (`data-action="clear-search"`) efface la saisie en restant
en mode recherche. Le mode se referme **à la navigation**
(`navBarStore.currentPath`), y compris de page à recherche vers page à recherche
où le transitoire `undefined` du store n'est pas observable, et quand
`dockSearch` disparaît. Quand la requête est non vide, le magnifier porte
`aria-pressed="true"` et `btn-active` : la recherche active reste découvrable
après un `←`. L'état appartient à la page — store ou `$state` — déjà partagé
avec la recherche du contenu (Produits, Matériel, Recettes, Documents) ; sur
Produits, l'ancien input inline mobile a disparu au profit de ce mode, une
seule source.

**Chip de filtres actifs** (`ActiveFiltersIndicator`, générique). Sous `lg`
uniquement (`lg:hidden`), le chip flottant s'ancre en bas à gauche, juste
au-dessus du déclencheur Filtres qu'il commente (`bottom: calc(var(--dock-h) +
0.5rem)`) ; il liste les libellés des filtres actifs (deux premiers puis
« ... ») et porte le reset. À partir de `lg`, le panneau latéral visible (ou la
rangée de chips du contenu) tient lieu d'indicateur : une page qui garde une
rangée de chips la masque sous `lg` (`max-lg:hidden`) pour ne pas doubler le
chip. Sur Produits, une recherche active remplace les filtres dans le chip et
son reset efface d'abord la recherche, sinon les filtres ; les autres pages
masquent leurs chips pendant la recherche et leur reset vide les filtres. Pas
de badge de comptage sur le déclencheur : le chip est l'indicateur.

**Bascule de vue** (page Produits). L'état `viewMode` (`"card"` | `"compact"`)
vit dans la page et le composant de liste le reçoit en liaison ; la barre et le
contenu lisent le même état, sans second `$state` dans la barre. La bascule du
contenu reste visible au-dessus de `lg` ; sous `lg`, elle est masquée
(`max-lg:hidden`) et seule celle de la barre agit — jamais deux bascules. L'item
est un toggle marqué : `aria-pressed` vrai en vue compacte, icône du mode
courant, nom accessible qui annonce l'action (« Passer en vue compacte » /
« Passer en vue cartes »).

**Favori et menu Modifier de la fiche recette.** `FavoriteToggle` est une
implémentation montée deux fois : dans le contenu (`class="max-lg:hidden"`) et
dans la barre. Même `favoritesStore` (`has`/`toggle`), donc même état ; une
seule instance est visible par surface. Le bouton conserve
`data-role="favorite-toggle"`, `aria-pressed` et son nom accessible sur les deux
montages. Dans `dockActions`, l'ordre est
`[Favori] [Modifier ▾] [Partager] [⋮]` : le favori en tête, le carré
« Modifier » (`ActionMenu` marqué `data-dock-icon`, menu `anchor="trigger"`),
le partage du lien neutre en carré icône, puis le burger ; export Markdown et
impression vivent dans l'overflow en dernier (donc au bord droit). Le header
desktop expose **Export** et **Imprimer** en cercles `secondary` soft
icône-seule (`aria-label` + tooltip `bottom`) et **Modifier** en menu accent
plein (crayon + libellé + chevron) : l'export n'est pas réservé au mobile ; le
partage du lien,
lui, reste dans la barre mobile (décision produit).

**Exception fiche recette — menu « Modifier ».** Les actions d'écriture de la
fiche tiennent dans un menu unique au lieu de boutons libellés : « Éditer la
recette » et « Créer une version alternative » quand `canEditRecipe` est vrai ;
sinon un hint `text-xs` (« Vous n'avez pas les droits d'édition de cette
recette. ») puis « Créer une version alternative ». Le déclencheur garde le
même crayon dans les deux branches et sur les deux surfaces — jamais
`createdBy` seul, la garde reste `canEditRecipe` (auteur, collaborateurs
`permissionWrite`, participants de l'event lié). « Modifier » est le seul accent
plein du header ; export et impression y sont des cercles `secondary` soft
icône-seule (`aria-label` + tooltip `bottom`), sans le libellé « Exporter en
Markdown ».

**Jeton `--dock-h`.** Offset d'exécution, pas un token de thème : déclaré dans
le `:root` hors `@layer` d'[`app.css`](../svelte-app/src/app.css), `0px` par
défaut, porté à `calc(4rem + env(safe-area-inset-bottom))` par
`:root:has(.page-action-dock)` **sous `@media screen and (width < 64rem)`**.
La barre reste montée en desktop (masquée par `lg:hidden`) et `:has()` matche
le DOM, pas la visibilité : hors de cette plage le jeton doit rester nul. À
l'impression aussi, la barre étant `print:hidden`. Un élément qui flotte en bas
lit le jeton ; il n'invente pas de hauteur.

| Élément ancré en bas | Offset |
| --- | --- |
| contenu de page (`PageContent` par défaut) | `pb-[calc(5rem+var(--dock-h))]` |
| page à padding propre (ex. `RecipeCreatePage`) | même expression, à parité |
| `ScrollToTopButton` | `bottom-[calc(var(--dock-h)+2.25rem)]` |
| `ActiveFiltersIndicator` | `bottom-[calc(var(--dock-h)+0.5rem)]` |
| `StatusBar` | `bottom-[calc(var(--dock-h)+0.25rem)]` |
| toasts ancrés en bas | `--toast-y: calc(-1 * var(--dock-h))` sur `.toast.toast-bottom` |

`ScrollToTopButton` et `StatusBar` partagent le bord droit : le premier se pose
au-dessus du second (≈ 1,75 rem de haut), d'où `+2.25rem` — le minimum qui
dégage `StatusBar` (0,25 rem de marge). `ActiveFiltersIndicator` borne le côté
gauche, près du dock. Ces deux valeurs sont à confirmer au click-through.

`toast-top` et `toast-middle` ne lisent pas le jeton. Les panneaux (aside,
drawers) gardent leur padding interne : la barre recouvre la fenêtre, pas le
flux qui la compense.

**Zone sûre.** `index.html` porte `viewport-fit=cover` — sans lui,
`env(safe-area-inset-bottom)` vaut 0 et la barre passe sous l'indicateur home.
La barre ajoute elle-même `env()` à son `padding-bottom` interne ; le jeton la
compte une seule fois pour tout ce qui flotte au-dessus.

**Clavier mobile.** Le meta viewport porte aussi
`interactive-widget=resizes-content` : à clavier ouvert, la fenêtre de mise en
page se redimensionne et les surfaces `fixed` du bas (barre, mode recherche)
remontent au-dessus du clavier, sans défilement de secours. L'input du mode
recherche reste donc atteignable au pouce.

**Échelle z.** Contenu < flottants (`z-30`) < barre (`z-40`) et panneau latéral
desktop (`ResizableSidePanel`, `z-40`) < drawer du panneau latéral (`z-50`) <
header (`z-1000`) < toasts (`z-1050`) < drawers de contenu (`z-1060`). Les trois flottants du bas (`ScrollToTopButton`,
`StatusBar`, chip de filtres) restent **sous** la barre : leurs offsets les
posent au-dessus d'elle. Le drawer du panneau (`LeftPanel`) reste un chrome de
barre, pas un drawer de contenu : il vit au-dessus de la barre. La barre passe
sous les toasts et sous tout drawer ouvert, jamais au-dessus. Le mode
recherche vit dans le dock (`z-40`), même hauteur. Le menu d'overflow et le
tooltip vivent dans le **top layer** (Popover API) : au-dessus des flottants,
de la barre et des toasts, **sans** changer le `z` de la barre. Ils sont
transitoires : un `pointerdown` ouvre le drawer et masque le tooltip dans le
même geste (`docs/ui-conventions.md`, invariant 11).

**Cycle de vie.** La config d'actions est estampillée par le chemin courant
(`NavBarStore.setCurrentPath`, poussée par la coquille en `$effect.pre`) : une
action d'une page précédente n'est jamais rendue, sur aucune des deux sources.
Le mode recherche se referme au changement de chemin
(`navBarStore.currentPath`), même quand la page d'arrivée rouvre aussitôt un
`dockSearch`, et quand `dockSearch` disparaît. Le déclencheur de panneau
est porté par `LeftPanel` — enregistré au montage, cleanup au démontage, jeton
anti-course — et le focus lui revient à la fermeture du drawer. Une page ne pose
`actions` ou `dockActions` que si sa source rend au moins une action visible : la
barre ne mesure pas le contenu rendu et ne doit donc jamais recevoir une source
conditionnelle vide.

**Impression.** La barre n'existe pas à l'impression (`print:hidden`) et
`--dock-h` y reste nul : le contenu ne réserve pas de vide pour une surface
absente. Les actions d'impression restent accessibles sur mobile via l'overflow,
mais l'aperçu ne montre ni barre ni menu.

## Surfaces et profondeur

Repère, pas dogme : les écrans ont été construits au fil de l'eau et plusieurs
langages de surfaces coexistent. Ce qui suit fixe les **invariants mesurables**
(une violation se démontre) et une **table de décision** pour le reste. Source
des arbitrages : prototype jetable, branche `proto/ui-surfaces` (spécimens
fiche / liste / formulaire / fieldset / accordéon / bloc d'action).

### Vocabulaire

| Niveau | Rôle                          | Recette                                                                                             |
| ------ | ----------------------------- | --------------------------------------------------------------------------------------------------- |
| N0     | fond de page                  | `bg-base-200`, posé une seule fois (`App.svelte`) ; une page ne le repose pas                       |
| N1     | objet autonome (carte, fiche) | `bg-base-100/80` + `border-line` + ombre (échelle, invariant 7) + `rounded-box`                     |
| N2     | groupe dans un objet          | `bg-base-200` + `rounded-box` ; `border-line` + `md:border` admis (filet desktop, aplati sous `md`) ; une section N2 passe par `SectionCard` (`ui/SectionCard.svelte`) |
| N3     | rangée                        | `bg-base-100` + `border-line` + `rounded-lg`, sans ombre                                            |

Le `/80` est le défaut de la fiche recette : N0 transparaît sous la carte, qui
se détache par sa teinte autant que par sa bordure. La variante d'instance
`base-200/80` reste pratiquée sur un bloc interne (`EventMaterielForm`), et
l'aplat plein `bg-base-100` sur les cartes de liste : c'est un choix
d'instance, pas une règle de niveau. Les sections du dashboard sont en
`bg-base-200` plein, une seule recette pour toutes.

`border-line` est un jeton `@theme` défini dans
[`app.css`](../svelte-app/src/app.css) (`--color-line: oklch(91% 0.006 38.5)`) :
≈1.28:1 sur `base-100`, ≈1.18:1 sur `base-200`. `border-base-200` est proscrit
(1.06:1 sur une carte : invisible). Le thème sombre n'est pas activé : sa
valeur de `--color-line` reste à définir à son activation (le jeton actuel est
calé pour le thème clair).

`--color-line-strong` (`oklch(84% 0.008 38.5)`, ≈1.60:1 sur `base-100`,
≈1.48:1 sur `base-200`) est réservé à la **frontière de section** quand le N2
s'aplatit en mobile. Il doit se lire avant la marque des rangées
(`border-line` : 1.28), sinon la section passe derrière son propre contenu.
Même statut que `--color-line` pour le thème sombre : non calibré.

### Invariants

1. **`btn-soft` hors `base-100`.** DaisyUI compose son fond sur `base-100` en
   dur (`color-mix(…, var(--color-base-100))`) : sur `base-200` il tombe à
   1.05:1 et perd sa forme. Sur `base-200` et partout ailleurs hors
   `base-100` : `btn` plein ou `btn-outline`.
2. **`base-300` = bloc distinct**, jamais un regroupement. En clair c'est le
   seul cran teinté du thème (blanc chaud), d'où son intérêt pour un bloc
   d'action ou un matériau posé sur `base-100` (`bg-base-300/80` type
   `ProductCard`). En sombre le delta atteint 1.94:1 : à revoir à l'activation
   du thème sombre.
3. **Toute bordure ≥ 1.15:1** sur la surface qui la porte.
4. **`text-xs` / `badge-xs` réservés aux métadonnées** (dates, compteurs) ;
   jamais un titre de section ni un libellé de champ.
5. **Toute classe CSS maison vit dans `@layer components`.** Hors couche, elle
   gagne sur _toutes_ les couches Tailwind, y compris `hover:*` — un
   `.border-line` non-layeré a rendu un survol inopérant, sans erreur.
   **Exception documentée** : daisyUI v5 émet ses styles dans `@layer
utilities` (sous-layer `daisyui.l1…`), qui prime sur `components` quelle que
   soit la spécificité. Une surcharge d'un composant daisyUI (`.input`,
   `.select`, `.textarea`) vit donc dans `@layer utilities` **après** l'import,
   en classe doublée (`.input.input`) — cf. `app.css`.
6. **Rayons par niveau** : surfaces N1/N2 `rounded-box`, rangées N3
   `rounded-lg`, contrôles `rounded-field` ; pas de `rounded-xl` ad hoc sur
   une surface.
7. **Échelle d'ombres** : `shadow-lg` sur l'objet principal de la vue — hero de
   fiche (qui se passe alors de bordure, l'ombre porte la profondeur), grandes
   cartes de contenu ; `shadow-sm` sur les sections secondaires, les N2 et les
   champs. Pas d'ombre sur une rangée en desktop ; exception : rangée sur
   surface plate en mobile (voir table).
8. **Élément cliquable** : flèche `→` persistante + `hover:border-accent/60`.
   Élément non cliquable : ni l'un ni l'autre. Le ring
   (`hover:ring-2 hover:ring-accent/60`) est réservé aux blocs **sans bordure**
   (type `ProductCard`).
9. **Carte cliquable** : au minimum `cursor-pointer` + un effet `hover`
   (bordure accentuée). Si elle contient des actions, la surface d'ouverture est
   un bouton superposé (`absolute inset-0`, nom accessible), les actions passent
   au-dessus en `relative` — jamais `role="button"` sur un conteneur qui porte
   déjà des boutons. Une surface **sans** action imbriquée dont la cible est une
   route est un `<a href>` réel ; le bouton superposé reste réservé aux
   déclencheurs (`ActionRow`).
10. **Icônes `shrink-0`** dans les badges et les boutons : quand le libellé
    passe à la ligne, l'icône garde sa taille et ne se déforme pas.
11. **Tooltip** : un contrôle à icône seule des chromes (navbar, barre basse)
    porte la primitive `tooltip({ text, placement })`
    (`$lib/attachments/tooltip.svelte`) **et** un `aria-label` nominatif. La
    bulle vit en **top layer** (`popover="manual"`, ajoutée au `body`) et
    réutilise la géométrie des menus (`computePopoverPosition`) : alignement
    centré, `offset` 6, marge 8, clamp sur les deux axes et flip. Placement :
    **`top` dans la barre basse**, **`bottom` dans le header**, `left` hors
    chrome (cartes). Le nom accessible reste l'`aria-label` : la bulle est
    `aria-hidden` et `pointer-events: none`, sans `role="tooltip"` ni
    `aria-describedby` (double annonce d'un libellé identique). Intention :
    survol pointeur fin après **300 ms**, focus `:focus-visible` immédiat ;
    masquage sur sortie, blur, Échap, scroll, resize et `pointerdown`/clic ;
    **un seul tooltip à la fois** (singleton module). Pointeur grossier
    (`matchMedia` `(hover: none)`) : aucun tooltip, l'`aria-label` reste seul.
    Pas de `title` natif en double sur un contrôle qui porte un tooltip.
    Primitive pour un `ActionMenu`/`ExportMenu` : prop `tooltipPlacement`.
    La primitive couvre **toutes** les surfaces : plus de `data-tip` ni de
    classe `tooltip-*` dans `src/`. Les tooltips de contenu (non contrôles :
    notes d'allocation, `DateBadge`, bulle d'aide de `Tooltip.svelte`, cartes
    produit) passent par la même primitive, sans `aria-label` — il n'y a pas
    de nom de contrôle à porter ; la bulle reste `aria-hidden`.
12. **Badge de stats** : `badge badge-soft badge-{tone}` + bordure pâle
    explicite `border-{tone}/20`, `whitespace-nowrap`, icône `me-2`, et `grow`
    dans une rangée `flex` — les badges d'une même rangée partagent la largeur
    (`EventStats`).
13. **Dialogue bref jamais plein écran sur mobile** : une confirmation, une
    alerte ou une décision binaire sans saisie reste un dialogue centré
    (`fullscreenOnMobile={false}` et `maxWidth="sm"` sur
    [`ModalContainer`](../svelte-app/src/lib/components/ui/modal/ModalContainer.svelte),
    cas de [`ConfirmModal`](../svelte-app/src/lib/components/ui/ConfirmModal.svelte)).
    Seul le travail de page — formulaire long, liste dense — est plein écran
    sur mobile, via le défaut de `ModalContainer`. En mode dialogue,
    l'en-tête porte une croix à droite y compris sur mobile, pas de chevron
    retour ([`ModalHeader`](../svelte-app/src/lib/components/ui/modal/ModalHeader.svelte)
    avec `presentation="dialog"`, cas de
    [`ConfirmModal`](../svelte-app/src/lib/components/ui/ConfirmModal.svelte)).

### Modale plein écran (`ModalContainer`)

En plein écran mobile, `ModalContainer` pose une grille à trois rangées
`auto 1fr auto` et attend `ModalHeader` + `ModalContent` + `ModalFooter`. Un
enfant unique tombe dans la première rangée (`auto`) : il ne s'étire pas, le
pied ne se colle pas en bas et un grand vide reste sous le contenu. Fournir
les trois enfants, ou un wrapper unique couvrant les trois rangées.

La géométrie plein écran n'est pas surchargeable : `ModalContainer` n'expose
pas de classe fourre-tout pour la boîte. Une hauteur fixe hors plein écran
mobile — la boîte ne varie pas avec son contenu ni avec l'onglet actif, cas de
[`ProductModal`](../svelte-app/src/lib/components/eventProducts/ProductModal.svelte)
avec `h-10/12` — se demande par `heightClass` ; elle est ignorée en plein écran
mobile, où la primitive impose `h-dvh`, et le plafond `85dvh` reste appliqué
par-dessus. En plein écran, seul le contenu décide de son propre débordement.

### Table de décision

| Situation                                                     | Défaut                                                                                                                          | Dévier quand                                                                       |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Objet autonome (liste, fiche)                                 | N1                                                                                                                              | contenu très dense → retirer l'ombre                                               |
| Groupe dans une carte, desktop                                | N2 `base-200`                                                                                                                   | mobile → section + filet                                                           |
| Formulaire en modale                                          | pile de champs indépendants → sections + filets                                                                                 | un groupe solidaire (contrôles + action) → N2                                      |
| Formulaire pleine page                                        | sections + filets                                                                                                               | un groupe est une unité de saisie → N2                                             |
| Panneau latéral / drawer de filtres                           | fieldset **surface** (`bg-base-100`)                                                                                            | panneau déjà `base-100` → filet                                                    |
| Section de fiche (variantes, avis, alternatives, gouvernance) | section N1 arrondie : `rounded-box` + `border-line` + `bg-base-100/80` + `shadow-sm`, header `h3` dans le corps, `print:hidden` | —                                                                                  |
| Conteneur d'interaction (accordéon)                           | bordure franche + fond `base-200`                                                                                               | au premier niveau (posé sur N0) → N1 `base-100` ; jamais la bordure seule (1.05:1) |
| Rangée sur surface plate (mobile)                             | bordure + `shadow-sm` + `space-y-3`                                                                                             | —                                                                                  |
| Rangée cliquable                                              | `border-accent` au survol + flèche                                                                                              | —                                                                                  |
| Surface en mobile                                             | bords retirés (padding réduit, pas de bordure de fieldset) ; section N2 → filet `border-line-strong`, titre `text-base font-semibold`, rythme `gap-10` + `pt-6` | conserver N2 / N3 lisibles par bordure interne                                     |

Un groupe est **solidaire** quand ses contrôles n'ont de sens qu'ensemble —
par exemple email + rôle + bouton d'ajout de l'invitation. Une suite de champs
indépendants (nom, description) reste en sections + filets, quelle que
soit la largeur de la modale.

Le `Fieldset` reste aux formulaires, filtres et leftPanels ; son prop `shadow`
(opt-in, défaut off) allume `shadow-sm` quand il est posé sur une N1, les
leftPanels et filtres restent plats. Depuis le 22-11, `bgClass` est requis à
l'appel : la variante surface / séparateur est toujours explicite.

### Mobile : les bords tombent

Quatre mécanismes retirent le bord des surfaces sur petit écran :

- **padding de page réduit** — `DashboardPage` : `px-1 sm:px-4` ;
- **padding de carte réduit** — `max-sm:card-sm` (`RecipeHeaderForm`,
  `RecipePrepaForm`, `LoanCard`) et `max-sm:card-xs` (`LoanForm`,
  `LoanReturnForm`) ; les deux cartes du dashboard gardent la hauteur de corps
  par défaut et se contentent de `max-sm:px-3`. `card-sm` n'y est plus utilisé :
  il rabaisse aussi `--card-fs` (0.75 rem) et `card-title` (1 rem), donc il écrase
  la hiérarchie au lieu de seulement resserrer le padding ;
- **bordure latérale retirée** — `Fieldset.svelte` : `border-line border-y-2
p-4 md:border`, les côtés n'existent qu'à partir de `md` (le filet haut/bas
  reste) ;
- **creux N2 aplati** — sous `md`, le groupe perd fond, rayon et padding
  (`max-md:bg-transparent max-md:rounded-none max-md:p-0`) et gagne un filet
  en haut (`max-md:border-t max-md:border-line-strong max-md:pt-6`) ; le
  conteneur qui empile les sections prend `max-md:gap-10`, soit 2.5 rem avant
  le filet et 1.5 rem après. Les rangées N3 reprennent `max-md:shadow-sm` et
  l'espacement `space-y-3`. Le seuil suit `globalState.isMobile` (768 px).
  La recette vit dans `SectionCard` (`ui/SectionCard.svelte`), qui porte aussi
  l'en-tête : icône `text-primary size-5`, `h3` en `text-base font-semibold`,
  sous-titre optionnel, actions à droite et pied de section.

C'est un arbitrage assumé sur le **remplissage**, pas sur la **frontière** :
sur une largeur étroite, chaque bord coûte du contenu, donc le fond, le rayon
et le padding du N2 tombent. Mais la teinte ne peut pas reprendre le relais à
l'intérieur d'une carte : mesurées sur le thème clair (`Y ≈ L³`), `base-100/80`
sur `base-200` vaut 1.07, une tuile N2 dans la carte 1.07, une rangée N3 1.02
— soit le plancher de la fenêtre de lisibilité (1.05–1.30). Tout ce qui se lit
là se lit par l'encre. Retirer le filet reviendrait à retirer le seul marqueur
de la section, alors que la rangée garde bordure, ombre et fond : elle passe
devant.

La frontière porte donc trois signaux, dont deux ne coûtent aucune largeur :
le filet `border-line-strong` (≈1.60 sur la carte, au-dessus de la marque des
rangées à 1.28), le delta de taille entre le titre de carte (échelle native du
`h2`, 1.25 rem) et le titre de section (`text-base font-semibold`, 1 rem — et
non `card-title`, qui les égalisait), et un rythme asymétrique de 2.5 rem avant
le filet (`gap-10`) pour 1.5 rem après (`pt-6`) : le titre se rattache à sa
section plus qu'à la précédente.

Conséquence à respecter : en mobile, la hiérarchie s'appuie sur les niveaux
**internes** (filet de section, titre de groupe, bordure N3, `space-y-3`) et
non sur la teinte, qui ne sépare plus rien à ce stade. Le `Fieldset` garde pour
cela un fond explicite (`surface` sur un panneau `base-200`) : sa bordure
latérale ne prend pas le relais sous `md`.

### Fieldset : deux variantes, pas de défaut

`Fieldset.svelte` ne doit **pas** avoir de `bgClass` par défaut : la bonne
valeur dépend du fond du parent.

- **surface** (`bg-base-100`) : dans un panneau `base-200` (filtres, sidebar).
  C'est ce qui sépare le bloc du panneau — effacer ce fond est une régression,
  pas une simplification (`RecipeFilters`).
- **séparateur** (`bg-inherit`) : sur une fiche de consultation opaque, où le
  bloc n'a pas de surface propre et ne doit pas en inventer une.
- **surface translucide** (`bg-base-100`) : sur une N1 `bg-base-100/80`, le
  fieldset redevient opaque pour marquer un cran de hiérarchie au-dessus de la
  carte — c'est le cas de la fiche recette (`RecipePreparation`,
  `RecipeIngredientsList`).

Le composant ne sert plus aux sections de la fiche recette (passées en N1
`rounded-box` à T05) : formulaires, filtres et leftPanels. Son prop `shadow`
(opt-in, défaut `false`) allume `shadow-sm` quand il est posé sur une N1 ; les
leftPanels et filtres restent plats. Le défaut `bgClass = "bg-base-100"` a été
retiré le 22-11 : la prop est requise, chaque appel choisit `bg-base-100`
(surface sur panneau `base-200`) ou `bg-inherit` (séparateur sur fiche).

### Boutons

- `btn-soft` : uniquement sur `base-100`.
- `btn-outline` / `btn` plein : partout ailleurs.
- Un seul CTA plein par zone de barre ; les actions secondaires restent
  `ghost`, `link` ou `outline` (un export ajouté à un header déjà chargé prend
  `outline`, voir § Actions navbar).

### Actions découvrables (`ActionList` / `ActionRow`)

Une action qui a besoin de plus qu'un libellé de bouton — dire ce qu'elle fait
— se rend en rangées groupées. `ActionList` porte la surface : N1
(`bg-base-100/80` + `border-line` + `rounded-box` + `shadow-sm`), séparateurs
`divide-y divide-line`, `overflow-hidden` pour le débordement arrondi.
`ActionRow` porte une intention : icône, titre, description optionnelle
(`line-clamp-2`), flèche `→` persistante en fin de rangée.

- **Variante primaire (`variant="primary"`).** Une rangée qui est l'action
  principale de la page (nouvelle recette, ajout de matériel) se signale au
  repos : bordure `border-primary/40` sur `ActionList`, chip d'icône inversé
  `bg-primary text-primary-content` et flèche `text-primary` persistante sur
  `ActionRow`. Rayon, ombre et séparateurs restent inchangés ; pas de `ring`
  (invariant 8 : réservé aux blocs sans bordure). Une seule rangée primaire
  par page ; des actions de même rang (dashboard) ou une bascule de vue
  restent en `default`.
- **Un geste, une rangée.** Aucune action imbriquée : la surface entière est la
  cible.
- **Sémantique choisie à l'appel.** `href` rend un `<a href>` réel (navigation
  SPA du routeur, ctrl/clic-milieu natifs, nom accessible = titre +
  description) ; `onActivate` rend un bouton superposé `absolute inset-0`,
  nommé par `aria-labelledby`/`aria-describedby` et contenu au-dessus en
  `pointer-events-none` (un `<button>` ne peut pas contenir de bloc). Le
  contenu est un snippet partagé : les deux rendus ne divergent jamais.
- **Liste mixte autorisée.** Liens et déclencheurs cohabitent dans une même
  `ActionList` : le dashboard mêle deux destinations et une modale. La
  séparation link/button appartient à la rangée, jamais à la coque — une coque
  « tout-link » ou « tout-button » ne peut pas rendre ce bloc.
- **Pas de plan de titres.** Le titre de rangée est un texte `font-semibold`,
  pas une `h4` : une liste d'actions ne structure pas le document.
- **Mobile : mêmes rangées**, pleine largeur. L'accordéon de l'ancien
  `ActionCard` — un bouton imbriqué dans un autre — n'existe plus ; la
  description reste visible et la rangée est l'unique cible.
- **Contexte de page : sous le `PageHeader`** (contenu N1), pas dans le slot
  L3, où une rangée de 20 rem concurrence la hiérarchie du titre.

### Menus d'actions

Un menu secondaire (« … ») passe par `ActionMenu.svelte` : `<details>` +
`summary` pour le disclosure, et l'attachement `dismissable` pour fermer au
clic extérieur et sur `Échap`. `Échap` rend le focus au déclencheur ; un clic
extérieur le laisse où l'utilisateur l'a posé. Les entrées reçoivent `close`
du snippet et l'appellent avant leur action. L'attachement est le seam Svelte 5
(`{@attach}`), pas un `$effect` avec listeners ; il est réutilisable seul
(popovers) et ne suppose ni `<details>` ni DaisyUI.

Le déclencheur n'est pas forcément un « … » : `trigger` reçoit un snippet
(avatar du menu utilisateur, libellé d'onglet) et `align` choisit l'ancrage
(`start`, `center`, `end`). Quand le déclencheur porte du texte visible, on
omet `label` — le contenu fait le nom accessible ; `label` est requis pour une
icône seule. L'ancrage se choisit par position, pas par bascule automatique :
un menu centré sous un déclencheur centré (`center`) et un menu de bord droit
(`end`) tiennent à 320 px, alors que `start` et `end` y débordent.

`anchor="trigger"` change de mode : le menu vit en top layer et s'ancre au
`<summary>` (voir § Chrome bas, Ancrage au déclencheur) au lieu de suivre le
`<details>`. Le mode ne change pas le déclencheur : même `trigger`, même
`label`, même `align`.

Le menu d'export est `ExportMenu` : il enveloppe `ActionMenu`, rend les entrées
d'`ExportEntry` (fermeture du menu avant chaque `onSelect`) puis un snippet
`extra` pour les entrées non-export (Imprimer, ajout d'item, import), et choisit
son déclencheur : « Exporter » (icône + texte) sans `label`, le « … »
d'`ActionMenu` avec `label` (menu de barre).

`HeaderNav` consomme ce composant pour ses trois menus ; les autres `.dropdown`
CSS-focus des pages restent à migrer au contact.

### Cartes de choix

`ChoiceCard.svelte` est la primitive d'une option cliquable enc-cardée : la case
(ou le radio) vit dans la carte, le label natif enveloppe l'input et les textes
(focus et clavier gratuits), et un contenu complémentaire (`children`) s'affiche
dans un panneau sous la ligne, **hors du label**.

| État            | Classes                                                                         |
| --------------- | ------------------------------------------------------------------------------- |
| repos, sans ton | `border-base-content/20 bg-base-100`                                            |
| repos, toné     | `bg-{tone}/5 border-{tone}/20`                                                  |
| coché           | `bg-{tone}/10 border-{tone}/40 ring-{tone}/30 ring-2` (ton `primary` si absent) |
| désactivé       | `opacity-50 pointer-events-none`                                                |

Carte : `rounded-box border shadow-sm transition-colors`. L'input garde
`bg-base-100` **au repos seulement** : coché, daisyUI peint le contrôle avec le
ton et la coche reste lisible sur la carte `tone/10`. Tons : `primary`,
`secondary`, `info`, `success`, `warning`, en classes statiques — Tailwind ne
génère jamais une classe interpolée du type `bg-${tone}/10`.

Usage :

- checkbox : `checked` + `onchange={(v) => …}` ;
- radio : `type="radio"`, `checked={selection === id}` +
  `onchange={() => (selection = id)}` — **pas de `bind:group`** traversant le
  composant ; sans `name`, les radios restent des contrôles indépendants (pas de
  navigation par flèches native).

Seams : `data-role="choice-card"`, `data-checked` (`"true"`/`"false"`),
`data-tone` (absent quand `tone` est indéfini).

Une option en carte n'est pas automatiquement un `ChoiceCard` : un groupe radio
compact qui reste une liste d'options (ex. `ManageMemberModal`) garde sa
grammaire locale. La primitive s'impose quand chaque option porte sa propre
surface, un titre, une aide et un état coché visible.

Candidats de migration au contact (ils portent une grammaire proche mais
locale) : bannière de partage event (`EventRecipeShareBanner`), modale de raison
de fork (`ForkReasonModal`), liste radio du modal d'ajout
(`AddRecipeToEventModal`).

### Facettes

Un groupe de facettes multi-sélection suit la grammaire de `FilterChips` :
chip plein = valeur incluse, chip en pointillés = valeur exclue (une sélection
existe), chip soft = aucune contrainte. Une sélection vide vaut « toutes les
valeurs » ; le chip « Tous » y ramène. Ce que cet état neutre signifie
appartient à l'appelant, pas au composant.

### Barre d'actions au-dessus des listes

Une liste qui propose recherche, tri et actions contextuelles les réunit dans
une rangée nue, sans carte ni header dédié (`ListActionBar`, marge `my-4`).
Ordre : recherche, tri, puis slot contextuel à droite ; une dernière ligne porte
les filtres actifs supprimables (`ActiveFilterChips`, avec « Tout effacer »
à partir de deux filtres). Un libellé long est tronqué dans la chip
(`truncate`, libellé complet en `title`). Le compteur de résultats reste **hors** de la barre ;
les facettes et le `leftPanel` ne changent pas de place. Décision produit
post-prototype : dès 2 caractères de recherche, la ligne de chips est masquée
sans modifier les filtres ; elle réapparaît avec le même état sous le seuil.

Sans `leftPanel`, la ligne de chips peut céder sa place à une ligne unique de
filtres togglables (`FilterToggles`, branché via le snippet `filterRow` de la
barre) : toutes les options y restent visibles et activables en `ToggleBadge`
(`badge-secondary` quand coché, en pointillés sinon) — grisées pendant
la recherche plutôt que masquées, « Tout effacer » à partir de deux options
cochées (`DocumentListPage` pour les tags de documents).

Une page sans `ListActionBar` peut rendre les mêmes chips dans son en-tête :
`EventRecipesPage` les dérive de l'URL (`meal`, `recipe`, `ingredient`) ; le
retrait d'une chip n'efface que sa facette et la chip d'une recette porte son
nom d'affichage. Cette rangée est masquée sous `lg` (`max-lg:hidden`), où le
chip flottant prend le relais.

Le tri a deux rendus selon `globalState.isMobile` (768 px) et aucune classe
`sm:` interne : popover custom avec coche sur l'option active en desktop,
`<select>` natif en mobile, flèche de sens à droite dans les deux cas. Le slot
droite est un snippet typé `Snippet<[boolean]>` : la barre ne connaît aucun
domaine. Le prototype jetable est conservé dans l'historique (`402aa2ed`) ;
les composants `ui/` en sont la source durable, sans duplication de classes.

Sur `RecipesListPage`, la rangée de tabs au-dessus de la barre est un choix
unique à cinq options : le type de plat (`?type=`) ou la vue « Favoris »
(icône Bookmark, compte requis, masquée pour un visiteur ; `?favorites=1`).
Cliquer « Favoris » remet le type à vide et inversement — l'exclusivité est
une convention d'UI : la couche de filtrage garde les deux champs orthogonaux
et une URL peut encore les combiner. Le `join` de portée
(Tout / Mes recettes / Mes brouillons) reste dans le slot contextuel de la
barre ; le filtre favoris ne vit ni dans le `leftPanel`, ni dans ce `join`
(pas un 4ᵉ segment : il n'est pas une portée d'auteur).

### Mesurer un écart

Y ≈ L³ (oklch neutre, `a = b = 0`), ratio = (Y₁ + 0.05) / (Y₂ + 0.05). Un
écart de surface vaut 1.05 à 1.30 en clair, 1.20 à 1.94 en sombre. Ces valeurs
ne sont pas des seuils WCAG (elles ne portent pas du texte) : ce sont des
repères de lisibilité, à confronter à l'écran.

### Dette connue

Trois dialectes de surface coexistent encore, à migrer **au contact** plutôt
qu'en passe globale :

- `card` + `border-base-200` sans `border-line` sur les listes — 1.06:1, la
  bordure ne se voit pas ;
- `bg-base-300` en regroupement d'items, là où le canon est N2 ;
- `fieldset` teinté (`bg-base-100/50`) avec légende pastille, là où la variante
  `surface` ou `séparateur` doit être explicite.

### Dashboard

Les trois actions de création sont une `ActionList` unique, une rangée par
action (deux liens et un déclencheur de modale), placée au-dessus de
l'activité.

Le dashboard personnel est une N1 unique
(`DashboardActivityCard`) avec un en-tête `h2` « Vos activités » et un lien
« Mon compte » vers `/dashboard/user` ; ses sections passent par `SectionCard`,
qui rend le `h3` :
événements en pleine largeur, puis une grille deux colonnes : documents
récents, recettes et — pour une identité avec compte (`LatestFavoritesCard`
et `LatestLoansCard`, absentes pour un visiteur) — les réservations de
matériel des équipes de l'utilisateur (retards, en cours et à venir
priorisés, sept maximum, `getUserLoanHighlights`) et les favoris.
`ExternalEventsCard`, `LatestRecipesCard`, `LatestLoansCard`,
`LatestFavoritesCard` et `DocQuickAccess` sont des contenus de section, pas
des cartes. `DocQuickAccess` sans `teamId` liste les
documents de toutes les équipes et affiche le contexte (événement / équipe) en
badge. `EventCard` expose une variante `row` (N3), un mode `compact` pour les
invitations déclinées et suit l'invariant 9 (bouton d'ouverture superposé,
actions au-dessus) ; `DocCard` expose une variante `row`. Leur défaut `card`
reste en place pour les pages listes.

Le titre de carte garde l'échelle native du `h2` (1.25 rem) ; les `h3` de
section prennent `text-base font-semibold` (1 rem) et non `card-title`, qui les
ramenait à la taille du titre de carte — et à 1 rem sous 640 px, où
`card-sm` rabaissait aussi `--card-fs` à 0.75 rem.

La liste d'événements personnelle n'est pas plafonnée : elle est seule sur sa
ligne, donc son volume n'écrase aucune colonne. Le plafonnement reste propre
aux sections qui partagent une rangée (carte équipe).

### Carte équipe (`TeamDashboardCard`)

L'identité d'équipe est un **en-tête N1**, pas une section N2 : nom,
compteur de membres avec quatre noms puis `+N`, bouton **Gérer**
(`btn btn-link text-accent btn-sm`, dans la continuité directe de la liste des
membres — la ligne ne pousse pas le bouton à droite, pas de `ms-auto` ni de
`justify-between`), et description limitée à deux lignes (`line-clamp-2`,
texte complet dans le `title`). L'en-tête porte le lien libellé **Page
publique** (icône Globe + texte) vers `/dashboard/teams/:teamId/page-publique`
— l'ancien engrenage « Paramètres de l'équipe » et le bouton « Inviter » ont
disparu ; « Gérer » ouvre `TeamDetailModal` sur l'onglet Membres. Le nom garde
l'échelle native du `h2` ; les quatre sections (« Événements », « Demandes de
contact », « Matériel », « Documents récents ») passent par `SectionCard`, qui
rend leur `h3` en `text-base font-semibold`.

Sous `md`, les sections s'empilent : chacune perd son fond et gagne le
filet `border-line-strong`, la section prend `pt-6` et le conteneur `gap-10`
(voir § Mobile : les bords tombent).

Le contenu suit un seul axe vertical : **événements en pleine largeur**, puis
**demandes de contact en pleine largeur** (compteur des demandes `new` en
badge sur le titre de la section — jamais sur le déclencheur du dock ni dans
`StatusBar` —, trois dernières demandes avec statut et date, lien « Voir
toutes les demandes » ; états chargement, `RetryNotice` et vide), puis deux
colonnes égales **matériel / documents**. Les listes sont bornées — quatre
événements à venir avec dépliage local (`aria-expanded`), trois passés, trois
actifs + deux retards, trois demandes de contact, cinq documents. Une section
non bornée impose sa hauteur et creuse des vides dans les autres : tout
nouveau contenu de carte équipe arrive avec son plafond et sa sortie
(dépliage ou lien de liste).

`ListEventCard` ne remplace jamais des rangées en cache par un squelette :
celui-ci ne s'affiche que si la liste est vide. Les événements annulés restent
visibles ; leur badge sert d'avertissement.

## Catalogue matériel — tri incitatif main/variantes

Le catalogue matériel est un graphe main + variantes (ADR 0022) : le main est
déclarable (« Gamelle ») et chaque variante le précise (« Gamelle Inox 50L »).
La recherche (`materiel-search`, normalisation par tokens type ingrédients)
tranche les résultats par niveaux — nom exact, puis couverture complète ou
alias exact, puis partiel, puis suggestions de famille, exact-avant-alias
toujours — puis groupe par famille. À l'intérieur d'une famille, le tri est
**contextuel** :

- **Création d'inventaire** (`QuickAddCatalogModal` et ses lignes hors
  catalogue) : les variantes précèdent leur main — on déclare du stock précis.
- **Déclaration de besoin** (`MaterielNameSuggest`, `AddMaterielNeedsModal`) :
  le main précède ses variantes — mieux vaut une gamelle alu 50L que pas de
  gamelle du tout ; le besoin générique reste déclarable et servi par toute
  variante compatible. Les besoins génériques (`four`, `friteuse`) y sont
  proposés au même titre.

Le contextuel ne départage qu'à l'intérieur d'une famille : il n'expulse jamais
toutes les variantes derrière les mains d'autres familles. Un alias — de main
ou de variante (typer « marmite » pour « Gamelle », « fouet électrique » pour
« Batteur ») — est un pont de recherche seulement : il ne crée jamais de
rapprochement besoin↔stock (ADR 0022).

**Besoins génériques.** « Four » et « Friteuse » (`MATERIEL_GENERIC_NEEDS`,
source TS hors collection, `couvre` listant les familles couvertes, ADR 0024)
sont sélectionnables dans les contextes **besoin** : matériel de recette et
déclaration de besoin événement. Dans `AddMaterielNeedsModal`, ils ouvrent une
section « Besoins génériques » dédiée au-dessus des groupes par type ; en
données ils portent `type: "other"`. Ils ne sont jamais proposés en création
d'inventaire d'équipe (`QuickAddCatalogModal`, `MaterielForm`).

**Sélecteur de matériel de recette (`RecipeMaterielSelect`).** Multi-chips
branché sur la recherche en contexte besoin (alias, familles, génériques) ;
la saisie libre « Ajouter “X” » n'est proposée que hors correspondance exacte
(nom normalisé ou alias), qui se choisit dans les suggestions (Entrée l'ajoute) :
une saisie hors catalogue ajoute `{ ref: "", name }`. L'affichage résout le nom
courant de la source ; il n'existe plus de liste locale persistée. Format et
arbitrage : [`pocketbase-flux-metier.md`](pocketbase-flux-metier.md) et ADR 0025.

**Voie d'ajout unique et rattachement.** La page Matériel n'offre qu'une voie
d'ajout — la rangée « Ajouter du matériel », doublée sur mobile par l'action
de dock « Ajouter matériel » — qui ouvre la modale catalogue : l'ancien bouton
« Catalogue » et la création par la fiche (`MaterielForm`) disparaissent. Dans
la modale, un item déjà possédé ne montre que sa quantité ; lieu, description et
type ne sont saisis que pour les créations. Une recherche sans nom catalogue ni
nom d'inventaire exact propose « Créer « <nom> » » (alias exact inclus) : la
ligne hors catalogue créée porte le type de l'entrée catalogue évoquée par son
nom, sinon « other ». Le type reste modifiable par un select compact et n'est
jamais écrasé par une ré-inférence.

Le rattachement au catalogue est inféré à la création par séquence contiguë
la plus longue, puis la plus à gauche, sur le nom complet ou un alias complet
(ADR 0022). Il est visible dans un badge « Catalogue : <nom> », avec un × dont
le retrait est confirmé en expliquant son rôle : l'item est proposé quand un
événement déclare un besoin de cette famille ou de cette variante, et
inversement. Aucune confirmation à la création, aucun réattachement depuis la
fiche ; retoucher le nom recalcule l'inférence après avoir effacé un
détachement manuel. Ce rattachement n'est qu'une écriture de `catalogRef` au
geste : l'appariement runtime reste slug contre slug, sans recherche par alias.

**Suggestions de famille.** Dès qu'un main figure dans les résultats — par
nom ou par alias (typer « réfrigérateur » remonte « Frigo ») — ses variantes
qui n'ont pas matché la requête sont injectées en fin de sa famille, marquées
`family` (badge « famille » sur les autocomplétions `MaterielNameSuggest`),
dans les deux contextes : une suggestion ne passe
jamais devant un vrai match, et le tri incitatif ne joue que pour les matchs
réels. C'est un affichage seul — la matrice de compatibilité besoin↔stock est
inchangée (ADR 0022, amendement recherche du 11-12-2026). Un alias partagé par
plusieurs mains injecte toutes les familles concernées.

**Sources compatibles sous un besoin générique.** Les sources compatibles
(profondeur 1 : variantes du besoin générique, ou générique du besoin précis)
sont séparées des sources exactes dans le modèle de lignes : la modale des
besoins les affiche en sous-ligne repliable informative (« Compatibles :
n»), sans case de réservation — la réservation se joue sur la ligne exacte
de la variante ou du générique, ce qui interdit tout double comptage.

## Aide contextuelle (`InfoCollapse`)

[`InfoCollapse`](../svelte-app/src/lib/components/ui/InfoCollapse.svelte)
porte une aide repliée : un résumé visible, le détail à la demande. Une page
qui gagne une aide suit cette convention.

### Placement et surface

- **Une seule aide de page**, dans `PageContent`, après le header et, le cas
  échéant, la carte de synthèse (titre, stats, onglets, documents) et avant le
  contenu. Si une barre d'actions primaires ouvre le contenu, l'aide se pose
  juste après elle.
- **`variant="page"`** : N1 sans bordure, `bg-base-100`. Elle
  ne doit **jamais** être imprimée : le composant porte `print:hidden`.
- **`variant="inline"`** : N2 `bg-base-200`, sans ombre, pour une aide dans une
  modale ou une section dense (stock, achat groupé).
- Replié par défaut. `defaultOpen` est réservé aux aides inline dont l'enjeu
  justifie l'ouverture immédiate.

### Contenu

- `summary` : une à deux phrases, but de la page + invariant principal.
- Puis des sections `h3` (deux ou trois maximum) et des listes : viser 4 à 8
  puces, plafond 10. Une idée par puce, deux lignes maximum sur desktop, pas de
  liste imbriquée.
- Verbe d'action en tête ; **gras sur la conséquence**, pas sur le libellé du
  contrôle.
- Dernière section « Bon à savoir » pour les droits, l'offline, la synchro et
  les cas limites.
- Au-delà de 10 puces, ce n'est plus une aide : c'est un document.

### Référencer un contrôle

- `kbd` est réservé aux **touches du clavier**.
- [`HelpAction`](../svelte-app/src/lib/components/ui/HelpAction.svelte) est le
  jeton des contrôles cliquables :
  - `label` = libellé **exact** visible du bouton ; ne jamais inventer un
    libellé qui n'existe pas dans l'interface ;
  - bouton icône seule → pas de `label`, la phrase nomme l'action et reste
    compréhensible sans le jeton (ex. « le bouton export [icône] ») ; le jeton
    reprend la forme du bouton (`shape="circle"` pour un `btn-circle`) ;
  - l'icône est décorative (`aria-hidden`), le texte porte le sens.
- Le libellé du jeton est en `text-xs` : c'est une référence, pas un titre de
  section ni un libellé de champ.
- Jamais d'icône nue dans la prose : soit un jeton bordé, soit un mot.

### API

| Prop          | Défaut                             | Rôle                                       |
| ------------- | ---------------------------------- | ------------------------------------------ |
| `variant`     | `"page"`                           | surface N1 ou N2                           |
| `summary`     | —                                  | résumé visible sous le titre               |
| `title`       | `"Aide"` en page, absent en inline | nom visible et nom accessible de la région |
| `defaultOpen` | `false`                            | état initial                               |
| `class`       | —                                  | placement et couleur d'ombre uniquement    |

En usage `inline`, dans une modale ou une section dense : `GroupPurchaseModal`,
`StockManager`.

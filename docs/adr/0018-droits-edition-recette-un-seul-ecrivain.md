# ADR 0018 — Droits d'édition d'une recette : un seul écrivain, l'éditeur, par le save

> Statut : accepté (22-11-2026). Décision exercée : la fiche n'écrit plus de
> droits (`RecipeSharingSummary`), l'éditeur persiste `permissionWrite` et
> `eventIds` au Save après `ensureRecipeInEventMenu`, et le bail reste figé sur
> l'état persisté. Règle opérante : `docs/svelte-app.md` (Conventions, « Droits
> d'édition d'une recette ») et `docs/ui-conventions.md` § Formulaires
> d'édition. Cet ADR ne conserve que l'arbitrage, les alternatives écartées et
> leur coût.

## Contexte

`RecipePermissionsManager` sert deux surfaces aux contrats d'écriture opposés :
la fiche de consultation écrit les droits immédiatement
(`linkRecipeToEvent` / `unlinkRecipeFromEvent`), l'éditeur doit les écrire au
Save. Le même composant porte donc deux modes, et chaque nouvelle règle —
« pas d'écriture immédiate sur l'éditeur », l'encart de contexte, le feedback —
doit réconcilier ces deux contrats. Le mélange a déjà produit un feedback en
avance sur la persistance (toast de succès pour un collaborateur ajouté
localement) et des octrois de droits depuis une page de consultation.

Le domaine distingue deux axes indépendants :

- le **lien recette ↔ événement**, consentement de l'auteur que l'audience de
  l'événement puisse modifier la recette ;
- le **menu d'événement**, usage : la recette figure dans les repas prévus,
  sans conférer de droit.

Le modèle actuel les traite déjà comme indépendants, mais l'UI ne le dit pas
clairement et la fiche écrit le consentement sans Save.

## Décision

1. **La fiche est en lecture seule pour les droits.** Elle montre l'auteur,
   les collaborateurs, les événements liés et l'historique. Elle ne modifie ni
   `permissionWrite` ni `eventIds`.
2. **La fiche peut ajouter une recette au menu d'un événement, immédiatement,
   sans accorder de droit.** C'est l'usage seul. Le modal le dit et oriente
   l'auteur vers l'éditeur ; un non-auteur est orienté vers la création d'une
   version alternative.
3. **L'éditeur est le seul écrivain des droits.** Collaborateurs et liens
   d'événement y sont des champs de brouillon ; le Save de la navbar les
   persiste. Un nouveau lien ajoute l'entrée de menu au Save, avant l'update de
   la recette ; un événement verrouillé annule le Save sans perdre le
   formulaire.
4. **Le lien est un consentement durable, indépendant du menu.** L'UI ne crée
   jamais un lien sans entrée de menu. Le retrait de la recette du menu ne
   révoque pas le lien : seul l'auteur révoque, explicitement, dans l'éditeur.
   L'état « lié sans menu » est signalé comme un avertissement, pas réparé
   implicitement.
5. **La nature du bail est figée sur l'état de partage persisté au chargement.**
   Un lien ou un collaborateur ajouté au brouillon ne rekey pas le bail : il ne
   change pas l'état serveur avant le Save, et un rekey prématuré basculerait
   la page en verrou réseau — et en gate hors ligne — pour une modification non
   enregistrée.

## Alternatives rejetées

- **Garder le composant double-mode (fiche immédiate + éditeur différé)** :
  c'est l'état actuel. Il évite un déplacement de code, mais conserve deux
  contrats d'écriture dans une surface et rend chaque règle nouvelle plus
  coûteuse. Le feedback faux et les octrois depuis la fiche sont déjà observés.
- **Garder la révocation immédiate sur la fiche** : le geste est rare et
  délibéré ; le réserver à l'éditeur coûte une navigation, mais évite qu'une
  page de consultation écrive des droits et supprime le mode immédiat du
  composant.
- **Coupler le lien et le menu (le retrait du menu révoque le lien)** : les
  règles PocketBase ne peuvent pas traverser le JSON `meals` ; il faudrait un
  hook serveur ou une relation dénormalisée. Le retrait du menu est fait par un
  éditeur d'événement qui n'a pas forcément les droits d'auteur de la recette,
  et les gardes `:changed` lui interdisent de changer `eventIds`. Enfin, le
  consentement deviendrait un effet de bord d'une édition de menu, donc
  implicite.
- **Dériver le droit d'édition de la présence au menu, sans consentement** :
  tout ajout au menu par un éditeur d'événement accorderait le droit, alors que
  l'ajout au menu est justement le geste « usage seul ». Le consentement doit
  rester explicite et réservé à l'auteur.
- **Laisser un non-auteur modifier les droits** : les gardes serveur
  `:changed` le refusent ; le chemin prévu est la version alternative, dont le
  créateur devient auteur et configure ses propres droits.

## Conséquences

- Révoquer un droit demande d'ouvrir l'éditeur et d'enregistrer : un pas de
  plus, pour un geste rare et délibéré.
- `RecipePermissionsManager` se scinde en un résumé en lecture (fiche) et un
  formulaire (éditeur + création). `readOnly`, `eventSharingMode`,
  `onUnlinkEvent` et le snippet `history` disparaissent des contrats :
  l'historique devient une section distincte, ouverte sur un panneau de
  comparaison où vit le revert. L'ajout au menu suit l'audience de la règle
  serveur (`createdBy`, `guestUsers`, membre d'équipe), pas seulement
  `getUpcomingEventsForUser()`.
- `unlinkRecipeFromEvent` n'a plus d'appelant UI après le lot ;
  `linkRecipeToEvent` reste pour la création. Les deux orchestrations sont
  auditées avant suppression.
- Le Save de l'éditeur peut échouer sur un événement verrouillé avant l'update :
  le formulaire reste intact, l'auteur retire l'événement ou réessaie.
- L'état « lié sans menu » reste possible (retrait du menu après coup) ; il est
  signalé dans l'éditeur, et l'auteur peut révoquer le lien.
- Une version alternative ne recopie jamais le consentement de sa source
  (`eventIds: []` à la duplication) : son auteur doit configurer ses droits.
- Les tests se scindent : résumé, formulaire, modal menu, modal partage, Save
  (menu puis update), encart.

## Conditions de réouverture

- La fiche a besoin d'une révocation rapide sans passer par l'éditeur.
- L'état « lié sans menu » devient fréquent ou dangereux au point d'exiger une
  révocation automatique (hook serveur ou relation dénormalisée).
- Le schéma ajoute une relation traversable des recettes d'un événement, qui
  permettrait de faire du menu une condition de règle.
- Un non-auteur doit pouvoir partager sans créer de version alternative
  (changement de produit ou de permissions serveur).

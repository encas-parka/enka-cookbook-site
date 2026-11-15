# Spec — Recomposition de `EventCard`

Status: implemented — gate visuel à passer

## Problem Statement

La carte d'événement a trois zones verticales (identité, métadonnées, actions)
alors que les dashboards lui donnent maintenant toute la largeur :

- deux accents `text-primary` concurrents : le nom d'événement et le nom
  d'équipe ;
- deux icônes `Users` pour deux sens différents (équipe, participants) ;
- une ligne de métadonnées entière même quand la largeur permettrait de
  l'inliner ;
- un badge de date qui dépend de `event.date`/des repas pour détecter une
  plage, et qui peut rendre un badge vide ;
- `( requis)` rendu quand `minContrib` est absent (les formulaires valent 1
  par défaut, mais le champ reste nullable en base) ;
- sept boutons `btn-outline` par carte, dont « Éditer » qui cible la même route
  que le clic sur la carte ;
- `role="button"` sur un conteneur qui porte déjà des boutons, avec un
  `onkeydown` qui intercepte `Entrée` sur les actions.

## Solution

1. **L1 fusionnée** : nom, date, statut, équipe, participants et repas dans un
   seul `flex flex-wrap items-center gap-x-4 gap-y-2`. Les métadonnées passent à
   la ligne suivante quand la largeur manque.
2. **Hiérarchie** : le nom d'événement reste `text-primary` ; l'équipe passe en
   `text-base-content/90 font-medium` ; participants `/90`, repas `/70`.
   `UserCheck` distingue les participants de l'équipe (`Users`).
3. **Date robuste** : `dateLabel` utilise `dateStart`/`dateEnd`, puis le premier
   et le dernier `getEventDates(event)` ; le badge n'est rendu que si le libellé
   est non vide.
4. **`minContrib`** : `(N requis)` seulement si la valeur est définie.
5. **Bouton superposé** : la carte n'a plus `role="button"`. Un `<button>`
   `absolute inset-0 z-0` porte l'ouverture (`aria-label`), le contenu est en
   `pointer-events-none`, les actions en `relative z-10 pointer-events-auto`.
6. **Actions** : « Éditer » supprimé ; Recettes, Produits, Tâches et Matériel
   en `btn-soft` (variante `row`, surface `base-100`). Affiches et Documents
   passent dans `ActionMenu` « Plus ».
   La variante `card` (`base-200/60`) garde `btn-outline` : `btn-soft` est
   réservé aux surfaces `base-100` par les conventions.
7. **Espacements** : `flex flex-col gap-3` remplace `space-y-4` + `mt-2`/`mt-6`.
8. **Menu secondaire** : `ActionMenu` + l'attachement `dismissable` ferment au
   clic extérieur et sur `Échap`, avec retour du focus au déclencheur ; les
   entrées appellent `close` avant leur action. L'ancienne action
   `clickOutside` (morte) est supprimée.

## Acceptance examples

1. Événement multi-jours sans repas : les deux dates sont affichées.
2. Événement sans aucune date : aucun badge de date.
3. Contributeurs avec `minContrib` absent : pas de `( requis)`.
4. Desktop pleine largeur : nom, date, statut, équipe, participants et repas
   sur une ligne si la place le permet ; wrap sinon.
5. Carte de `EventListPage` en deux colonnes : les métadonnées wrappent sans
   débordement.
6. Les actions visibles naviguent vers Recettes, Produits, Tâches, Matériel ;
   Affiches et Documents sont dans le menu « Plus ».
7. Le conteneur n'expose plus `role="button"` ; le bouton superposé ouvre le
   détail et reste le premier arrêt clavier.
8. `Échap` ferme le menu « Plus » et rend le focus au déclencheur ; un clic
   extérieur le ferme ; après Affiches/Documents, le menu est fermé.
9. Invitation déclinée `compact` : titre, date, statut, badge décliné, aucune
   action.

## Testing decisions

- `EventCard.test.ts` : ouverture par bouton superposé, absence de
  `role="button"`, plage de dates, absence de badge sans date, métadonnées,
  garde `minContrib`, actions visibles, fermeture du menu Plus après action.
- `dismissable.test.ts` : clic extérieur, clic intérieur, `Échap` avec retour
  du focus, nettoyage des écouteurs.
- `ActionMenu.test.ts` : déclencheur accessible, entrées, clic extérieur,
  `Échap` + focus.
- `LoanCard.test.ts` : le menu secondaire se ferme après suppression.
- `ExternalEventsCard.test.ts` : la carte déclinée est trouvée par
  `data-event-id`, sans `[data-action]`.
- Le rendu (couleurs, wrap, dropdown, focus) reste du ressort du click-through
  (ADR 0004).

## Out of scope

- Les autres cartes `role="button"` (`TeamCard`, `MaterielCard`,
  `EventMaterielCard`, `ProductCard`) : backlog
  `26-11-13_debt_cards-role-button.md`, mis à jour avec `EventCard` comme
  patron.
- Nettoyage du dropdown `HeaderNav` (code mort, `Échap`, clic extérieur) :
  backlog `26-11-15_debt_headernav-dropdown-mort-code.md` ; l'attachement
  `dismissable` est réutilisable seul.

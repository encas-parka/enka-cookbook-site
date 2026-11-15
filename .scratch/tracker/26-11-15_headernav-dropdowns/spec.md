# Spec — HeaderNav : menus réparés, code mort supprimé

## Constat

Trois menus de `HeaderNav` utilisent la méthode CSS focus de DaisyUI
(`.dropdown` + `:focus-within`), avec des déclencheurs `div role="button"`
`tabindex="0"`.

| Menu | Déclencheur | Fermeture observée |
| --- | --- | --- |
| Onglets d'événement | `div role="button"` (`btn btn-ghost`) | blur explicite au clic d'un lien |
| Inventaire / Réservations | `div role="button"` (idem) | idem |
| Menu utilisateur | `div role="button"` (avatar) | `closeDropdown()` (sans effet) ; blur |

Ce qui est cassé ou trompeur :

- `showDropdown`, `toggleDropdown()`, `closeDropdown()`, `handleClickOutside()`
  et le `$effect` qui l'arme sont **morts** : aucun markup ne lit `showDropdown`.
  `closeDropdown()` est pourtant appelé par les deux rechargements
  (`handleReloadRecipes`, `handleRefreshAllStores`) : ils croient fermer le menu
  et ne font rien — le menu reste ouvert après l'action.
- `Échap` n'est géré nulle part.
- `closeAllCssDropdowns()` blure `document.activeElement` : si le focus a quitté
  le menu (navigation clavier, clic molette), le blur ne ferme plus rien.
- Le clic extérieur ne ferme que par effet de bord du focus perdu — implicite,
  non testé.
- `role="button"` sur un `div` : structure ARIA dégradée, activation clavier
  non native (dette déjà tracée pour les cartes, ici en plus sur des menus).

## Décision

Aligner les trois menus sur le canon de `docs/ui-conventions.md` § Menus
d'actions : `<details class="dropdown">` + `<summary>` + `bind:open` +
attachement `dismissable`.

### Pourquoi pas l'option minimale

Garder le focus CSS et n'ajouter qu'`Échap` aurait coûté moins cher, mais :
le `role="button"` resterait, l'ouverture resterait suspendue à un effet de
bord du focus (mécanisme implicite, non testable sans simuler le focus), et
HeaderNav deviendrait l'exception non documentée d'un canon acté le même jour.

Le `<details>` est en outre plus robuste : ouverture native, indépendante du
focus, et déjà éprouvé par `ActionMenu` (validé en click-through).

### Pourquoi mutualiser plutôt que dupliquer trois fois

`ActionMenu.svelte` porte déjà exactement ce contrat : `<details>` + `summary`,
`bind:open`, `dismissable` (clic extérieur, `Échap`, retour du focus) et le
snippet `items(close)` qui referme avant l'action. Le dupliquer trois fois
introduirait trois copies d'un même invariant — c'est précisément le smell que
la revue vient de signaler ailleurs.

`ActionMenu` gagne donc deux props à **appelants réels**, et une troisième pour
l'alignement :

- `trigger?: Snippet` — sans lui, le bouton `Ellipsis` actuel ; avec lui, le
  contenu du `summary` (libellé d'onglet, avatar).
- `menuClass?: string` — les largeurs diffèrent (48 pour les onglets, 60 pour
  le menu utilisateur). Cette prop avait été retirée faute d'appelant ; elle
  revient avec trois usages, ce qui est la règle d'extraction à la deuxième
  occurrence.
- `align?: "start" | "center" | "end"` (défaut `end`) — `dropdown-end` est
  aujourd'hui codé en dur ; les menus du centre de la navbar n'ont pas le même
  ancrage. Ces trois valeurs sont exactement celles que DaisyUI 5.7 expose.

### Débordement : pas de mode auto

DaisyUI n'offre aucune bascule automatique quand le menu sort de l'écran, et
aucun CSS portable ne sait le faire : `position-area` / `anchor()` est
Chromium et Safari récents, absent de Firefox — déjà écarté pour ce projet.
Un retournement fiable demanderait de mesurer le menu à l'ouverture et de
basculer une classe ; aucune primitive de ce genre n'existe dans le dépôt, et
les largeurs en jeu (12rem et 15rem) rendent le cas improbable.

L'ancrage statique suffit, à condition de le choisir par position :

| Menu | Placement du déclencheur | `align` | Pourquoi ça tient |
| --- | --- | --- | --- |
| Onglets d'événement | centre de la navbar (~160 px sur 320) | `center` | le menu déborde de 96 px de chaque côté : 64 → 256 |
| Inventaire / Réservations | idem | `center` | idem |
| Menu utilisateur | bord droit | `end` | le bord droit du menu reste collé au bord de l'écran |

À 320 px de large, `start` déborderait de 32 px à droite et `end` de 32 px à
gauche pour les menus centrés : `center` est le seul ancrage qui tient sans
mesure. Si un jour un menu plus large apparaît, c'est ce tableau qu'il faut
rouvrir, pas le composant.

## Solution

1. `ActionMenu.svelte` : ajouter `trigger`, `menuClass`, `align` ; le contenu du
   `summary` devient `{#if trigger}{@render trigger()}{:else}<Ellipsis />{/if}`.
   `label` reste la source du nom accessible (`aria-label`), y compris quand le
   déclencheur porte du texte visible.
2. `HeaderNav.svelte` :
   - les trois `.dropdown` deviennent des `ActionMenu`, leur contenu passe dans
     `items(close)` ;
   - les liens et boutons appellent `close()` — plus de `closeAllCssDropdowns`,
     plus de `closeDropdown()` ;
   - suppression de `showDropdown`, `toggleDropdown`, `closeDropdown`,
     `handleClickOutside` et du `$effect` ;
   - plus de `role="button"` ni `tabindex` sur les déclencheurs.
3. `dismissable.svelte.ts` : inchangé.
4. Doc : `docs/ui-conventions.md` § Menus d'actions — préciser que le
   déclencheur peut être autre chose qu'un « … » (avatar, libellé d'onglet) et
   que `HeaderNav` consomme le composant.

## Exemples d'acceptation

1. `Échap` ferme le menu utilisateur et rend le focus au déclencheur.
2. Un clic extérieur ferme le menu utilisateur.
3. Un clic sur « Dashboard » ferme le menu **et** navigue.
4. Rechargement des recettes : le menu est fermé à la fin, succès comme échec.
5. Rechargement de tous les stores : idem.
6. Menu d'onglets d'événement : choisir un onglet navigue et ferme le menu.
7. Menu Inventaire / Réservations : idem.
8. Les déclencheurs ne portent plus `role="button"` ni `tabindex`.
9. Le menu ouvert ne déclenche pas l'action de la surface sous-jacente.
10. Menus du centre ancrés au centre, menu utilisateur ancré à droite :
    à 320 px de large, aucun des trois ne sort de l'écran.

## Tests

- `HeaderNav.test.ts` (nouveau) : `Échap` + focus, clic extérieur, fermeture
  après action, absence de `role="button"`. Le composant dépend de
  `globalState`, `navBarStore`, `route` et de quatre stores : les mocker comme
  dans `TeamDashboardCard.test.ts`.
- `ActionMenu.test.ts` : trigger personnalisé, `menuClass`, `align`.
- Le positionnement, le rendu et le comportement mobile restent au
  click-through (ADR 0004).

## Hors périmètre

- Les autres `.dropdown` CSS-focus des pages (`EventProductsPage`,
  `EventMaterielPage`, `CreateDocumentPage`, `EditDocumentPage`,
  `EventDocumentCreatePage`, `EventDocumentEditPage`,
  `MarkdownEditorAdvanced`) : même dette, à migrer au contact.
- Les menus JS maison (`MultiSelect`, `RecipeSearchCard`,
  `RecipeIngredientsEditor`, `MaterielNameSuggest`,
  `TeamMaterielNameSuggest`) : mécanisme propre, hors canon.
- Les `role="button"` des cartes (`TeamCard`, `MaterielCard`,
  `EventMaterielCard`, `ProductCard`, `RecipeCard`, `EventMealCard`,
  `EventTodoList`) : backlog `26-11-13_debt_cards-role-button.md`.

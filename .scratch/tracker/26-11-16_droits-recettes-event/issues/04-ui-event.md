# 04 — UI côté event : création contextualisée, cartes, modale fork

Type: task · Status: ready-for-agent
Blocked by: 03

Surface : `svelte-app/src/lib/routes/EventRecipesPage.svelte`, `RecipeCreatePage.svelte`, `components/eventEdit/`, nouveau composant `ForkReasonModal`. Design : `spec.md` § Parcours, § Visibilité. Lecture préalable : `docs/svelte-app.md`, `docs/ui-conventions.md` (geste retour `PageBack`, wording).

## Contenu

1. Liens de l'onglet Recettes de l'event vers les fiches (la version réellement prévue).
2. Affordance d'édition sur les cartes recette (`canEdit` du 03) ; sans le droit → flux fork : modale unifiée (raison `corriger`/`adapter`, description libre optionnelle, cases régime/saison pour `adapter` pré-remplissant les champs du fork).
3. Création contextualisée (P1) : contexte event en paramètre de route, bannière avec option pré-cochée libellée en langage clair (« les participants de cet event pourront modifier cette recette »), désactivable ; à la création : `eventIds` + entrée de menu « non datée » (orchestration du 03) ; geste retour vers l'event.
4. Wording non technique côté event partout.

## Tests — composants jsdom (gate ADR 0004)

- `ForkReasonModal` : raison, note, pré-remplissages régime/saison, émission de l'intention de création.
- Bannière de création contextualisée : pré-cochée, désactivable, intention portant l'event.

## Acceptation

- Depuis un event sans droit d'édition, le fork aboutit à la modale puis à la création + réécriture du menu.
- Une recette créée depuis la page event naît liée (option laissée active) et visible en « non datée ».

# 05 — UI côté fiche/éditeur : partage, historique, suppression

Type: task · Status: ready-for-agent
Blocked by: 03, 04 (modale fork créée là)

Surface : `svelte-app/src/lib/routes/RecipeDetailPage.svelte`, `components/recipeEdit/` (section partage nouvelle, `RecipeVersionManager`), modale de suppression existante. Design : `spec.md` § Visibilité, § Historique, § Garde de suppression.

## Contenu

1. Section « qui peut modifier » : auteur, collaborateurs (`permissionWrite`), chips des events liés — **l'UI lit `eventIds`, elle ne recopie pas** ; retrait d'un event réservé à l'auteur (orchestration du 03).
2. Contexte event sur la fiche (arrivée depuis un event) + geste retour.
3. Historique : lecture `recipe_revisions` à la demande (cache TTL, précédent avis — ADR 0013 ; pas de Dexie, pas de SSE, pas de tombstone), UI révisions attribuées + revert en un geste (update du contenu seul — ne restaure jamais les droits ni les events liés ; le revert crée sa propre révision côté serveur).
4. Modale de suppression : avertissement listant les events référençants (scan du 03) avant l'appel ; refus serveur → message clair (l'app possède le message).
5. Duplication classique : passe par la modale du 04 (pré-sélection différente) ; convention de label `v{n} - {user}` conservée hors contexte event ; unicité titre+version adaptée (suffixe automatique ou message explicite — deux forks du même event peuvent partager le titre).

## Tests

- Composants jsdom : section partage (chips, retrait réservé auteur), modale suppression (avertissement portant la liste), duplication via modale (pré-sélection).
- Click-through final du chantier (deux navigateurs, multi-users) : P1 depuis l'event, fork par non-auteur, révocation par retrait, suppression refusée + avertissement, historique + revert.

## Acceptation

- Un lecteur voit qui peut éditer et sait s'il édite ou il fork.
- Un revert ne restaure que le contenu ; les droits et les events liés restent intacts.

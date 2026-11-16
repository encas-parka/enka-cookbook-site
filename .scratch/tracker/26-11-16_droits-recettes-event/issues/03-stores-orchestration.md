# 03 — Stores & orchestration : canEdit, fork, lien, menu

Type: task · Status: ready-for-agent
Blocked by: 01 (types + règles ; les seams restent testables avant lui)

Surface : `svelte-app/src/lib/stores/` (RecipesStore, EventsStore pour le RMW `meals`), module d'orchestration dédié si besoin (ex. `lib/recipes/`), utils. Design : `spec.md` § Parcours, § Sémantique de partage.

## Contenu

1. Dérivation `canEdit` d'une recette : auteur ∨ `permissionWrite` ∨ participant d'un event lié (`eventIds` ∩ events où je suis membre/invité). Helper unique — tous les lecteurs (cartes, fiche, éditeur) passent par lui, aucun recopiage.
2. Orchestration fork :
   - détection d'un fork existant pour le couple (racine, event) — filtre `rootRecipeId = {:r} && eventIds ~ {:e}` ; s'il existe, le flux propose l'existant (la course résiduelle est de la même classe que le get-or-create des liens de partage : acceptable) ;
   - création : `createdBy` = forkteur, `eventIds` = [event], `rootRecipeId` = racine de la source, `draft` (forcé si non testée — règle existante), `regime`/`saison` pré-remplis si raison `adapter`, `versionLabel` = `v{n}-ev-{event tronqué}` (n = rang dans le groupe de la racine) ;
   - réécriture de la référence du menu vers le fork : RMW `meals` sous garde verrou event (`locksService`, convention ui-conventions § Formulaires d'édition).
3. Orchestration lien explicite + P1 : pose `eventIds` (auteur seul) + ajoute l'entrée de menu « non datée » (RMW `meals` sous verrou).
4. Retrait d'un event lié par l'auteur (révocation immédiate des participants).
5. Scan des events référençants : events `proposition`/`confirmed` dont `meals` référence la recette — source de l'avertissement du ticket 05.

## Tests — vitest seam stores (prior art : tests RSVP du store d'events)

- Détection/idempotence du fork (deuxième appel propose l'existant).
- Champs dérivés du fork (label, rootRecipeId, draft, pré-remplissages).
- Réécriture de menu sous verrou (et refus si verrou tiers).
- Lien explicite : `eventIds` + entrée non datée.
- `canEdit` : les trois sources de droit, et leur révocation.
- Scan référençants : statuts filtrés, recettes appariées.

## Acceptation

- Un fork pour (racine, event) ne se crée pas deux fois.
- Après fork, tout le monde voit et édite la même version via le menu réécrit.

# Spec — Recomposition de `DashboardActivityCard`

Status: implemented — gate visuel à passer

> Même logique de composition que la carte équipe : un axe vertical, des
> sections bornées par leur rôle, un remplissage qui aligne les colonnes.

## Problem Statement

La carte d'activité personnelle n'a pas de titre et place recettes et documents
dans deux colonnes de hauteurs différentes, sans contrat commun :

- pas d'en-tête : la carte commence directement par les sections ;
- les sections utilisent `h2`, ce qui les met au même niveau que le titre de la
  carte une fois celui-ci ajouté ;
- recettes (5 éléments maximum) et documents (5 éléments maximum) sont dans des
  colonnes de contenus différents, sans remplissage commun ;
- le lien vers la page de compte n'existe pas depuis la carte.

## Solution

1. **En-tête N1** : `h2` « Vos activités » + bouton « Mon compte » vers
   `/dashboard/user`.
2. **Événements en pleine largeur** (L1) : `ExternalEventsCard` conserve son
   toggle et son CTA ; la liste personnelle n'est pas plafonnée, car elle est
   seule sur sa ligne.
3. **Documents puis recettes en deux colonnes** (L2) : `DocQuickAccess` à
   gauche, `LatestRecipesCard` à droite ; les deux sections s'étirent à la même
   hauteur et le CTA des recettes reste ancré en bas.
4. **Hiérarchie de titres** : les trois sections passent en `h3` ; le `h2` de
   la carte porte le titre.

## Acceptance examples

1. La carte affiche « Vos activités » en `h2`, puis un lien « Mon compte » vers
   `/dashboard/user`.
2. Les titres de section sont dans l'ordre : « Tous vos événements »,
   « Documents récents », « Vos dernières recettes », tous en `h3`.
3. Les événements occupent toute la largeur ; documents et recettes sont côte à
   côte à partir de `md`, empilés en mobile.
4. Les deux colonnes L2 ont la même hauteur ; le CTA « Créer une recette » est
   aligné en bas.
5. États vides et chargement : chaque section garde son état et son CTA.
6. Mobile : aucun débordement horizontal ; le bouton « Mon compte » reste
   atteignable.

## Testing decisions

- Test composant `DashboardActivityCard` : en-tête et lien, ordre des sections,
  transmission des événements.
- Tests des sections : `ExternalEventsCard`, `LatestRecipesCard` et
  `DocQuickAccess` rendent leur titre en `h3`.
- Le layout CSS reste du ressort du click-through (ADR 0004).

## Out of scope

- Plafonnement des événements personnels (la section est seule sur sa ligne).
- Extraction de la classe de surface N2 partagée :
  `.scratch/tracker/backlog/26-11-14_debt_surface-n2-dashboard-dupliquee.md`.

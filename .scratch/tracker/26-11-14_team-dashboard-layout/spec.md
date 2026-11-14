# Spec — Recomposition de `TeamDashboardCard`

Status: implemented — gate visuel à passer

> Spec courte de layout. Les décisions durables de surface iront dans
> `docs/ui-conventions.md` en fin de lot. Pas d'ADR : aucun invariant
> architectural nouveau.

## Problem Statement

La carte équipe mélange des sous-composants dont le volume varie fortement,
sans contrat de hauteur commun :

- deux grilles distinctes (`md:grid-cols-2` puis `lg:grid-cols-6`), donc deux
  coutures verticales désalignées (50 % puis 66,7 %) ;
- les événements à venir ne sont pas plafonnés, alors que les passés (3), les
  emprunts (3 + 2) et les documents (5) le sont : la section non bornée impose
  sa hauteur et laisse des vides dans les autres ;
- trois stratégies de remplissage divergentes (`self-start`, `mb-auto`, aucune) ;
- l'identité d'équipe (membres, description) occupe une section N2 au même
  niveau visuel que le contenu, avec jusqu'à 20 noms en une seule ligne ;
- `ListEventCard` affiche son squelette même lorsque des événements sont déjà
  en cache, ce qui blanke la liste pendant un resync ;
- la description est coupée à 250 caractères, parfois au milieu d'un mot.

## Solution

Une seule composition verticale, du plus important au moins important :

1. **En-tête identité N1**, sous le nom de l'équipe : nombre de membres, aperçu
   de 4 noms + `+N`, bouton Inviter, description sur 2 lignes. Le bouton
   Paramètres reste en haut à droite.
2. **Événements pleine largeur** (N2) : à venir plafonnés à 4, avec dépliage
   local, puis 3 récents, puis le CTA de création ancré en bas.
3. **Deux colonnes** (N2) : matériel à gauche, documents récents à droite.
   Les deux sections s'étirent à la même hauteur ; le CTA des documents reste
   ancré en bas.

Les événements restent triés par le store (`dateStart` croissant), donc les
événements en cours puis les plus proches passent en premier. Les événements
annulés sont conservés : leur badge sert d'avertissement.

## Décisions

- **Plafond événements à venir** : 4, puis bouton « Voir les N autres
  événements » / « Réduire » (`aria-expanded`). Aucune page ne liste les
  événements à venir : le dépliage reste local.
- **Événements passés** : 3 (inchangé).
- **Emprunts** : 3 actifs + 2 retards (inchangé, porté par `TeamMaterielCard`).
- **Documents** : 5 (inchangé, porté par `DocQuickAccess`).
- **Aperçu des membres** : 4 noms + `+N`, titre complet au survol. La liste
  complète reste dans `TeamDetailModal`.
- **Description** : `line-clamp-2` + attribut `title`, plus de coupe manuelle.
- **Squelettes** : `ListEventCard` ne montre le squelette que si la liste est
  vide ; des rangées en cache restent visibles pendant un resync.
- **Annulés** : conservés dans la liste à venir.

## Acceptance examples

1. Équipe de 12 membres, 6 événements à venir, 2 passés, 5 emprunts (3 actifs,
   2 retards), 8 documents :
   - en-tête : `12 membres`, `Alice, Bob, Chloé, David +8`, bouton Inviter,
     description sur 2 lignes maximum ;
   - événements : 4 lignes + « Voir les 2 autres événements », puis 2 récents ;
   - matériel : 3 actifs + 2 retards ;
   - documents : les 5 plus récents ;
   - ordre DOM : en-tête, événements, matériel, documents.
2. Clic sur « Voir les 2 autres événements » : 6 lignes, `aria-expanded="true"`,
   bouton « Réduire » ; second clic : retour à 4.
3. Équipe sans événement, sans emprunt, sans document : les trois états vides
   s'affichent, les CTA restent présents.
4. `loading = true` avec des événements déjà en cache : les rangées restent
   visibles, aucun squelette.
5. Mobile (< 768 px) : en-tête, événements, matériel, documents ; sections
   aplaties. Tablette (768–1023 px) : événements pleine largeur, matériel et
   documents côte à côte. Desktop (≥ 1024 px) : même structure, deux colonnes
   égales sous les événements.
6. Nom d'équipe, ville ou description très longs : pas de débordement
   horizontal ; titre tronqué, description sur 2 lignes.

## Testing decisions

- Test composant `TeamDashboardCard` : plafond + dépliage, aperçu des membres,
  ordre des sections, liens CTA, description clampée, état vide.
- Test composant `ListEventCard` : garde `events.length > 0` avant le squelette.
- Le layout CSS lui-même reste du ressort du click-through (jsdom ne calcule
  pas la mise en page, ADR 0004).

## Out of scope

- Extraction de la classe de surface N2 partagée :
  `.scratch/tracker/backlog/26-11-14_debt_surface-n2-dashboard-dupliquee.md`.
- Niveau de titre de `DocQuickAccess` dans la carte équipe :
  `.scratch/tracker/backlog/26-11-14_debt_headings-dashboard-docquickaccess.md`.
- Filtrage des événements annulés (rejeté : le badge sert d'avertissement).
- Plafonnement de `DashboardActivityCard` (surface différente).

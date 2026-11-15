# Gate — layout `DashboardActivityCard`

Passe visuelle dérivée du diff. Aucun pilote navigateur agent disponible : la
passe est à exécuter par l'humain, avec la preuve en une ligne par case.

Réglages : `bun run dev:pb` + `bun run dev`, compte `dev-ghalb@example.org` /
`REDACTED-DEV-PASSWORD`, clair et sombre.

## 1. Desktop ≥ 1024 px

- [ ] La carte affiche « Vos activités » en titre, avec le bouton « Mon compte »
      à droite ; le clic ouvre `/dashboard/user`.
- [ ] Les événements sont en pleine largeur, avant les deux colonnes.
- [ ] Documents et recettes sont côte à côte, de même hauteur ; le CTA
      « Créer une recette » est aligné en bas.
- [ ] Avec plusieurs documents et recettes, aucune colonne ne laisse un vide
      sous son contenu.
- [ ] Le titre « Tous vos événements » est un `h3` ; les titres des documents et
      des recettes aussi.

## 2. Tablette 768–1023 px

- [ ] Événements pleine largeur.
- [ ] Documents et recettes côte à côte, sans débordement.

## 3. Mobile < 768 px

- [ ] Ordre : en-tête, événements, documents, recettes.
- [ ] Sections aplaties : filet en haut, pas de fond `base-200`.
- [ ] Aucun scroll horizontal ; le bouton « Mon compte » reste atteignable.

## 4. États

- [ ] Chargement initial : squelettes / spinners par section.
- [ ] Resync avec des événements en cache : les lignes restent visibles.
- [ ] Aucun événement, aucun document, aucune recette : les trois états vides
      et les CTA s'affichent.
- [ ] Erreur de synchronisation : `RetryNotice` dans la section concernée.

## 5. Thème et clavier

- [ ] En sombre, surfaces et badges restent lisibles.
- [ ] Tabulation : « Mon compte », puis les actions d'événement, puis les CTA ;
      focus visible.

## Constats

- P1 :
- O1 :

# Gate — layout `EventCard`

Passe visuelle dérivée du diff. Aucun pilote navigateur agent disponible : la
passe est à exécuter par l'humain.

Réglages : `bun run dev:pb` + `bun run dev`, compte `dev-ghalb@example.org` /
`REDACTED-DEV-PASSWORD`, clair et sombre.

## 1. Dashboard personnel et carte équipe (variante `row`, pleine largeur)

- [ ] Nom d'événement en primary ; nom d'équipe en `/90`, plus discret mais
      lisible, avec l'icône `Users`.
- [ ] Participants avec `UserCheck`, distincts de l'équipe ; repas en `/70`.
- [ ] Sur une largeur suffisante, nom, date, statut, équipe, participants et
      repas tiennent sur la ligne du titre.
- [ ] En largeur réduite, les métadonnées passent à la ligne sans débordement
      ni chevauchement.
- [ ] Un événement multi-jours affiche les deux dates (ou « du ... au ... »).
- [ ] Un événement sans date n'affiche aucun badge de date vide.
- [ ] Contributeurs sans `minContrib` : pas de « ( requis) ».

## 2. Actions

- [ ] Plus de bouton « Éditer ».
- [ ] Recettes, Produits, Tâches et Matériel sont en `btn-soft` et naviguent
      vers leur sous-page.
- [ ] Le bouton « … » ouvre un menu avec Affiches et Documents ; chaque entrée
      navigue correctement et referme le menu.
- [ ] `Échap` ferme le menu et rend le focus au bouton « … ».
- [ ] Un clic extérieur ferme le menu.
- [ ] Le menu reste au-dessus des cartes voisines et ne déclenche pas
      l'ouverture de la carte.
- [ ] Une invitation déclinée `compact` n'affiche aucune action.
- [ ] `LoanCard` : le menu « … » se comporte pareil (`Échap`, clic extérieur,
      fermeture après « Supprimer »).

## 3. `EventListPage` (variante `card`, deux colonnes)

- [ ] Les actions restent en `btn-outline` (surface `base-200/60`) et le menu
      « … » fonctionne.
- [ ] Les métadonnées wrappent proprement dans une colonne étroite.
- [ ] Le titre long est tronqué, sans casser la ligne.

## 4. Ouverture, clavier et focus

- [ ] Cliquer n'importe où sur la carte (hors actions) ouvre le détail.
- [ ] Le bouton superposé est le premier arrêt clavier ; le focus est visible.
- [ ] `Entrée` sur une action ouvre cette action, jamais le détail de la carte.
- [ ] Le menu « … » s'ouvre au clavier et ses entrées sont atteignables.
- [ ] Le conteneur de carte n'est plus annoncé comme un bouton.

## 5. Mobile < 768 px

- [ ] Ordre : titre/date/statut, puis métadonnées wrappées, puis actions.
- [ ] Aucun débordement horizontal ; le menu « … » reste dans l'écran.
- [ ] Les boutons restent atteignables au doigt.

## Constats

- P1 :
- O1 :

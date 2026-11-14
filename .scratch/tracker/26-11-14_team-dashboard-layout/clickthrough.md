# Gate — layout `TeamDashboardCard`

Passe visuelle dérivée du diff `TeamDashboardCard` + `ListEventCard`.

Réglages : serveurs `bun run dev:pb` et `bun run dev` (port 5173), compte
`dev-ghalb@example.org` / `REDACTED-DEV-PASSWORD`. Navigateur : un seul suffit (lecture seule),
en clair et en sombre. Le pilote navigateur n'étant pas disponible côté agent,
cette passe est à exécuter par l'humain ; cocher avec la preuve en une ligne.

## 1. Desktop ≥ 1024 px

- [ ] En-tête : le nom, la ville, le compteur de membres et le bouton Inviter
      ne sont **pas** dans un panneau `base-200` ; la description est limitée à
      deux lignes et son `title` porte le texte complet.
- [ ] Avec 12 membres : `12 membres` + quatre noms + `+8` ; le survol de la
      ligne de noms affiche la liste complète.
- [ ] Événements sur toute la largeur, avant matériel et documents.
- [ ] Avec 6 événements à venir : 4 lignes, puis
      « Voir les 2 autres événements » ; les événements en cours / les plus
      proches sont les quatre affichés.
- [ ] Clic sur le bouton : 6 lignes, `aria-expanded="true"`, bouton « Réduire » ;
      second clic : retour à 4.
- [ ] « Récents » affiche au plus 3 événements passés ; le lien « Voir les
      événements passés » ouvre `/eventList?team=<id>`.
- [ ] Matériel et documents sont deux colonnes de même hauteur ; le CTA
      « Créer un document » est aligné en bas, au niveau du CTA
      « Créer un événement ».
- [ ] Un événement annulé reste visible avec son badge de statut.

## 2. Tablette 768–1023 px

- [ ] Événements pleine largeur.
- [ ] Matériel et documents côte à côte, sans débordement horizontal.
- [ ] Les deux panneaux gardent leur fond `base-200` et leur rayon.

## 3. Mobile < 768 px

- [ ] Ordre : en-tête identité → événements → matériel → documents.
- [ ] Sections aplaties : filet en haut, pas de fond `base-200`, pas de rayon.
- [ ] Aucun scroll horizontal ; le bouton Inviter reste atteignable.
- [ ] Le nom d'équipe long est tronqué, la ville et la description ne poussent
      pas la largeur.

## 4. États

- [ ] Chargement initial sans cache : squelette d'événements, spinner ou
      squelettes dans matériel/documents.
- [ ] Resync avec des événements déjà en cache : les lignes restent visibles,
      aucun squelette ne les remplace.
- [ ] Équipe sans événement, sans emprunt, sans document : les trois états vides
      s'affichent et les CTA restent présents.
- [ ] Erreur de synchronisation : `RetryNotice` dans la section concernée, le
      reste de la carte reste lisible.

## 5. Surface voisine (car `ListEventCard` est partagé)

- [ ] Dashboard personnel : les sections événements / recettes / documents
      s'affichent normalement.
- [ ] Pendant un resync, les événements du dashboard personnel restent visibles.

## 6. Accessibilité et thème

- [ ] Ordre de tabulation : Inviter/Paramètres, puis les actions d'événement,
      puis le dépliage, puis les CTA.
- [ ] Focus visible sur le bouton de dépliage et les liens.
- [ ] En sombre, les surfaces N2 et les badges gardent un contraste lisible.

## Constats

- P1 :
- O1 :

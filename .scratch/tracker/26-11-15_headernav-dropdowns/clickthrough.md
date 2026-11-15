# Gate — menus `HeaderNav`

Passe visuelle dérivée du diff. Aucun pilote navigateur agent disponible : la
passe est à exécuter par l'humain, avec la preuve en une ligne par case.

Réglages : `bun run dev:pb` + `bun run dev`, compte `dev-ghalb@example.org` /
`REDACTED-DEV-PASSWORD`, clair et sombre.

## 1. Menu utilisateur (avatar, bord droit)

- [ ] Le clic sur l'avatar ouvre le menu ; un second clic le ferme.
- [ ] `Échap` ferme le menu et rend le focus à l'avatar.
- [ ] Un clic ailleurs sur la page ferme le menu.
- [ ] « Dashboard » et « Mon compte » naviguent et referment le menu.
- [ ] « Nouvel événement », « Nouvelle recette », « Recettes » : idem.
- [ ] Un événement listé dans « Prochains événements » navigue et referme.
- [ ] « Recharger les recettes » : le spinner reste visible pendant l'action,
      puis le menu se ferme.
- [ ] En dev, « Force Refresh All » : même comportement.
- [ ] « Se déconnecter » fonctionne.
- [ ] Le menu reste ancré à droite, sans sortir de l'écran.

## 2. Onglets d'événement

- [ ] Sur une page d'événement, le déclencheur affiche le libellé de l'onglet
      actif et la flèche ; il s'ouvre au clic comme au clavier.
- [ ] Le menu est centré sous le déclencheur, pas décalé à gauche ni à droite.
- [ ] Choisir un autre onglet navigue et referme le menu.
- [ ] `Échap` referme et rend le focus au déclencheur.
- [ ] Le titre de l'événement et le nom d'équipe restent tronqués proprement
      sur desktop.

## 3. Inventaire / Réservations

- [ ] Depuis une page matériel ou emprunts, le menu propose l'autre section.
- [ ] Le choix navigue et referme ; `Échap` et clic extérieur aussi.

## 4. Clavier et ARIA

- [ ] Les déclencheurs sont atteignables à la tabulation et annoncés comme
      disclosure (plus de « bouton » sur un `div`).
- [ ] Le focus est visible sur le déclencheur et sur les entrées.
- [ ] Aucun piège de focus : tabuler sort du menu.

## 5. Mobile < 768 px et thème

- [ ] Les trois menus tiennent dans l'écran à 320 px de large.
- [ ] En sombre, la surface du menu et le filet des entrées restent lisibles.
- [ ] Les zones tactiles restent atteignables au doigt.

## Constats

- P1 :
- O1 :

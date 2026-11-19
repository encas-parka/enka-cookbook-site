# ADR 0017 — Version de recette : le `versionLabel` se dérive du delta, pas du rang

> Statut : accepté (18-11-2026). Écrit depuis la spec « versions de recettes »
> ; la dérivation est exercée par ses tests unitaires au lot A et branchée sur
> les deux parcours de fork au lot B. **Amendé le 18-11-2026 (lot D)** : régime
> et saison sortent du label et de la modale, après arbitrage du finding
> `duplication-adaptation-regime` (option a étendue) — voir point 6 et
> « Historique ».

> Règle opérante : `docs/pocketbase-flux-metier.md` § Version de recette —
> dérivation du `versionLabel` — et son dictionnaire dans
> `svelte-app/src/lib/recipes/recipe-version-derive.ts`. Cet ADR n'enregistre
> que l'arbitrage, les alternatives écartées et leur coût.

## Contexte

Deux parcours créent une version de recette : le fork d'event et la
duplication classique. Tous deux fabriquaient le libellé mécaniquement — le
rang dans le groupe (`v2`), puis un qualificatif d'origine : nom d'utilisateur
pour la duplication, nom d'event pour le fork (`v1-ev-fete-des-voisins`).

Ce libellé est affiché partout où une recette apparaît (cartes, listes,
autocomplétion, éditeur) et c'est le seul mot que le lecteur du catalogue reçoit
pour distinguer deux versions d'un même titre. Or il ne dit rien de ce qui
change : deux variantes d'une tarte s'appellent `v2 - Camille` et
`v3 - Camille`, et un fork d'event se périme dès que l'event est passé. Le rang,
lui, se lit déjà dans les données (`rootRecipeId`) et n'a pas besoin d'être
recopié dans un champ texte.

Le modèle de données de la feature pose à côté du label deux champs
structurés et requêtables : `forkReason` (`corriger`|`adapter`) et
`forkSubReasons` (orientations ou motifs de correction). La question de cet ADR
est : que fait le label de ces champs ?

## Décision

Cinq arbitrages, plus un amendement du même jour.

1. **Dérivation à la création, retouche à l'édition.** Le label est calculé
   depuis les choix du fork, jamais saisi de zéro ; il reste modifiable ensuite
   parce qu'aucun dictionnaire ne couvre la réalité de toutes les variantes. En
   cas de divergence, `forkReason`/`forkSubReasons` font foi — le label n'est
   pas une donnée de vérité.
2. **Les motifs de correction n'entrent pas dans le label.** Une correction
   s'étiquette « corrigée » ; les motifs restent des champs requêtables, prêts
   pour les filtres et la boucle qualité.
3. **Le label décrit le delta**, c'est-à-dire les cases cochées dans la modale,
   et jamais la valeur héritée de la source : une variante d'une recette déjà
   végétarienne ne s'appelle pas « végétarienne » pour rien. Depuis
   l'amendement du 18-11, ces cases sont les seules orientations ; régime et
   saison n'en font plus partie (point 6).
4. **Unicité par suffixe, sans préfixe de rang.** Deux labels identiques pour un
   même titre reçoivent `-2`, `-3`… ; le `v{n}` disparaît des nouveaux labels.
   Les labels existants ne sont pas migrés.
5. **Accents autorisés.** Le pattern de validation du label rejoint celui du
   titre. Justification vérifiée : aucune route, aucun slug, aucune clé ne
   dérive du label — les fiches sont routées par id, et la translittération
   n'existait que pour satisfaire l'ancien pattern.
6. **Régime et saison hors du label et hors de la modale** (amendement du
   18-11, arbitrage mainteneur — option a étendue, les deux parcours). Le
   régime est dérivé des ingrédients par la validation : un pré-remplissage ne
   survit pas à la première sauvegarde, y compris pour un fork d'event édité
   plus tard. La saison s'édite dans la fiche. Demander ces cases en amont
   n'a donc pas de sens : elles disparaissent de la modale, et les fragments
   régime/saison disparaissent du dictionnaire (YAGNI). Le fork conserve
   régime et saison de la source tels quels, par l'unique chemin « valeur
   source conservée ». « végétarienne » ou « d'été » restent atteignables par
   renommage manuel du label, qui demeure éditable.

## Alternatives rejetées

- **Garder la fabrication mécanique (`v{n} - {utilisateur}`,
  `v{n}-ev-{slug}`)** : zéro code nouveau, mais le label reste muet sur le
  contenu et se périme avec l'event ou avec l'utilisateur qui a dupliqué.
  C'est précisément le symptôme que la feature corrige ; le coût évité est
  mince puisque la dérivation tient dans une fonction pure.
- **Migrer les labels existants vers la nouvelle convention** : réécrire des
  données pour un champ d'affichage, sans que la dérivation puisse deviner
  après coup le delta d'une version déjà créée. Les utilisateurs perdraient
  leurs repères (`v2 - Camille`) pour un gain esthétique.
- **Composer le motif dans le label** (« corrigée - quantités ») : le motif est
  déjà un champ structuré ; le recopier dans un champ texte libre le fige au
  moment de la création et fait grossir un label affiché dans des cartes
  étroites.
- **Dériver à l'affichage plutôt qu'à la création** : le label serait recalculé
  par chaque surface (cartes, listes, autocomplétion, éditeur) et écraserait la
  retouche faite à l'édition. Le champ persistant dérivé une fois reste la
  surface la plus simple pour toutes les vues.
- **Dédupliquer par slug translittéré** : la translittération n'achetait que le
  respect d'un pattern ASCII dont aucune consommation technique ne dépendait ; le
  label appartient au texte affiché, où « végétarienne » se lit mieux que
  « vegetarienne ».
- **Garder des cases régime/saison dans la modale** (rejeté le 18-11, option a
  étendue) : coût de deux familles de cases, de leur pré-remplissage et de
  leurs valeurs gérées, pour une saisie que la validation écrase à la première
  sauvegarde (régime) ou qui s'édite dans la fiche (saison). Le label y perdait
  des fragments que personne ne pouvait maintenir fidèlement.

## Conséquences

- Les helpers `buildForkVersionLabel`/`eventNameSlug` et
  `buildDuplicateVersionLabel` disparaissent ; le suffixage de collision survit
  seul (`uniquifyVersionLabel`), consommé par le dériveur.
- Le rang n'apparaît plus dans le label produit : deux versions d'un même titre
  ne sont plus ordonnées visuellement par leur nom, mais par le groupe de
  versions (`rootRecipeId`) et par leurs badges.
- L'unicité est calculée côté client : deux créations concurrentes du même label
  peuvent produire un doublon. Aucun index serveur ne le contrarie, et la
  validation du formulaire ne se déclenche que sur la saisie, pas sur la
  création automatique.
- Le pattern de validation du label s'élargit aux accents : les anciens labels
  accentués (jusqu'ici refusés à l'édition) redeviennent éditables sans
  migration.
- Le champ `forkSubReasons` naît sans backfill : `forkNote` est supprimé et son
  contenu n'est pas traduit en sous-raisons — décision assumée, aucun lecteur
  applicatif n'existait.
- Les tables `REGIME_VERSION_LABELS` et `SAISON_VERSION_LABELS` du dictionnaire
  sont supprimées (amendement du 18-11) ; la chaîne de priorité se réduit à
  orientation > « variante », et `deriveVersionLabel` ne lit plus que la raison
  et les sous-raisons.

## Historique

- 18-11-2026 — rédaction initiale (lots A–C).
- 18-11-2026 — amendement lot D : retrait des cases régime et saison de la
  modale (les deux parcours), retrait de leurs fragments du dériveur, fork qui
  conserve les valeurs de la source, style des cartes de raison renforcé.

## Conditions de réouverture

- Un label devient une clé lue par le serveur ou l'URL (filtre, slug, partage).
- Le besoin d'ordonner ou de grouper par label côté serveur, alors que
  `rootRecipeId` et `forkSubReasons` ne suffisent plus.
- Des collisions observées que le suffixage client ne résout pas (créations
  concurrentes, imports), rendant nécessaire une contrainte d'unicité serveur.
- Un besoin de dérivation côté serveur (import, hook, notification) qui ferait
  du dictionnaire client une seconde source à maintenir.

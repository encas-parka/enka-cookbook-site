# ADR 0034 — Personnalisation de la page publique : fichiers non protégés, thème par classe CSS, défauts définis une fois

> Statut : accepté (28-12-2026). Complète
> [ADR 0026](0026-pages-publiques-rendu-pocketbase.md) (les pages publiques
> restent rendues par PocketBase, hors coque SPA) et précise le sort de
> l'aperçu owner, retiré le même jour. La règle opérante vit dans
> [`pocketbase_collections.md`](../pocketbase_collections.md) § Collection
> `team_pages` et § Routes des pages publiques d'équipes, dans
> [`pocketbase-flux-metier.md`](../pocketbase-flux-metier.md) § Pages publiques
> d'équipes et dans [`svelte-app.md`](../svelte-app.md) § Pages publiques
> d'équipes (hors SPA).

## Contexte

Un owner publie une page dont les titres de sections, l'introduction du
formulaire, la palette et la mise en page des titres étaient figés dans le
gabarit, sans logo ni image d'en-tête. La personnalisation devait rester
servie par les routes PocketBase, sous la CSP des pages publiques
(`default-src 'none'; style-src 'self'; img-src 'self' data:`), sans build au
changement : modifier un réglage ne redéploie rien.

Trois points de conception avaient une alternative sérieuse : comment rendre
les images accessibles à un visiteur anonyme, comment appliquer un thème sous
une CSP qui interdit le style inline, et où vivent les textes par défaut que
l'écran d'édition pré-remplit et que le rendu applique.

## Décision

1. **Fichiers non protégés, un champ fichier par image.** `logo` et `banner`
   sont des champs `file` unique de `team_pages`, jpeg/png/webp, 2 Mo max, sans
   miniatures serveur, `protected: false` : la doc PocketBase 0.43 — *Files
   upload and handling* — rappelle que les fichiers non protégés sont
   publiquement accessibles par leur URL. La compression et le
   redimensionnement (bannière ≤ 1600 px, logo ≤ 512 px) se font dans le
   navigateur avant l'envoi d'un multipart unique à l'enregistrement.
2. **Thème par classe sur `<body>`, variables dans une feuille statique
   partagée.** La page porte `theme-<slug>` plus les classes de réglages de
   titre ; `svelte-app/public/team-pages-themes.css` (liée par le gabarit
   public et par l'onglet Apparence) ne contient que des déclarations de
   variables, `:root` étant Enka. Un slug ou une taille inconnus retombent au
   défaut au rendu, sans rejet d'API. L'annuaire et la page de conversation de
   contact restent neutres.
3. **Défauts définis une seule fois, côté serveur.** Les cinq textes par défaut
   et les slugs de thème/taille vivent dans `pocketbase/pb_hooks/lib/team-pages-view.js` ;
   l'écran importe ce module dans un test d'égalité et pré-remplit ses champs
   avec ces valeurs. Un champ vide ou blanc retombe au défaut, donc enregistrer
   la valeur par défaut équivaut à ne rien stocker.
4. **L'aperçu owner est supprimé.** Le bouton, la modale, le mode aperçu du
   modèle de vue, la route serveur et ses tests disparaissent ; l'owner juge un
   thème par les vignettes de l'onglet Apparence puis en ouvrant la page réelle.

## Alternatives rejetées

- **Fichiers protégés (`protected: true`).** Ils passent par `viewRule` et
  exigent un jeton : incompatible avec une lecture anonyme de la page. La
  conséquence acceptée est qu'une image de brouillon est joignable par qui
  connaît son URL (identifiant de record + nom suffixé aléatoirement).
- **SVG accepté.** Servi depuis l'origine de l'API, un SVG ouvert directement
  exécute du script : format refusé.
- **Miniatures serveur.** PocketBase convertit le webp en png pour ses
  miniatures ; le client produit déjà les bonnes tailles, une génération
  serveur ajouterait un coût et un format imposé.
- **Thème par styles inline ou par une palette dupliquée en TS.** La CSP
  `style-src 'self'` interdit l'inline côté page publique ; une copie TypeScript
  des palettes recréerait deux sources de vérité que le test de contrastes AA
  ne garderait pas synchronisées.
- **Stockage objet externe (S3).** Hors v1 : le champ fichier suffit et ne
  coûte aucune dépendance d'exploitation.

## Conséquences

- L'image d'un brouillon est joignable par son URL : sans gravité, l'identité
  publique du brouillon n'est pas publiée pour autant.
- Le cache edge (`max-age=60, s-maxage=300`) borne la visibilité d'un
  changement à 5 minutes ; aucune purge v1. Re-téléverser une image change son
  URL (suffixe aléatoire PocketBase), le HTML restant le seul porteur du délai.
- Le rendu par défaut — thème Enka, titres de taille actuelle, soulignement,
  textes actuels — reste strictement celui d'avant la personnalisation.
- Les palettes sont tenues par un test pur qui lit la feuille et vérifie les
  contrastes AA (dont la paire texte sur primaire, portée par
  `--tp-on-primary` sur les thèmes sombres, où un primaire clair ne peut pas
  porter de blanc).

## Conditions de réouverture

- **Besoin de cacher les images d'un brouillon** : des images non protégées
  devenues un risque produit rouvrent le choix (fichiers protégés + proxy
  serveur, ou S3 signé).
- **Outil de recadrage ou champ alternatif** : un champ `alt` ou un cadre
  imposé rouvre le modèle (les deux images sont décoratives, `alt=""`).
- **Thème hors page d'équipe** (annuaire, conversation, emails) : la portée
  de la classe de thème redevient une décision.
- **Cache ou 5 minutes trop long/court** : un besoin de fraîcheur immédiate
  rouvre la purge edge.
- **Palette ou réglage de titre par équipe au-delà des neuf thèmes** : un
  éditeur de couleurs libre rouvre le choix « classe CSS ».

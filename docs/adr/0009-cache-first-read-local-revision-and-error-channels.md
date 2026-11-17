# ADR 0009 — Lecture cache-first, révision locale `_rev` et modèle d'erreur à canaux

> Statut : accepté (03-11-2026). Complète l'ADR 0008 sur le versant lecture et
> erreur : l'ADR 0008 rend le cache fiable, cet ADR dit quand l'afficher, comment
> rendre l'écriture locale visible, et par où passer pour signaler un échec.

> Règles opérantes : `docs/svelte-app.md` § Conventions et § Pattern store, et
> `svelte-app/src/lib/db-sync/README.md` § Orchestrateur de session pour la
> fraîcheur.

## Contexte

L'application est offline-first en intention : Dexie garde les données, la
navigation du login est coupée après `loadCache`, et l'orchestrateur de session
expose une issue réseau. Le code ne tient pas cette promesse sur quatre points.

**Le cache n'est pas toujours lu.** `RecipesStore` et `EventsStore` créent leur
pont `liveQuery` au constructeur ; `MaterielStore` et `ProductsStore` ne le font
qu'**après** un fetch réussi. Hors ligne, les tables Dexie contiennent les
données, mais ces deux stores exposent `[]`.

**L'écriture optimiste est invisible.** `update()` écrit immédiatement dans Dexie
sans modifier `updated` (champ système serveur, retiré du payload). Le pont
compare `existing.updated !== item.updated` : à valeur égale, il saute la mise à
jour. L'utilisateur ne voit donc sa saisie qu'à la confirmation serveur, et le
rollback est invisible aussi.

**Une init de page event ne se retente pas.** `initializeForEvent` attrape
l'erreur sans la relancer, et la page marque l'event comme initialisé : une
panne réseau d'une seconde fige la page jusqu'au rechargement.

**Les erreurs se disputent trois canaux.** `App.svelte` promeut toute erreur de
`ProductsStore` en alerte globale ; huit pages remplacent leur contenu par une
alerte ; les stores n'effacent pas leur erreur au succès. Une panne transitoire
remplace donc les données du cache par un écran mort, et le message générique du
SDK s'affiche tel quel.

## Décision

Cinq arbitrages. Les mécanismes — verdicts d'init, `_rev`, seams d'erreur,
bannière de fraîcheur — sont intégralement dans `docs/svelte-app.md` et dans le
README db-sync § Orchestrateur de session.

1. **L'observation Dexie démarre avant le réseau**, dans `loadCache()` pour les
   stores de session, dès que le scope est posé pour les stores event-scoped.
   Pas de pont au constructeur pour un store à identité : il serait vivant avant
   la purge au boot.
2. **Une révision locale `_rev`, jamais envoyée à PocketBase.** Elle marque une
   écriture en attente ; la confirmation serveur remplace la ligne. Incrémenter
   `updated` localement mélangerait vérité serveur et intention locale, et
   ferait passer la confirmation pour périmée face à l'upsert conditionnel.
3. **Un canal par information** — transport, action, page non rendable, boot
   fatal — avec deux vocabulaires distincts ordonnés par un seam unique
   (`reportActionError`). Le contenu est toujours rendu depuis Dexie : une
   erreur de transport ne le remplace jamais. Le détail des canaux est dans
   `docs/svelte-app.md` § Pattern store.
4. **Hors ligne en lecture seule** : lecture, navigation, recherche et filtres
   restent disponibles, les écritures sont refusées au geste. Une file
   d'écriture avec replay est une feature distincte, hors périmètre.
5. **La fraîcheur est une dernière observation, pas un miroir de passe**, et la
   bannière est globale — non scopée par collection, choix assumé. La sonde de
   santé n'émet pas d'observation de lecture : elle peut éteindre le badge de
   connectivité sans éteindre la bannière, les deux canaux disant des vérités
   différentes. La bannière ne dit pas la connectivité.

## Alternatives rejetées

- **Pont au constructeur** : fenêtre d'identité au boot (émission des lignes de
  l'identité précédente avant la purge) et travail inutile pour un visiteur.
- **`map.set` systématique** : détruit la stabilité de référence des modèles de
  `ProductsStore` et provoque des reconstructions d'UI inutiles.
- **Comparaison de contenu / hash** : exacte, mais sur le chemin chaud de chaque
  émission `liveQuery`.
- **Incrémenter `updated` localement** : mélange vérité serveur et intention
  locale, impose de parser et reformater le format PB, et peut faire passer la
  confirmation serveur pour périmée face à l'upsert conditionnel de l'ADR 0008.
- **Erreur globale / remplacement de contenu** : une panne transitoire efface
  des données présentes.
- **Bannière de fraîcheur permanente** : bruit quand tout va bien ; la bannière
  doit signaler un état, pas occuper l'écran.
- **File d'écriture hors ligne dans ce lot** : feature à part entière (journal,
  ids client, conflits), pas une correction d'écran.
- **Afficher le message du SDK** : technique et faux dans la plupart des cas.

## Conséquences

- Un boot hors ligne affiche le cache des stores qui l'ignoraient ; une panne
  réseau ne produit plus d'écran mort.
- L'écriture optimiste et son rollback sont visibles immédiatement, sans
  attendre la confirmation serveur ni toucher à `updated`.
- Chaque information a un seul canal : plus d'alerte globale pour une erreur de
  transport, plus de toast pour une erreur de synchronisation.

# ADR 0022 — Catalogue matériel : modèle main + variantes, relation `ref` par slug stable, matrice de compatibilité descendante

> Statut : accepté (11-12-2026). Le schéma de collection et les règles vivent
> dans [`pocketbase_collections.md`](../pocketbase_collections.md) § Collection
> `materiel_catalog` ; le tri incitatif des surfaces dans
> [`ui-conventions.md`](../ui-conventions.md). Cet ADR enregistre l'arbitrage,
> la règle de curation et le coût des options écartées.

## Contexte

Le catalogue matériel était une liste plate de 151 entrées `{name, type}`
(`svelte-app/src/lib/constants/materiel-catalog.ts`), sans liens entre elles :
impossible de déclarer un besoin générique (« une gamelle ») servi par n'importe
quelle variante en stock, ni un besoin précis servi par un stock générique.
Les noms sont appariés aux inventaires existants par nom normalisé : chaque
renommage coûte une migration de données, donc la curation minimise les renoms
et justifie les siens.

## Décision

1. **Modèle main + variantes, profondeur 1.** Chaque entrée garde un nom riche
   humain. Le groupement passe par une relation unique `ref` ciblant un
   identifiant stable de l'entrée main — le `slug` (clé métier en base, id
   PocketBase en relation), jamais son nom : un renommage futur ne casse aucun
   lien. `ref` vide/`null` = main ou standalone, posé = variante ; jamais
   transitif. Le main est lui-même déclarable (besoin générique).
2. **Règle de curation en trois questions.**
   - (1) Une caractéristique qui conditionne le lieu ou la compatibilité avec
     un autre équipement sépare les mains — pleinement quand elle est nommée
     et vérifiable des deux côtés de l'appariement dans les noms du catalogue
     (formats GN, énergie friteuse/plancha/four, congélation ≠ réfrigération) ;
     sinon (relative, sans métrique au côté opposé, ou non documentée dans les
     inventaires réels : diamètre trépied, taille couvercle gamelle, fixation
     bouteille) le besoin générique reste déclarable et l'entorse est
     documentée. Arbitrés : AMB-07=C (génériques « Bouteille de Gaz » /
     « Détendeur » + variantes), AMB-08=B (main générique « Trépied Gaz »),
     AMB-09=B (main générique « Couvercle Gamelle »).
   - (2) La substituabilité d'usage courant fait la variante.
   - (3) Un alias est un pont de recherche vers un main que le mot tapé ne
     nomme pas — recherche seule, jamais rapprochement ; tri exact-avant-alias ;
     la double inscription (nom de variante et alias du main, ex.
     « chambre froide ») est légitime pour faire remonter le générique
     déclarable. **Amendement 20-12-2026** : les alias vivent aussi sur les
     variantes (ex. variante « Batteur » → alias « fouet électrique »),
     toujours en recherche seule, jamais appariement ni compatibilité.
2. **Collection PocketBase `materiel_catalog`** auto-référente (`ref` relation
   simple optionnelle), lecture publique, écriture superuser/seed uniquement,
   hors moteur db-sync avec cache Dexie public — patron `ingredient_prices`
   (ADR 0020). Source versionnée unique : le TS du catalogue, projeté par le
   seed rejouable `scripts_dev/materiel-catalog/import.ts` (upsert par slug,
   idempotent). Les champs `catalogRef` sur `materiel` et `event_materiel`
   (slug, texte) sont posés à la création depuis le nom exact, vides hors
   catalogue ; aucun backfill des inventaires existants n'est exécuté par ce
   chantier (consigné en doc future).
3. **Matrice de compatibilité descendante (profondeur 1).** Besoin générique
   servi par ses variantes, besoin précis servi par un stock générique, jamais
   entre variantes sœurs, jamais par alias. Le rapprochement reste par nom
   normalisé exact ou par slug `catalogRef` ; le matériel hors catalogue reste
   apparié par nom normalisé exact. Dans le modèle de lignes, les sources
   compatibles sont séparées des sources exactes (`compatibleSources`) pour ne
   jamais double-compter une réservation ; l'UI les montre en sous-ligne
   informative sous le besoin, la réservation se joue sur la ligne exacte.

   **Amendement 11-12-2026** — la réservation directe depuis la ligne
   compatible est livrée (condition de réouverture ci-dessous remplie) :
   l'état de réservation reste unique par source et partagé entre la ligne
   exacte et les lignes compatibles, avec un plafond égal au **plus grand**
   des besoins concernés — jamais leur somme, qui compterait deux fois la
   même réservation. L'écriture prêt reste unique par source dans
   `plannedGroups`. Le filtre équipe des besoins déclarés suit les sources
   compatibles au même titre que les exactes.
4. **Type du main cross-type.** Un main accueillant une variante d'un autre
   type (ex. « Gamelle » `cooking` / « Marmite Bain-Marie » `gaz`) porte un
   type nominal neutre ; le type utile est celui de la variante choisie et
   aucune surface ne filtre une déclaration par le type du main.
5. **Tri incitatif contextuel** (voir `ui-conventions.md`) : création
   d'inventaire → variantes avant le main ; déclaration de besoin → main avant
   les variantes, à l'intérieur de chaque famille et après les niveaux de
   pertinence (nom exact > couverture complète/alias exact > partiel).

   **Amendement 11-12-2026 (recherche)** — le pont traverse vers la famille :
   dès qu'un main est dans les résultats de recherche, par nom OU par alias,
   ses variantes qui n'ont pas matché la requête sont injectées comme
   suggestions marquées `family` (niveau de pertinence 3), placées en fin de
   famille après les matchs réels, dans les deux contextes (inventaire et
   besoin) ; le tri incitatif ne joue que pour les matchs réels — une
   suggestion ne passe jamais devant un vrai match. C'est un affichage seul :
   la matrice de compatibilité descendante ci-dessus est inchangée, et
   l'alias ne crée toujours aucun rapprochement besoin↔stock. Un alias
   partagé par plusieurs mains injecte toutes les familles concernées
   (borné par la profondeur 1).

   **Amendement 20-12-2026 (curation recettes)** — les alias de variantes
   sont admis comme ponts de recherche vers la variante nommée par le mot
   tapé, sans jamais créer de rapprochement : la résolution d'identité et la
   matrice de compatibilité restent par nom normalisé exact ou slug
   `catalogRef`. La curation des besoins génériques de recettes porte le
   catalogue à 224 entrées ; les besoins génériques « Four » et « Friteuse »
   restent hors collection, avec un champ `couvre` séparé de `ref` (familles
   de mains couvertes, variantes incluses, profondeur 1 inchangée).

### Amendement 11-12-2026 — écriture de `catalogRef` à la création supervisée

La voie de création de l'inventaire est unique : la modale catalogue. Un item
déjà possédé n'y voit que sa quantité ; lieu, description et type sont saisis
pour les seules créations, depuis la ligne catalogue ou depuis une ligne hors
catalogue créée par son nom dans la recherche. La fiche d'un item sert ensuite
à modifier ces champs, sans jamais réattacher.

Un nom libre créé dans la modale peut porter un `catalogRef` inféré du catalogue
effectif (override PocketBase ou repli TS) : on cherche dans le nom normalisé
toute séquence contiguë de tokens égale au nom complet ou à un alias complet.
Rang 1, la séquence la plus longue ; rang 2 (égalité entre familles distinctes),
la position la plus à gauche. Un fragment de nom multi-tokens ne rattache pas ;
aucune séquence complète signifie `catalogRef = ""`. Le slug écrit est celui de
l'entrée matchée (main, variante ou standalone), jamais celui d'une famille
voisine. Le rattachement est visible (badge « Catalogue : <nom> ») et son
retrait est confirmé en nommant son rôle : l'item est proposé quand un
événement déclare un besoin de cette famille ou de cette variante, et
inversement ; ne retirer que si le matériel n'a rien à voir avec cette famille.
Aucune confirmation n'est demandée à la création. Un détachement manuel persiste
tant que le nom ne change pas ; une retouche du nom le réinitialise et recalcule.
Le type pré-rempli vient de l'entrée matchée (ou de la référence inférée pour un
hors-catalogue rattaché, sinon « other ») ; un type choisi à la main n'est jamais
écrasé par une ré-inférence, et détacher conserve le type affiché.

Ce rattachement est une **écriture au geste**, pas un appariement : le moteur de
compatibilité continue de comparer slug contre slug, sans recherche par alias à
l'exécution. Le backfill des inventaires existants reste hors périmètre.

## Alternatives rejetées

**Grouper par le nom du main (`ref` texte = nom).** Rejetée : les noms servent
l'appariement aux inventaires existants et sont voués à évoluer ; un lien par
nom casse à chaque renommage.

**Séparer les mains sur toute caractéristique conditionnante théorique**
(bouteille×détendeur par gaz×fixation en huit mains). Rejetée : la fixation
n'est documentée dans aucun inventaire réel ; des mains sans prise sur le réel
empêcheraient de déclarer le besoin générique que les équipes expriment.

**Fusionner les sources compatibles dans les sources exactes des lignes.**
Rejetée : une même source servirait deux lignes et risquerait le double
comptage de réservation dans la modale unifiée ; les sources compatibles sont
donc un canal séparé, informatif.

**Synchroniser le catalogue via le moteur db-sync.** Rejetée pour les mêmes
raisons qu'ADR 0020 : donnée de référence en lecture seule, écrite par seed.

## Conséquences

- La curation résultante compte 224 entrées depuis la curation des besoins
  de recettes (206 entrées au modèle main+variantes : 150 placées — dont 27
  renommées justifiées — et 56 ajouts ; 1 absorbé, « Clé Plate Grande »
  résorbée dans les tailles 17/19 ; + 18 entrants). Chaque renommage reste
  une migration de données à mener sur les inventaires existants, hors
  périmètre de ce chantier.
- Le premier chargement du cache Dexie nécessite un accès réseau ; la source
  TS versionnée sert de repli hors ligne, identique par construction du seed.
- `catalogRef` ne couvre que les créations postérieures au schéma ; le
  backfill des lignes existantes (dont les 3 items absorbés/renommés
  sensibles) est un chantier séparé, consigné mais jamais exécuté ici.
- Toute évolution du catalogue = édition du TS + rejeu du seed ; un renommage
  ne change ni slug ni `ref`.

## Conditions de réouverture

- **Appariement bouteille↔détendeur documenté dans les inventaires réels** :
  la fixation deviendrait nommée et vérifiable des deux côtés, AMB-07
  basculerait en mains par combinaisons (Q1 pleine).
- **Profondeur > 1 exigée par un cas réel** (variante de variante) : le graphe
  et la matrice descendante devraient être redéfinis, pas étendus en silence.
- **Réservation directe depuis un besoin générique** (sans passer par la ligne
  variante exacte) : réglée par l'amendement du 11-12-2026 ci-dessus (état
  partagé par source, plafond au plus grand des besoins).

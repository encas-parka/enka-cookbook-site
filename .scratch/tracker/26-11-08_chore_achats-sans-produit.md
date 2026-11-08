# Ticket — achats sans produit : invisibles dans toute l'UI (legacy de migration)

Status: needs-triage

> Promu du backlog le 08-11 (ex-entrée `26-10-13_debt_t06-achat-products-vide`,
> source run 26-10-13 T06, mise à jour 21-10 puis triage 26-11-08). L'entrée
> backlog a été supprimée à la promotion : ce fichier est la seule trace.
> Décision produit attendue : **remédiation de données** ou **bucket UI**.

## Mandat agent

Auditer, écrire et exécuter la sonde de classification, produire le rapport et
la recommandation chiffrée. **Aucune écriture en base, aucune suppression de
ligne** sans décision explicite du mainteneur : les 234 lignes visées sont peut-
être des achats réels dont le produit a été perdu au transform.

## Le finding en une phrase

Un achat dont `products` vaut `[]` ou `null` n'apparaît **nulle part** : ni sur
une carte produit, ni dans la section « Achats sans produit actif », ni dans les
factures groupées, ni dans les statistiques financières — sauf s'il porte le
statut `expense`. Mesuré en base : plusieurs centaines de lignes dans ce cas.

## Mécanique exacte (vérifiée le 08-11)

`ProductsStore.#onDataChange` (`svelte-app/src/lib/stores/ProductsStore.svelte.ts:370-396`)
indexe les achats **par produit** :

```
if (purchase.status === "expense") → #expensePurchases (finances) ; continue
if (purchase.status === "deleted") → ignoré
for (const productId of purchase.products ?? []) → purchasesByProduct
```

Un tableau vide ou `null` n'entre donc dans **aucune** map. Les consommateurs
qui en dépendent :

- `#orphanedPurchasesInfo` (`:519-559`) itère les **clés** de
  `purchasesByProduct` — un achat non indexé ne peut pas devenir orphelin ;
- `financialStats` (`:1005-1045`) ne lit que `#expensePurchases` ;
- `groupedInvoices` (`:1057-1110`) ne collecte que les `expense`
  (`collectFacture(#expensePurchases)`) et les achats atteignables via
  `#productModels` — une ligne non-`expense` à `products: []` n'y figure pas,
  même avec un `invoiceId = FACTURE_*` ;
- l'export markdown/CSV part des modèles produit : même angle mort.

Conséquence : ces lignes sont consultables uniquement en base.

## Ce que l'UI actuelle peut produire (important pour le cadrage)

**Aucun chemin d'écriture ne crée ce cas hors `expense`.** Les deux seuls
écrivains de `products: []` portent `status: "expense"` :

- `createExpense` (`:2338-2348`) ;
- la jambe facture de `createGroupPurchase` (`:2762-2772`).

`createPurchase` écrit toujours `products: [productId]` (`:2122-2132`). Les
lignes mesurées sont donc **du legacy de la migration Appwrite**, pas un
symptôme d'un flux vivant — ce qui change la nature de la décision (données à
traiter vs. UI à ajouter).

## Mesures existantes (à re-mesurer, filtres non homogènes)

- 21-10 : `select status,count(*) from purchases where products is null or products='[]'`
  → `delivered 229, ordered 5, none 2` = **236** (expense/deleted/probe exclus
  explicitement dans la note d'origine).
- 08-11 : même famille de requête → `delivered 229, ordered 5, expense 9,
  deleted 3`.

Les deux comptes n'utilisent pas le même `WHERE` : **reformuler la requête**
avant de conclure. Attention aussi au domaine de `status` : `PurchaseStatus`
(`svelte-app/src/lib/types/store.types.ts:6-12`) inclut `requested`, `pending`,
`cancelled` et `null` — « none » dans les notes correspond probablement à
`NULL`, à confirmer, et les statuts non comptés doivent l'être.

## Audit à produire AVANT toute écriture

Une sonde read-only, dans la convention du repo
(`scripts_dev/probe-*.ts` ; modèle de harnais : `probe-t14-weak-refs.ts`, env
`scripts_dev/.env.local` = `PB_URL` / `PB_ADMIN_EMAIL` / `PB_ADMIN_PASSWORD`,
`PB_URL` en environnement prend le pas). Nom proposé :
`scripts_dev/probe-purchases-sans-produit.ts`. Axes de classification :

1. `products IS NULL` vs `products = '[]'` (deux causes possibles distinctes) ;
2. distribution complète par `status` (y compris `cancelled`, `NULL`) ;
3. **`invoiceId` non vide** : la facture existe-t-elle ? son `expense` aussi ?
   Le total affiché est-il amputé du prix de cette ligne ?
4. `price`, `store`, `who`, `notes`, `orderDate`, `deliveryDate` renseignés ?
   (une ligne « riche » est un achat réel, pas un résidu) ;
5. **`notes` / `id` permettent-ils de retrouver un produit actif du même
   `eventId`** (appariement manuel ou fuzzy sur le nom) ? Un produit homonyme
   existe-t-il encore dans `products` pour cet event ?
6. `created` / `updated` : antérieurs au cutover Appwrite → PocketBase, ou
   postérieurs ? Un `updated` postérieur signalerait une réécriture par une
   version intermédiaire de l'app ;
7. events encore vivants (un event supprimé rend la question sans objet).

Livrable de l'audit : un tableau de synthèse (classe → nombre → exemple d'ids)
et une phrase de verdict par classe. **Aucune mutation de données dans ce
ticket.**

## Options de décision (mainteneur)

- **A. Bucket UI « achats sans produit ».** Coût réel : la section
  `OrphanedPurchasesSection.svelte` est indexée par `productId` (interface
  locale `:9-16`, clé `{#each … (orphan.productId)}` `:42`, badges calculés par
  produit, texte d'alerte « ces produits ne sont plus présents dans les
  recettes » `:37-40`) — un achat sans produit impose une **forme de donnée
  nouvelle** (groupe synthétique), un libellé et une alerte conditionnels, et
  des tests composants. C'est aussi une UI permanente pour un cas que le code
  ne sait plus créer.
- **B. Remédiation one-shot** (recommandée après audit). Trois gestes possibles,
  au choix par classe : rattacher à un produit identifié (appariement du point
  5), reclasser en `expense` quand la ligne représente un total de facture, ou
  supprimer après confirmation (données sans contenu). Toujours : sonde de
  constat avant/après, journal des ids touchés, périmètre dev puis prod.
- **C. Statu quo documenté.** Zéro effort, des centaines d'achats jamais
  consultables ; il faut alors l'écrire dans `docs/pocketbase_collections.md`
  pour que l'angle mort soit connu.

Si l'audit montre que les produits ont été **perdus au transform** (et non les
achats créés sans produit), le vrai correctif vit dans
`scripts_dev/2-transform-data.ts` : le ticket se réoriente vers l'import, pas
vers l'UI.

## Garde-fou à ajouter dans tous les cas

Un test store (bon marché) sur l'invariant « une écriture non-`expense` porte
toujours au moins un produit » : `createPurchase` (`:2122`) et le lot de
`createGroupPurchase` ; les seules exceptions légitimes sont les `expense`
(`:2338`, `:2762`) et `deleted`. Sans lui, un futur chemin d'écriture peut
recréer l'angle mort silencieusement.

Contexte de vérification : `docs/svelte-app.md` § Canons de vérification ;
tests store avec vrai `ProductsStore` + `pb-sync` + transport factice
(`svelte-app/src/lib/stores/__tests__/`, harness `seed-dexie.ts`).

## Livrable

1. Sonde d'audit + rapport de classification (pas de mutation).
2. Recommandation A/B/C argumentée par les chiffres de l'audit.
3. Décision consignée ici, puis exécution du lot retenu (remédiation ou bucket),
   avec garde-fou test et `bun fmt` / `bun run check:app` / tests ciblés puis
   suite complète.

## Liens

- `svelte-app/src/lib/stores/ProductsStore.svelte.ts:184-188` (`OrphanedPurchaseKind`),
  `:370-396` (indexation), `:519-559` (dérivation des orphelins), `:1005-1110`
  (finances, factures), `:2122, 2338, 2762` (écrivains de `products`)
- `svelte-app/src/lib/components/eventProducts/OrphanedPurchasesSection.svelte`
- `svelte-app/src/lib/stores/__tests__/products-store-orphans.test.ts` (patron
  de test des orphelins)
- `scripts_dev/probe-t14-weak-refs.ts` (modèle de harnais de sonde)
- `scripts_dev/2-transform-data.ts` (si la cause est un produit perdu au transform)
- `docs/pocketbase_collections.md` (schéma `purchases`, `products`)

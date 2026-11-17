# ADR 0003 — Modèle de stock : soldes projetés, manquants définitifs, journal de mouvements différé

> Statut : accepté (24-10-2026).

> Règle opérante : `docs/pocketbase-flux-metier.md` § Le modèle de stock
> `materiel`.

## Contexte

Un item `materiel` représente N exemplaires, mais son état n'est qu'un statut
unique `ok` / `lost` / `torepair`. Au retour d'un emprunt,
[completeLoanWithReturn](../../svelte-app/src/lib/stores/MaterielStore.svelte.ts)
projette ce statut sur **tout l'item** : perdre les 3 unités prêtées d'un stock
de 50 marque les 50 « perdues » ; 1 cassé sur 12 rend les 12 « à réparer » et
les fait disparaître du sélecteur d'emprunt. Dans l'autre sens, 2 manquants
sur 12 sans casse laissent l'item « ok » et 12 disponibles annoncés — on peut
réserver des unités qui n'existent plus
([enrichMateriel](../../svelte-app/src/lib/utils/materiel.utils.ts) ne soustrait
jamais les unités cassées ou manquantes). Aucun geste ne remet des unités en
service, et un statut posé à la main est écrasé au retour suivant.

Au-delà du correctif, le mainteneur demande que l'évolution du stock dans le
temps reste préservable (100 assiettes en janvier, +50 achetées en mars, −5
perdues en juin) — sans sérialiser chaque exemplaire : 200 assiettes ne
méritent pas 200 records.

## Décision

Trois arbitrages. Le détail des champs, des gestes et du journal différé est
dans `docs/pocketbase-flux-metier.md` § Le modèle de stock.

1. **`quantity` signifie ce qui existe physiquement.** Les manquants déclarés
   au retour le décrémentent définitivement — la disparition est assumée et
   l'emprunt complété reste le registre de la perte. Un compteur parallèle
   `missingQuantity` dupliquerait la source de vérité.
2. **Le champ `status` est supprimé du schéma.** C'est une dérivation
   d'affichage, jamais une donnée ; la disponibilité se calcule. Deux gestes
   explicites — remise en service et réforme — sont la seule manière de
   réintégrer ou de retirer des unités.
3. **Le journal de mouvements est différé.** Le principe est acté : la source
   de vérité des variations sera une collection dédiée, dont `quantity` et
   `repairQuantity` sont les projections. Le lot 1 s'interdit ce qui le
   contrarierait, sans livrer le journal. La cible, la causalité et le backfill
   sont dans le doc porteur.

## Alternatives rejetées

- **Compteur `missingQuantity` séparé** (conserver la taille d'origine du
  stock) — duplique la source de vérité et impose l'invariant
  `missing + repair ≤ quantity` pour un bénéfice déjà porté par les lignes
  d'emprunt.
- **Exemplaire sérialisé** (un record par unité) — juste mais surdimensionné :
  quelques dizaines d'items à quantités faibles, sélection unitaire dans le
  formulaire d'emprunt, migration de toutes les lignes existantes.
- **Ne plus projeter du tout au retour** — coût quasi nul, mais l'inventaire
  reste aveugle aux pertes : la sur-réservation d'unités disparues persiste,
  simplement sans écriture automatique.
- **Conserver `status` comme cache dérivé** — deux sources de vérité à
  resynchroniser, et le retour recommencerait à écraser.
- **Journal dès le lot 1** — une collection de plus (sync, règles) dans un lot
  de migration déjà large, pour un historique qu'aucune UI n'affiche encore ;
  l'onglet historique de la page matériel sera son premier consommateur.

## Conséquences

- Le retour d'emprunt n'écrit plus aucun statut : l'écrasement du statut manuel
  disparaît structurellement, et les sélecteurs se basent sur la disponibilité
  calculée.
- L'historique antérieur au journal ne sera pas reconstitué ; les pertes
  survenues entre la livraison du modèle et le journal restent, elles,
  reconstituables depuis les emprunts complétés.
- Vocabulaire acté au glossaire ([GLOSSARY.md](../GLOSSARY.md)) : **manquant**,
  **mouvement de stock**, **remise en service**, **réforme**.

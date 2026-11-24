# Licence des données de prix

Ce document couvre les **données** produites dans ce dossier :
`ingredient-prices.json` (seed, base de données dérivée). `build-report.md`
est un document d'audit dérivé des mêmes données ; il porte l'attribution et
les limites ci-dessous.

## ODbL 1.0

Le seed est une **base de données dérivée** d'Open Prices. Il est publié sous
**Open Database License (ODbL) 1.0** :
<https://opendatacommons.org/licenses/odbl/1-0/>.

### Attribution (ODbL §4.3)

> Contains information from **Open Prices**
> (<https://prices.openfoodfacts.org>), which is made available under the
> **Open Database License (ODbL 1.0)**.

L'attribution doit rester visible dans toute surface qui affiche les prix
estimés, y compris l'UI de coût des recettes.

### Partage à l'identique

Si vous rendez publique une version modifiée de cette base, ou un extrait
substantiel, vous devez la conserver sous ODbL et préserver l'attribution
ci-dessus. Les œuvres produites à partir de la base (par exemple un calcul de
coût affiché à l'utilisateur) ne sont pas, par elles-mêmes, des bases
dérivées ; les données de prix qu'elles contiennent le restent.

## Snapshot

- Source : dumps JSONL quotidiens d'Open Prices.
- Snapshot : **2026-11-23**.
- URL, date et sha256 des trois dumps : [`dumps.json`](./dumps.json).
- Détail du protocole : [`README.md`](./README.md).

## Code

Les scripts de ce dossier (`*.ts`, `*.json` de curation) suivent la licence
du dépôt : voir `readme.md` à la racine (GPL-3.0). La licence des données
(ODbL) est indépendante de celle du code.

## Absence de garantie

Les prix sont des **estimations** issues d'un échantillon contributif, sans
garantie de représentativité, d'exactitude ni de fraîcheur. Voir les limites
dans [`build-report.md`](./build-report.md).

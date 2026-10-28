# Enka Cookbook Site

## Présentation

Ce dépôt héberge un site permettant le partage de recettes de cuisine et d'organisation collective de cantine militante [https://enka-cookbook.oupla.net/](https://enka-cookbook.oupla.net/)

Enka cookbook est un outil pour les collectifs cuisinant à l'occasion d'événements militants/solidaires. Il permet notamment le partage de recettes de cuisine (avec calcul des quantités en fonction du nombre de couverts prévus), la création de menus et séries de menus pour des événements se déroulant sur plusieurs jours, la gestion du liste de course collaboratives, la reparition des tache.

## Organisation de cantines

Ces pages événements permettent:

- de rassembler différentes recettes pour le nombre de couverts prévus pour chaque repas / chaque jours.

- de lister l'ensemble des ingrédients nécessaires pour l'ensemble des recettes, avec le calcul des quantités totales pour chaque ingrédient. Il est possible d'y déclarer les produits acheté, et ainsi d'organiser l'approvisionnement.

### Impression et export PDF

Les pages de recettes, de menus et de listes de course sont optimisés pour des rendu d'impression propres (noir et blanc, saut de page automatique, boutons et menu de navigations masqué, etc.)
Une section permet d'imprime les menus pour un affichage destiné au mangeur•euses.

### License

Ce site est diffusé sous licence [GPL-3.0](https://opensource.org/license/gpl-3-0/). En publiant des recettes sur celui-ci, vous acceptez que celle-ci hérite de cette licence.

## Développement

Prérequis : [Bun](https://bun.sh) **^1.4.4** — le formatage repose sur le formateur natif `bun fmt` (config `bunfig.toml`) et le check sur `svelte-check-native`.

```bash
bun install

bun run dev:pb    # PocketBase (port 8090)
bun run dev:app   # app SvelteKit (port 5173)
bun run dev:all   # les deux en parallèle
bun run check     # typecheck (racine) — check:app pour le check complet
bun run format    # formatage (bun fmt)
```

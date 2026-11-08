---
name: backlog
description: "Trier, filtrer et traiter le backlog du projet (`.scratch/tracker/backlog/`) par Lane : quick-win, decision-produit, decision-archi, chantier. Utiliser dès qu'on parle de backlog, de triage, de quick wins, de décisions produit ou archi, de chantiers, ou pour lancer un sous-agent sur un groupe (par exemple un grilling sur les décisions produit)."
---

# Backlog — lanes et workflows

Le backlog vit dans `.scratch/tracker/backlog/`. C'est un **ensemble de findings ouverts, pas un journal** : un fichier existe si et seulement si le finding est ouvert, et il se supprime dès qu'il est implémenté ou rejeté. L'historique git est l'archive ; on ne coche pas, on n'annote pas.

La grammaire complète et les règles du tracker vivent dans `docs/agents/issue-tracker.md`. Cette skill ajoute la couche de triage opérationnelle.

## 1. Lire une entrée

```markdown
> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: decision-produit · Urgence: soon · Source: <run/ticket> · Ancre: <fichier:ligne>

- Le finding en 2–3 lignes : constat, impact, reco (chemin de fix, helper existant, test à retourner).
```

Trois axes, volontairement orthogonaux :

- **Tag** — nature du travail : `bug`, `typo`, `debt`, `doc`.
- **Lane** — mode de traitement : `quick-win`, `decision-produit`, `decision-archi`, `chantier`.
- **Urgence** — timing : `soon`, `light`, `someday`.

Les valeurs s'écrivent sans backticks, pour que le grep reste trivial. Le nom du fichier `<YY-MM-DD>_<type>_<slug>.md` porte le Tag, pas la Lane.

## 2. Choisir la Lane

| Lane               | Sens                                        | Sortie attendue                                            |
| ------------------ | ------------------------------------------- | ---------------------------------------------------------- |
| `quick-win`        | Aucune décision requise, borné, ≤ 1 session | Diff + tests, entrée supprimée                             |
| `decision-produit` | Arbitrage mainteneur/produit nécessaire     | Décision écrite → ticket, ADR, ou rejet                    |
| `decision-archi`   | Arbitrage architectural nécessaire          | ADR dans `docs/adr/` (ou rejet documenté)                  |
| `chantier`         | Implémentation multi-étapes                 | `/wayfinder` → `/to-spec` → `/to-tickets`, ou `/implement` |

```mermaid
flowchart TD
    A[Nouvelle entrée] --> B{Une décision<br/>est-elle requise ?}
    B -- non --> C{Bornée, ≤ 1 session ?}
    C -- oui --> D[Lane: quick-win]
    C -- non --> E[Lane: chantier]
    B -- oui --> F{Produit / usage<br/>ou architecture ?}
    F -- produit --> G[Lane: decision-produit]
    F -- archi --> H[Lane: decision-archi]
```

Un `Tag: bug` n'est pas une Lane : un bug trivial est `quick-win`, un bug à diagnostiquer est `chantier`. De même, un `debt` peut être n'importe laquelle des quatre.

## 3. Lister un groupe

```bash
grep -l 'Lane: quick-win'        .scratch/tracker/backlog/*.md
grep -l 'Lane: decision-produit' .scratch/tracker/backlog/*.md
grep -l 'Lane: decision-archi'   .scratch/tracker/backlog/*.md
grep -l 'Lane: chantier'         .scratch/tracker/backlog/*.md
grep -l 'Tag: bug'               .scratch/tracker/backlog/*.md
grep -H 'Lane:' .scratch/tracker/backlog/*.md | sort
```

Filtrer par urgence : `grep -l 'Urgence: soon' .scratch/tracker/backlog/*.md`.

## 4. Traiter une Lane

### quick-win

1. Lire les entrées du lot, regrouper par zone touchée.
2. Implémenter avec `/tdd` aux seams concernés (canons de vérification : `docs/svelte-app.md`).
3. `bun fmt <fichiers>`, check complet (`bun run check:app`), tests ciblés puis suite complète une fois.
4. Click-through si l'UI est touchée (skill `browser-clickthrough`).
5. Supprimer les entrées du backlog dans le même commit.

### decision-produit

La sortie est une décision, pas du code : lancer `/grilling` (ou `/grill-with-docs` si le code est nécessaire pour trancher) sur le groupe. Pour chaque entrée, reformuler la décision, poser 2–3 options avec leurs conséquences, recommander. La décision se consigne en ticket, ADR, ou suppression de l'entrée.

### decision-archi

`/grilling` puis ADR dans `docs/adr/`. Si l'espace est flou, `/wayfinder` d'abord. La décision s'acte avant le code ; un correctif d'écran n'est pas un lieu de décision.

### chantier

`/wayfinder` → `/to-spec` → `/to-tickets`, puis `/implement`. Un chantier qui tient finalement en une session se requalifie en `quick-win`.

## 5. Lancer un sous-agent sur un groupe

1. Obtenir la liste : `grep -l 'Lane: decision-produit' .scratch/tracker/backlog/*.md`.
2. Donner au sous-agent un mandat explicite et la liste des fichiers.
3. Borner son périmètre d'écriture.

Template :

```text
Tu traites un groupe du backlog ENKA-COOKBOOK.
Entrées : <liste issue du grep>
Lis chaque fichier. Tâche : <grilling | triage | implémentation>.
Contexte : docs/svelte-app.md, docs/pocketbase_collections.md, ADR concernés.
Contraintes : écris uniquement dans <périmètre> ; aucune décision produit
sans validation du mainteneur.
Sortie : <synthèse + questions fermées | plan | diff + tests>.
```

## 6. Fermer une entrée

- Implémentée ou rejetée → **supprimer le fichier**, jamais cocher ou annoter.
- Un finding né pendant un run ouvert va dans `<feature>/issues/`, pas dans `backlog/`.
- Un **ticket orphelin** (`feat`/`bug`/`refactor`/`docs`/`chore`/`spike`) vit à la racine du tracker avec un `Status:` — pas dans `backlog/`, et il ne porte pas de `Lane`.
- Le cutover (`S2`) vit dans la checklist du plan de migration (`.agents/plans/0_migration-overview.md`), pas dans le backlog.
- Le code ne cite pas de ticket : il pointe la sonde commitée (`scripts_dev/probe-*.ts`).

## 7. Pièges

- Une entrée qui n'appelle aucune décision et tient en ≤ 5 lignes se corrige, elle ne se file pas.
- `Lane: decision-produit` est un stop : le code attend la décision.
- Une entrée `decision-archi` sans ADR à la clôture est une décision non actée.
- Une Lane se choisit sur le mode de traitement, pas sur l'effort ressenti : « ça a l'air long » ne fait pas un `chantier` si aucune décision n'est requise.

# Garde d'écriture hors ligne : règle dispersée dans chaque handler

Archive — décision close le 08-11-2026. Conservée pour sa **raison d'être** :
si la file d'écriture hors ligne (`.scratch/tracker/backlog/26-11-03_debt_offline-write-queue.md`)
est planifiée, la question « où vit la règle » se rouvre avec la forme connue.
Rien ici n'est du travail ouvert.

Tag: debt · Source: review intermédiaire puis finale sync-hardening (04-11) · Ancre: svelte-app/src/lib/utils/write-guard.svelte.ts

## Décision close

La garde reste **au geste**, dans les handlers UI : c'est une politesse d'UX,
pas un invariant de données. Le moteur `pb-collection` reste hors de la garde
(ADR 0009 §5 inchangé). Ce qui a été corrigé en revanche, c'est la **source de
vérité** :

- `isOnline()` lit l'évidence réseau de `presence` (propriétaire unique de la
  connectivité) au lieu de `navigator.onLine` directement ;
- seul `offline` refuse ; `unreachable` est **tenté** (l'évidence peut être
  périmée, l'écriture est la meilleure sonde ; rollback + canal d'action
  couvrent l'échec) ;
- on lit `state.network`, jamais `presence.status` — le statut affichable
  priorise `expired`, qui masquerait une coupure réseau ;
- la règle et ses exceptions sont écrites dans `docs/ui-conventions.md`
  § Écriture hors ligne ; la note d'implémentation d'ADR 0009 §5 est alignée.

## Faits mesurés (08-11)

- **68 appels** `allowWrite()` dans les `.svelte`, pour **2 tests composants**
  (EventTodoModal, CreateCategoryModal) + le test unitaire du garde.
- `isOnline()` n'est pas qu'un refus : c'est aussi un **prédicat réactif** dans
  quatre `$derived` — `EventMaterielCard.canUserEdit`, `MaterielCard.canEdit`,
  `EventPosterPage.canEdit`, `EventDocumentEditPage.performAutosave`. La garde
  doit donc rester réactive ; d'où le miroir `$state` alimenté par
  `presence.subscribe`.
- Un oubli de garde **n'est pas une corruption** : écriture optimiste Dexie,
  échec réseau, rollback (`_rev` restauré, ADR 0009 §3), toast d'erreur
  d'action. Le symptôme est une UX mensongère (flash puis échec), pas une perte
  de données.
- Deux sources de connectivité coexistaient : `svelte/reactivity/window` pour
  la garde, `presence` pour le badge. Supprimé.

## Ce que l'option « moteur » aurait coûté (écartée)

Politique injectée dans `pb-collection` : une règle, un test, classe de bug
morte. Quatre points d'insertion, vérifiés dans le code :

| Entrée | Ligne | Contrainte d'ordre |
| --- | --- | --- |
| `create` | `pb-collection.ts:1659` | avant l'appel réseau |
| `update` | `pb-collection.ts:1698` | avant le `getOne` de réhydratation (:1712) **et** avant l'écriture optimiste (:1733) |
| `remove` | `pb-collection.ts:1795` | avant le `table.delete` optimiste (:1805) |
| `sendBatch` (noyau atomique partagé) | `pb-collection.ts:713` | avant toute écriture locale |

Coût complet, non négligeable : sentinelle d'erreur + classification dans
`sync-error-messages.ts` ; **sévérité** du message (le refus moteur passerait par
`toastService.error`, rouge, au lieu du `warning` orange actuel) et
**clignotement** de `toastService.track` (toast de chargement avant l'échec) —
donc toucher aussi le seam d'erreur (ADR 0009 §7) ; puis retirer progressivement
les 68 gardes UI. Soit moteur + taxonomie d'erreur + 68 fichiers, plus un
ADR 0013 amendant 0009 §5.

**Piège identifié** : garder les 68 gardes UI *et* poser la politique moteur est
le pire des deux mondes — on paie le moteur, on garde la dispersion, et on
bloque la file d'écriture future (les gardes UI refuseraient avant le moteur).

## Conditions de réouverture

- un oubli de garde observé en revue ou au click-through (le filet prouve sa
  valeur sur un cas réel) ;
- la file d'écriture hors ligne planifiée : le moteur devient le point
  d'inversion naturel (la politique passe de « refuse » à « met en file ») ;
- une vague de nouvelles surfaces d'écriture (nouveau domaine, import, admin).

## Décisions de session (verrouillées)

1. **Source de vérité** : `presence`, pas le navigateur.
2. **Périmètre du refus** : `offline` seul ; `unreachable` tenté ; `expired`
   passe (la modale de session est le canal dédié).
3. **Nature** : politesse d'UX, pas invariant de données.
4. **File d'écriture** : endormie, pas morte → toute couture doit rester
   réversible.
5. **UX** : refus au clic par défaut ; grisage réservé aux modes d'édition.
6. **Doctrine de migration** : le cutover ne gèle rien ; la contrainte est la
   migrabilité (`scripts_dev/doc_migrationPb.md` § Contrat de migrabilité).

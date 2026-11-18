# ADR 0016 — Garde d'écriture hors ligne : la règle vit au geste, pas dans le moteur

> Statut : accepté (08-11-2026). Amende la note d'implémentation de l'ADR 0009 —
> hors ligne en lecture seule, qui laissait la file d'écriture « différée » sans
> dire où vit le refus. La règle opérante et ses exceptions sont dans
> `docs/ui-conventions.md` § Écriture hors ligne — cet ADR n'enregistre que
> l'arbitrage et le coût de l'option écartée.

## Contexte

La garde d'écriture hors ligne refusait les écritures depuis les handlers UI :
un appel `allowWrite()` par geste, dans des dizaines de composants. Une review
de durcissement du moteur de synchronisation a posé la question d'inversion :
la politique doit-elle vivre dans `pb-collection` (un point unique, une règle
testable) ou rester au geste ?

## Décision

Deux arbitrages. La règle, ses exceptions et le miroir réactif de connectivité
sont dans `docs/ui-conventions.md` § Écriture hors ligne.

1. **La garde reste au geste**, dans les handlers UI ; le moteur `pb-collection`
   reste hors de la garde : les passes de synchronisation et les tests écrivent
   sans navigateur.
2. **Un oubli de garde n'est pas une corruption.** L'écriture optimiste échoue,
   le rollback restaure `_rev` et le canal d'action signale l'échec : le symptôme
   est une UX mensongère — un flash puis un échec —, pas une perte de données.
   C'est ce qui rend la dispersion supportable.

## Option écartée : la politique dans le moteur

Politique injectée dans `pb-collection` — une règle, un test, une classe de bug
morte. Quatre points d'insertion, chacun avec sa contrainte d'ordre :

| Entrée | Contrainte d'ordre |
| --- | --- |
| `create` | avant l'appel réseau |
| `update` | avant le `getOne` de réhydratation **et** avant l'écriture optimiste |
| `remove` | avant le `table.delete` optimiste |
| `sendBatch` (noyau atomique partagé) | avant toute écriture locale |

Coût complet, non négligeable : sentinelle d'erreur et classification dans
`sync-error-messages.ts` ; **sévérité** du message (le refus moteur passerait par
`toastService.error`, rouge, au lieu du `warning` orange actuel) et
**clignotement** de `toastService.track` (toast de chargement avant l'échec) —
donc le seam d'erreur (ADR 0009 — messages app-side) ; puis retrait progressif
des gardes UI. Soit moteur + taxonomie d'erreur + tous les sites d'appel.

Piège identifié : garder les gardes UI **et** poser la politique moteur est le
pire des deux mondes — on paie le moteur, on garde la dispersion, et on bloque
la file d'écriture future (les gardes UI refuseraient avant le moteur).

## Conséquences

- Un handler qui oublie la garde n'est pas bloqué structurellement : décision
  assumée (politesse d'UX, pas invariant de données). Le filet est la review et
  la passe click-through.
- Une seule source de connectivité : `presence`. Le navigateur n'est plus une
  seconde vérité.
- Mesure datée (08-11) : 68 appels `allowWrite()` dans les `.svelte`, pour 2
  tests composants et le test unitaire du garde. La dispersion croît avec chaque
  surface d'écriture nouvelle — c'est le coût accepté de l'option « au geste ».

## Conditions de réouverture

- Un oubli de garde observé en revue ou au click-through : le filet prouve sa
  valeur sur un cas réel.
- La file d'écriture hors ligne planifiée : le moteur devient le point
  d'inversion naturel, la politique passant de « refuse » à « met en file ».
- Une vague de nouvelles surfaces d'écriture (nouveau domaine, import, admin).

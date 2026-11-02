# 14: Merge strategies contributors (C6 restant)

Type: feat
Status: done
Blocked by: 08

**Ce que ce ticket livre** : deux participants RSVP à une seconde d'écart ne
perdent plus l'écriture du premier. Le tableau JSON `contributors` d'`events`
déclare sa stratégie de merge — `mergeByKey` existe dans la lib, testé, câblé
nulle part avant ce ticket (ex. `respondToInvitation`). Le lot inclut trois
éléments de périmètre, tranchés en revue le 02-11 : le merge `contributors`,
la suppression des méthodes de repas mortes, et la garde lock sur le putaside
(`addRecipeToEvent`).

**Détail** (revue 02-11, décision amendée) :

- `mergeStrategies` sur la collection d'EventsStore :
  `contributors: mergeByKey("id")` (union, conflit même-clé = **local fait
  foi** — sémantique « mon entrée RSVP fait foi »).
- `meals` **ne déclare pas de stratégie** : mesuré — l'édition courante (ajout,
  re-datation, retrait de recette) passe par le formulaire EventEditPage sous
  lock (push tableau entier), et les méthodes store granulaires sont mortes.
  Brancher `mergeByKey("date")` ne protégerait aucun flux réel tout en s'y
  présentant comme une protection (faux-ami). La concurrence des repas est
  portée par le lock ; la dette JSON est instruite en backlog
  (`26-11-01_debt_json-fields-data-model.md`).
- Le merge est **write-side** : `update()` relit le serveur (getOne) avant le
  push stratégique. Il annule l'effet d'un cache périmé (fenêtre SSE) et laisse
  ouverte la seule course getOne→push (~1 RTT). Le design CAS (`updated`
  comparé à l'envoi + retry re-merge, hook serveur) est le remède de réserve —
  non implémenté, consigné ici.
- Option lib `update(id, data, { merge?: boolean })` : toute écriture
  destructrice (retrait d'une entrée) passe `merge: false` — une union par clé
  ne sait pas exprimer une suppression. Seul site : `removeContributor`.
- **Putaside** (`addRecipeToEvent`, hors lock aujourd'hui) : vérifie le lock
  `event_<id>` via `locksService.getLock` ; lock détenu par autrui → erreur
  typée `ResourceLockedError` + message dans le modal. Lecture réseau en échec
  → autorisé (écritures online-only, le push échouera de toute façon).
- **Nettoyage** : `addMeal`/`updateMeal`/`deleteMeal` du store sont sans
  appelant (prod et tests) — supprimées.

**Critères d'acceptance :**

- [x] Test de contrat (ADR 0004, seam store — forme `EventTodosStore`) :
      deux écritures concurrentes sur `contributors` → union sans perte ;
      conflit même-clé → local gagne
      — `events-store-merge-strategies.test.ts` (union, collision),
      `pb-collection-merge-option.test.ts` (option lib).
- [x] Écrasement entrant simulé : cache local périmé/clobberé → l'écriture
      suivante préserve l'entrée tierce (relecture serveur du merge)
      — 3ᵉ test de la suite merge (cache clobberé + entrée tierce).
- [x] `removeContributor` non régressé avec la stratégie active
      — 4ᵉ test de la suite merge (`merge: false` effectif).
- [x] Putaside : lock d'autrui → refus typé sans écriture ; self lock / pas de
      lock / lock illisible → autorisé — `events-store-lock-guard.test.ts` (4).
- [x] Méthodes de repas mortes supprimées (0 référence)
      — `addMeal`/`updateMeal`/`deleteMeal` retirées, check TypeScript vert.
- [ ] Le flux RSVP existant reste vert (click-through deux navigateurs) —
      passe humaine, pointeur `clickthrough.md` § Ticket 14.
- [x] `bun run check` + tests verts, une fois (log `/tmp/opencode`)
      — check 198 fichiers 0 erreur, suite 118 fichiers / 799 tests
      (`/tmp/opencode/check-14.log`, `/tmp/opencode/tests-14-merge-strategies.log`).

## Comments

- 02-11 — Amendement après revue : `meals` sort du périmètre (faux-ami mesuré :
  tous les flux courants passent par le formulaire sous lock ;
  `addMeal`/`updateMeal`/`deleteMeal` sans appelant). Le putaside hors lock
  (recette mise de côté, `date: ""`) est la seule fenêtre réelle sur les repas
  → garde lock ajoutée au lot ; fenêtres résiduelles (deux putasides
  simultanés, course getOne→push) documentées, remède CAS en réserve.
- 02-11 — RPC serveur générique (merge ou opérations par entrée) étudiée et
  écartée comme correctif immédiat : routes custom privilégiées → réplication
  de la matrice de grants + allowlist (précédent `invite-to-team.pb.js`),
  stratégie dupliquée en JSVM non testé. Versée comme option à instruire au
  backlog data-model, face à la bascule rows.
- 02-11 — Feedback du putaside verrouillé : toast spécialisé via
  `toastService.track({ error: (err) => … })` (convention `startEditing`), pas
  de modale dédiée.

# 21: Realtime — présence dérivée (statut observé, pas verdict posé)

Type: task

**What to build:** le badge de connectivité est une **projection d'observations
datées**, plus un verdict écrit par la dernière passe de resync. Un module
possède l'évidence (réponses HTTP, `PB_CONNECT`/`onDisconnect`, refus d'auth,
verdicts de passe, sonde de santé) et dérive l'affichage ; une preuve positive
**réfute** une dégradation (SSE haut ⟹ serveur joignable ; réponse 2xx ⟹
serveur joignable) ; une dégradation non réfutée se re-sonde au lieu d'attendre
le prochain resync. Corrige aussi le faux « temps réel indisponible » produit
quand le verdict tombe sur des souscriptions armées quelques millisecondes plus
tôt.

**Blocked by:** 20 (done).

**Status:** done

**Surfaces :** `svelte-app/src/lib/db-sync/presence.ts` (nouveau), `pb.ts`,
`pb-realtime.ts`, `pb-collection.ts` (`isLive`, entrée de souscription),
`session-orchestrator.ts` (`#ensureRealtime`, `#realtimeIsLive`, verdict),
`stores/StatusBarStore.svelte.ts`, `stores/GlobalState.svelte.ts`, `App.svelte`,
`components/ui/StatusBar.svelte`, tests, `docs/adr/0007-realtime-lifecycle-and-identity.md`
§6, `docs/flux-session.md`.

## Invariants

1. **Un propriétaire.** `presence.ts` possède l'état de connectivité.
   `StatusBarStore` projette ; `setServerStatus` disparaît. Seul `expired` reste
   un événement d'auth (`recordAuthExpired` / `recordAuthOk`), pas une écriture
   directe de l'affichage.
2. **Évidence datée, deux réfutations.**
   - `PB_CONNECT` ⟹ serveur joignable **et** SSE haut (le serveur vient
     d'émettre sur le flux) ;
   - une réponse HTTP 2xx ⟹ serveur joignable.
3. **Une dégradation se re-sonde.** Tant que l'état dérivé est `unreachable`,
   `pb.health.check()` toutes les 15 s, arrêt dès `ok`. Jamais hors ligne,
   jamais sans session. (La sonde ne sert pas à `realtime-down` : la
   reconnexion SSE appartient au SDK.)
4. **Pas de dégradation sans observation.** `403`/`404` et requêtes annulées
   (`isAbort`, auto-cancel du SDK) ne changent rien ; `401` → `expired`.
5. **Pas de révélation périmée.** `offline` (navigator) reste prioritaire ; au
   retour `online`, l'évidence HTTP/SSE d'avant-coupure est **invalidée** :
   l'ancien statut n'est pas réaffiché, on attend la première observation
   (grâce silencieuse).
6. **En attente n'est pas morte.** `isLive()` distingue une souscription
   *pending* (enregistrée, soumission non réglée) d'un *rejet* (entrée retirée
   de la map, donc non enregistrée). Un verdict de resync qui tombe pendant
   l'établissement ne dégrade pas le statut ; la résolution met l'état à jour.
7. **Priorité d'affichage inchangée :** `expired` > `offline` > `unreachable` >
   `realtime-down` > lock. « Connecté » reste silencieux.

## Décisions prises (ne pas ré-ouvrir)

- `pb.afterSend` (hook SDK, inutilisé aujourd'hui) est le seam des réponses ;
  les échecs de transport sont observés aux deux classements existants
  (`pb-collection`, `#handleNetworkPhase`) — pas de monkey-patch de `pb.send`.
- Les libellés du composant ne changent pas.
- `pb-realtime` signale désormais `"up"` à **chaque** `PB_CONNECT` (y compris
  la première), `"down"` après le debounce 3 s, `null` au teardown. « up » ne
  signifie pas « connecté » : c'est « transport joignable ».
- Pas de bouton « vérifier » ici : décision produit au portail (candidat 22).

## Critères

- [x] `presence.ts` expose un état dérivé **pur**, testable sans DOM (table de
transitions couverte). (`presence.test.ts`, 29 tests ; module sans import, vérifié par
`architecture.test.ts`)
- [x] `StatusBarStore` ne contient plus aucune écriture de statut serveur
(`grep setServerStatus` vide) ; l'état vient de `presence`. (`StatusBarStore` projette
`presence.status` ; `StatusBar.test.ts`)
- [x] `PB_CONNECT` efface `unreachable` **et** `realtime-down` (preuve : fail →
SSE up → silence). (`presence.test.ts` ; `StatusBar.test.ts` § réfuté par PB_CONNECT)
- [x] Une réponse 2xx efface `unreachable` (preuve : fail → `afterSend(200)` →
silence, sans attendre de resync). (`pb.ts` `afterSend` ; `presence.test.ts` ;
`StatusBar.test.ts` § 2xx efface sans resync)
- [x] `unreachable` lance la sonde de santé ; succès → `ok` et arrêt ; échec →
état conservé (fake timers, aucune sonde hors ligne). (`presence-runtime.test.ts` : 15 s,
arrêt au succès, échec retenté, jamais hors ligne, jamais sans session)
- [x] `403`, `404` et requêtes annulées ne changent pas l'état ; `401` →
`expired`. (`presence.test.ts` table de transitions ; `afterSend` ne réagit qu'à 2xx/401 ;
un abort n'atteint pas `afterSend`)
- [x] `offline` → `online` ne réaffiche pas l'ancien statut (test composant :
rien avant la première observation). (`presence.test.ts` § network ;
`StatusBar.test.ts` § offline → online)
- [x] `#ensureRealtime` pendant une soumission différée, socket haute : le
verdict n'est pas dégradé ; un rejet d'établissement le dégrade ensuite.
(`realtime-establishment.test.ts` collection Dexie réelle + transport différé ;
`pb-collection-subscribe.test.ts` § pending vs rejet)
- [x] Priorité et libellés d'affichage inchangés (test composant `StatusBar`).
(`StatusBar.test.ts` : expired > offline > unreachable > realtime-down > lock)
- [x] `bun run check`, `bun run test`, `bun run check:cycles` verts.
(204 fichiers 0 erreur ; 154 fichiers / 1120 tests ; 4 SCC baseline, aucun nouveau —
`/tmp/orchestrate/tests-final-ticket21.log`)
- [x] Docs : ADR 0007 §6 amendé (règle de réfutation + sources d'évidence),
`docs/flux-session.md` § contrat de statut aligné ; aucun « connecté »
affiché sans preuve, aucune dégradation maintenue sans re-vérification.
(ADR 0007 §3/§6/§8 ; `docs/flux-session.md` §5 ; `db-sync/README.md`)

## Écart assumé à la clôture

`isLive()` a été simplifié à « enregistrée + socket haute » : le champ `accepted`
disparaît, puisqu'un rejet retire l'entrée. Conséquence documentée (ADR 0007 §8) :
le filet `#hasRegisteredDeadRealtime` ne couvre plus la re-soumission silencieusement
refusée d'une souscription déjà acceptée — invisible à l'app avant comme après cet
ticket, et du ressort du superviseur unique (`26-11-03_debt_realtime-supervisor-unique`).

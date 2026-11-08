> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: decision-archi · Urgence: someday · Source: analyse ticket 14 (run 26-11-01) · Ancre: EventsStore.svelte.ts:60 (sync events), docs/pocketbase_collections.md (schéma JSON)

## Constat

Les tableaux JSON édités de façon collaborative sont une dette de concurrence récurrente : `todos` a déjà basculé en lignes (ticket 13), `contributors`/`meals` restent en JSON (ticket 14 : merge write-side sur contributors ; meals restent RMW sous lock). La normalisation des meals (`event_meals` + `event_meal_recipes`) déplacerait le problème aux sous-tableaux si faite à un seul niveau. La question mérite une étude globale, pas un patch champ par champ.

## Périmètre d'investigation (demande auteur)

1. **Inventaire** : tous les champs JSON des collections syncées (`events.contributors`, `events.meals`, miroir `events.date` ; vérifier toute autre collection — `recipeData`, `productNeeds`, etc.) et, par champ : qui écrit, sous quel lock, exposition à l'édition concurrente, fenêtres connues (dont putaside hors lock — fermé en partie par le garde lock du ticket 14).
2. **Recherche best-practice data-model** pour l'édition concurrente : collections à lignes (normalisation 2 niveaux : `event_meals` + `event_meal_recipes`), tombstone inline (flag `removed` dans le tableau, sans compaction), merge strategies lib, statu quo RMW + lock. À confronter aux ADR existants (0003, 0006).
3. **Implications app** : `productEnrichment` (besoins produits/achats dérivés des meals), formulaires EventCreate/EventEditPage (shadow draft), miroir `date`, page détail, flux RSVP.
4. **Migration** : script one-shot `scripts_dev/` (ids conservés, idempotent) + gel du champ JSON puis drop (deux releases), sur le patron du ticket 13.
5. **Livrable** : propositions + matrice d'évaluation (concurrence, coût de migration, UX, maintenance) → décision en ADR si bascule retenue.

Déclenchement possible : incident réel de perte d'écriture, ou nouvelle surface d'édition concurrente qui montre le bout. Merite un effort wayfinding/spike quand pris en main, pas un préimplémentation.

## Options à évaluer (brainstorming 02-11, à instruire par l'étude)

| Option | Fenêtre getOne→push | Suppression | Règles API | Testabilité | Remarque |
| --- | --- | --- | --- | --- | --- |
| Merge client write-side + bypass (ticket 14) | ouverte (~1 RTT) | bypass explicite | PB | vitest | état actuel visé |
| CAS `updated` via hook `onRecordUpdate` (déjà réservé au ticket 14) | fermée | bypass explicite | PB (hook = veto) | merge client testé | remède documenté si incident |
| RPC générique merge serveur | fermée | non résolue (union) | à répliquer (route privilégiée) | JSVM ES5 non testé | stratégie dupliquée TS+JSVM |
| RPC ops atomiques par entrée (`add`/`patch`/`remove`) | fermée | native | à répliquer + allowlist (collection, champ) | JSVM ES5 non testé | CRUD par entrée sur JSON ≈ rows déguisées |
| Collections à lignes (normalisation `event_meals` + `event_meal_recipes`) | fermée | native | PB | vitest | vraie cure structurelle |

Faits serveur vérifiés : PB 0.37.5 expose `routerAdd` et `$app.runInTransaction` (types.d.ts) ; les routes custom tournent privilégiées et refont leurs checks d'autorisation à la main (précédent `invite-to-team.pb.js:58-65`). Une route générique exige donc une allowlist et la réplication de la matrice de grants ADR 0002 — argument principal contre, au profit du CAS ou d'une bascule rows.

## Comments

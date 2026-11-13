> Ticket ouvert. Statut et critères ci-dessous ; à la clôture, supprimer ce
> fichier (l'historique git est l'archive). Ce ticket remplace l'entrée de
> backlog `26-11-13_debt_page-journey-selectors.md`.

Status: done
Type: refactor
Source: revue de fin de run `26-11-11_audit-suite-tests` (13-11)
Ancre: `svelte-app/src/lib/routes/__tests__/EventMaterielPage.journey.test.ts`

# Fiabiliser les sélecteurs des parcours de page

## But

Rendre les tests de parcours insensibles à un changement de **copie**, de
**placeholder**, de **classe CSS** ou d'**ordre de boutons**. Ils doivent
retrouver les éléments par leur rôle, un `aria-label`, un titre sémantique,
un marqueur de données stable ou les libellés issus de la configuration
métier — pas par le texte affiché.

C'est la suite directe de l'audit : les assertions de copie ont été retirées
en P1, mais la **façon de trouver** les éléments dans les nouveaux parcours
réintroduit le même couplage.

## Contexte déjà établi — ne pas re-auditer

Le run `26-11-11_audit-suite-tests` est clos. Ce qui suit est mesuré et ne doit
pas être refait :

- **Canon au HEAD de clôture** `5444be1d` : 194 fichiers / 1508 tests verts /
  157,5 s ; typecheck 223 fichiers / 0 erreur. Log complet :
  `/tmp/agents/tests-03-full.log` (peut avoir été purgé ; rejouer une fois si
  besoin).
- **10 réécritures de copie** déjà livrées (tickets 01) : ne pas les rouvrir.
- **9 feuilles de tests fusionnées** dans leurs parents (ticket 03) : ne pas
  les recréer. Preuves de rouge dans les logs du run (archivés dans git).
- **3 parcours de page** déjà livrés : `EventEditPage.journey`,
  `EventMaterielPage.journey`, `EventLayout.rsvp-journey`, plus
  `MaterielPage.journey` créé au ticket 03.
- **WIP utilisateur** `78ab9c3b..b601e3af` : hors périmètre de ce ticket. Il a
  supprimé `EventDocumentsFieldset` et son test ; ne pas restaurer. Il a
  ajouté ses propres tests (`LoansPage`, `LoanEditPage`, `LoanFilters`,
  `FilterChips`, `PageHeader`, etc.) ; ne pas les re-auditer.
- **Requalifications déjà faites** : `FilterChips` ne remplace ni
  `CheckboxBadge` ni `RadioBadgeGroup` ; `Suggestions` n'a pas
  `AutocompleteInput` pour parent ; `MaterielForm.loading` est un état mort
  (backlog séparé) ; `EventDocumentsBloc` inline n'a pas de test dédié
  (backlog séparé) ; `Suggestions.title` est une prop morte (backlog séparé).
- **Hors périmètre** : P2 coût d'exécution, `isolate: false`, les 18 mocks
  `eventsStore` restants, le cycle de vie des emprunts et le WIP utilisateur.

## Périmètre exact

Chemins relatifs à `svelte-app/src/lib/`.

### Obligatoire — parcours de page

| Fichier | Problème mesuré | Cible stable |
|---|---|---|
| `routes/__tests__/EventMaterielPage.journey.test.ts` | `headerNames()` s'appuie sur `div.card.card-xs` + `span.text-base.font-medium` ; `EventMaterielCard` porte aussi `card card-xs` | Titre sémantique du groupe (`h3` / `role="heading"`), lu dans la carte de groupe |
| idem | Libellés de filtres recopiés (`Électronique`, `Vaisselle`, `À vérifier`, `Personne`, `À trouver`) | Importer `getMaterielTypeConfig` / `getEventMaterielStatusConfig` ; viser `__none__` par un marqueur de donnée |
| idem | Sections `Qui ?` / `Où ?` utilisées comme scope | `data-section="who"` / `"where"` (ou rôle/heading) |
| idem | `Rechercher...`, `Personne responsable` utilisés comme sélecteurs | `aria-label` sur les inputs (gain a11y) puis rôle/label |
| idem | `"Filtres"`, `.card h3`, `.label-text` comme marqueurs de montage/markup | Rôle, heading ou marqueur de donnée |
| `routes/__tests__/MaterielPage.journey.test.ts` | `cardNames()` par classes ; `stateCheckbox` par libellé ; `"Filtres"` ; `.card h3` / `.label-text` | Même traitement ; réutiliser `getMaterielDisplayStateShortLabel` déjà employé |
| `routes/__tests__/EventEditPage.journey.test.ts` | Placeholder `Nom de l'événement` utilisé comme sélecteur | `aria-label` / label associé, puis rôle |
| `routes/__tests__/EventLayout.rsvp-journey.test.ts` | À vérifier : aucun finding majeur, mais appliquer la convention si un sélecteur de copie y subsiste | Rôle / `data-*` stable |

### Même famille — à traiter si le geste est identique, sinon backlog

- `components/dashboard/__tests__/LatestRecipesCard.test.ts` :
  `buttons.at(-1)` / `buttons[0]` — scoper le CTA par sa zone (footer/région).
- `components/dashboard/__tests__/EventCard.test.ts` : `actions[0]` ; le test
  « invité » n'asserte que `buttons.length > 0` — le renommer ou asserter le
  vrai contrat.
- `components/dashboard/__tests__/ExternalEventsCard.test.ts` : `h2 + p` —
  préférer un heading/marqueur stable.
- `components/teams/__tests__/TeamCard.test.ts` et
  `components/eventEdit/__tests__/EventRecipeCard.test.ts` : regex `\b1\b` /
  `\b80\b` sur tout le texte — viser un compteur dédié si disponible.
- Si un de ces points demande un refactor de production non trivial, le
  laisser au backlog et le documenter ; le périmètre obligatoire reste les
  parcours de page.

## Contraintes

- **Aucun changement de comportement.** Les modifications de production sont
  limitées à des attributs d'accessibilité/sémantique (`aria-label`, `role`,
  heading, `data-section`, marqueur `__none__`). Pas de restructuration de
  composant.
- **Pas de nouvelle assertion de copie.** Si la copie reste un localisateur
  toléré faute de seam stable, l'écrire dans les canons (« localiser, jamais
  asserter ») et le justifier dans le ticket.
- **Pas de snapshot, pas de nouvelle dépendance.**
- Réutiliser le harnais existant : `mountSvelte`, `bindableProps`,
  `resetTestState`, `mockEventsStoreModule`, `stub-pb`, `fixtures`,
  `waitForCondition`, `waitForTick`, `modal-harness`.
- Pièges déjà documentés : `LeftPanel` portale son drawer hors desktop ;
  `EventEditPage` exige le mode édition puis l'état dirty avant saisie ;
  `EventLayout` lit `route.pathname` ; plusieurs clics sont fiables quand
  l'état est possédé par la page.
- Ne pas toucher au WIP utilisateur ni aux fichiers hors périmètre.

## Critères d'acceptation

- [x] `EventMaterielPage.journey` ne dépend plus des classes DaisyUI, des
      libellés de filtres recopiés, des placeholders, du texte `Filtres` ni
      des légendes de section.
- [x] `MaterielPage.journey` ne dépend plus des classes `.card`/`.label-text`,
      des libellés de states recopiés ni du texte `Filtres`.
- [x] `EventEditPage.journey` ne dépend plus du placeholder
      `Nom de l'événement`.
- [x] Les sélecteurs de la « même famille » sont soit corrigés, soit
      explicitement documentés comme acceptés (avec la raison).
- [x] Les modifications de production sont limitées à l'accessibilité/sémantique ;
      aucun comportement ne change.
- [x] `docs/svelte-app.md` § Canons porte la convention de sélecteur retenue
      (rôle/label/config stable ; copie tolérée comme localisateur seulement).
- [x] Suites ciblées vertes, `bun run check` vert, suite complète une fois au
      HEAD final ; commits path-scoped ; ticket supprimé à la clôture.

## Vérification

Depuis `svelte-app/` :

```bash
bun run test src/lib/routes/__tests__/EventMaterielPage.journey.test.ts
bun run test src/lib/routes/__tests__/MaterielPage.journey.test.ts
bun run test src/lib/routes/__tests__/EventEditPage.journey.test.ts
bun run check
bunx vitest run   # une fois, au HEAD final
```

Logs : `/tmp/agents/tests-selectors-<slug>.log`. Une commande une fois,
sortie complète dans le log, puis lecture par `grep`/`tail`.

## Décisions de mise en œuvre

- **Même famille** : les cinq cas listés sont corrigés par le marqueur
  minimal, pas repoussés — `data-action` sur les CTA (`LatestRecipesCard`,
  `EventCard`), `data-subtitle` sur le compteur d'`ExternalEventsCard`,
  `data-count` sur les compteurs de `TeamCard` et `EventRecipeCard`. Le test
  « invité » d'`EventCard` asserte désormais l'action rendue, plus un simple
  compte de boutons.
- **RSVP** : conservé tel quel. Les boutons sont visés par leur nom
  d'action (« Accepter », « Refuser »), un localisateur d'accessibilité
  tolérable au sens du canon ; aucune assertion de copie n'y subsiste.
- **Marqueurs exposés** : `Fieldset` (`data-section`), `CheckboxBadge`
  (`data-value`), `EventMaterielControls` (`data-sort`, `data-filter-badge`),
  `EventMaterielGroupCard` (`data-materiel-group` + `role="heading"`),
  `MaterielCard` (`data-materiel-card`). Le titre de groupe garde son
  apparence : `role="heading"` plutôt qu'un `h3` (pas de changement
  typographique).

## Références

- Gate : `docs/adr/0004-component-tests-ui-contracts.md` § Gate de valeur.
- Audit : `.agents/plans/26-11-11_audit-suite-tests.md` § « Réécrire » et
  « Fusionner ».
- Constat de revue d'origine : `26-11-13_debt_page-journey-selectors.md`
  (promu dans ce ticket : l'entrée de backlog est supprimée).
- Canons de test : `docs/svelte-app.md` § Canons de vérification.
- Vocabulaire : `CONTEXT.md` (événement, participant confirmé, invité,
  éditeur, matériel, emprunt, disponibilité, retour, etc.).

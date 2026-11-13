> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: quick-win · Urgence: soon · Source: revue de fin de run audit-suite-tests (13-11) · Ancre: svelte-app/src/lib/routes/__tests__/EventMaterielPage.journey.test.ts, MaterielPage.journey.test.ts, EventEditPage.journey.test.ts

# Parcours de page : sélecteurs couplés à la copie, au markup ou à l'ordre

**Constat** — les nouveaux parcours sont comportementaux, mais leur adressage
réintroduit le couplage que le gate ADR 0004 veut éviter :

- `EventMaterielPage.journey` : `headerNames()` s'appuie sur
  `div.card.card-xs` + `span.text-base.font-medium` ; `EventMaterielCard` porte
  aussi `card card-xs`, donc un changement de markup peut faire compter les
  allocations. Les libellés de filtres sont recopiés (`Électronique`,
  `Vaisselle`, `À vérifier`, `Personne`, `À trouver`) alors que
  `getMaterielTypeConfig` / `getEventMaterielStatusConfig` en sont la source.
- Les placeholders servent de sélecteurs (`Rechercher...`,
  `Personne responsable`, `Nom de l'événement`), ainsi que le texte `Filtres`,
  `.card h3` et `.label-text`.
- `LatestRecipesCard` / `EventCard` adressent des CTA par index
  (`buttons.at(-1)`, `actions[0]`) ; `ExternalEventsCard` par `h2 + p`.
- Les compteurs `TeamCard` / `EventRecipeCard` utilisent des regex larges
  (`\b1\b`, `\b80\b`) sur tout le texte.

**Impact** — un changement de wording, de placeholder, de classe DaisyUI ou
d'ordre de boutons rougit la suite sans régression de comportement. C'est la
dérive de l'audit déplacée des assertions vers les sélecteurs.

**Reco** — importer les sources de labels dans les tests ; ajouter des
`aria-label` aux inputs qui n'ont qu'un placeholder (aussi un gain a11y) ;
rendre le nom de groupe sémantique (`h3` / `role="heading"`) ; marquer les
sections (`data-section="who" | "where"`) ; scoper les CTA par zone/région et
les compteurs par un sélecteur dédié. Si la copie reste un localisateur
toléré, l'écrire dans les canons (« jamais comme assertion »).

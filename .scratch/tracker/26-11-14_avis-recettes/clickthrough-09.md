# Click-through — Avis et notes de recettes (ticket 09)

> **Date** : 14-11-2026 · **Base** : `8be722d9` (`mig/pocketbase`) · **Profil** : agent (delegated)
> **Périmètre** : parcours réels de la feature « avis et notes » sur la base dev locale.
> **Exclusions** : cron/email réel (désactivé en dev, couvert par les tests purs et le probe 08),
> Admin UI, règles API non visibles à l'écran (couvertes par `scripts_dev/probe-reviews.ts`).

## Cadre de la passe

| Élément | Valeur |
| --- | --- |
| App | `http://localhost:5173` (`cd svelte-app && bun run dev`) |
| PocketBase | `http://127.0.0.1:8090` (`bun run dev:pb`) |
| Navigateur agent | Chromium 1243 (Playwright-core 1.64.0, headless) |
| Comptes | Marion `dev-marionael@example.org` · ghald `dev-ghalb@example.org` · mot de passe `REDACTED-DEV-PASSWORD` |
| Recette de travail | `accras-de-patate-douce_9ap8enawymli` — « Accras de patate douce », auteur ghald, publiée |
| Oracle principal | API PocketBase (`recipe_reviews`, `recipe_stats`, `recipes.updated`) + texte du DOM |
| État initial | 0 avis, 0 ligne `recipe_stats`, notifications off, `recipes.updated = 2026-05-21 10:04:59.902Z` |

La recette appartient à ghald : elle permet de vérifier à la fois l'avis d'un
utilisateur (Marion) et la modération par l'auteur de la recette. Aucune donnée
n'a été créée en base avant la passe ; les fixtures créées en cours de route ont
été supprimées à la fin (voir § Nettoyage).

## Résultats

| # | Section | Verdict | Preuve |
| --- | --- | --- | --- |
| 1 | Visiteur : lecture publique de la moyenne et de la liste | **Coché** | « Pas encore de note / 0 avis / Aucun avis… » puis, après l'avis de Marion, « 3,0/5 / 1 note / 1 avis / Marion / Avis de Marion… » sans compte |
| 2 | Visiteur : CTA de connexion | **Coché** | clic sur `[data-action="sign-in"]` → `#loginForm` rendu dans la modale |
| 3 | Utilisateur : création d'un avis | **Coché** | Marion : 4 étoiles + commentaire → « 4,0/5 / 1 note / 1 avis », « Votre avis », API `ratingSum=4, ratingCount=1, reviewCount=1`, `authorName="Marion"` |
| 4 | Utilisateur : édition de l'avis | **Coché** | 5 étoiles + commentaire corrigé → « 5,0/5 », API `5/1/1`, pas de doublon |
| 5 | Utilisateur : suppression de l'avis | **Coché** | confirmation acceptée → état vide restauré, 0 avis en API, ligne `recipe_stats` conservée à `0/0/0` |
| 6 | Deux utilisateurs : voisinage de la fiche | **Coché** | ghald voit l'avis de Marion ; son avis à 2 étoiles donne « 2,5/5 / 2 notes / 2 avis », son avis est épinglé, API `5/2/2` avec deux auteurs |
| 7 | Auteur de recette : modération d'un avis | **Corrigé en revue, humain à rejouer** | la règle serveur autorisait déjà (`204`, stats `2/1/1`) ; l'UI manquait. `b10c867d` ajoute l'action sur l'avis d'autrui pour l'auteur de la recette (`ConfirmModal`, `allowWrite`, `remove` + `refresh`) et 6 tests composants. Rejouer la suppression à l'écran. |
| 8 | Toggle de notification | **Coché** | Marion off→on : case cochée, DB `notifyRecipeReviews=1` + curseur posé ; ghald on→off : DB `1` puis `0`, curseur re-posé. Retour de Marion à off fait en cleanup admin |
| 9 | Badge de note sur les cartes | **Coché** | `/recipe` : 1 badge sur 24 cartes, texte « 2,5 (2) », uniquement la recette notée ; aucune requête depuis la carte |
| 10 | Mobile | **[!] humain** | agent : viewport 390×844, `scrollWidth=390` (pas de débordement), section 364 px, moyenne et compteur visibles ; captures ci-dessous. Qualité visuelle à rejouer à l'écran |
| 11 | Impression | **[!] humain** | agent : `emulateMedia('print')` → `display:none` sur la section ; aperçu d'impression réel à rejouer (Ctrl+P) |
| 12 | Cron / email | **[-] exclu** | `ENKA_REVIEW_DIGEST_ENABLED` absent en dev : aucun envoi. Contenu et curseur couverts par les tests purs + probe 08 |
| 13 | Non-régression `recipes.updated` | **Coché** | inchangé à `2026-05-21 10:04:59.902Z` après création, édition, suppression et modération |

**Compte** : 9 cochés, P1 corrigé en revue (humain à rejouer), 3 points humains `[!]` (mobile, impression, navigateur croisé), 1 exclusion.
Aucun blocage pilote : tous les gestes prévus ont été exécutés dans Chromium.

## Détail des preuves

### 1–2. Visiteur et CTA

- Section `[data-section="recipe-reviews"]` rendue sur `/recipe/accras-de-patate-douce_9ap8enawymli`.
- État initial : `Pas encore de note`, `0 avis`, `Aucun avis pour le moment`.
- Après l'avis de Marion, toujours sans session : `3,0/5`, `1 note`, `1 avis`, nom `Marion`, date relative « Aujourd'hui ».
- Le bouton `Se connecter pour laisser un avis` ouvre la modale (`#loginForm`), sans navigation préalable.

### 3–5. Création, édition, suppression (Marion)

- Connexion par le CTA : redirection `/dashboard` (comportement attendu du flux de connexion), puis retour sur la fiche ; formulaire « Laisser un avis » présent.
- Création : étoile 4, commentaire de test → toast de succès, liste avec « Votre avis », moyenne `4,0/5`.
- Édition : étoile 5 et commentaire corrigé → `5,0/5`, un seul avis (upsert, pas de doublon).
- Suppression : `window.confirm` accepté, état vide, API `0` avis, ligne de stats conservée à zéro (contrat « dernier avis supprimé »).

### 6–7. Voisinage et modération (ghald)

- ghald voit l'avis de Marion et crée le sien (2 étoiles) : `2,5/5`, `2 notes`, `2 avis` ; les deux avis sont présents avec `authorName` serveur (`Marion`, `ghald`).
- **P1** : sur l'avis de Marion, ghald ne dispose d'aucun bouton de suppression — le seul bouton `Supprimer mon avis` appartient au formulaire de son propre avis. La règle serveur, elle, autorise bien le créateur de la recette : suppression via l'API avec le jeton de ghald → `204`, stats recalculées `2/1/1`, puis fiche rechargée à `2,0/5` sans l'avis de Marion.
- Conclusion : le contrat de données est bon, l'histoire utilisateur 30 de la spec n'est pas exposée à l'écran.

### 8. Toggle de notification

- `/dashboard/user` → carte « Notifications » → `[data-role="notify-recipe-reviews"]`.
- Marion : initialement décochée, clic → cochée ; oracle admin : `notifyRecipeReviews=true`, `recipeReviewsNotifiedAt` posé à l'heure du clic.
- ghald : coché puis décoché ; oracle admin : `true` puis `false`, curseur re-posé à chaque geste.
- Le retour final à l'état initial (off, curseur vide) a été fait par PATCH admin, pas par l'UI — l'état off est déjà couvert par le geste de ghald.

### 9. Badge de note

- `/recipe` : la carte de la recette porte `[data-role="recipe-rating"]` avec « 2,5 » et « (2) » ; une seule carte sur 24 affiche un badge.
- La carte ne déclenche aucun fetch : le store de stats est réchauffé par la page (`ensureLoaded()`), le badge suit la map partagée.

### 10–11. Mobile et impression (support agent)

Captures (artefacts locaux, non commités) :

- `/tmp/agents/clickthrough-mobile-section.png`
- `/tmp/agents/clickthrough-mobile-full.png`
- `/tmp/agents/clickthrough-print-emulated.png`

Mesures agent : viewport 390×844, `scrollWidth=390`, section de 364 px, moyenne et compteur visibles, aucun `pageerror`. En média `print`, la section est bien `display:none`. Ces mesures ne remplacent pas une validation visuelle humaine (voir § Points humains).

## Findings

### P1 — La modération par l'auteur n'a pas d'affordance UI (corrigé en revue par `b10c867d`)

- **Constat** : `RecipeReviewsSection.svelte` ne passe à `ReviewForm` que `myReview` ; `ReviewList.svelte` ne porte aucune action. Un auteur de recette ne peut donc pas supprimer l'avis d'un autre utilisateur depuis l'interface, alors que la règle `delete` de `recipe_reviews` l'autorise (`createdBy = auth || recipe.createdBy = auth`) et que la suppression API répond `204`.
- **Impact** : l'histoire utilisateur 30 de la spec (« supprimer un avis inapproprié sur ma recette ») n'est pas couverte ; la modération exige l'API ou l'Admin UI.
- **Suite** : entrée backlog `26-11-14_bug_moderation-avis-sans-ui.md` (décision produit : affordance, confirmation, périmètre). Aucune correction dans ce ticket docs.

## Observations

- **O1** — Après suppression du dernier avis, la ligne `recipe_stats` reste à `0/0/0` ; c'est le contrat (une ligne existante est conservée, une projection absente n'est pas créée). Le nettoyage de la passe a supprimé cette ligne pour restaurer l'état initial.
- **O2** — Au premier rendu à froid, la console affiche `[RecipesStore] … non trouvée` avant la fin du full de session, puis la fiche se rend correctement. Comportement préexistant de la synchro, sans rapport avec les avis ; non qualifié comme bug.
- **O3** — Le compteur de notes du badge est masqué sous `sm` par le CSS ; l'assertion agent porte sur le texte DOM, pas sur la mise en page. À confirmer visuellement en mobile.

## Points humains restants `[!]`

1. **Mobile réel** — rejouer `/recipe/accras-de-patate-douce_9ap8enawymli` sur un appareil ou en DevTools responsive (390×844) : lisibilité de la moyenne, retour à la ligne du commentaire, place du compteur de notes dans le badge, absence de débordement. Commande : `cd svelte-app && bun run dev` + `bun run dev:pb`.
2. **Impression réelle** — sur la même fiche, `Ctrl+P` (ou Aperçu avant impression) : la section « Avis et notes » doit être absente. Le contrat `print:hidden` est posé sur la racine et l'émulation média le confirme (`display:none`), mais le rendu papier réel reste à voir.
3. **Navigateur croisé** — la passe agent est Chromium uniquement ; rejouer les sections 1–9 dans Firefox (ou Safari) si le support multi-navigateur est requis pour la release.
4. **Modération** — la correction `b10c867d` ajoute l'affordance ; rejouer la suppression d'un avis d'autrui par l'auteur de la recette depuis l'UI (confirmation et toast inclus).

## Logs et scripts

- Scripts de la passe : `.scratch/clickthrough-reviews/` (gitignoré, jetable) — `t1-marion.mjs` (22 contrôles), `t2-ghald.mjs` (23), `t3-mobile-print.mjs` (4), `cleanup.mjs`.
- Logs : `/tmp/agents/clickthrough-t1.log`, `/tmp/agents/clickthrough-t2.log`, `/tmp/agents/clickthrough-t3.log`, `/tmp/agents/clickthrough-cleanup.log` — **0 `FAIL`** sur les trois passes ; la base est restaurée après le cleanup.

## Nettoyage

| Artefact | État |
| --- | --- |
| Avis Marion (création) | supprimé par l'UI (section 5) |
| Avis Marion (recréation pour modération) | supprimé par l'API ghald (section 7) |
| Avis ghald | supprimé par l'UI (section 5, après modération) |
| Avis de démonstration mobile/impression | supprimé par l'API Marion ; ligne de stats supprimée par l'admin |
| `recipe_stats` de la recette | supprimée en fin de passe (retour à l'état initial : 0 ligne) |
| Préférences de notification | Marion et ghald restaurés à `false` + curseur vide |
| `recipes.updated` | inchangé (`2026-05-21 10:04:59.902Z`) |

Vérification finale : `recipe_reviews = 0`, `recipe_stats = 0`, notifications
`0` + curseur vide, `recipes.updated` inchangé. Les captures restent sous
`/tmp/agents/` ; aucun fichier de données n'est commité.

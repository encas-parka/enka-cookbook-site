# ADR 0026 — Pages publiques d'équipes : HTML rendu par routes PocketBase, cache edge, pas de build au changement

> Statut : accepté (24-12-2026). La règle opérante vit dans
> [`pocketbase_collections.md`](../pocketbase_collections.md) § Collection
> `team_pages` et § Hooks et routes serveur, et dans
> [`pocketbase-flux-metier.md`](../pocketbase-flux-metier.md) § Pages publiques
> d'équipes — annuaire, formulaire, réponse et rétention. Cet ADR enregistre
> l'arbitrage et le coût des options écartées.

## Contexte

Les équipes de cantines n'existaient que dans l'application (données `teams`
visibles de leurs seuls membres). Le besoin : une page publique par équipe
choisissant d'être visible, avec un bon SEO (balises indexables par les robots,
aperçus sociaux, sitemap), sans reconstruction ni redéploiement de la SPA à
chaque changement de contenu — le contenu appartient aux équipes, pas aux
développeurs. La SPA est une application offline-first cache-first : rendre les
pages publiques côté client laisserait les métadonnées invisibles aux robots
sociaux et soumettrait l'indexation à une file de rendu JavaScript. Le dépôt
Hugo legacy a été retiré ; aucune dépendance ajoutée au dépôt n'est souhaitée.

## Décision

1. **Rendu HTML par routes serveur PocketBase** (`pocketbase/pb_hooks/team-pages.pb.js`,
   `team-contact.pb.js`) avec les gabarits Go `html/template` natifs de
   PocketBase (`$template.loadFiles(...).render(model)`, échappement
   contextuel automatique, jamais de `raw` sur des données utilisateur) et une
   lib JS pure serveur `lib/team-pages-view.js` qui construit le view-model
   (titres, meta description tronquée, canonical, Open Graph/Twitter, JSON-LD
   `Organization`, cartes, filtre région, modèles 404 et merci). Le contenu est
   lu en base à chaque requête ; seuls les gabarits, le CSS public et l'asset
   OG sont du code déployé.
2. **Source de vérité : PocketBase.** Collection `team_pages` en relation 1-1
   avec `teams`, `slug` généré côté serveur à la création (`lib/team-page-slug.js`)
   et immuable, `published` forcé faux à la création (la publication est une
   écriture explicite), règles API réservées aux owners. Aucune règle anonyme :
   la lecture publique passe exclusivement par les routes HTML (`$app` contourne
   les règles), ce qui garde brouillons, `contactEmail`, membres et owners hors
   des surfaces publiques. `teams.isPublic` reste dormant, sans réutilisation.
3. **Cache edge et URL absolues.** Les réponses publiques portent
   `Cache-Control: public, max-age=60, s-maxage=300` ; 404, erreurs, 303 et
   aperçu sont `no-store` (+ `X-Robots-Tag: noindex` pour 404, merci, aperçu) ;
   aucun `Set-Cookie`. Une base publique `ENKA_BASE_URL` (URL canonique de la
   SPA, sans slash final) produit canonical, OG et sitemap ; échec fermé en
   500 + log quand elle manque ou est invalide, de même que
   `ENKA_PUBLIC_CONTACT_EMAIL` pour le pied de page. L'annuaire `/cantines` est
   filtrable par région sans JavaScript ; la vue filtrée est `noindex, follow`
   avec canonical auto-référent.
4. **Formulaire public en HTML sans JS** (POST urlencodé vers
   `/cantines/{slug}/contact`, 303 vers `/cantines/{slug}/merci`, re-rendu 200
   `no-store` avec erreurs et saisie conservée, honeypot silencieux, corps
   borné à 16 Ko) ; la réponse de l'équipe part d'une route API authentifiée.

## Alternatives rejetées

**Générer des fichiers HTML statiques à l'écriture (Nginx).** Rejetée :
couplage fort entre le volume Nginx et PocketBase, écritures partielles et
fenêtres d'incohérence, suppression/purge de fichiers par hook, coordination
des redéploiements pour les gabarits de toute façon.

**Rendre les pages publiques dans la SPA (client).** Rejetée : balises
canonical/OG invisibles aux robots sociaux, indexation soumise au rendu
JavaScript ; le cache edge servirait une coque vide.

**Accès public par règles API anonymes + rendu client.** Rejetée : exposerait
les brouillons et `contactEmail` au payload API, demanderait une allowlist de
cache API et un filtrage client non autoritaire.

**Retour à Hugo ou SSR générique.** Rejeté : la toolchain Hugo a été retirée
au profit de la SPA, le pipeline de publication serait un second système à
maintenir pour un contenu qui vit déjà en base.

**Gabarits construits par concaténation de chaînes en JS.** Rejetée :
échappement manuel risqué ; `$template` offre l'échappement contextuel et un
rendu testable par sonde runtime, la logique restant dans la lib pure testée
par Vitest.

## Conséquences

- Modifier un gabarit ou `team-pages.css` est un déploiement (code) ; le
  contenu, lui, change sans build.
- Le rendu HTML n'est pas testable en Vitest (syntaxe Go) : il est couvert par
  la sonde runtime `scripts_dev/probe-team-pages.ts` (contenu, balises, JSON-LD,
  échappement XSS, 404/merci, en-têtes).
- Le service worker PWA doit exclure `/cantines`, `/sitemap.xml` et
  `/confidentialite(.html)` de son fallback de navigation
  (`svelte-app/vite.config.ts::pwaConfig.workbox.navigateFallbackDenylist`), et
  la découverte passe par de vraies ancres hors sv-router (`HeaderNav`).
- La fraîcheur d'un changement publié est bornée par le cache edge (≤ 5 min) ;
  un 404 n'étant pas caché, une première publication est visible tout de suite.
- Deux variables d'environnement obligatoires conditionnent le service public
  (`ENKA_BASE_URL`, `ENKA_PUBLIC_CONTACT_EMAIL`) ; l'adresse de
  `svelte-app/public/confidentialite.html` doit rester égale à
  `ENKA_PUBLIC_CONTACT_EMAIL` (contrôle scripté `scripts_dev/check-public-contact-email.ts`).

## Conditions de réouverture

- **Personnalisation visuelle par équipe** (jetons de thème, bannière, logo) :
  les gabarits et la lib de vue devenus paramétrables par données, revoir la
  séparation code/contenu et le coût de déploiement des gabarits.
- **Volume ou exigence de fraîcheur rendant le cache edge insuffisant** : une
  purge active par hook (Cloudflare) et un contrat de purge deviennent
  nécessaires.
- **Rendu client ou application hybride requise par le produit** : revoir
  l'indexation (pré-rendu, SSR) et l'allowlist de cache.
- **Slug modifiable ou liens historiques** : un champ `previousSlugs` et des
  redirections 301 entrent dans le modèle.
- **Gabarits devenant le lieu de logique métier** : extraire vers la lib pure
  testée ou un moteur dédié si l'échappement/la testabilité ne tiennent plus.

## Amendement 24-12-2026

La « vraie ancre hors sv-router » de la conséquence sur la découverte ne tient
pas avec une ancre nue : sv-router pose un écouteur global (`onGlobalClick`)
qui intercepte toute ancre même origine sans `target` et déclenche une
navigation SPA — aucune route `/cantines` dans la SPA, donc 404, sans requête
vers PocketBase. Le lien « Cantines » de `HeaderNav` porte désormais
`target="_blank" rel="noopener noreferrer"` : la navigation document est réelle
et la page publique s'ouvre à côté de l'app. La décision (pages publiques
servies par PocketBase, hors coque SPA) est inchangée.

Amendement — aperçu retiré le 28-12-2026.

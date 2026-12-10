/**
 * Amorçage des stores de sync — imports side-effect nus, ordre déterministe.
 *
 * L'orchestrateur de session pilote boot/login/resync/purge par les requêtes
 * du registre (ADR 0005) : un participant non enregistré lui est invisible.
 * La self-registration vit à l'instanciation des singletons module-level —
 * encore faut-il que ces modules s'évaluent. Les pages les lazy-importent :
 * sans point d'entrée unique, rien ne garantit l'enregistrement AVANT
 * `startSession`, et le cycle MaterielStore ⇄ EventMaterielStore ne résout
 * pas depuis n'importe quel graphe d'entrée (silencieux : aucun module du
 * cycle ne s'évalue).
 *
 * Ce module est ce point d'entrée : importé EN TÊTE par `main.ts` (avant
 * GlobalState et le montage) et par les tests qui éprouvent le registre.
 * L'ordre ci-dessous est la configuration mesurée qui résout le cycle —
 * GlobalState en dernier, ses participants non-collection (joinLinks-cache,
 * user-topics) se déclarant à sa construction. Ne pas réordonner.
 *
 * Ce ne sont pas des « listes nommées » au sens du registre : aucune
 * capacité n'est énumérée ici, seulement l'évaluation des modules. Ajouter
 * un store = l'inscrire ici (docs/svelte-app.md) — le test de complétude
 * (architecture.test.ts) rougit
 * sur tout écart à l'inventaire attendu.
 */

// Le mandat opaque est armé avant tout singleton : une collection privée
// construite sans jeton est refusée (ADR 0021). L'ordre de ces imports fait
// partie du contrat — ne pas déplacer cette ligne.
import "./arm-identity-at-boot";
import "./EventsStore.svelte";
import "./RecipesStore.svelte";
import "./MaterielStore.svelte";
import "./ProductsStore.svelte";
import "./RecipeDataStore.svelte";
import "./TeamdocsStore.svelte";
import "./EventMaterielStore.svelte";
import "./EventTodosStore.svelte";
import "./TeamsStore.svelte";
import "../db-sync/deletions-channel";
import "./GlobalState.svelte";

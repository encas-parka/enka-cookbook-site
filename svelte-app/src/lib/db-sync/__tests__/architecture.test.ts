/**
 * @vitest-environment jsdom
 */

/**
 * Tests d'architecture de la lib db-sync (spec §12).
 *
 * 1. Frontière — la lib n'importe aucune couche applicative
 *    ($lib/stores|services|routes|components). La règle est testée, pas
 *    consignée.
 * 2. Complétude — toute collection instanciée via `createSyncCollection`
 *    est couverte par un participant du registre : une nouvelle collection
 *    sans participant rougit ICI, pas en prod.
 *
 * Le scan exclut `__tests__` (fixtures : transport mocké — la frontière
 * visée est le code de production) et porte une exception explicite,
 * `pb-realtime.ts`, seul couplage lib → UI restant : son inversion en
 * callbacks (spec §3.2) accompagne la bascule orchestrateur — retirer
 * l'entrée avec elle, le scan doit alors couvrir la lib entière.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { syncRegistry, registeredCollectionNames } from "$lib/db-sync/pb-sync";

// Tous les modules de stores : l'import déclenche l'instanciation des
// singletons module-level — les collections se déclarent au registre à
// leur création, les stores s'y enregistrent à leur construction,
// GlobalState ajoute ses 2 participants non-collection.
import "../../stores/EventsStore.svelte";
import "../../stores/RecipesStore.svelte";
import "../../stores/MaterielStore.svelte";
import "../../stores/ProductsStore.svelte";
import "../../stores/RecipeDataStore.svelte";
import "../../stores/TeamdocsStore.svelte";
import "../../stores/EventMaterielStore.svelte";
import "../../stores/NativeTeamsStore.svelte";
import "../../stores/GlobalState.svelte";

const FORBIDDEN_IMPORT = /\$lib\/(stores|services|routes|components)/;

/** Couplage lib → UI connu, inversion planifiée avec l'orchestrateur. */
const PENDING_INVERSION = ["pb-realtime.ts"];

function listSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "__tests__") return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return listSources(path);
    return entry.name.endsWith(".ts") ? [path] : [];
  });
}

describe("frontière lib db-sync", () => {
  it("aucun import $lib/stores|services|routes|components dans db-sync/** (hors exception planifiée)", () => {
    // Résolu depuis le cwd du run canonique (svelte-app/) — import.meta.url
    // n'est pas un chemin fichier sous l'environnement jsdom de vitest.
    const dbSyncDir = join(process.cwd(), "src", "lib", "db-sync");
    const offenders = listSources(dbSyncDir)
      .map((path) => ({ path, content: readFileSync(path, "utf8") }))
      .filter(
        ({ path, content }) =>
          FORBIDDEN_IMPORT.test(content) &&
          !PENDING_INVERSION.includes(path.split("/").pop() ?? ""),
      )
      .map(({ path }) => path);

    expect(offenders).toEqual([]);
  });
});

describe("complétude du registre SyncManager", () => {
  it("chaque createSyncCollection instanciée est couverte par un participant", () => {
    // realtimeActive est porté par tout participant par contrat — cette
    // requête énumère donc l'ensemble du registre.
    const participantIds = syncRegistry
      .withCapability("realtimeActive")
      .map((p) => p.id);

    const unregistered = registeredCollectionNames().filter(
      (name) => !participantIds.includes(name),
    );

    expect(unregistered).toEqual([]);
  });

  it("les 10 collections syncées et les participants attendus sont enregistrés", () => {
    // Comptes attendus : 10 collections via createSyncCollection + teams
    // syncée à la main (participant sans collection déclarée) + 2
    // participants non-collection de GlobalState.
    const participantIds = syncRegistry
      .withCapability("realtimeActive")
      .map((p) => p.id)
      .sort();

    expect(registeredCollectionNames().sort()).toEqual([
      "categories",
      "event_materiel",
      "events",
      "ingredients",
      "materiel",
      "materiel_loan",
      "products",
      "purchases",
      "recipes",
      "teamdocs",
    ]);
    expect(participantIds).toEqual([
      "categories",
      "event_materiel",
      "events",
      "ingredients",
      "joinLinks-cache",
      "materiel",
      "materiel_loan",
      "products",
      "purchases",
      "recipes",
      "teamdocs",
      "teams",
      "user-topics",
    ]);
  });
});

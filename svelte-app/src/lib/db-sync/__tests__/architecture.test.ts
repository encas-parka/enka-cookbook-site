/**
 * @vitest-environment jsdom
 */

/**
 * Tests d'architecture de la lib db-sync (spec §12).
 *
 * 1. Frontière — la lib n'importe aucune couche applicative
 *    ($lib/stores|services|routes|components). La règle est testée, pas
 *    consignée. L'inversion de `pb-realtime` (callbacks onStatus/onReconnect)
 *    a supprimé le dernier couplage : le scan couvre la lib entière, sans
 *    exception.
 * 2. Complétude — toute collection instanciée via `createSyncCollection`
 *    est couverte par un participant du registre : une nouvelle collection
 *    sans participant rougit ICI, pas en prod.
 * 3. Seam de lecture — le module `read-observations` reste pur, seul
 *    `pb-collection` émet, et `main.ts` porte le câblage (présence et
 *    fraîcheur).
 *
 * Le scan exclut `__tests__` (fixtures : transport mocké — la frontière
 * visée est le code de production).
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { syncRegistry, registeredCollectionNames } from "$lib/db-sync/pb-sync";

// Le module d'amorçage — et LUI SEUL : le test éprouve le seam de prod. Un
// store absent de l'amorçage manque au registre et fait rougir l'égalité
// ci-dessous ; importer les modules de stores directement ici rendait le
// test aveugle au trou (il évaluait lui-même les modules, y compris ceux
// que prod ne charge pas avant startSession).
import "$lib/stores/register-sync-stores";

/**
 * Inventaire attendu — la fixture fait foi (checklist « ajouter un store »,
 * docs/svelte-app.md). 12 collections via createSyncCollection + teams
 * (syncée à la main, participant sans collection déclarée) + les 2
 * participants non-collection de GlobalState.
 */
const EXPECTED_COLLECTIONS = [
  "categories",
  "deletions",
  "event_materiel",
  "event_todos",
  "events",
  "ingredients",
  "materiel",
  "materiel_loan",
  "products",
  "purchases",
  "recipes",
  "teamdocs",
] as const;

const EXPECTED_PARTICIPANTS = [
  ...EXPECTED_COLLECTIONS,
  "joinLinks-cache",
  "teams",
  "user-topics",
] as const;

const FORBIDDEN_IMPORT = /\$lib\/(stores|services|routes|components)/;

function listSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "__tests__") return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return listSources(path);
    return entry.name.endsWith(".ts") ? [path] : [];
  });
}

describe("frontière lib db-sync", () => {
  it("aucun import $lib/stores|services|routes|components dans db-sync/**", () => {
    // Résolu depuis le cwd du run canonique (svelte-app/) — import.meta.url
    // n'est pas un chemin fichier sous l'environnement jsdom de vitest.
    const dbSyncDir = join(process.cwd(), "src", "lib", "db-sync");
    const offenders = listSources(dbSyncDir)
      .map((path) => ({ path, content: readFileSync(path, "utf8") }))
      .filter(({ content }) => FORBIDDEN_IMPORT.test(content))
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

  it("setupRealtime exige realtimeLive et resetRealtime", () => {
    // Un participant qui sait armer une déclaration doit savoir la rendre
    // vivante (statut) et l'oublier (récupération après wipe SDK).
    const offenders = syncRegistry
      .withCapability("setupRealtime")
      .filter(
        (p) => p.realtimeLive === undefined || p.resetRealtime === undefined,
      )
      .map((p) => p.id);

    expect(offenders).toEqual([]);
  });

  it("realtimeLive sans setupRealtime est une anomalie (opt-out = aucun des deux)", () => {
    const offenders = syncRegistry
      .withCapability("realtimeLive")
      .filter((p) => p.setupRealtime === undefined)
      .map((p) => p.id);

    expect(offenders).toEqual([]);
  });

  it("l'inventaire enregistré est EXACTEMENT l'attendu (égalité, pas sous-ensemble)", () => {
    // Égalité dans les deux sens : un store absent du module d'amorçage
    // (participant manquant) ROUGIT ici, pas seulement une collection sans
    // participant — c'est le durcissement qui rend le seam de prod
    // vérifiable depuis le seul point d'entrée réel.
    const participantIds = syncRegistry
      .withCapability("realtimeActive")
      .map((p) => p.id)
      .sort();

    expect(registeredCollectionNames().sort()).toEqual(
      [...EXPECTED_COLLECTIONS].sort(),
    );
    expect(participantIds).toEqual([...EXPECTED_PARTICIPANTS].sort());
  });
});

describe("seam d'observation des lectures", () => {
  it("le module read-observations n'importe rien (pur, comme presence.ts)", () => {
    const content = readFileSync(
      join(process.cwd(), "src", "lib", "db-sync", "read-observations.ts"),
      "utf8",
    );

    expect(content).not.toMatch(/^\s*import\b/m);
  });

  it("seul le moteur de fetch émet les observations", () => {
    const libDir = join(process.cwd(), "src", "lib");
    const emitters = listSources(libDir)
      .filter((path) => !path.endsWith("read-observations.ts"))
      .filter((path) =>
        readFileSync(path, "utf8").includes("emitReadObservation("),
      )
      .map((path) => path.slice(libDir.length + 1));

    expect(emitters).toEqual([join("db-sync", "pb-collection.ts")]);
  });

  it("main.ts branche l'échec de lecture sur la présence", () => {
    const main = readFileSync(join(process.cwd(), "src", "main.ts"), "utf8");

    expect(main).toMatch(/onReadObservation\(/);
    expect(main).toMatch(/presence\.recordTransportFailure\(\)/);
  });

  it("main.ts branche la fraîcheur sur les issues de lecture", () => {
    const main = readFileSync(join(process.cwd(), "src", "main.ts"), "utf8");

    expect(main).toMatch(/syncFreshnessStore\.recordRead\(/);
  });

  it("la sonde de santé ne touche pas à la fraîcheur", () => {
    // La sonde prouve la joignabilité, pas la fraîcheur : elle ne doit pas
    // pouvoir éteindre la bannière. La frontière `db-sync` interdit déjà
    // l'import de `$lib/stores` ; ce verrou vise les modules de la sonde, où
    // un callback de fraîcheur pourrait se glisser sans import.
    const dbSyncDir = join(process.cwd(), "src", "lib", "db-sync");
    const offenders = ["presence.ts", "presence-runtime.ts"].filter((name) =>
      /syncFreshnessStore/i.test(readFileSync(join(dbSyncDir, name), "utf8")),
    );

    expect(offenders).toEqual([]);
  });
});

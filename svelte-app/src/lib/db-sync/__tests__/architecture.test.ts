/**
 * @vitest-environment happy-dom
 */

/**
 * Tests d'architecture de la lib db-sync.
 *
 * 1. Frontière — la lib n'importe aucune couche applicative
 *    ($lib/stores|services|routes|components). La règle est testée, pas
 *    consignée. L'inversion des signaux SSE vers l'adaptateur a supprimé le
 *    dernier couplage : le scan couvre la lib entière, sans exception.
 * 2. Complétude — toute collection instanciée via `createSyncCollection`
 *    est couverte par un participant du registre : une nouvelle collection
 *    sans participant rougit ICI, pas en prod.
 * 3. Seam de lecture — le module `read-observations` reste pur, seul
 *    `pb-collection` émet, et `main.ts` porte le câblage (présence et
 *    fraîcheur).
 * 4. Écritures barrées — l'inventaire couvre LA LIB ET LES STORES : toute
 *    écriture directe non classée rougit, y compris un site déplacé hors de
 *    son symbole porteur.
 * 5. Identité — le mandat est armé avant l'évaluation des singletons et
 *    chaque collection privée exige un jeton à sa création.
 *
 * Le scan exclut `__tests__` (fixtures : transport mocké — la frontière
 * visée est le code de production).
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { syncRegistry, registeredCollectionNames } from "$lib/db-sync/pb-sync";

// Le module d'amorçage — et LUI SEUL : le test éprouve le seam de prod. Un
// store absent de l'amorçage manque au registre et fait rougir l'égalité
// ci-dessous ; importer les modules de stores directement ici rendait le
// test aveugle au trou (il évaluait lui-même les modules, y compris ceux
// que prod ne charge pas avant startSession).
import "$lib/stores/register-sync-stores";

/**
 * Inventaire attendu — la fixture fait foi (docs/svelte-app.md). 13 collections
 * via createSyncCollection + les 2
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
  "teams",
] as const;

const EXPECTED_PARTICIPANTS = [
  ...EXPECTED_COLLECTIONS,
  "joinLinks-cache",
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
    // n'est pas un chemin fichier sous l'environnement de test de vitest.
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
    const participantIds = syncRegistry.all().map((p) => p.id);

    const unregistered = registeredCollectionNames().filter(
      (name) => !participantIds.includes(name),
    );

    expect(unregistered).toEqual([]);
  });

  it("tout participant porte au moins une capacité de données", () => {
    // Un participant vide n'a plus de propriétaire : ni cache, ni fetch, ni
    // purge, ni réparation de curseur. Le temps réel ne compte pas — il vit
    // au superviseur de session, pas au registre.
    const DATA_CAPABILITIES = [
      "loadCache",
      "syncInitial",
      "syncRevalidate",
      "purgeLocal",
      "resetCursorAndSync",
    ] as const;
    const empty = syncRegistry
      .all()
      .filter((p) => DATA_CAPABILITIES.every((key) => p[key] === undefined))
      .map((p) => p.id);

    expect(empty).toEqual([]);
  });

  it("syncInitial exige syncRevalidate (le rattrapage intra-session)", () => {
    // Une session ouverte sans capacité de rattrapage ne pourrait jamais
    // récupérer un delta manqué : c'est un trou de données, pas un opt-out.
    const offenders = syncRegistry
      .all()
      .filter(
        (p) => p.syncInitial !== undefined && p.syncRevalidate === undefined,
      )
      .map((p) => p.id);

    expect(offenders).toEqual([]);
  });

  it("l'inventaire enregistré est EXACTEMENT l'attendu (égalité, pas sous-ensemble)", () => {
    // Égalité dans les deux sens : un store absent du module d'amorçage
    // (participant manquant) ROUGIT ici, pas seulement une collection sans
    // participant — c'est le durcissement qui rend le seam de prod
    // vérifiable depuis le seul point d'entrée réel.
    const participantIds = syncRegistry
      .all()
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

/**
 * Périmètre des souscriptions temps réel.
 *
 * Un site = un appel `realtime.subscribe(` ou
 * `collection(...).subscribe(` dans le code de production, **quelle que soit
 * la forme du récepteur** (`pb`, `pbClient`, `this.#client`, une variable
 * locale…). Les abonnements de lecture locale (`liveQuery(...).subscribe(`) et
 * les notifications internes (`presence.subscribe(`) n'en sont pas : le motif
 * ne peut les atteindre, et la contre-épreuve ci-dessous le prouve au lieu de
 * le commenter.
 *
 * `owner` dit qui porte le site :
 *  - `supervisor` : possédé par le superviseur (les données de session) ;
 *  - `adapter`    : porté par l'adaptateur de transport (le signal de
 *                   connexion — un signal, pas une déclaration de données) ;
 *  - `exempt`     : hors session, durée de vie locale, volontairement dehors.
 *
 * La liste est le carrier durable du périmètre et il est **final** :
 * l'adaptateur est le seul émetteur SDK — données (`#register`) et signal
 * (`#armSignal`) — plus l'exemption `locks`. Un site nouveau, déplacé ou écrit
 * sous une autre forme de récepteur rougit ici, pas en prod.
 */
type RealtimeSiteOwner = "supervisor" | "adapter" | "exempt";

interface RealtimeSite {
  /** Chemin relatif à `svelte-app/src/`. */
  file: string;
  /** Fonction ou membre privé qui porte l'appel. */
  symbol: string;
  owner: RealtimeSiteOwner;
  /** Pourquoi ce site est là plutôt qu'ailleurs — lisible sans le code. */
  reason: string;
}

const REALTIME_SITES: readonly RealtimeSite[] = [
  {
    file: "lib/db-sync/realtime-transport.ts",
    symbol: "#register",
    owner: "adapter",
    reason:
      "Seul émetteur SDK des données : traduit une déclaration en topic préfixé (filtre/options compris) et enregistre l'écouteur réellement branché.",
  },
  {
    file: "lib/db-sync/realtime-transport.ts",
    symbol: "#armSignal",
    owner: "adapter",
    reason:
      "Signal `PB_CONNECT` de l'adaptateur : le SDK n'a pas d'`onConnect`, la connexion s'observe en souscrivant ce topic littéral.",
  },
  {
    file: "lib/services/pb-locks.ts",
    symbol: "subscribeToLock",
    owner: "exempt",
    reason:
      "Exemption : la durée de vie est la page d'édition (un topic par record édité), pas la session — une déclaration de session retiendrait le callback du composant et empilerait un topic par record édité.",
  },
];

const SOURCE_ROOT = join(process.cwd(), "src");
const SOURCE_EXTENSIONS = [".ts", ".svelte"];

// Aucun nom de récepteur n'est supposé : tout `.realtime.subscribe(` et tout
// `collection(...).subscribe(` compte, quel que soit l'objet qui précède.
const REALTIME_SUBSCRIPTION =
  /(?:realtime|collection\s*\([^)]*\))\s*\.\s*subscribe\s*\(/g;

/**
 * Ancre d'un site : le symbole déclaré doit exister, et un appel de
 * souscription doit tomber dans une fenêtre de contexte après lui. Un site
 * déplacé hors de son symbole (même fichier compris) rougit donc ici.
 */
const SITE_CONTEXT_WINDOW = 1_500;

function subscriptionWithinSymbol(source: string, symbol: string): boolean {
  // Définition, pas un appel `this.#symbole(...)` : la ligne commence par le
  // symbole (modificateurs `async`/`private`/… tolérés).
  const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const definition = new RegExp(
    `^\\s*(?:async\\s+|private\\s+|public\\s+|get\\s+|set\\s+)*${escaped}\\s*\\(`,
    "m",
  ).exec(source);
  if (!definition) return false;
  const context = source
    .slice(definition.index, definition.index + SITE_CONTEXT_WINDOW)
    .replace(/\s+/g, " ");
  return new RegExp(REALTIME_SUBSCRIPTION.source).test(context);
}

function countRealtimeSubscriptions(source: string): number {
  // Les appels multilignes (`pbClient\n .collection("deletions")\n .subscribe(`)
  // sont réels : normaliser AVANT de matcher, sinon ils échappent au compte.
  // On compacte en une espace (pas en zéro) pour garder la frontière de mot
  // devant `pb`/`pbClient` — `await pbClient` ne doit pas devenir `awaitpbClient`.
  const normalized = source.replace(/\s+/g, " ");
  return normalized.match(REALTIME_SUBSCRIPTION)?.length ?? 0;
}

function listRealtimeSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "__tests__") return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return listRealtimeSources(path);
    if (!SOURCE_EXTENSIONS.some((ext) => entry.name.endsWith(ext))) return [];
    return [relative(SOURCE_ROOT, path).split(sep).join("/")];
  });
}

function detectedSiteFiles(): string[] {
  return listRealtimeSources(SOURCE_ROOT)
    .flatMap((file) => {
      const source = readFileSync(join(SOURCE_ROOT, file), "utf8");
      return Array.from(
        { length: countRealtimeSubscriptions(source) },
        () => file,
      );
    })
    .sort();
}

/**
 * Noyau du superviseur temps réel.
 *
 * Le module est le candidat à l'extraction : il ne dépend que de son port
 * injecté. L'assertion survit à la bascule parce qu'elle ne dit
 * rien de ses consommateurs — un module pur le reste quel que soit le nombre
 * de fichiers qui l'importent.
 */
describe("noyau du superviseur temps réel", () => {
  it("realtime-supervisor n'importe rien et ne porte aucun état de module", () => {
    const content = readFileSync(
      join(process.cwd(), "src", "lib", "db-sync", "realtime-supervisor.ts"),
      "utf8",
    );

    // Pur comme `read-observations.ts` : ni PocketBase, ni Svelte, ni Dexie.
    expect(content).not.toMatch(/^\s*import\b/m);

    // Aucun singleton ni compteur partagé : l'instance est créée par le
    // câblage, jamais par le module.
    expect(content).not.toMatch(/^(?:export\s+)?(?:let|var)\s/m);
    expect(content).not.toMatch(/^(?:export\s+)?const\s+\w+\s*=\s*new\b/m);
  });
});

describe("périmètre des souscriptions temps réel", () => {
  it("tout site de souscription est classé dans l'inventaire", () => {
    expect(detectedSiteFiles()).toEqual(
      REALTIME_SITES.map((s) => s.file).sort(),
    );
  });

  it("la contre-épreuve : liveQuery et présence ne sont pas des sites", () => {
    // Un liveQuery Dexie ou une notification de présence n'est pas une
    // souscription SDK : si le motif les comptait, ce test tombe avant
    // l'inventaire et nomme la cause.
    expect(
      countRealtimeSubscriptions(
        "const sub = db.liveQuery(() => table.toArray()).subscribe(() => {});",
      ),
    ).toBe(0);
    expect(
      countRealtimeSubscriptions(
        "const sub = db.events\n  .liveQuery(() => table.toArray())\n  .subscribe(() => {});",
      ),
    ).toBe(0);
    expect(
      countRealtimeSubscriptions("presence.subscribe((state) => {});"),
    ).toBe(0);

    // Et inversement, une souscription SDK multiligne EST comptée.
    expect(
      countRealtimeSubscriptions(
        'const unsub = await pbClient.collection("deletions")\n  .subscribe("*", handler);',
      ),
    ).toBe(1);
    expect(
      countRealtimeSubscriptions(
        'pb.realtime.subscribe("PB_CONNECT", handler);',
      ),
    ).toBe(1);
    // Le récepteur n'est pas lié à un nom : la forme de l'adaptateur (champ
    // privé), une variable locale ou un client quelconque sont comptés.
    expect(
      countRealtimeSubscriptions(
        "this.#client.realtime.subscribe(topic, listener, options);",
      ),
    ).toBe(1);
    expect(
      countRealtimeSubscriptions("transport.realtime.subscribe(topic, cb);"),
    ).toBe(1);
    expect(
      countRealtimeSubscriptions("client.collection('events').subscribe('*');"),
    ).toBe(1);
  });

  it("chaque site porte un propriétaire connu et un motif lisible", () => {
    for (const site of REALTIME_SITES) {
      expect(["supervisor", "adapter", "exempt"]).toContain(site.owner);
      expect(site.symbol.length).toBeGreaterThan(0);
      expect(site.reason.trim().length).toBeGreaterThan(20);
    }

    const adapterSites = REALTIME_SITES.filter((s) => s.owner === "adapter");
    expect(adapterSites.map((s) => s.file)).toEqual([
      "lib/db-sync/realtime-transport.ts",
      "lib/db-sync/realtime-transport.ts",
    ]);
    expect(adapterSites[0].reason).toMatch(/topic/);
    expect(adapterSites[1].reason).toMatch(/PB_CONNECT/);

    // L'exemption est lisible telle quelle : sa raison nomme sa durée de vie.
    const exemptSites = REALTIME_SITES.filter((s) => s.owner === "exempt");
    expect(exemptSites.map((s) => s.file)).toEqual([
      "lib/services/pb-locks.ts",
    ]);
    expect(exemptSites[0].reason).toMatch(/page d'édition/);
  });

  it("chaque site déclaré est ancré sur son symbole dans sa source", () => {
    const byFile = new Map<string, string>();
    for (const site of REALTIME_SITES) {
      if (!byFile.has(site.file)) {
        byFile.set(
          site.file,
          readFileSync(join(SOURCE_ROOT, site.file), "utf8"),
        );
      }
      // Le symbole existe ET un appel de souscription vit dans sa fenêtre :
      // un site déplacé hors du symbole (même fichier) rougit.
      expect(
        subscriptionWithinSymbol(byFile.get(site.file)!, site.symbol),
        `${site.file} :: ${site.symbol}`,
      ).toBe(true);
    }
  });

  it("le noyau et l'adaptateur restent extractibles (SDK + noyau seuls)", () => {
    // Critère de conception de la spec : le noyau ne dépend de rien, et
    // l'adaptateur ne dépend que du SDK (implicite) et des types du noyau.
    // Un import vers `pb`, la lib app ou Dexie casserait l'extraction.
    const transport = readFileSync(
      join(process.cwd(), "src", "lib", "db-sync", "realtime-transport.ts"),
      "utf8",
    );
    const imported = [...transport.matchAll(/from\s+["']([^"']+)["']/g)].map(
      (match) => match[1],
    );

    expect(imported).toEqual(["$lib/db-sync/realtime-supervisor"]);
  });
});

/**
 * Périmètre des écritures barrées (ADR 0008 — garde au point d'écriture).
 *
 * Un site = une écriture directe sur une table Dexie de la lib (`put`,
 * `bulkPut`, `update`, `delete`, `bulkDelete`, `clear`), quel que soit le
 * récepteur (`table`, `db.*`, `database.*`, `tableFor(…)`, `target.getTable()`).
 * Un site est identifié par SON SYMBOLE PORTEUR : un nouveau site, ou un site
 * déplacé hors de son symbole classé, rougit ici avant la prod. L'inventaire
 * couvre les sites de la lib ET des stores : une écriture directe survivante
 * est classée avec son motif, jamais laissée hors périmètre.
 */
interface GuardedWriteSite {
  file: string;
  symbol: string;
  reason: string;
}

const GUARDED_WRITES: readonly GuardedWriteSite[] = [
  {
    file: "lib/db-sync/pb-collection.ts",
    symbol: "applyIfFresh",
    reason:
      "Upsert conditionnel du fetch ET de la livraison : la validité est fournie par le mandat capturé de la passe",
  },
  {
    file: "lib/db-sync/pb-collection.ts",
    symbol: "reconcileLocalRows",
    reason:
      "Purge par diff dans la transaction du fetch, derrière la revérification du mandat",
  },
  {
    file: "lib/db-sync/pb-collection.ts",
    symbol: "runFetch",
    reason:
      "Curseur monotone écrit dans la transaction, après revérification du mandat capturé avant le réseau",
  },
  {
    file: "lib/db-sync/pb-collection.ts",
    symbol: "resetCursor",
    reason:
      "Suppression du curseur en file avec les fetchs mandatés — pas de donnée écrite",
  },
  {
    file: "lib/db-sync/pb-collection.ts",
    symbol: "create",
    reason: "Confirmation d'un create : miroir barré, record rendu tel quel",
  },
  {
    file: "lib/db-sync/pb-collection.ts",
    symbol: "update",
    reason:
      "Confirmation et rollback d'un update : tous deux barrés, aucun snapshot restauré sous une autre identité",
  },
  {
    file: "lib/db-sync/pb-collection.ts",
    symbol: "remove",
    reason: "Suppression optimiste et son rollback, tous deux barrés",
  },
  {
    file: "lib/db-sync/pb-collection.ts",
    symbol: "sendBatch",
    reason:
      "Cœur commun des confirmations de lots, upsert et bulk* : ni bulkPut ni rollback après un changement de mandat",
  },
  {
    file: "lib/db-sync/pb-collection.ts",
    symbol: "clearLocal",
    reason: "Arme la barrière de façon synchrone avant toute opération Dexie",
  },
  {
    file: "lib/db-sync/pb-collection.ts",
    symbol: "applyRealtimeEvent",
    reason:
      "Livraison SSE : mandat capturé à l'entrée, revérifié avant chaque écriture",
  },
  {
    file: "lib/db-sync/deletions-channel.ts",
    symbol: "purgeTarget",
    reason: "Purge de la cible d'une tombstone sous le mandat de la livraison",
  },
  {
    file: "lib/db-sync/deletions-channel.ts",
    symbol: "handleEvent",
    reason:
      "Miroir de la tombstone ; l'époque est le mandat de la barrière unique",
  },
  {
    file: "lib/db-sync/intent-key.ts",
    symbol: "reconcileIntent",
    reason:
      "Miroir d'une intention relue : le record est rendu mais non réinscrit si le mandat a changé",
  },
  {
    file: "lib/db-sync/local-write-barrier.ts",
    symbol: "mirrorGuarded",
    reason:
      "Miroir local d'une lecture barrée : mandat capturé avant le réseau, revérifié avant le put",
  },
  {
    file: "lib/db-sync/local-write-barrier.ts",
    symbol: "deleteGuarded",
    reason:
      "Suppression locale barrée : mandat capturé avant l'opération réseau, revérifié avant le delete",
  },
  {
    file: "lib/db-sync/local-write-barrier.ts",
    symbol: "reconcileLocalGuarded",
    reason:
      "Miroir par diff : bulkPut et bulkDelete portés par la lib sous un seul mandat capturé avant la lecture serveur",
  },
  {
    file: "lib/db-sync/local-write-barrier.ts",
    symbol: "clearGuarded",
    reason:
      "Purge locale : mandat armé par clearLocal revérifié avant le clear de la table",
  },
  {
    file: "lib/stores/EventsStore.svelte.ts",
    symbol: "savePosterConfig",
    reason:
      "Configuration d'affiche : état UI local non synchronisé, aucune ligne serveur à réinscrire sous une autre identité",
  },
  {
    file: "lib/stores/EventsStore.svelte.ts",
    symbol: "createPosterVersion",
    reason:
      "Version d'affiche : même miroir local non synchronisé que savePosterConfig",
  },
  {
    file: "lib/stores/EventsStore.svelte.ts",
    symbol: "deletePosterVersion",
    reason:
      "Retrait d'une version d'affiche : même miroir local non synchronisé que savePosterConfig",
  },
  {
    file: "lib/stores/RecipeDataStore.svelte.ts",
    symbol: "#putCatalogList",
    reason:
      "Cache local dérivé du catalogue public : ni donnée privée ni curseur de sync, aucune ligne serveur à réinscrire",
  },
];

const DEXIE_WRITE =
  /\b(?:table|db\.\w+|database\.\w+|target(?:\.getTable\(\))?|localTableFor\([^)]*\)|tableFor\([^)]*\))\s*\??\.\s*(?:put|bulkPut|update|delete|bulkDelete|clear)\s*\(/g;

/**
 * Fonctions et méthodes de classe — les deux formes porteuses d'une écriture.
 * Seul le début d'une signature est ancré : les paramètres des fonctions peuvent
 * contenir des types objets et des lambdas (parenthèses et accolades imbriquées).
 * Un appel posé en tête de ligne n'est pas une déclaration.
 */
const FUNCTION_START =
  /^\s*(?:export\s+)?(?:async\s+)?function\s+(#?[A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\(/gm;
const METHOD_START =
  /^\s*(?:async\s+)?(#?[A-Za-z_$][\w$]*)\s*\([^)]*\)\s*:\s*[^{]+\{\s*$/gm;

/** Symbole porteur le plus proche — ancre d'un site, jamais un numéro de ligne. */
function enclosingSymbol(source: string, index: number): string | null {
  const before = source.slice(0, index);
  const declarations = [
    ...[...before.matchAll(new RegExp(FUNCTION_START))].map((match) => ({
      at: match.index ?? 0,
      name: match[1],
    })),
    ...[...before.matchAll(new RegExp(METHOD_START))].map((match) => ({
      at: match.index ?? 0,
      name: match[1],
    })),
  ].sort((a, b) => a.at - b.at);
  return declarations.at(-1)?.name ?? null;
}

function detectedWriteSites(): string[] {
  const srcRoot = join(process.cwd(), "src");
  const scopes = [
    { dir: join(srcRoot, "lib", "db-sync"), write: DEXIE_WRITE },
    { dir: join(srcRoot, "lib", "stores"), write: STORE_DEXIE_WRITE },
  ];
  const sites = scopes
    .flatMap(({ dir, write }) =>
      listSources(dir).flatMap((path) => {
        const source = readFileSync(path, "utf8");
        const file = relative(srcRoot, path).split(sep).join("/");
        return [...source.matchAll(new RegExp(write.source, "g"))].map(
          (match) => {
            const symbol = enclosingSymbol(source, match.index ?? 0);
            return symbol === null ? null : `${file}::${symbol}`;
          },
        );
      }),
    )
    .filter((site): site is string => site !== null);
  // Un symbole peut porter plusieurs écritures (confirmation + rollback) :
  // l'inventaire est un ensemble de SITES, pas un compteur d'appels.
  return [...new Set(sites)].sort();
}

describe("périmètre des écritures barrées", () => {
  it("toute écriture directe sur une table locale est classée", () => {
    expect(detectedWriteSites()).toEqual(
      GUARDED_WRITES.map((site) => `${site.file}::${site.symbol}`).sort(),
    );
  });

  it("chaque site classé a un motif lisible et une barrière dans son module", () => {
    for (const site of GUARDED_WRITES) {
      expect(site.symbol.length).toBeGreaterThan(0);
      expect(site.reason.trim().length).toBeGreaterThan(20);
    }

    const lib = join(process.cwd(), "src", "lib", "db-sync");
    for (const name of [
      "pb-collection.ts",
      "deletions-channel.ts",
      "intent-key.ts",
      "local-write-barrier.ts",
    ]) {
      const source = readFileSync(join(lib, name), "utf8");
      expect(source, `${name} capture le mandat`).toMatch(
        /captureIdentityMandate\(\)/,
      );
      expect(source, `${name} revérifie le mandat`).toMatch(
        /isMandateCurrent\(/,
      );
    }
  });

  it("un scope privé sans jeton armé est refusé à la création", () => {
    const lib = join(process.cwd(), "src", "lib", "db-sync");
    const types = readFileSync(join(lib, "pb-types.ts"), "utf8");
    const engine = readFileSync(join(lib, "pb-collection.ts"), "utf8");

    expect(types).toMatch(/requiresIdentity\?: boolean/);
    expect(engine).toMatch(
      /options\?\.requiresIdentity && !isIdentityBarrierArmed\(\)/,
    );
  });

  it("l'app arme le mandat avant tout singleton et exige un jeton sur chaque collection privée", () => {
    const srcRoot = join(process.cwd(), "src");
    const stores = join(srcRoot, "lib", "stores");
    const read = (path: string) => readFileSync(path, "utf8");

    const boot = read(join(stores, "arm-identity-at-boot.ts"));
    expect(boot).toMatch(/armIdentityBarrier\(\);/);

    const bootstrap = read(join(stores, "register-sync-stores.ts"));
    const firstImport = bootstrap.match(/^import\s+["']([^"']+)["'];/m)?.[1];
    expect(firstImport).toBe("./arm-identity-at-boot");
    expect(read(join(srcRoot, "main.ts"))).toMatch(
      /import "\$lib\/stores\/register-sync-stores";/,
    );
    expect(read(join(stores, "__tests__", "harness", "setup.ts"))).toMatch(
      /import "\$lib\/stores\/arm-identity-at-boot";/,
    );

    const PRIVATE_COLLECTIONS = [
      "EventsStore.svelte.ts",
      "TeamdocsStore.svelte.ts",
      "MaterielStore.svelte.ts",
      "TeamsStore.svelte.ts",
      "ProductsStore.svelte.ts",
      "EventMaterielStore.svelte.ts",
      "EventTodosStore.svelte.ts",
    ];
    for (const file of PRIVATE_COLLECTIONS) {
      const source = read(join(stores, file));
      const collections = source.match(/createSyncCollection</g)?.length ?? 0;
      const required = source.match(/requiresIdentity: true/g)?.length ?? 0;
      expect(collections, `${file}: une collection privée sans jeton`).toBe(
        required,
      );
    }
    const channel = read(
      join(srcRoot, "lib", "db-sync", "deletions-channel.ts"),
    );
    expect(channel).toMatch(/requiresIdentity: true/);
    for (const file of [
      "RecipesStore.svelte.ts",
      "RecipeDataStore.svelte.ts",
    ]) {
      expect(read(join(stores, file))).not.toMatch(/requiresIdentity/);
    }
  });
});

/**
 * Périmètre des stores event-scoped (ADR 0021 — mandat opaque). Le concept
 * d'événement reste dans les stores : le noyau ne reçoit qu'un mandat opaque
 * et des issues de passe. Les écritures locales de projection et de besoins
 * passent par l'aide barrée de la lib — aucun `db.*.put`/`getTable().bulkPut`
 * dans ces stores, y compris les purges.
 */
const EVENT_SCOPED_STORE_FILES = [
  "lib/stores/EventMaterielStore.svelte.ts",
  "lib/stores/EventTodosStore.svelte.ts",
  "lib/stores/ProductsStore.svelte.ts",
] as const;

const STORE_DEXIE_WRITE =
  /\b(?:db\.\w+|[\w$#.]+getTable\(\))\s*\??\.\s*(?:put|bulkPut|update|delete|bulkDelete|clear)\s*\(/g;

describe("périmètre des stores event-scoped", () => {
  it("aucune écriture Dexie directe : miroirs et purges passent par la lib", () => {
    const srcRoot = join(process.cwd(), "src");
    for (const file of EVENT_SCOPED_STORE_FILES) {
      const source = readFileSync(join(srcRoot, file), "utf8");
      const sites = [
        ...source.matchAll(new RegExp(STORE_DEXIE_WRITE.source, "g")),
      ].map((match) => match[0]);
      expect(sites, file).toEqual([]);
    }
  });

  it("le noyau de barrière ne connaît aucun identifiant métier", () => {
    const lib = join(process.cwd(), "src", "lib", "db-sync");
    for (const name of [
      "identity-barrier.ts",
      "pass-outcomes.ts",
      "local-write-barrier.ts",
    ]) {
      const source = readFileSync(join(lib, name), "utf8");
      expect(source, name).not.toMatch(
        /\beventId\b|\bevent_id\b|\beventToken\b|\bscopeEpoch\b/,
      );
    }
  });

  it("les participants event-scoped restent hors de la phase initiale de session", () => {
    for (const id of [
      "event_materiel",
      "event_todos",
      "products",
      "purchases",
    ]) {
      expect(syncRegistry.get(id)?.scope, id).toBe("event-scoped");
    }
    const orchestrator = readFileSync(
      join(process.cwd(), "src", "lib", "db-sync", "session-orchestrator.ts"),
      "utf8",
    );
    expect(orchestrator).toMatch(
      /withCapability\("syncInitial"\)[\s\S]{0,180}p\.scope !== "event-scoped"/,
    );
  });
});

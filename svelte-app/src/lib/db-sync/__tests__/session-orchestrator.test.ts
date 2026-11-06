/**
 * SessionOrchestrator — session unifiée boot = login, resync registre-driven
 * et contrat des écrivains du statut serveur (ADR 0005).
 *
 * Unit test pur : registre frais par test (participants stubs), `pb` mocké
 * (surface `realtime.isConnected` seule), aucun module de store importé.
 *
 * Contrats épinglés :
 *  - statut : « unreachable » sur resync ou phase réseau en échec ;
 *    « connected » UNIQUEMENT sur resync complet ET SSE haut — un resync
 *    réussi avec SSE mort n'affiche pas « connecté » (le retour du SSE
 *    repassera par un resync) ; aucun statut sur un succès sans resync ;
 *  - C3 : le realtime s'arme TOUJOURS à l'ouverture de session, succès ou
 *    échec de la phase réseau ; une session remplacée en vol (isStale)
 *    n'écrit rien et ne souscrit rien ;
 *  - ensureRealtime : startSession arme les déclarations de session une fois
 *    (participants déclarant `setupRealtime`, event-scoped compris) ; un
 *    resync ne ré-arme rien et passe par la seule réconciliation du
 *    superviseur ;
 *  - périmètres : visiteur = public seul (syncRevalidate comme phases de
 *    session), sans realtime ; authentifié = tous, y compris les
 *    event-scopés à la revalidation (no-op hors scope actif) mais exclus
 *    des phases de session ;
 *  - mécanique des déclencheurs : debounce 500 ms, seuil 30 s, rejeu unique
 *    d'un déclencheur arrivé pendant une passe, bfcache (pageshow persisted
 *    sans visibilitychange préalable) ;
 *  - taxonomie (ADR 0007 §7) : un `400` n'est un refus d'auth que sur
 *    `authRefresh` (ou `response.code === 401`) ; `403`/`404` sont
 *    `forbidden` — ni « expired » ni « unreachable » — et n'interrompent pas
 *    une session ; un `400` de validation fait une passe incomplète ;
 *  - statut véridique (ADR 0007 §3) : `connected` exige que le superviseur
 *    de session soit vivant (socket + déclarations accusées ou en vol) ;
 *    une socket haute avec une déclaration refusée reste
 *    `realtime-unavailable` ;
 *  - récupération bornée : un `403` observé par le superviseur déclenche un
 *    reset d'identité puis une réconciliation — une seule fois par session,
 *    sans statut direct ni boucle de resync.
 */

const { realtimeState, authState, signalsState, sessionState } = vi.hoisted(
  () => ({
    realtimeState: {
      isConnected: true,
      unsubscribe: vi.fn(async () => {}),
    },
    authState: { token: "" as string },
    /** Journal d'ordre observé par le mock de `pb-realtime`. */
    signalsState: { order: [] as string[] },
    /** Superviseur de session simulé : un seul point d'entrée du transport. */
    sessionState: {
      live: true,
      reconciles: 0,
      resets: [] as string[],
      resetImpl: null as null | ((reason: string) => Promise<void>),
      mismatchListener: null as null | (() => void),
    },
  }),
);

vi.mock("$lib/db-sync/pb", () => ({
  pb: { realtime: realtimeState, authStore: authState },
}));

vi.mock("$lib/db-sync/pb-realtime", () => ({
  teardownRealtimeSignals: vi.fn(async () => {
    signalsState.order.push("signals");
  }),
}));

vi.mock("$lib/db-sync/session-realtime", () => ({
  reconcileSessionRealtime: vi.fn(async () => {
    sessionState.reconciles++;
  }),
  resetSessionRealtime: vi.fn(async (reason: string) => {
    sessionState.resets.push(reason);
    await sessionState.resetImpl?.(reason);
  }),
  sessionRealtimeLive: () => sessionState.live,
  onSessionRealtimeAuthMismatch: (listener: (() => void) | null) => {
    sessionState.mismatchListener = listener;
  },
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { ClientResponseError } from "pocketbase";
import { SessionOrchestrator } from "$lib/db-sync/session-orchestrator";
import type { NetworkPhaseOutcome } from "$lib/db-sync/session-orchestrator";
import { teardownRealtimeSignals } from "$lib/db-sync/pb-realtime";
import { SyncRegistry } from "$lib/db-sync/registry";
import type { SyncParticipant, SyncScope } from "$lib/db-sync/registry";

/** JWT de test : la seule claim qui compte pour `isTokenExpired` est `exp`. */
function makeAuthToken(expiresInSeconds: number): string {
  const encode = (value: string) =>
    Buffer.from(value, "utf8")
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
  return `${encode('{"alg":"HS256"}')}.${encode(JSON.stringify({ id: "user123456789", type: "auth", exp }))}.sig`;
}

/** Erreur 401/400 façon SDK — refus serveur, pas panne réseau. */
function authRefusal(status = 401): ClientResponseError {
  return new ClientResponseError({
    status,
    response: {
      code: status,
      message: "The request requires valid auth token.",
    },
  });
}

/** Échec réseau façon SDK : status 0, jamais un refus. */
function networkFailure(): ClientResponseError {
  return new ClientResponseError(new Error("fetch failed"));
}

/** Refus de permission/introuvable façon SDK : le serveur répond, la session est valide. */
function forbiddenFailure(status: 403 | 404 = 403): ClientResponseError {
  return new ClientResponseError({
    status,
    response: {
      code: status,
      message:
        status === 403
          ? "You are not allowed to perform this request."
          : "The requested resource wasn't found.",
    },
  });
}

/**
 * `400` de validation façon SDK : corps `response.code === 400`, pas un
 * refus d'auth.
 */
function validationFailure(): ClientResponseError {
  return new ClientResponseError({
    status: 400,
    response: { code: 400, message: "Failed to create record.", data: {} },
  });
}

type Capability =
  | "loadCache"
  | "syncInitial"
  | "syncRevalidate"
  | "setupRealtime"
  | "purgeLocal"
  | "resetCursorAndSync";

/** Participant stub : seules les capacités passées existent (spies). */
function stubParticipant(
  id: string,
  options: {
    scope?: SyncScope;
    caps?: Partial<Record<Capability, () => Promise<void>>>;
    realtimeActive?: boolean;
    /** Invalidation app-side après un wipe transport (sync). */
    resetRealtime?: () => void;
    /** Vivacité dynamique — getter lu par le verdict de statut. */
    realtimeLive?: () => boolean;
    /** État d'enregistrement dynamique — getter lu par le ré-armement. */
    realtimeActiveGetter?: () => boolean;
  } = {},
): SyncParticipant {
  const participant: SyncParticipant = {
    id,
    scope: options.scope ?? "auth-scoped",
    realtimeActive: options.realtimeActive ?? false,
  };
  for (const [capability, impl] of Object.entries(options.caps ?? {})) {
    Object.defineProperty(participant, capability, {
      value:
        impl ??
        (() => {
          return Promise.resolve();
        }),
    });
  }
  if (options.resetRealtime) {
    Object.defineProperty(participant, "resetRealtime", {
      value: options.resetRealtime,
    });
  }
  if (options.realtimeActiveGetter) {
    Object.defineProperty(participant, "realtimeActive", {
      get: options.realtimeActiveGetter,
    });
  }
  if (options.realtimeLive) {
    Object.defineProperty(participant, "realtimeLive", {
      get: options.realtimeLive,
    });
  }
  return participant;
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function makeHarness(isAuthenticated = true) {
  const registry = new SyncRegistry();
  const statuses: Array<"connected" | "unreachable" | "realtime-unavailable"> =
    [];
  const passes: Array<{
    outcome: NetworkPhaseOutcome;
    lastSyncAt: number | null;
  }> = [];
  const refreshAuthToken = vi.fn(async () => {});
  const onAuthError = vi.fn();
  const ensureRealtimeSignals = vi.fn(async () => {});
  const orchestrator = new SessionOrchestrator(
    {
      onStatus: (status) => statuses.push(status),
      onSyncPass: (outcome, lastSyncAt) => passes.push({ outcome, lastSyncAt }),
      isAuthenticated: () => isAuthenticated,
      refreshAuthToken,
      onAuthError,
      ensureRealtimeSignals,
    },
    registry,
  );
  return {
    registry,
    statuses,
    passes,
    refreshAuthToken,
    onAuthError,
    ensureRealtimeSignals,
    orchestrator,
  };
}

// Le token du authStore mocké est un état partagé : chaque test repart d'un
// token vide (les tests qui en ont besoin en posent un explicite).
beforeEach(() => {
  authState.token = "";
  realtimeState.isConnected = true;
  realtimeState.unsubscribe.mockReset();
  vi.mocked(teardownRealtimeSignals).mockClear();
  signalsState.order.length = 0;
  sessionState.live = true;
  sessionState.reconciles = 0;
  sessionState.resets = [];
  sessionState.resetImpl = null;
  sessionState.mismatchListener = null;
});

describe("resync — contrat du statut serveur", () => {
  it("resync complet + SSE haut → « connected »", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", { caps: { syncRevalidate: vi.fn(async () => {}) } }),
    );
    registry.register(
      stubParticipant("b", { caps: { syncRevalidate: vi.fn(async () => {}) } }),
    );
    realtimeState.isConnected = true;

    await orchestrator.performResync(false, "visibility");

    expect(statuses).toEqual(["connected"]);
  });

  it("resync complet + superviseur non vivant → « temps réel indisponible », jamais « connected »", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", { caps: { syncRevalidate: vi.fn(async () => {}) } }),
    );
    sessionState.live = false;

    await orchestrator.performResync(false, "visibility");

    expect(statuses).toEqual(["realtime-unavailable"]);
  });

  it("resync en échec → « unreachable »", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", {
        caps: {
          syncRevalidate: vi.fn(async () => {
            throw new Error("serveur indisponible");
          }),
        },
      }),
    );
    realtimeState.isConnected = true;

    await orchestrator.performResync(false, "online");

    expect(statuses).toEqual(["unreachable"]);
  });
});

describe("resync — périmètres et réconciliation unique", () => {
  it("startSession arme les déclarations une fois ; un resync ne ré-arme personne", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    const declared = stubParticipant("déclaré", {
      caps: { setupRealtime: vi.fn(async () => {}) },
      realtimeActive: false,
    });
    const active = stubParticipant("actif", {
      caps: { setupRealtime: vi.fn(async () => {}) },
      realtimeActive: true,
    });
    // Opt-out explicite (ex. cache sans surface SSE) : pas de setupRealtime,
    // l'armement ne l'appelle jamais.
    const sansCapability = stubParticipant("sans-capability", {
      realtimeActive: false,
    });
    registry.register(declared);
    registry.register(active);
    registry.register(sansCapability);
    realtimeState.isConnected = true;

    await orchestrator.startSession({ userId: "user123456789" }, () => false);

    // L'armement ne dépend pas de `realtimeActive` : une portée déjà déclarée
    // est remplacée, pas empilée.
    expect(declared.setupRealtime).toHaveBeenCalledTimes(1);
    expect(active.setupRealtime).toHaveBeenCalledTimes(1);
    expect(sansCapability.setupRealtime).toBeUndefined();
    expect(sessionState.reconciles).toBeGreaterThanOrEqual(1);

    await orchestrator.performResync(false, "visibility");

    // Le resync ne rappelle aucun setupRealtime : la réconciliation est le
    // seul point d'entrée du transport.
    expect(declared.setupRealtime).toHaveBeenCalledTimes(1);
    expect(active.setupRealtime).toHaveBeenCalledTimes(1);
    expect(statuses).toEqual(["connected"]);
  });

  it("performResync ré-arme les signaux en préambule (session authentifiée)", async () => {
    const { orchestrator, ensureRealtimeSignals } = makeHarness();

    await orchestrator.performResync(false, "online");

    expect(ensureRealtimeSignals).toHaveBeenCalledTimes(1);
  });

  it("performResync visiteur : les signaux ne sont jamais armés", async () => {
    const { orchestrator, ensureRealtimeSignals } = makeHarness(false);

    await orchestrator.performResync(false, "online");

    expect(ensureRealtimeSignals).not.toHaveBeenCalled();
  });

  it("startSession arme aussi un participant event-scoped (sans filtre de scope)", async () => {
    const { registry, orchestrator } = makeHarness();
    const scoped = stubParticipant("event-scoped", {
      scope: "event-scoped",
      caps: { setupRealtime: vi.fn(async () => {}) },
    });
    registry.register(scoped);
    realtimeState.isConnected = true;

    await orchestrator.startSession({ userId: "user123456789" }, () => false);

    expect(scoped.setupRealtime).toHaveBeenCalledTimes(1);
  });

  it("visiteur : public seul à la revalidation, jamais de phase realtime", async () => {
    const { registry, orchestrator } = makeHarness(false);
    const publik = stubParticipant("public", {
      scope: "public",
      caps: {
        syncRevalidate: vi.fn(async () => {}),
        setupRealtime: vi.fn(async () => {}),
      },
      realtimeActive: false,
    });
    const prive = stubParticipant("prive", {
      caps: { syncRevalidate: vi.fn(async () => {}) },
    });
    const scoped = stubParticipant("event-scoped", {
      scope: "event-scoped",
      caps: { syncRevalidate: vi.fn(async () => {}) },
    });
    registry.register(publik);
    registry.register(prive);
    registry.register(scoped);
    realtimeState.isConnected = true;

    await orchestrator.performResync(false, "online");

    expect(publik.syncRevalidate).toHaveBeenCalledTimes(1);
    expect(prive.syncRevalidate).not.toHaveBeenCalled();
    expect(scoped.syncRevalidate).not.toHaveBeenCalled();
    // Pas de souscription en visiteur : lecture publique REC-2.
    expect(publik.setupRealtime).not.toHaveBeenCalled();
  });

  it("authentifié : les event-scopés revalident (no-op hors scope actif)", async () => {
    const { registry, orchestrator } = makeHarness(true);
    const scoped = stubParticipant("event-scoped", {
      scope: "event-scoped",
      caps: { syncRevalidate: vi.fn(async () => {}) },
    });
    registry.register(scoped);
    realtimeState.isConnected = true;

    await orchestrator.performResync(false, "visibility");

    expect(scoped.syncRevalidate).toHaveBeenCalledTimes(1);
  });
});

describe("startSession — le même chemin boot = login", () => {
  it("échec de la phase réseau → false, « unreachable », realtime quand même armé (C3)", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    const participant = stubParticipant("a", {
      caps: {
        syncInitial: vi.fn(async () => {
          throw new Error("serveur indisponible");
        }),
        setupRealtime: vi.fn(async () => {}),
      },
    });
    registry.register(participant);

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );

    expect(outcome).toBe(false);
    expect(statuses).toEqual(["unreachable"]);
    expect(participant.setupRealtime).toHaveBeenCalledTimes(1);
  });

  it("succès → true, aucun statut écrit", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    const participant = stubParticipant("a", {
      caps: {
        syncInitial: vi.fn(async () => {}),
        setupRealtime: vi.fn(async () => {}),
      },
    });
    registry.register(participant);

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );

    expect(outcome).toBe(true);
    expect(statuses).toEqual([]);
    expect(participant.setupRealtime).toHaveBeenCalledTimes(1);
  });

  it("session remplacée en vol (isStale) → false, rien souscrit, rien affiché", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    const participant = stubParticipant("a", {
      caps: {
        syncInitial: vi.fn(async () => {
          throw new Error("serveur indisponible");
        }),
        setupRealtime: vi.fn(async () => {}),
      },
    });
    registry.register(participant);

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => true,
    );

    expect(outcome).toBe(false);
    // La session n'est plus la bonne : pas de verdict affiché pour elle.
    expect(statuses).toEqual([]);
    expect(participant.setupRealtime).not.toHaveBeenCalled();
  });

  it("visiteur : syncInitial du public seul, jamais de setupRealtime", async () => {
    const { registry, orchestrator } = makeHarness(true);
    const publik = stubParticipant("public", {
      scope: "public",
      caps: { syncInitial: vi.fn(async () => {}) },
    });
    const prive = stubParticipant("prive", {
      caps: { syncInitial: vi.fn(async () => {}) },
    });
    const scoped = stubParticipant("event-scoped", {
      scope: "event-scoped",
      caps: { syncInitial: vi.fn(async () => {}) },
    });
    registry.register(publik);
    registry.register(prive);
    registry.register(scoped);

    const outcome = await orchestrator.startSession(
      { userId: null },
      () => false,
    );

    expect(outcome).toBe(true);
    expect(publik.syncInitial).toHaveBeenCalledTimes(1);
    expect(prive.syncInitial).not.toHaveBeenCalled();
    expect(scoped.syncInitial).not.toHaveBeenCalled();
    expect(publik.setupRealtime).toBeUndefined();
  });

  it("visiteur : échec de la phase réseau → « unreachable »", async () => {
    const { registry, statuses, orchestrator } = makeHarness(true);
    const publik = stubParticipant("public", {
      scope: "public",
      caps: {
        syncInitial: vi.fn(async () => {
          throw new Error("réseau coupé");
        }),
      },
    });
    registry.register(publik);

    const outcome = await orchestrator.startSession(
      { userId: null },
      () => false,
    );

    expect(outcome).toBe(false);
    expect(statuses).toEqual(["unreachable"]);
  });

  it("signaux SSE armés AVANT la phase réseau (session authentifiée)", async () => {
    const { registry, orchestrator, ensureRealtimeSignals } = makeHarness();
    const order: string[] = [];
    ensureRealtimeSignals.mockImplementation(async () => {
      order.push("signals");
    });
    registry.register(
      stubParticipant("a", {
        caps: {
          syncInitial: vi.fn(async () => {
            order.push("network");
          }),
        },
      }),
    );

    await orchestrator.startSession({ userId: "user123456789" }, () => false);

    expect(order).toEqual(["signals", "network"]);
  });

  it("visiteur : signaux SSE jamais armés", async () => {
    const { registry, orchestrator, ensureRealtimeSignals } = makeHarness(true);
    registry.register(
      stubParticipant("public", {
        scope: "public",
        caps: { syncInitial: vi.fn(async () => {}) },
      }),
    );

    await orchestrator.startSession({ userId: null }, () => false);

    expect(ensureRealtimeSignals).not.toHaveBeenCalled();
  });

  it("session fermée pendant l'armement des signaux → teardown, aucune phase", async () => {
    const { registry, orchestrator, ensureRealtimeSignals } = makeHarness();
    let stale = false;
    ensureRealtimeSignals.mockImplementation(async () => {
      // Le logout concurrent ferme la session pendant l'await.
      stale = true;
    });
    const participant = stubParticipant("a", {
      caps: { syncInitial: vi.fn(async () => {}) },
    });
    registry.register(participant);

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => stale,
    );

    expect(outcome).toBe(false);
    expect(participant.syncInitial).not.toHaveBeenCalled();
    expect(teardownRealtimeSignals).toHaveBeenCalledTimes(1);
  });

  it("phase réseau complète + superviseur non vivant → « temps réel indisponible »", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", {
        caps: { syncInitial: vi.fn(async () => {}) },
      }),
    );
    sessionState.live = false;

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );

    expect(outcome).toBe(true);
    expect(statuses).toEqual(["realtime-unavailable"]);
  });

  it("phase réseau incomplète + SSE bas → « unreachable » seul, jamais dégradé", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", {
        caps: {
          syncInitial: vi.fn(async () => {
            throw new Error("réseau coupé");
          }),
        },
      }),
    );
    realtimeState.isConnected = false;

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );

    expect(outcome).toBe(false);
    expect(statuses).toEqual(["unreachable"]);
  });
});

describe("endSession — fermeture ordonnée", () => {
  it("signaux → purge → transport, dans cet ordre", async () => {
    const { registry, orchestrator } = makeHarness();
    // Même journal que le mock de pb-realtime (vidé par le beforeEach).
    const order = signalsState.order;
    registry.register(
      stubParticipant("a", {
        caps: {
          purgeLocal: vi.fn(async () => {
            order.push("purge");
          }),
        },
      }),
    );
    realtimeState.unsubscribe.mockImplementation(async () => {
      order.push("transport");
    });

    await orchestrator.endSession();

    expect(order).toEqual(["signals", "purge", "transport"]);
    expect(realtimeState.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("invalide aussi les participants non purgés (déclarations page-scoped) avant le transport", async () => {
    const { registry, orchestrator } = makeHarness();
    // Même journal que le mock de pb-realtime (vidé par le beforeEach).
    const order = signalsState.order;
    registry.register(
      stubParticipant("purgé", {
        caps: {
          purgeLocal: vi.fn(async () => {
            order.push("purge");
          }),
        },
        resetRealtime: () => order.push("reset-purgé"),
      }),
    );
    // Données publiques / page-scoped : pas de purge, mais une déclaration
    // realtime à oublier.
    registry.register(
      stubParticipant("public", {
        scope: "public",
        resetRealtime: () => order.push("reset-public"),
      }),
    );
    realtimeState.unsubscribe.mockImplementation(async () => {
      order.push("transport");
    });

    await orchestrator.endSession();

    expect(order).toEqual([
      "signals",
      "purge",
      "reset-purgé",
      "reset-public",
      "transport",
    ]);
  });

  it("purge et fermeture du transport survivent à un teardown de signaux en échec", async () => {
    const { registry, orchestrator } = makeHarness();
    const purge = stubParticipant("a", {
      caps: { purgeLocal: vi.fn(async () => {}) },
    });
    registry.register(purge);
    vi.mocked(teardownRealtimeSignals).mockRejectedValueOnce(
      new Error("already closed"),
    );

    await orchestrator.endSession();

    expect(purge.purgeLocal).toHaveBeenCalledTimes(1);
    expect(realtimeState.unsubscribe).toHaveBeenCalledTimes(1);
  });
});

describe("purge d'identité — délégation registre", () => {
  it("purgeIdentity itère withCapability(purgeLocal), les publics jamais purgés", async () => {
    const { registry, orchestrator } = makeHarness();
    const order: string[] = [];
    const purgableA = stubParticipant("a", {
      caps: {
        purgeLocal: vi.fn(async () => {
          order.push("a");
        }),
      },
    });
    const purgableB = stubParticipant("b", {
      caps: {
        purgeLocal: vi.fn(async () => {
          order.push("b");
        }),
      },
    });
    // Recettes/catalogues : publics, pas de capability — jamais purgés.
    const publicitaire = stubParticipant("public", { scope: "public" });
    registry.register(purgableA);
    registry.register(purgableB);
    registry.register(publicitaire);

    await orchestrator.purgeIdentity();

    expect(order).toEqual(["a", "b"]);
    expect(publicitaire.purgeLocal).toBeUndefined();
  });
});

describe("mécanique des déclencheurs", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("déclencheurs rapprochés fusionnés par le debounce de 500 ms", async () => {
    const { registry, orchestrator } = makeHarness();
    const revalidate = vi.fn(async () => {});
    registry.register(
      stubParticipant("a", { caps: { syncRevalidate: revalidate } }),
    );
    realtimeState.isConnected = true;

    // Absence assez longue pour passer le seuil de 30 s, puis deux
    // déclencheurs dans la même fenêtre de debounce.
    orchestrator.notifyVisibilityChange(true);
    await vi.advanceTimersByTimeAsync(31_000);
    orchestrator.notifyVisibilityChange(false);
    orchestrator.notifySseReconnect();
    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(0);

    expect(revalidate).toHaveBeenCalledTimes(1);
  });

  it("seuil 30 s : un retour rapide d'onglet ne déclenche pas de resync", async () => {
    const { registry, orchestrator } = makeHarness();
    const revalidate = vi.fn(async () => {});
    registry.register(
      stubParticipant("a", { caps: { syncRevalidate: revalidate } }),
    );

    orchestrator.notifyVisibilityChange(true);
    await vi.advanceTimersByTimeAsync(1_000);
    orchestrator.notifyVisibilityChange(false);
    await vi.advanceTimersByTimeAsync(600);

    expect(revalidate).not.toHaveBeenCalled();
  });

  it("un déclencheur arrivé pendant une passe est rejoué une fois en fin de passe", async () => {
    const { registry, orchestrator } = makeHarness();
    const gates = [deferred(), deferred()];
    let call = 0;
    const revalidate = vi.fn(() => gates[call++].promise);
    registry.register(
      stubParticipant("a", { caps: { syncRevalidate: revalidate } }),
    );
    realtimeState.isConnected = true;

    orchestrator.notifyOnline();
    await vi.advanceTimersByTimeAsync(500);
    expect(revalidate).toHaveBeenCalledTimes(1);

    // En vol : le déclencheur est mémorisé, ni perdu ni empilé aussitôt.
    orchestrator.notifySseReconnect();
    await vi.advanceTimersByTimeAsync(500);
    expect(revalidate).toHaveBeenCalledTimes(1);

    gates[0].resolve();
    await vi.advanceTimersByTimeAsync(0);
    // Le rejeu unique part en fin de passe.
    expect(revalidate).toHaveBeenCalledTimes(2);

    gates[1].resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(revalidate).toHaveBeenCalledTimes(2);
  });

  it("un déclencheur arrivé pendant le rejeu est abandonné — pas de troisième passe", async () => {
    const { registry, orchestrator } = makeHarness();
    const gates = [deferred(), deferred(), deferred()];
    let call = 0;
    const revalidate = vi.fn(() => gates[call++].promise);
    registry.register(
      stubParticipant("a", { caps: { syncRevalidate: revalidate } }),
    );
    realtimeState.isConnected = true;

    orchestrator.notifyOnline();
    await vi.advanceTimersByTimeAsync(500);
    orchestrator.notifyOnline(); // pendant la passe 1 → mémorisé
    gates[0].resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(revalidate).toHaveBeenCalledTimes(2); // le rejeu est en vol

    // Pendant le rejeu : abandonné avec warn, aucune boucle.
    orchestrator.notifyOnline();
    gates[1].resolve();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(500);

    expect(revalidate).toHaveBeenCalledTimes(2);
  });

  it("bfcache : pageshow persisted sans visibilitychange préalable suppose une longue absence", async () => {
    const { registry, orchestrator } = makeHarness();
    const revalidate = vi.fn(async () => {});
    registry.register(
      stubParticipant("a", { caps: { syncRevalidate: revalidate } }),
    );
    realtimeState.isConnected = true;

    orchestrator.notifyPageShow(true);
    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(0);

    expect(revalidate).toHaveBeenCalledTimes(1);
  });

  it("pageshow non persisté (retour normal) : aucun resync", async () => {
    const { registry, orchestrator } = makeHarness();
    const revalidate = vi.fn(async () => {});
    registry.register(
      stubParticipant("a", { caps: { syncRevalidate: revalidate } }),
    );

    orchestrator.notifyPageShow(false);
    await vi.advanceTimersByTimeAsync(600);

    expect(revalidate).not.toHaveBeenCalled();
  });
});

describe("refresh proactif — préambule de session et de resync", () => {
  it("token frais : aucun refresh, aucune UI — resync nominal", async () => {
    const { registry, statuses, refreshAuthToken, onAuthError, orchestrator } =
      makeHarness();
    registry.register(
      stubParticipant("a", { caps: { syncRevalidate: vi.fn(async () => {}) } }),
    );
    authState.token = makeAuthToken(20 * 24 * 3600);
    realtimeState.isConnected = true;

    await orchestrator.performResync(false, "visibility");

    expect(refreshAuthToken).not.toHaveBeenCalled();
    expect(onAuthError).not.toHaveBeenCalled();
    expect(statuses).toEqual(["connected"]);
  });

  it("token dans la marge 7 j : refresh silencieux, aucun statut écrit", async () => {
    const { registry, statuses, refreshAuthToken, onAuthError, orchestrator } =
      makeHarness();
    registry.register(
      stubParticipant("a", { caps: { syncRevalidate: vi.fn(async () => {}) } }),
    );
    // 3 j avant expiration : dans la marge (7 j), pas encore expiré.
    authState.token = makeAuthToken(3 * 24 * 3600);
    realtimeState.isConnected = true;

    await orchestrator.performResync(false, "visibility");

    expect(refreshAuthToken).toHaveBeenCalledTimes(1);
    // Rotation silencieuse : le resync continue et tranche normalement.
    expect(onAuthError).not.toHaveBeenCalled();
    expect(statuses).toEqual(["connected"]);
  });

  it("refresh refusé (401) : onAuthError, passe abordée, jamais « unreachable »", async () => {
    const { registry, statuses, refreshAuthToken, onAuthError, orchestrator } =
      makeHarness();
    const revalidate = vi.fn(async () => {});
    registry.register(
      stubParticipant("a", { caps: { syncRevalidate: revalidate } }),
    );
    authState.token = makeAuthToken(-24 * 3600); // expiré depuis 1 j
    refreshAuthToken.mockRejectedValue(authRefusal(401));

    await orchestrator.performResync(false, "online");

    expect(refreshAuthToken).toHaveBeenCalledTimes(1);
    expect(onAuthError).toHaveBeenCalledTimes(1);
    expect(onAuthError).toHaveBeenCalledWith(expect.any(ClientResponseError));
    // La passe s'arrête : aucun fetch inutile avec un token mort, et le
    // serveur est joignable — « unreachable » serait un mensonge.
    expect(revalidate).not.toHaveBeenCalled();
    expect(statuses).toEqual([]);
  });

  it("refresh refusé (400) : onAuthError aussi — PB ne distingue pas les causes", async () => {
    const { refreshAuthToken, onAuthError, orchestrator } = makeHarness();
    authState.token = makeAuthToken(-24 * 3600);
    refreshAuthToken.mockRejectedValue(authRefusal(400));

    await orchestrator.performResync(false, "online");

    expect(onAuthError).toHaveBeenCalledTimes(1);
  });

  it("refresh en échec réseau (status 0) : jamais de modale, « unreachable » par les phases", async () => {
    const { registry, statuses, refreshAuthToken, onAuthError, orchestrator } =
      makeHarness();
    registry.register(
      stubParticipant("a", {
        caps: {
          syncRevalidate: vi.fn(async () => {
            throw networkFailure();
          }),
        },
      }),
    );
    authState.token = makeAuthToken(3 * 24 * 3600);
    refreshAuthToken.mockRejectedValue(networkFailure());

    await orchestrator.performResync(false, "online");

    expect(onAuthError).not.toHaveBeenCalled();
    expect(statuses).toEqual(["unreachable"]);
  });

  it("visiteur : aucun refresh même avec un token résiduel en marge", async () => {
    const { registry, refreshAuthToken, orchestrator } = makeHarness(false);
    registry.register(
      stubParticipant("public", {
        scope: "public",
        caps: { syncRevalidate: vi.fn(async () => {}) },
      }),
    );
    authState.token = makeAuthToken(3 * 24 * 3600);
    realtimeState.isConnected = true;

    await orchestrator.performResync(false, "visibility");

    expect(refreshAuthToken).not.toHaveBeenCalled();
  });

  it("startSession : refresh refusé → session avortée (false), aucune phase lancée", async () => {
    const { registry, statuses, refreshAuthToken, onAuthError, orchestrator } =
      makeHarness();
    const participant = stubParticipant("a", {
      caps: {
        syncInitial: vi.fn(async () => {}),
        setupRealtime: vi.fn(async () => {}),
      },
    });
    registry.register(participant);
    authState.token = makeAuthToken(-24 * 3600);
    refreshAuthToken.mockRejectedValue(authRefusal(401));

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );

    expect(outcome).toBe(false);
    expect(onAuthError).toHaveBeenCalledTimes(1);
    expect(participant.syncInitial).not.toHaveBeenCalled();
    expect(participant.setupRealtime).not.toHaveBeenCalled();
    expect(statuses).toEqual([]);
  });

  it("startSession : token en marge, refresh ok → phases nominales, issue true", async () => {
    const { registry, statuses, refreshAuthToken, onAuthError, orchestrator } =
      makeHarness();
    const participant = stubParticipant("a", {
      caps: {
        syncInitial: vi.fn(async () => {}),
        setupRealtime: vi.fn(async () => {}),
      },
    });
    registry.register(participant);
    authState.token = makeAuthToken(2 * 24 * 3600);

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );

    expect(refreshAuthToken).toHaveBeenCalledTimes(1);
    expect(outcome).toBe(true);
    expect(onAuthError).not.toHaveBeenCalled();
    expect(statuses).toEqual([]);
    expect(participant.setupRealtime).toHaveBeenCalledTimes(1);
  });
});

describe("401 remontés par les fetchs de phase", () => {
  it("resync : un participant en 401 → onAuthError, pas de « unreachable »", async () => {
    const { registry, statuses, onAuthError, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", {
        caps: {
          syncRevalidate: vi.fn(async () => {
            throw authRefusal(401);
          }),
        },
      }),
    );
    registry.register(
      stubParticipant("b", {
        caps: {
          syncRevalidate: vi.fn(async () => {
            throw networkFailure();
          }),
        },
      }),
    );
    realtimeState.isConnected = true;

    await orchestrator.performResync(false, "visibility");

    expect(onAuthError).toHaveBeenCalledTimes(1);
    expect(statuses).toEqual([]);
  });

  it("resync : échecs réseau seulement → « unreachable », pas de modale", async () => {
    const { registry, statuses, onAuthError, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", {
        caps: {
          syncRevalidate: vi.fn(async () => {
            throw networkFailure();
          }),
        },
      }),
    );

    await orchestrator.performResync(false, "visibility");

    expect(onAuthError).not.toHaveBeenCalled();
    expect(statuses).toEqual(["unreachable"]);
  });

  it("startSession : un syncInitial en 401 → onAuthError, false, realtime non armé", async () => {
    const { registry, statuses, onAuthError, orchestrator } = makeHarness();
    const participant = stubParticipant("a", {
      caps: {
        syncInitial: vi.fn(async () => {
          throw authRefusal(401);
        }),
        setupRealtime: vi.fn(async () => {}),
      },
    });
    registry.register(participant);

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );

    expect(outcome).toBe(false);
    expect(onAuthError).toHaveBeenCalledTimes(1);
    expect(participant.setupRealtime).not.toHaveBeenCalled();
    expect(statuses).toEqual([]);
  });
});

describe("400/403/404 — ni session expirée ni serveur injoignable", () => {
  it("400 de validation sur un fetch de phase : passe incomplète, jamais « expired »", async () => {
    const { registry, statuses, onAuthError, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", {
        caps: {
          syncRevalidate: vi.fn(async () => {
            throw validationFailure();
          }),
        },
      }),
    );

    await orchestrator.performResync(false, "visibility");

    // Le `400` de fetch n'est pas un refus d'auth (seul `authRefresh` l'est) :
    // aucune modale « Session expirée », la passe se solde en incomplète.
    expect(onAuthError).not.toHaveBeenCalled();
    expect(statuses).toEqual(["unreachable"]);
  });

  it("400 de validation : la forme `response.code` prime sur l'opération", async () => {
    const { registry, statuses, onAuthError, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", {
        caps: {
          syncRevalidate: vi.fn(async () => {
            throw new ClientResponseError({
              status: 400,
              response: { code: 401, message: "missing auth" },
            });
          }),
        },
      }),
    );

    await orchestrator.performResync(false, "visibility");

    // `response.code === 401` trahit une auth manquante même sous un status 400.
    expect(onAuthError).toHaveBeenCalledTimes(1);
    expect(statuses).toEqual([]);
  });

  it("403 sur un fetch de phase : outcome forbidden, aucun statut, aucune modale", async () => {
    const { registry, statuses, onAuthError, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", {
        caps: {
          syncRevalidate: vi.fn(async () => {
            throw forbiddenFailure(403);
          }),
        },
      }),
    );

    await orchestrator.performResync(false, "visibility");

    expect(onAuthError).not.toHaveBeenCalled();
    // Ni « Serveur indisponible » ni « Session expirée » : le serveur répond
    // et la session est valide, seule la règle refuse.
    expect(statuses).toEqual([]);
  });

  it("404 sur un fetch de phase : traité comme 403 (masqué par les règles)", async () => {
    const { registry, statuses, onAuthError, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", {
        caps: {
          syncRevalidate: vi.fn(async () => {
            throw forbiddenFailure(404);
          }),
        },
      }),
    );

    await orchestrator.performResync(false, "visibility");

    expect(onAuthError).not.toHaveBeenCalled();
    expect(statuses).toEqual([]);
  });

  it("403 mélangé à un échec réseau : la panne reste visible (« unreachable »)", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", {
        caps: {
          syncRevalidate: vi.fn(async () => {
            throw forbiddenFailure(403);
          }),
        },
      }),
    );
    registry.register(
      stubParticipant("b", {
        caps: {
          syncRevalidate: vi.fn(async () => {
            throw networkFailure();
          }),
        },
      }),
    );

    await orchestrator.performResync(false, "visibility");

    expect(statuses).toEqual(["unreachable"]);
  });

  it("startSession : un 403 n'interrompt pas la session — realtime armé, aucune modale", async () => {
    const { registry, statuses, onAuthError, orchestrator } = makeHarness();
    const participant = stubParticipant("a", {
      caps: {
        syncInitial: vi.fn(async () => {
          throw forbiddenFailure(403);
        }),
        setupRealtime: vi.fn(async () => {}),
      },
    });
    registry.register(participant);
    realtimeState.isConnected = true;

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );

    // Session ouverte mais incomplète — la synchronisation d'arrière-plan ne
    // doit pas interrompre l'utilisateur.
    expect(outcome).toBe(false);
    expect(onAuthError).not.toHaveBeenCalled();
    expect(participant.setupRealtime).toHaveBeenCalledTimes(1);
    expect(statuses).toEqual([]);
  });
});
describe("récupération bornée d'un 403 realtime (isSameAuth)", () => {
  it("un 403 observé par le superviseur resette l'identité puis réconcilie, sans statut", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    const order: string[] = [];
    const setupRealtime = vi.fn(async () => {});
    const revalidate = vi.fn(async () => {
      order.push("resync");
    });
    sessionState.resetImpl = async () => {
      // Le superviseur rejoue lui-même l'ensemble : pas de seconde
      // réconciliation orchestrée après le reset.
      order.push("reset");
    };
    registry.register(
      stubParticipant("a", {
        caps: { setupRealtime, syncRevalidate: revalidate },
        realtimeActive: true,
        resetRealtime: () => {},
      }),
    );
    sessionState.live = false;

    sessionState.mismatchListener?.();
    await vi.waitFor(() => {
      expect(sessionState.resets).toEqual(["auth-mismatch"]);
    });
    await new Promise((resolve) => setTimeout(resolve, 700));

    // Séquence du ticket : reset d'identité PUIS resync de constatation.
    expect(order).toEqual(["reset", "resync"]);
    // Aucune récupération par participant : la déclaration conserve son état
    // au superviseur, seul le transport est remis à zéro.
    expect(setupRealtime).not.toHaveBeenCalled();
    // La récupération n'écrit AUCUN statut elle-même : le seul statut est
    // celui du resync de constatation, qui observe encore le direct dégradé.
    expect(statuses).toEqual(["realtime-unavailable"]);

    sessionState.live = true;
    statuses.length = 0;
    await orchestrator.performResync(false, "realtime-recovery");
    expect(statuses).toEqual(["connected"]);
  });

  it("un resync concurrent pendant la récupération ne fait ni second reset ni boucle", async () => {
    const { registry, orchestrator } = makeHarness();
    const revalidate = vi.fn(async () => {});
    registry.register(
      stubParticipant("a", {
        caps: { syncRevalidate: revalidate },
        realtimeActive: true,
      }),
    );
    let releaseReset!: () => void;
    sessionState.resetImpl = () =>
      new Promise<void>((resolve) => {
        releaseReset = resolve;
      });

    sessionState.mismatchListener?.();
    await vi.waitFor(() => {
      expect(sessionState.resets).toEqual(["auth-mismatch"]);
    });

    // Passe déclenchée pendant le reset en vol : elle s'exécute, sans
    // récupération concurrente.
    await orchestrator.performResync(false, "online");
    expect(revalidate).toHaveBeenCalledTimes(1);

    releaseReset();
    await new Promise((resolve) => setTimeout(resolve, 700));

    // Une seule récupération (le garantie de session) et le seul resync de
    // constatation : pas de seconde passe en rafale.
    expect(sessionState.resets).toEqual(["auth-mismatch"]);
    expect(revalidate).toHaveBeenCalledTimes(2);
  });

  it("un second 403 ne récupère plus et ne programme aucun resync (pas de boucle)", async () => {
    vi.useFakeTimers();
    try {
      const { registry, orchestrator } = makeHarness();
      const revalidate = vi.fn(async () => {});
      registry.register(
        stubParticipant("a", {
          caps: { syncRevalidate: revalidate },
          realtimeActive: true,
        }),
      );
      sessionState.live = false;

      sessionState.mismatchListener?.();
      await vi.advanceTimersByTimeAsync(0);
      expect(sessionState.resets).toEqual(["auth-mismatch"]);

      // Le premier 403 programme un resync de constatation.
      await vi.advanceTimersByTimeAsync(600);
      expect(revalidate).toHaveBeenCalledTimes(1);

      // Le second 403 ne refait rien : ni reset, ni déclencheur.
      sessionState.mismatchListener?.();
      await vi.advanceTimersByTimeAsync(0);
      expect(sessionState.resets).toEqual(["auth-mismatch"]);
      await vi.advanceTimersByTimeAsync(600);
      expect(revalidate).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("un 403 pendant un resync ne produit qu'une passe de constatation débouncée", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    const revalidate = vi.fn(async () => {});
    registry.register(
      stubParticipant("a", {
        caps: { syncRevalidate: revalidate },
        realtimeActive: true,
      }),
    );
    sessionState.live = false;

    await orchestrator.performResync(false, "online");
    expect(statuses).toEqual(["realtime-unavailable"]);
    expect(revalidate).toHaveBeenCalledTimes(1);

    // La récupération ne relance pas la passe elle-même : elle programme le
    // resync de constatation, qui part après le debounce de 500 ms.
    sessionState.mismatchListener?.();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sessionState.resets).toEqual(["auth-mismatch"]);
    expect(revalidate).toHaveBeenCalledTimes(1);

    await new Promise((resolve) => setTimeout(resolve, 650));
    expect(revalidate).toHaveBeenCalledTimes(2);
    // Le verdict de la passe de constatation décrit le direct toujours mort.
    expect(statuses).toEqual(["realtime-unavailable", "realtime-unavailable"]);
  });

  it("aucune heuristique : un resync constatant un direct non vivant ne récupère pas", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", {
        caps: { syncRevalidate: vi.fn(async () => {}) },
        realtimeActive: true,
        realtimeLive: () => false,
      }),
    );
    sessionState.live = false;

    await orchestrator.performResync(false, "visibility");
    await orchestrator.performResync(false, "visibility");
    await orchestrator.performResync(false, "visibility");

    // Le 403 est vu par le superviseur comme issue de lot, pas déduit d'un
    // état par participant : aucun reset d'identité n'est déclenché.
    expect(sessionState.resets).toEqual([]);
    expect(statuses).toEqual([
      "realtime-unavailable",
      "realtime-unavailable",
      "realtime-unavailable",
    ]);
  });

  it("souscription refusée par règle (socket haute) : realtime-unavailable, jamais connected", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", {
        caps: { setupRealtime: vi.fn(async () => {}) },
        realtimeActive: true,
        realtimeLive: () => false,
      }),
    );
    sessionState.live = false;

    await orchestrator.performResync(false, "visibility");

    expect(statuses).toEqual(["realtime-unavailable"]);
  });

  it("toutes les déclarations vivantes + socket haute : connected", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", {
        realtimeActive: true,
        realtimeLive: () => true,
      }),
    );
    sessionState.live = true;

    await orchestrator.performResync(false, "visibility");

    expect(statuses).toEqual(["connected"]);
  });

  it("endSession pendant l'armement des signaux : teardown tardif, aucun fetch ni statut", async () => {
    const { registry, statuses, orchestrator, ensureRealtimeSignals } =
      makeHarness();
    const gate = deferred();
    ensureRealtimeSignals.mockImplementation(() => gate.promise);
    const revalidate = vi.fn(async () => {});
    registry.register(
      stubParticipant("a", { caps: { syncRevalidate: revalidate } }),
    );

    const resync = orchestrator.performResync(false, "online");
    await vi.waitFor(() =>
      expect(ensureRealtimeSignals).toHaveBeenCalledTimes(1),
    );

    await orchestrator.endSession();
    expect(statuses).toEqual([]);
    // Le teardown d'endSession est passé avant la résolution de l'init ;
    // seul le nettoyage de la garde post-await reste à observer.
    vi.mocked(teardownRealtimeSignals).mockClear();

    gate.resolve();
    await resync;

    expect(revalidate).not.toHaveBeenCalled();
    expect(statuses).toEqual([]);
    // L'init a installé ses signaux pour une session morte : ils sont
    // refermés au lieu de rester un PB_CONNECT zombie.
    expect(teardownRealtimeSignals).toHaveBeenCalledTimes(1);
  });

  it("endSession puis 403 tardif : aucune récupération", async () => {
    const { orchestrator } = makeHarness();
    await orchestrator.endSession();
    sessionState.resets = [];
    sessionState.reconciles = 0;

    sessionState.mismatchListener?.();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(sessionState.resets).toEqual([]);
    expect(sessionState.reconciles).toBe(0);
  });

  it("suspendue, la récupération est ignorée", async () => {
    const { orchestrator } = makeHarness();
    await orchestrator.suspend();
    sessionState.resets = [];

    sessionState.mismatchListener?.();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(sessionState.resets).toEqual([]);
  });
});

describe("suspension — transition d'identité externe", () => {
  it("suspend ferme signaux puis transport et gèle session + resync", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    const participant = stubParticipant("a", {
      caps: {
        syncInitial: vi.fn(async () => {}),
        syncRevalidate: vi.fn(async () => {}),
        setupRealtime: vi.fn(async () => {}),
      },
    });
    registry.register(participant);

    await orchestrator.suspend();

    expect(orchestrator.isSuspended).toBe(true);
    expect(teardownRealtimeSignals).toHaveBeenCalledTimes(1);
    expect(realtimeState.unsubscribe).toHaveBeenCalledTimes(1);

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );
    await orchestrator.performResync(false, "online");

    expect(outcome).toBe(false);
    expect(participant.syncInitial).not.toHaveBeenCalled();
    expect(participant.syncRevalidate).not.toHaveBeenCalled();
    expect(participant.setupRealtime).not.toHaveBeenCalled();
    expect(statuses).toEqual([]);
  });

  it("suspend est idempotent : une seule fermeture du transport", async () => {
    const { orchestrator } = makeHarness();

    await orchestrator.suspend();
    await orchestrator.suspend();

    expect(teardownRealtimeSignals).toHaveBeenCalledTimes(1);
    expect(realtimeState.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("un déclencheur pendant la suspension ne programme aucun resync", async () => {
    vi.useFakeTimers();
    try {
      const { registry, orchestrator } = makeHarness();
      const revalidate = vi.fn(async () => {});
      registry.register(
        stubParticipant("a", { caps: { syncRevalidate: revalidate } }),
      );
      await orchestrator.suspend();

      orchestrator.notifyOnline();
      await vi.advanceTimersByTimeAsync(600);

      expect(revalidate).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("endSession lève la suspension : le login suivant repart d'un état neuf", async () => {
    const { registry, orchestrator } = makeHarness();
    const participant = stubParticipant("a", {
      caps: { syncInitial: vi.fn(async () => {}) },
    });
    registry.register(participant);

    await orchestrator.suspend();
    await orchestrator.endSession();

    expect(orchestrator.isSuspended).toBe(false);
    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );
    expect(outcome).toBe(true);
    expect(participant.syncInitial).toHaveBeenCalledTimes(1);
  });
});

describe("timer de sûreté 24 h (filet best-effort)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("notifyAuthSafety déclenche un resync (débouncé) dont le préambule rafraîchit", async () => {
    const { registry, refreshAuthToken, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", { caps: { syncRevalidate: vi.fn(async () => {}) } }),
    );
    authState.token = makeAuthToken(3 * 24 * 3600);
    realtimeState.isConnected = true;

    orchestrator.notifyAuthSafety();
    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(0);

    expect(refreshAuthToken).toHaveBeenCalledTimes(1);
  });
});

describe("fraîcheur — lastSyncAt et verdict de passe", () => {
  it("une passe complète avance lastSyncAt et notifie l'app", async () => {
    const { registry, passes, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", { caps: { syncRevalidate: vi.fn(async () => {}) } }),
    );
    realtimeState.isConnected = true;

    await orchestrator.performResync(false, "online");

    expect(orchestrator.lastOutcome).toBe("complete");
    expect(orchestrator.lastSyncAt).toEqual(expect.any(Number));
    expect(passes).toEqual([
      { outcome: "complete", lastSyncAt: orchestrator.lastSyncAt },
    ]);
  });

  it("une passe incomplète ne rafraîchit pas lastSyncAt", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const { registry, passes, orchestrator } = makeHarness();
      registry.register(
        stubParticipant("a", {
          caps: { syncRevalidate: vi.fn(async () => {}) },
        }),
      );
      realtimeState.isConnected = true;

      vi.setSystemTime(new Date("2026-11-03T10:00:00.000Z"));
      await orchestrator.performResync(false, "online");
      const freshAt = orchestrator.lastSyncAt;
      expect(freshAt).not.toBeNull();

      registry.register(
        stubParticipant("b", {
          caps: {
            syncRevalidate: vi.fn(async () => {
              throw new TypeError("réseau indisponible");
            }),
          },
        }),
      );
      vi.setSystemTime(new Date("2026-11-03T11:00:00.000Z"));
      await orchestrator.performResync(false, "visibility");

      expect(orchestrator.lastOutcome).toBe("incomplete");
      expect(orchestrator.lastSyncAt).toBe(freshAt);
      expect(passes.at(-1)).toEqual({
        outcome: "incomplete",
        lastSyncAt: freshAt,
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

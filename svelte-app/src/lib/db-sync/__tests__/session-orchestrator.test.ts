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
 *  - C3 : les déclarations realtime naissent du chemin de données des
 *    participants ; l'orchestrateur réconcilie le lot à l'ouverture de
 *    session, succès ou échec de la phase réseau ; une session remplacée en
 *    vol (isStale) n'écrit rien et ne réconcilie rien ;
 *  - un resync réconcilie une fois, sans rejouer les phases d'ouverture ;
 *  - périmètres : visiteur = public seul (syncRevalidate comme phases de
 *    session), sans realtime ; authentifié = tous, y compris les
 *    event-scopés à la revalidation (no-op hors scope actif) mais exclus
 *    des phases de session ;
 *  - mécanique des déclencheurs : debounce 500 ms, seuil 30 s, rejeu unique
 *    d'un déclencheur arrivé pendant une passe, bfcache (pageshow persisted
 *    sans visibilitychange préalable) ;
 *  - taxonomie (ADR 0007 — taxonomie d'erreur par opération) : un `400`
 *    n'est un refus d'auth que sur `authRefresh` (ou `response.code === 401`) ;
 *    `403`/`404` sont `forbidden` — ni « expired » ni « unreachable » — et
 *    n'interrompent pas une session ; un `400` de validation fait une passe
 *    incomplète ;
 *  - statut véridique (ADR 0011 — superviseur unique) : `connected` exige que
 *    le superviseur de session soit vivant (socket + déclarations accusées ou
 *    en vol) ; une socket haute avec une déclaration refusée reste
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
    /** Journal d'ordre observé par le mock du foyer de session. */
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

vi.mock("$lib/db-sync/session-realtime", () => ({
  closeSessionRealtime: vi.fn(() => {
    signalsState.order.push("signals");
  }),
  reconcileSessionRealtime: vi.fn(async () => {
    sessionState.reconciles++;
  }),
  resetSessionRealtime: vi.fn(async (reason: string) => {
    sessionState.resets.push(reason);
    await sessionState.resetImpl?.(reason);
  }),
  sessionRealtimeConnected: () => realtimeState.isConnected,
  sessionRealtimeLive: () => sessionState.live,
  onSessionRealtimeAuthMismatch: (listener: (() => void) | null) => {
    sessionState.mismatchListener = listener;
  },
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { ClientResponseError } from "pocketbase";
import { AuthRefusalError } from "$lib/db-sync/auth-refusal";
import { SessionProofFailureError } from "$lib/db-sync/session-proof";
import { SessionOrchestrator } from "$lib/db-sync/session-orchestrator";
import type { NetworkPhaseOutcome } from "$lib/db-sync/session-orchestrator";
import { closeSessionRealtime } from "$lib/db-sync/session-realtime";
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
  | "purgeLocal"
  | "resetCursorAndSync";

/** Participant stub : seules les capacités passées existent (spies). */
function stubParticipant(
  id: string,
  options: {
    scope?: SyncScope;
    caps?: Partial<Record<Capability, () => Promise<void>>>;
  } = {},
): SyncParticipant {
  const participant: SyncParticipant = {
    id,
    scope: options.scope ?? "auth-scoped",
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
  return participant;
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function makeHarness(
  isAuthenticated = true,
  isAuthExpired: () => boolean = () => false,
) {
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
      isAuthExpired,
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
  vi.mocked(closeSessionRealtime).mockClear();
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
  it("startSession réconcilie une fois ; un resync ne re-déclare rien côté registre", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    const declared = stubParticipant("déclaré", {
      caps: { syncInitial: vi.fn(async () => {}) },
    });
    const sansCapability = stubParticipant("sans-capability");
    registry.register(declared);
    registry.register(sansCapability);
    realtimeState.isConnected = true;

    await orchestrator.startSession({ userId: "user123456789" }, () => false);

    // Les déclarations naissent du chemin de données des participants ; le
    // registre ne porte plus de capacité realtime qu'un passage d'armement
    // pourrait rappeler. L'orchestrateur ne fait que réconcilier le lot.
    expect(declared.syncInitial).toHaveBeenCalledTimes(1);
    expect(sessionState.reconciles).toBeGreaterThanOrEqual(1);

    const reconcilesAfterSession = sessionState.reconciles;
    await orchestrator.performResync(false, "visibility");

    // Une passe de resync réconcilie une fois de plus, sans rejouer les
    // phases d'ouverture.
    expect(declared.syncInitial).toHaveBeenCalledTimes(1);
    expect(sessionState.reconciles).toBeGreaterThan(reconcilesAfterSession);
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

  it("visiteur : public seul à la revalidation, aucune déclaration de session", async () => {
    const { registry, orchestrator } = makeHarness(false);
    const publik = stubParticipant("public", {
      scope: "public",
      caps: {
        syncRevalidate: vi.fn(async () => {}),
      },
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
    expect(sessionState.reconciles).toBe(0);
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
  it("échec de la phase réseau → incomplete, « unreachable », lot réconcilié quand même (C3)", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    const participant = stubParticipant("a", {
      caps: {
        syncInitial: vi.fn(async () => {
          throw new Error("serveur indisponible");
        }),
      },
    });
    registry.register(participant);

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );

    expect(outcome).toBe("incomplete");
    expect(statuses).toEqual(["unreachable"]);
    // Un direct déclaré hors ligne portera les données du resync à venir :
    // le lot est réconcilié même quand la phase réseau échoue.
    expect(sessionState.reconciles).toBeGreaterThanOrEqual(1);
  });

  it("succès → complete, aucun statut écrit", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    const participant = stubParticipant("a", {
      caps: {
        syncInitial: vi.fn(async () => {}),
      },
    });
    registry.register(participant);

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );

    expect(outcome).toBe("complete");
    expect(statuses).toEqual([]);
  });

  it("session remplacée en vol (isStale) → superseded, rien réconcilié, rien affiché", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    const participant = stubParticipant("a", {
      caps: {
        syncInitial: vi.fn(async () => {
          throw new Error("serveur indisponible");
        }),
      },
    });
    registry.register(participant);

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => true,
    );

    expect(outcome).toBe("superseded");
    // La session n'est plus la bonne : pas de verdict affiché pour elle.
    expect(statuses).toEqual([]);
    expect(sessionState.reconciles).toBe(0);
  });

  it("visiteur : syncInitial du public seul, aucune déclaration de session", async () => {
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

    expect(outcome).toBe("complete");
    expect(publik.syncInitial).toHaveBeenCalledTimes(1);
    expect(prive.syncInitial).not.toHaveBeenCalled();
    expect(scoped.syncInitial).not.toHaveBeenCalled();
    expect(sessionState.reconciles).toBe(0);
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

    expect(outcome).toBe("incomplete");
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

    expect(outcome).toBe("superseded");
    expect(participant.syncInitial).not.toHaveBeenCalled();
    expect(closeSessionRealtime).toHaveBeenCalledTimes(1);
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

    expect(outcome).toBe("complete");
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

    expect(outcome).toBe("incomplete");
    expect(statuses).toEqual(["unreachable"]);
  });
});

describe("endSession — fermeture ordonnée", () => {
  it("signaux → purge, dans cet ordre", async () => {
    const { registry, orchestrator } = makeHarness();
    // Même journal que le mock du foyer de session (vidé par le beforeEach).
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

    await orchestrator.endSession();

    expect(order).toEqual(["signals", "purge"]);
    // Le fond n'appelle plus `pb.realtime.unsubscribe()` : l'adaptateur range
    // son signal et le SDK ferme la socket de lui-même quand la map est vide.
    expect(realtimeState.unsubscribe).not.toHaveBeenCalled();
  });

  it("retire les déclarations de session avant la purge", async () => {
    const { registry, orchestrator } = makeHarness();
    // Même journal que le mock du foyer de session (vidé par le beforeEach).
    const order = signalsState.order;
    sessionState.resetImpl = async () => {
      order.push("reset");
    };
    registry.register(
      stubParticipant("purgé", {
        caps: {
          purgeLocal: vi.fn(async () => {
            order.push("purge");
          }),
        },
      }),
    );

    await orchestrator.endSession();

    // Le reset (`logout`) précède la purge : les écouteurs de l'identité qui
    // s'en va ne reçoivent plus de livraison. Aucune capacité realtime du
    // registre n'est rejouée.
    expect(order).toEqual(["signals", "reset", "purge"]);
    expect(sessionState.resets).toEqual(["logout"]);
  });

  it("la purge survit à un reset de session en échec", async () => {
    const { registry, orchestrator } = makeHarness();
    const purge = stubParticipant("a", {
      caps: { purgeLocal: vi.fn(async () => {}) },
    });
    registry.register(purge);
    sessionState.resetImpl = async () => {
      throw new Error("already closed");
    };

    await orchestrator.endSession();

    expect(closeSessionRealtime).toHaveBeenCalledTimes(1);
    expect(purge.purgeLocal).toHaveBeenCalledTimes(1);
    expect(realtimeState.unsubscribe).not.toHaveBeenCalled();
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

    const result = await orchestrator.purgeIdentity();

    expect(order).toEqual(["a", "b"]);
    expect(publicitaire.purgeLocal).toBeUndefined();
    expect(result).toEqual({ failed: [] });
  });

  it("un participant en échec n'arrête pas les suivants et apparaît dans le résultat agrégé", async () => {
    const { registry, orchestrator } = makeHarness();
    const order: string[] = [];
    registry.register(
      stubParticipant("a", {
        caps: {
          purgeLocal: vi.fn(async () => {
            order.push("a");
            throw new Error("IndexedDB indisponible");
          }),
        },
      }),
    );
    registry.register(
      stubParticipant("b", {
        caps: {
          purgeLocal: vi.fn(async () => {
            order.push("b");
          }),
        },
      }),
    );

    const result = await orchestrator.purgeIdentity();

    expect(order).toEqual(["a", "b"]);
    expect(result).toEqual({ failed: ["a"] });
  });

  it("endSession rend le résultat agrégé même quand un participant rejette", async () => {
    const { registry, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("purgé", {
        caps: {
          purgeLocal: vi.fn(async () => {
            throw new Error("purge impossible");
          }),
        },
      }),
    );

    const result = await orchestrator.endSession();

    expect(result).toEqual({ failed: ["purgé"] });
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

  it("startSession : refresh refusé → session avortée (refused), aucune phase lancée", async () => {
    const { registry, statuses, refreshAuthToken, onAuthError, orchestrator } =
      makeHarness();
    const participant = stubParticipant("a", {
      caps: {
        syncInitial: vi.fn(async () => {}),
      },
    });
    registry.register(participant);
    authState.token = makeAuthToken(-24 * 3600);
    refreshAuthToken.mockRejectedValue(authRefusal(401));

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );

    expect(outcome).toBe("refused");
    expect(onAuthError).toHaveBeenCalledTimes(1);
    expect(participant.syncInitial).not.toHaveBeenCalled();
    expect(statuses).toEqual([]);
  });

  it("startSession : token en marge, refresh ok → phases nominales, issue complete", async () => {
    const { registry, statuses, refreshAuthToken, onAuthError, orchestrator } =
      makeHarness();
    const participant = stubParticipant("a", {
      caps: {
        syncInitial: vi.fn(async () => {}),
      },
    });
    registry.register(participant);
    authState.token = makeAuthToken(2 * 24 * 3600);

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );

    expect(refreshAuthToken).toHaveBeenCalledTimes(1);
    expect(outcome).toBe("complete");
    expect(onAuthError).not.toHaveBeenCalled();
    expect(statuses).toEqual([]);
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

  it("startSession : un syncInitial en 401 → onAuthError, refused, aucun statut", async () => {
    const { registry, statuses, onAuthError, orchestrator } = makeHarness();
    const participant = stubParticipant("a", {
      caps: {
        syncInitial: vi.fn(async () => {
          throw authRefusal(401);
        }),
      },
    });
    registry.register(participant);

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );

    expect(outcome).toBe("refused");
    expect(onAuthError).toHaveBeenCalledTimes(1);
    expect(statuses).toEqual([]);
  });
});

describe("erreurs marqueurs de la preuve de session", () => {
  it("AuthRefusalError (400 d'authRefresh) → refused + onAuthError, sans faux status", async () => {
    const { registry, statuses, onAuthError, orchestrator } = makeHarness();
    const refusal = new AuthRefusalError(authRefusal(400));
    registry.register(
      stubParticipant("a", {
        caps: {
          syncInitial: vi.fn(async () => {
            throw refusal;
          }),
        },
      }),
    );

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );

    expect(outcome).toBe("refused");
    expect(onAuthError).toHaveBeenCalledWith(refusal);
    expect(statuses).toEqual([]);
  });

  it("SessionProofFailureError sans statut → incomplete/unreachable, jamais forbidden ni modale", async () => {
    const { registry, statuses, onAuthError, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", {
        caps: {
          syncRevalidate: vi.fn(async () => {
            // Même une cause 403 reste cachée par le marqueur : la preuve a
            // échoué sans statut classable, la passe est incomplète.
            throw new SessionProofFailureError(forbiddenFailure(403));
          }),
        },
      }),
    );

    await orchestrator.performResync(false, "visibility");

    expect(onAuthError).not.toHaveBeenCalled();
    expect(statuses).toEqual(["unreachable"]);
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

  it("startSession : un 403 n'interrompt pas la session — lot réconcilié, aucune modale", async () => {
    const { registry, statuses, onAuthError, orchestrator } = makeHarness();
    const participant = stubParticipant("a", {
      caps: {
        syncInitial: vi.fn(async () => {
          throw forbiddenFailure(403);
        }),
      },
    });
    registry.register(participant);
    realtimeState.isConnected = true;

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );

    // Session ouverte malgré l'accès refusé — la synchronisation
    // d'arrière-plan ne doit pas interrompre l'utilisateur.
    expect(outcome).toBe("forbidden");
    expect(onAuthError).not.toHaveBeenCalled();
    expect(sessionState.reconciles).toBeGreaterThanOrEqual(1);
    expect(statuses).toEqual([]);
  });
});
describe("récupération bornée d'un 403 realtime (isSameAuth)", () => {
  it("un 403 observé par le superviseur resette l'identité puis réconcilie, sans statut", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    const order: string[] = [];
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
        caps: { syncRevalidate: revalidate },
      }),
    );
    sessionState.live = false;

    sessionState.mismatchListener?.();
    await vi.waitFor(() => {
      expect(sessionState.resets).toEqual(["auth-mismatch"]);
    });
    await new Promise((resolve) => setTimeout(resolve, 700));

    // Séquence attendue : reset d'identité PUIS resync de constatation.
    expect(order).toEqual(["reset", "resync"]);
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
        caps: { syncRevalidate: vi.fn(async () => {}) },
      }),
    );
    sessionState.live = false;

    await orchestrator.performResync(false, "visibility");

    expect(statuses).toEqual(["realtime-unavailable"]);
  });

  it("toutes les déclarations vivantes + socket haute : connected", async () => {
    const { registry, statuses, orchestrator } = makeHarness();
    registry.register(stubParticipant("a", {}));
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
    vi.mocked(closeSessionRealtime).mockClear();

    gate.resolve();
    await resync;

    expect(revalidate).not.toHaveBeenCalled();
    expect(statuses).toEqual([]);
    // L'init a installé ses signaux pour une session morte : ils sont
    // refermés au lieu de rester un PB_CONNECT zombie.
    expect(closeSessionRealtime).toHaveBeenCalledTimes(1);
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

describe("startSession — union discriminée à la frontière", () => {
  it("les quatre causes réseau sortent distinctes et sont enregistrées", async () => {
    const cases: Array<{
      label: string;
      error: () => unknown;
      expected: NetworkPhaseOutcome;
    }> = [
      { label: "transport", error: networkFailure, expected: "incomplete" },
      { label: "401", error: () => authRefusal(401), expected: "refused" },
      {
        label: "403",
        error: () => forbiddenFailure(403),
        expected: "forbidden",
      },
    ];

    for (const { label, error, expected } of cases) {
      const { registry, passes, orchestrator } = makeHarness();
      registry.register(
        stubParticipant("a", {
          caps: {
            syncInitial: vi.fn(async () => {
              throw error();
            }),
          },
        }),
      );

      const outcome = await orchestrator.startSession(
        { userId: "user123456789" },
        () => false,
      );

      expect(outcome, label).toBe(expected);
      expect(orchestrator.lastOutcome, label).toBe(expected);
      expect(passes.at(-1)?.outcome, label).toBe(expected);
    }

    // Quatrième cause : la passe complète, sans erreur.
    const { registry, passes, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", { caps: { syncInitial: vi.fn(async () => {}) } }),
    );
    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );
    expect(outcome).toBe("complete");
    expect(orchestrator.lastOutcome).toBe("complete");
    expect(passes.at(-1)?.outcome).toBe("complete");
  });

  it("session remplacée → superseded, sans passe ni écrasement de lastOutcome", async () => {
    const { registry, passes, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", { caps: { syncInitial: vi.fn(async () => {}) } }),
    );

    // Une première session complète pose le verdict de référence.
    await orchestrator.startSession({ userId: "user123456789" }, () => false);
    expect(orchestrator.lastOutcome).toBe("complete");
    const passesBefore = passes.length;

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => true,
    );

    expect(outcome).toBe("superseded");
    expect(orchestrator.lastOutcome).toBe("complete");
    expect(passes).toHaveLength(passesBefore);
  });

  it("un refus de refresh proactif enregistre une passe refused", async () => {
    const { registry, passes, refreshAuthToken, orchestrator } = makeHarness();
    registry.register(
      stubParticipant("a", { caps: { syncInitial: vi.fn(async () => {}) } }),
    );
    authState.token = makeAuthToken(-24 * 3600);
    refreshAuthToken.mockRejectedValue(authRefusal(401));

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );

    expect(outcome).toBe("refused");
    expect(orchestrator.lastOutcome).toBe("refused");
    expect(passes.at(-1)?.outcome).toBe("refused");
  });
});

describe("gate d'expiration — aucune passe réseau ni récupération tant que expired", () => {
  it("performResync ignoré en expired : ni revalidation, ni refresh, ni statut, ni fraîcheur ; rejouable après retour à ok", async () => {
    let expired = true;
    const isAuthExpired = () => expired;
    const { registry, statuses, passes, refreshAuthToken, orchestrator } =
      makeHarness(true, isAuthExpired);
    const revalidate = vi.fn(async () => {});
    registry.register(
      stubParticipant("a", { caps: { syncRevalidate: revalidate } }),
    );

    await orchestrator.performResync(false, "visibility");

    expect(revalidate).not.toHaveBeenCalled();
    expect(refreshAuthToken).not.toHaveBeenCalled();
    expect(statuses).toEqual([]);
    expect(passes).toEqual([]);

    expired = false;
    await orchestrator.performResync(false, "visibility");

    expect(revalidate).toHaveBeenCalledTimes(1);
    expect(statuses).toEqual(["connected"]);
    expect(passes).toHaveLength(1);
  });

  it("#recoverAuthMismatch ignoré en expired : un 403 tardif ne brûle pas la seule récupération", async () => {
    let expired = true;
    const isAuthExpired = () => expired;
    const { registry, orchestrator } = makeHarness(true, isAuthExpired);
    const revalidate = vi.fn(async () => {});
    registry.register(
      stubParticipant("a", { caps: { syncRevalidate: revalidate } }),
    );
    sessionState.live = false;

    sessionState.mismatchListener?.();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(sessionState.resets).toEqual([]);
    expect(revalidate).not.toHaveBeenCalled();

    // Retour à ok : la récupération est toujours disponible (budget non
    // consommé pendant l'expiration) et programme son resync de constatation.
    expired = false;
    sessionState.mismatchListener?.();
    await vi.waitFor(() => {
      expect(sessionState.resets).toEqual(["auth-mismatch"]);
    });
    await new Promise((resolve) => setTimeout(resolve, 700));

    expect(revalidate).toHaveBeenCalledTimes(1);
  });

  it("startSession n'est jamais gaté quand expiré (invariant anti-deadlock)", async () => {
    const isAuthExpired = () => true;
    const { registry, orchestrator } = makeHarness(true, isAuthExpired);
    const syncInitial = vi.fn(async () => {});
    registry.register(stubParticipant("a", { caps: { syncInitial } }));

    const outcome = await orchestrator.startSession(
      { userId: "user123456789" },
      () => false,
    );

    expect(syncInitial).toHaveBeenCalledTimes(1);
    expect(outcome).toBe("complete");
  });
});

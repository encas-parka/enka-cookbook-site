/**
 * @vitest-environment jsdom
 */

/**
 * GlobalState — invariant mono-identité du cache local (login sans Ctrl-R).
 *
 * Cause racine (repro ci-dessous) :
 * le cache Dexie (tables privées + curseurs `syncMeta`) n'est scopé à aucune
 * identité. Un résidu de session précédente — onglet fermé sans logout, token
 * expiré — survit au boot visiteur (aucune purge) puis au login :
 *  - `syncInitial` repart du curseur de l'ancienne identité → delta
 *    `updated >= curseur` muet pour les données du nouveau user ;
 *  - le fallback full-fetch est bloqué car `localCount > 0` (lignes résiduelles).
 * Les events du user n'atterrissent jamais en cache — Ctrl-R « réparait »
 * uniquement parce que la session repartait d'un autre chemin.
 *
 * Seam : vraie façade GlobalState + SessionCoordinator (registre, purge du
 * cache et signaux SSE) + vrais stores + vrai pb-sync + transport PB factice
 * (FakePocketBase) + fake-indexeddb. `pb-auth` est mocké (source d'identité
 * pilotable :
 * getCurrentUser / loginWithPassword / onAuthChange capturé).
 *
 * Contrats épinglés :
 *  - arrivée visiteur : les tables privées + curseurs résiduels sont purgés ;
 *  - login sur session sale : purge au changement d'identité AVANT les 3
 *    phases → full fetch (curseur vierge) → events chargés sans rechargement ;
 *  - même identité : aucune purge (curseur conservé — pas de full fetch) ;
 *  - logout : purge + marqueur d'identité réinitialisé, recipes préservé ;
 *  - boot avec session existante : les signaux SSE sont branchés (miroir du
 *    login) ; boot visiteur : non (le login les activera).
 */

const authMock = vi.hoisted(() => {
  type FakeUser = {
    id: string;
    name: string;
    email: string;
    emailVerification: boolean;
  };
  let current: FakeUser | null = null;
  // Les listeners survivent aux tests : le singleton GlobalState s'y est
  // abonné une seule fois, au chargement du module.
  const listeners = new Set<(user: FakeUser | null) => void>();
  const emit = (user: FakeUser | null) => {
    for (const cb of [...listeners]) cb(user);
  };
  return {
    USER_A: {
      id: "userghald00001",
      name: "ghald",
      email: "ghald@dev.local",
      emailVerification: true,
    },
    USER_B: {
      id: "userold00000001",
      name: "olduser",
      email: "old@dev.local",
      emailVerification: true,
    },
    set(user: FakeUser | null) {
      current = user;
    },
    reset() {
      current = null;
    },
    getCurrentUser: (): FakeUser | null => current,
    loginWithPassword: vi.fn(async (): Promise<FakeUser> => {
      if (!current) throw new Error("[authMock] no current user");
      emit(current);
      return current;
    }),
    logout: vi.fn(() => {
      current = null;
      emit(null);
    }),
    onAuthChange: (cb: (user: FakeUser | null) => void) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
});

// jsdom n'implémente pas matchMedia — requis par MediaQuery (champ de classe
// de GlobalState, évalué au chargement du module).
vi.hoisted(() => {
  if (typeof window !== "undefined" && !window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }
});

vi.mock("$lib/services/pb-auth", () => ({
  getCurrentUser: authMock.getCurrentUser,
  loginWithPassword: authMock.loginWithPassword,
  logout: authMock.logout,
  onAuthChange: authMock.onAuthChange,
  PB_AUTH_STORAGE_KEY: "pocketbase_auth",
}));

// Le foyer de session est partiellement mocké : l'ouverture/fermeture des
// signaux est observable sans armer un vrai transport dans ces scénarios
// d'identité (le reste du foyer — `peekSessionRealtime`, `reset` — reste réel).
const { openSessionRealtimeMock, closeSessionRealtimeMock } = vi.hoisted(
  () => ({
    openSessionRealtimeMock: vi.fn(async () => {}),
    closeSessionRealtimeMock: vi.fn(() => {}),
  }),
);

vi.mock("$lib/db-sync/session-realtime", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("$lib/db-sync/session-realtime")>();
  return {
    ...actual,
    openSessionRealtime: openSessionRealtimeMock,
    closeSessionRealtime: closeSessionRealtimeMock,
  };
});

// sv-router crée le routeur (et enregistre les pages) au chargement —
// GlobalState ne consomme que `route`.
vi.mock("$lib/router", () => ({
  route: { pathname: "/", params: {}, search: {} },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb } from "./harness/stub-pb";
import { waitForTick } from "./harness/wait-for-tick";
import { waitForCondition } from "./harness/wait-for-condition";
import { makeEvent, T1 } from "./harness/fixtures";
import {
  globalState,
  sessionOrchestrator,
} from "$lib/stores/GlobalState.svelte";
import {
  openSessionRealtime,
  closeSessionRealtime,
} from "$lib/db-sync/session-realtime";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { recipesStore } from "$lib/stores/RecipesStore.svelte";
import { db, syncRegistry } from "$lib/db-sync/pb-sync";
import {
  peekSessionRealtime,
  resetSessionRealtime,
} from "$lib/db-sync/session-realtime";
import { pbDate } from "./harness/stub-pb";

const EV_A1 = "eventa0000000001";
const EV_A2 = "eventa0000000002";
const EV_B1 = "eventb0000000001";
// Curseur de l'ancienne session : POSTÉRIEUR à tout `updated` des données
// serveur — c'est lui qui rend la delta sync muette.
const CURSOR_RESIDUAL = "2026-06-08 15:00:00.000Z";
const CACHE_OWNER_KEY = "enka-cache-owner";

/** Session sale : lignes + curseur d'un user précédent (crash sans logout). */
async function seedResidualSession() {
  await db.events.bulkPut([
    makeEvent({ id: EV_B1, createdBy: authMock.USER_B.id }),
  ]);
  await db.syncMeta.put({ collectionId: "events", lastSync: CURSOR_RESIDUAL });
  localStorage.setItem(CACHE_OWNER_KEY, authMock.USER_B.id);
}

/** Données serveur du nouveau user : `updated` < curseur résiduel (muet). */
function seedServerEventsForUserA() {
  currentFakePb().seed("events", [
    makeEvent({
      id: EV_A1,
      createdBy: authMock.USER_A.id,
      updated: pbDate(T1),
    }),
    makeEvent({
      id: EV_A2,
      createdBy: authMock.USER_A.id,
      updated: pbDate(T1),
    }),
  ]);
}

describe("GlobalState — cache local mono-identité (login sans Ctrl-R)", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    authMock.reset();
    localStorage.clear();
    // Surface de fermeture du transport absente du fake (décision de
    // périmètre) : stub local, pour que le teardown de session l'appelle.
    Object.assign(currentFakePb().realtime, {
      unsubscribe: vi.fn(async () => {}),
    });
    await Promise.all(db.tables.map((t) => t.clear()));
    await waitForTick(1);
  });

  afterEach(async () => {
    await globalState.logout().catch(() => {});
  });

  it("arrivée visiteur : le résidu IndexedDB d'une session précédente est purgé", async () => {
    await seedResidualSession();
    authMock.set(null);

    await globalState.initializeAuth();

    expect(await db.events.count()).toBe(0);
    expect(await db.syncMeta.get("events")).toBeUndefined();
    expect(localStorage.getItem(CACHE_OWNER_KEY)).toBeNull();
  });

  it("login sur session sale : les events sont chargés sans Ctrl-R", async () => {
    await seedResidualSession();
    seedServerEventsForUserA();
    authMock.set(null);
    await globalState.initializeAuth(); // boot visiteur

    // Chemin AuthModal : loginWithPassword (déclenche authStore.onChange)
    // puis refreshAuthAfterLogin (3 phases).
    authMock.set(authMock.USER_A);
    await authMock.loginWithPassword("ghald@dev.local", "x");
    await globalState.refreshAuthAfterLogin();
    await globalState.hydration;
    await waitForCondition(
      async () =>
        (await db.events.get(EV_A1)) !== undefined &&
        (await db.events.get(EV_A2)) !== undefined &&
        eventsStore.events.length === 2 &&
        (await db.syncMeta.get("events"))?.lastSync === pbDate(T1),
      "les events du user A sont chargés et propagés",
    );

    // Les events du user atterrissent en cache (full fetch, curseur vierge)
    expect(await db.events.get(EV_A1)).toBeTruthy();
    expect(await db.events.get(EV_A2)).toBeTruthy();
    // Les résidus de l'ancienne session ont disparu
    expect(await db.events.get(EV_B1)).toBeUndefined();
    // Le curseur repart de max(updated) des données fraîches
    expect((await db.syncMeta.get("events"))?.lastSync).toBe(pbDate(T1));
    // La vue store (ce que rend le dashboard) contient les events du user
    expect(eventsStore.events.map((e) => e.id).sort()).toEqual([EV_A1, EV_A2]);
  });

  it("boot avec la même identité : cache et curseur conservés (pas de purge)", async () => {
    seedServerEventsForUserA();
    await db.events.bulkPut([
      makeEvent({
        id: EV_A1,
        createdBy: authMock.USER_A.id,
        updated: pbDate(T1),
      }),
    ]);
    await db.syncMeta.put({ collectionId: "events", lastSync: pbDate(T1) });
    localStorage.setItem(CACHE_OWNER_KEY, authMock.USER_A.id);
    authMock.set(authMock.USER_A);

    await globalState.initializeAuth();

    expect((await db.syncMeta.get("events"))?.lastSync).toBe(pbDate(T1));
    expect(await db.events.get(EV_A1)).toBeTruthy();
    expect(localStorage.getItem(CACHE_OWNER_KEY)).toBe(authMock.USER_A.id);
  });

  it("logout : purge des tables privées + curseurs, marqueur réinitialisé, recipes préservé", async () => {
    seedServerEventsForUserA();
    authMock.set(null);
    await globalState.initializeAuth();
    authMock.set(authMock.USER_A);
    await authMock.loginWithPassword("ghald@dev.local", "x");
    await globalState.refreshAuthAfterLogin();
    await globalState.hydration;
    expect(await db.events.count()).toBe(2);

    await globalState.logout();
    // Observation bornée : la purge se prouve par des absences (table vide,
    // curseur et marqueur retirés) — aucune propagation positive à attendre.
    await waitForTick(2);

    expect(await db.events.count()).toBe(0);
    expect(await db.syncMeta.get("events")).toBeUndefined();
    expect(localStorage.getItem(CACHE_OWNER_KEY)).toBeNull();
    // recipes (public) reste disponible pour la session visiteur
    expect(recipesStore.isInitialized).toBe(true);
  });

  it("logout : signaux → purge → auth, dans cet ordre", async () => {
    seedServerEventsForUserA();
    authMock.set(authMock.USER_A);
    await globalState.refreshAuthAfterLogin();
    await globalState.hydration;
    expect(await db.events.count()).toBe(2);

    const order: string[] = [];
    vi.mocked(closeSessionRealtime).mockImplementationOnce(() => {
      order.push("signals");
    });
    vi.spyOn(eventsStore, "purgeLocal").mockImplementationOnce(async () => {
      order.push("purge");
    });
    vi.mocked(authMock.logout).mockImplementationOnce(() => {
      order.push("auth");
      authMock.reset();
    });

    await globalState.logout();

    // Plus de fermeture globale du transport : l'adaptateur range son signal
    // et le SDK ferme la socket quand la map est vide.
    expect(order).toEqual(["signals", "purge", "auth"]);
    expect(currentFakePb().realtime.unsubscribe).not.toHaveBeenCalled();
  });

  it("un événement SSE émis pendant le logout n'atterrit pas dans le cache", async () => {
    seedServerEventsForUserA();
    authMock.set(authMock.USER_A);
    await globalState.refreshAuthAfterLogin();
    await globalState.hydration;
    expect(await db.events.count()).toBe(2);

    const lateId = "eventlate000001";
    // Au moment où l'auth est effacée, une livraison de A arrive encore :
    // les souscriptions ont été retirées AVANT (purge d'endSession), donc
    // l'événement ne peut plus écrire dans Dexie.
    vi.mocked(authMock.logout).mockImplementationOnce(() => {
      currentFakePb().emit(
        "events",
        "create",
        makeEvent({ id: lateId, createdBy: authMock.USER_A.id }),
      );
      authMock.reset();
    });

    await globalState.logout();
    // Observation bornée : la livraison tardive doit rester sans effet.
    await waitForTick(3);

    expect(await db.events.get(lateId)).toBeUndefined();
    expect(await db.events.count()).toBe(0);
  });

  it("le topic utilisateur est une déclaration de session, sans handle app-side", async () => {
    seedServerEventsForUserA();
    authMock.set(authMock.USER_A);
    await globalState.refreshAuthAfterLogin();
    await globalState.hydration;

    const key = `user_${authMock.USER_A.id}`;
    const userDeclarations = () =>
      peekSessionRealtime()
        ?.diagnostics()
        .filter((declaration) => declaration.key.startsWith("user_")) ?? [];

    await waitForCondition(
      () => userDeclarations().some((declaration) => declaration.key === key),
      "la déclaration de session est posée",
    );

    expect(userDeclarations().map((declaration) => declaration.key)).toEqual([
      key,
    ]);
    expect(peekSessionRealtime()?.has(key)).toBe(true);

    // Même identité rétablie : la déclaration est remplacée, pas empilée.
    await globalState.loadLocalCache();
    expect(userDeclarations().map((declaration) => declaration.key)).toEqual([
      key,
    ]);

    // Le retrait appartient à la session : plus de handle app-side à oublier.
    await resetSessionRealtime("identity");
    expect(userDeclarations()).toEqual([]);
    expect(peekSessionRealtime()?.has(key)).toBe(false);
  });

  it("changer d'identité sans logout ne laisse qu'une déclaration user_*", async () => {
    const userDeclarations = () =>
      peekSessionRealtime()
        ?.diagnostics()
        .filter((declaration) => declaration.key.startsWith("user_"))
        .map((declaration) => declaration.key) ?? [];

    seedServerEventsForUserA();
    authMock.set(authMock.USER_A);
    await globalState.refreshAuthAfterLogin();
    await globalState.hydration;
    await waitForCondition(
      () =>
        userDeclarations().length === 1 &&
        userDeclarations()[0] === `user_${authMock.USER_A.id}`,
      "la déclaration de A est posée",
    );
    expect(userDeclarations()).toEqual([`user_${authMock.USER_A.id}`]);

    // B prend la place de A sans `logout()` : le chemin de l'expiration de
    // session (modale de réauth, autre compte) ne ferme pas la session.
    authMock.set(authMock.USER_B);
    await globalState.refreshAuthAfterLogin();
    await globalState.hydration;
    await waitForCondition(
      () =>
        userDeclarations().length === 1 &&
        userDeclarations()[0] === `user_${authMock.USER_B.id}`,
      "seule la déclaration de B reste",
    );

    // Une seule identité déclarée : le topic de A est retiré, pas empilé.
    expect(userDeclarations()).toEqual([`user_${authMock.USER_B.id}`]);
  });

  it("le topic utilisateur est retiré avant l'effacement de l'authentification", async () => {
    seedServerEventsForUserA();
    authMock.set(authMock.USER_A);
    await globalState.refreshAuthAfterLogin();
    await globalState.hydration;
    // Amorçage : la déclaration doit être posée avant d'observer son retrait.
    await waitForTick(2);

    const key = `user_${authMock.USER_A.id}`;
    const forceRefresh = vi.spyOn(eventsStore, "forceRefresh");
    let activeAtAuth: boolean | null = null;

    vi.mocked(authMock.logout).mockImplementationOnce(() => {
      // Au moment où l'auth s'efface, la déclaration est déjà retirée :
      // aucune livraison du topic ne peut plus être traitée.
      activeAtAuth = peekSessionRealtime()?.has(key) ?? false;
      currentFakePb().emitToTopic(key, { action: "team_updated" });
      authMock.reset();
    });

    await globalState.logout();
    // Observation bornée : aucun déclenchement ne doit survenir après le logout.
    await waitForTick(3);

    expect(activeAtAuth).toBe(false);
    expect(forceRefresh).not.toHaveBeenCalled();
    forceRefresh.mockRestore();
  });

  it("A déconnectée puis B : une livraison tardive de user_A n'est pas traitée", async () => {
    seedServerEventsForUserA();
    authMock.set(authMock.USER_A);
    await globalState.refreshAuthAfterLogin();
    await globalState.hydration;
    // Amorçage : la session A doit être posée avant sa clôture.
    await waitForTick(2);

    await globalState.logout();
    // Observation bornée : le retrait de la déclaration est une absence.
    await waitForTick(2);
    expect(
      peekSessionRealtime()
        ?.diagnostics()
        .filter((declaration) => declaration.key.startsWith("user_")),
    ).toEqual([]);

    authMock.set(authMock.USER_B);
    await authMock.loginWithPassword("old@dev.local", "x");
    await globalState.refreshAuthAfterLogin();
    await globalState.hydration;
    // Amorçage : la session B doit être armée avant les livraisons.
    await waitForTick(2);

    const forceRefresh = vi.spyOn(eventsStore, "forceRefresh");
    // La session de A est close : son topic ne doit plus rien déclencher.
    currentFakePb().emitToTopic(`user_${authMock.USER_A.id}`, {
      action: "team_updated",
    });
    // Observation bornée : le topic de A ne doit rien déclencher.
    await waitForTick(3);
    expect(forceRefresh).not.toHaveBeenCalled();

    // La session de B, elle, est bien écoutée.
    currentFakePb().emitToTopic(`user_${authMock.USER_B.id}`, {
      action: "team_updated",
    });
    await waitForCondition(
      () => forceRefresh.mock.calls.length === 1,
      "le topic de B déclenche le rafraîchissement",
    );
    expect(forceRefresh).toHaveBeenCalledTimes(1);
    forceRefresh.mockRestore();
  });

  it("logout puis login B : cache de A purgé, B reçoit le SSE sans rechargement", async () => {
    seedServerEventsForUserA();
    authMock.set(authMock.USER_A);
    await globalState.refreshAuthAfterLogin();
    await globalState.hydration;
    expect(await db.events.count()).toBe(2);

    await globalState.logout();
    // Observation bornée : la purge de la transition est une absence.
    await waitForTick(2);
    // Aucune donnée de A ne survit à la transition.
    expect(await db.events.count()).toBe(0);

    // Login B sur le même client : nouvelle session, cache purgé, SSE ré-armé.
    authMock.set(authMock.USER_B);
    await authMock.loginWithPassword("old@dev.local", "x");
    await globalState.refreshAuthAfterLogin();
    await globalState.hydration;
    // Les déclarations sont soumises par le superviseur APRÈS l'armement des
    // participants (le verdict de statut n'attend pas le POST, ADR 0011) : un
    // tour laisse le lot s'enregistrer auprès du transport avant la livraison.
    await waitForTick(1);

    const liveId = "eventlive000001";
    currentFakePb().emit(
      "events",
      "create",
      makeEvent({ id: liveId, createdBy: authMock.USER_B.id }),
    );
    await waitForCondition(
      async () =>
        (await db.events.get(liveId)) !== undefined &&
        eventsStore.events.some((event) => event.id === liveId),
      "l'événement SSE de B est miroité et propagé",
    );

    expect(await db.events.get(liveId)).toBeTruthy();
    expect(eventsStore.events.map((e) => e.id)).toContain(liveId);
  });
});

describe("GlobalState — signaux SSE au boot (alerte perte serveur)", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    authMock.reset();
    localStorage.clear();
    Object.assign(currentFakePb().realtime, {
      unsubscribe: vi.fn(async () => {}),
    });
    await Promise.all(db.tables.map((t) => t.clear()));
    vi.mocked(openSessionRealtime).mockClear();
    await waitForTick(1);
  });

  afterEach(async () => {
    await globalState.logout().catch(() => {});
  });

  it("boot avec session existante : les signaux SSE sont armés par startSession", async () => {
    authMock.set(authMock.USER_A);

    await globalState.initializeAuth();
    // Le contrat a changé (ADR 0011 — superviseur unique) : l'orchestrateur ouvre la connexion
    // dans `startSession`, plus dans `initializeAuth`.
    await sessionOrchestrator.startSession(
      { userId: authMock.USER_A.id },
      () => false,
    );

    expect(openSessionRealtime).toHaveBeenCalledTimes(1);
  });

  it("boot visiteur : signaux non branchés (le login modal les activera)", async () => {
    authMock.set(null);

    await globalState.initializeAuth();
    await sessionOrchestrator.startSession({ userId: null }, () => false);

    expect(openSessionRealtime).not.toHaveBeenCalled();
  });
});

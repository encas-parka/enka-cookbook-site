/**
 * @vitest-environment happy-dom
 */

/**
 * pb-collection — preuve de session avant réconciliation privée
 * (docs/flux-session.md §5).
 *
 * Une collection `requiresIdentity` qui reçoit `200` + 0 item avec des lignes
 * locales à purger doit obtenir une preuve positive de session avant de
 * purger : PocketBase évalue la `listRule` en invité avec un jeton invalide.
 *
 * Contrats épinglés :
 *  - preuve OK → purge des candidates, `complete`, une seule observation `ok` ;
 *  - refus d'auth (401 ou 400 d'`authRefresh`) → aucune purge, aucun curseur,
 *    `failed`, erreur marqueur reconnue par `isAuthRefusal` sans faux status ;
 *  - échec transport → aucune purge, une seule observation `transport-failure`,
 *    erreur relancée telle quelle, jamais classée refus ;
 *  - autre échec (403/404/5xx/Error) → marqueur sans statut, jamais `complete`
 *    ni `forbidden` silencieux ;
 *  - preuve non enregistrée → aucune purge, la passe reste `complete` ;
 *  - réponse non vide, `reconcile: false`, scope public → preuve jamais appelée ;
 *  - `reconcileFilter`/`scopeKey`/`reconcileExclude` appliqués au pré-contrôle ;
 *  - barrière/`clearLocal()` pendant la preuve → `abandoned`, ni purge ni
 *    curseur, ni `failed` ni `ok` ;
 *  - credential changé entre le fetch et la preuve → pas de purge ;
 *  - ligne apparue pendant la preuve (P1) → jamais purgée ;
 *  - collections concurrentes → une seule preuve en vol partagée.
 *
 * Seam : vraie `createSyncCollection` + vrai Dexie (fake-indexeddb) +
 * `FakePocketBase` + preuve injectée par le seam `setSessionProof`.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb, pbDate } from "../../stores/__tests__/harness/stub-pb";
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
import { waitForCondition } from "../../stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "../../stores/__tests__/harness/wait-for-tick";
import {
  makeProductRecord,
  makePurchaseRecord,
  T0,
} from "../../stores/__tests__/harness/fixtures";
import {
  armIdentityBarrier,
  createSyncCollection,
  db,
  pb,
  resetIdentityBarrier,
  type PassOutcome,
  type PbSyncOptions,
} from "$lib/db-sync/pb-sync";
import {
  SessionProofFailureError,
  setSessionProof,
} from "$lib/db-sync/session-proof";
import { AuthRefusalError, isAuthRefusal } from "$lib/db-sync/auth-refusal";
import {
  onReadObservation,
  type ReadObservation,
} from "$lib/db-sync/read-observations";
import type { Products, Purchases } from "$lib/types/pb";

const GHOST_ID = "ghost1234567890";
const GHOST_B_ID = "ghost1234567891";
const PB_PRODUCT_ID = "t12product00001";
const EVENT_A = "eventa000000001";
const EVENT_B = "eventb000000001";
const VIRTUAL_ID = "virtual_product";
const PB_ID_RE = /^[a-z0-9]{15}$/;
const TOKEN = "token-initial";

function ghost(id = GHOST_ID, overrides: Partial<Products> = {}) {
  return makeProductRecord({
    id,
    eventId: EVENT_A,
    updated: pbDate(T0),
    ...overrides,
  });
}

type ProductsOptions = Partial<Omit<PbSyncOptions<Products>, "onPassOutcome">>;

function productsCollection(options: ProductsOptions = {}) {
  const outcomes: PassOutcome[] = [];
  const col = createSyncCollection<Products>(pb, db.products, "products", {
    requiresIdentity: true,
    sessionCursor: true,
    ...options,
    onPassOutcome: (outcome) => outcomes.push(outcome),
  });
  return { col, outcomes };
}

let stops: Array<() => void> = [];

function observeReads(): ReadObservation[] {
  const seen: ReadObservation[] = [];
  stops.push(onReadObservation((observation) => seen.push(observation)));
  return seen;
}

function deferred(): {
  promise: Promise<void>;
  resolve: () => void;
  reject: (reason: unknown) => void;
} {
  let resolvePromise!: (value: void | PromiseLike<void>) => void;
  let rejectPromise!: (reason?: unknown) => void;
  const promise = new Promise<void>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  return {
    promise,
    resolve: () => resolvePromise(undefined),
    reject: (reason) => rejectPromise(reason),
  };
}

/** Capture le rejet sans faire échouer le test sur un rejet attendu. */
async function captureRejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (error) => error,
  );
}

describe("pb-collection — preuve de session avant réconciliation privée", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
    resetIdentityBarrier();
    armIdentityBarrier();
    currentFakePb().authStore.token = TOKEN;
    setSessionProof(null);
  });

  afterEach(() => {
    setSessionProof(null);
    for (const stop of stops) stop();
    stops = [];
    vi.restoreAllMocks();
  });

  it("preuve OK : purge, complete, une seule observation ok", async () => {
    await db.products.put(ghost());
    const proof = vi.fn(async () => {});
    setSessionProof(proof);
    const { col, outcomes } = productsCollection();
    const reads = observeReads();

    await col.initialFetch();

    expect(proof).toHaveBeenCalledTimes(1);
    expect(await db.products.get(GHOST_ID)).toBeUndefined();
    expect(outcomes).toEqual(["complete"]);
    expect(reads).toEqual([{ outcome: "ok" }]);
    expect(await db.syncMeta.get("products")).toBeUndefined();
  });

  it("preuve 401 : ghost conservé, pas de curseur, failed, aucun ok, marqueur reconnu", async () => {
    await db.products.put(ghost());
    const refusal = Object.assign(new Error("Unauthorized"), { status: 401 });
    setSessionProof(async () => {
      throw refusal;
    });
    const { col, outcomes } = productsCollection();
    const reads = observeReads();

    const thrown = await captureRejection(col.initialFetch());

    expect(thrown).toBeInstanceOf(AuthRefusalError);
    expect(isAuthRefusal(thrown, "fetch")).toBe(true);
    expect(isAuthRefusal(thrown, "authRefresh")).toBe(true);
    expect((thrown as AuthRefusalError).cause).toBe(refusal);
    expect((thrown as { status?: unknown }).status).toBeUndefined();
    expect(await db.products.get(GHOST_ID)).toBeDefined();
    expect(await db.syncMeta.get("products")).toBeUndefined();
    expect(outcomes).toEqual(["failed"]);
    expect(reads).toEqual([]);
  });

  it("preuve 400 d'authRefresh : même traitement sans faux 401", async () => {
    await db.products.put(ghost());
    const refusal = Object.assign(new Error("Failed to refresh"), {
      status: 400,
      response: { code: 400, message: "Failed to refresh" },
    });
    setSessionProof(async () => {
      throw refusal;
    });
    const { col, outcomes } = productsCollection();
    const reads = observeReads();

    const thrown = await captureRejection(col.initialFetch());

    expect(thrown).toBeInstanceOf(AuthRefusalError);
    // Le classement orchestrateur d'un fetch de phase doit reconnaître le
    // marqueur même sous 400 sans `response.code === 401`.
    expect(isAuthRefusal(thrown, "fetch")).toBe(true);
    expect((thrown as { status?: unknown }).status).toBeUndefined();
    expect((thrown as AuthRefusalError).cause).toBe(refusal);
    expect(await db.products.get(GHOST_ID)).toBeDefined();
    expect(await db.syncMeta.get("products")).toBeUndefined();
    expect(outcomes).toEqual(["failed"]);
    expect(reads).toEqual([]);
  });

  it("preuve en échec transport (status 0) : ghost conservé, une observation, jamais refus", async () => {
    await db.products.put(ghost());
    const failure = Object.assign(new Error("down"), { status: 0 });
    setSessionProof(async () => {
      throw failure;
    });
    const { col, outcomes } = productsCollection();
    const reads = observeReads();

    const thrown = await captureRejection(col.initialFetch());

    expect(thrown).toBe(failure);
    expect(isAuthRefusal(thrown, "authRefresh")).toBe(false);
    expect(await db.products.get(GHOST_ID)).toBeDefined();
    expect(await db.syncMeta.get("products")).toBeUndefined();
    expect(outcomes).toEqual(["failed"]);
    expect(reads).toEqual([{ outcome: "transport-failure" }]);
  });

  it("preuve en échec transport (TypeError) : même classement", async () => {
    await db.products.put(ghost());
    const failure = new TypeError("fetch failed");
    setSessionProof(async () => {
      throw failure;
    });
    const { col, outcomes } = productsCollection();
    const reads = observeReads();

    const thrown = await captureRejection(col.initialFetch());

    expect(thrown).toBe(failure);
    expect(await db.products.get(GHOST_ID)).toBeDefined();
    expect(outcomes).toEqual(["failed"]);
    expect(reads).toEqual([{ outcome: "transport-failure" }]);
  });

  it("preuve en erreur 403/404/5xx : marqueur sans statut, jamais forbidden silencieux", async () => {
    for (const status of [403, 404, 500] as const) {
      await db.products.clear();
      await db.syncMeta.clear();
      await db.products.put(ghost());
      const failure = Object.assign(new Error(`status ${status}`), { status });
      setSessionProof(async () => {
        throw failure;
      });
      const { col, outcomes } = productsCollection();
      const reads = observeReads();

      const thrown = await captureRejection(col.initialFetch());

      expect(thrown).toBeInstanceOf(SessionProofFailureError);
      expect(isAuthRefusal(thrown, "fetch")).toBe(false);
      expect((thrown as { status?: unknown }).status).toBeUndefined();
      expect((thrown as SessionProofFailureError).cause).toBe(failure);
      expect(await db.products.get(GHOST_ID)).toBeDefined();
      expect(await db.syncMeta.get("products")).toBeUndefined();
      expect(outcomes).toEqual(["failed"]);
      expect(reads).toEqual([]);
      for (const stop of stops) stop();
      stops = [];
    }
  });

  it("revalidate forceFull (session full) avec jeton révoqué : preuve → AuthRefusalError", async () => {
    await db.products.put(ghost());
    const refusal = Object.assign(new Error("Unauthorized"), { status: 401 });
    const proof = vi.fn(async () => {
      throw refusal;
    });
    setSessionProof(proof);
    const { col, outcomes } = productsCollection();
    const reads = observeReads();

    const thrown = await captureRejection(col.revalidate(undefined, true));

    expect(proof).toHaveBeenCalledTimes(1);
    expect(thrown).toBeInstanceOf(AuthRefusalError);
    expect(isAuthRefusal(thrown, "fetch")).toBe(true);
    expect(isAuthRefusal(thrown, "authRefresh")).toBe(true);
    expect((thrown as AuthRefusalError).cause).toBe(refusal);
    expect((thrown as { status?: unknown }).status).toBeUndefined();
    expect(await db.products.get(GHOST_ID)).toBeDefined();
    expect(await db.syncMeta.get("products")).toBeUndefined();
    expect(outcomes).toEqual(["failed"]);
    expect(reads).toEqual([]);
  });

  it("preuve non enregistrée : ghost conservé, aucune purge, passe complete", async () => {
    await db.products.put(ghost());
    const { col, outcomes } = productsCollection();
    const reads = observeReads();

    await col.initialFetch();

    expect(await db.products.get(GHOST_ID)).toBeDefined();
    expect(outcomes).toEqual(["complete"]);
    expect(reads).toEqual([{ outcome: "ok" }]);
  });

  it("réponse non vide : la preuve n'est jamais appelée", async () => {
    currentFakePb().seed("products", [
      makeProductRecord({
        id: PB_PRODUCT_ID,
        eventId: EVENT_A,
        updated: pbDate(T0),
      }),
    ]);
    await db.products.put(ghost());
    const proof = vi.fn(async () => {});
    setSessionProof(proof);
    const { col, outcomes } = productsCollection();

    await col.initialFetch();

    expect(proof).not.toHaveBeenCalled();
    expect(await db.products.get(PB_PRODUCT_ID)).toBeDefined();
    expect(await db.products.get(GHOST_ID)).toBeUndefined();
    expect(outcomes).toEqual(["complete"]);
  });

  it("reconcile: false n'appelle jamais la preuve et ne purge pas", async () => {
    await db.products.put(ghost());
    const proof = vi.fn(async () => {});
    setSessionProof(proof);
    const { col, outcomes } = productsCollection({ reconcile: false });

    await col.initialFetch();

    expect(proof).not.toHaveBeenCalled();
    expect(await db.products.get(GHOST_ID)).toBeDefined();
    expect(outcomes).toEqual(["complete"]);
  });

  it("scope public : la preuve n'est jamais appelée (filet par diff inchangé)", async () => {
    await db.products.put(ghost());
    const proof = vi.fn(async () => {});
    setSessionProof(proof);
    const { col, outcomes } = productsCollection({
      requiresIdentity: false,
    });

    await col.initialFetch();

    expect(proof).not.toHaveBeenCalled();
    expect(await db.products.get(GHOST_ID)).toBeUndefined();
    expect(outcomes).toEqual(["complete"]);
  });

  it("reconcileExclude : une row exclue ne déclenche pas la preuve et survit", async () => {
    await db.products.put(ghost(VIRTUAL_ID, { eventId: EVENT_A }));
    const proof = vi.fn(async () => {});
    setSessionProof(proof);
    const { col, outcomes } = productsCollection({
      reconcileExclude: (row) => !PB_ID_RE.test(row.id),
    });

    await col.initialFetch();

    expect(proof).not.toHaveBeenCalled();
    expect(await db.products.get(VIRTUAL_ID)).toBeDefined();
    expect(outcomes).toEqual(["complete"]);
  });

  it("reconcileFilter : une row hors périmètre ne déclenche pas la preuve et survit", async () => {
    await db.products.put(ghost(GHOST_ID, { eventId: EVENT_B }));
    const proof = vi.fn(async () => {});
    setSessionProof(proof);
    const { col, outcomes } = productsCollection();

    await col.initialFetch({
      reconcileFilter: (row) => row.eventId === EVENT_A,
    });

    expect(proof).not.toHaveBeenCalled();
    expect(await db.products.get(GHOST_ID)).toBeDefined();
    expect(outcomes).toEqual(["complete"]);
  });

  it("scopeKey/scopeField : seule une candidate du scope déclenche la preuve et elle seule est purgée", async () => {
    await db.products.put(ghost(GHOST_ID, { eventId: EVENT_A }));
    await db.products.put(ghost(GHOST_B_ID, { eventId: EVENT_B }));
    const proof = vi.fn(async () => {});
    setSessionProof(proof);
    const { col, outcomes } = productsCollection({
      scopeField: "eventId",
    });

    await col.initialFetch({
      filter: ["eventId = {:eventId}", { eventId: EVENT_A }],
      scopeKey: EVENT_A,
    });

    expect(proof).toHaveBeenCalledTimes(1);
    expect(await db.products.get(GHOST_ID)).toBeUndefined();
    expect(await db.products.get(GHOST_B_ID)).toBeDefined();
    expect(outcomes).toEqual(["complete"]);
  });

  it("barrière pendant la preuve (succès) : abandoned, ni purge ni curseur ni ok", async () => {
    await db.products.put(ghost());
    const gate = deferred();
    const proof = vi.fn(() => gate.promise);
    setSessionProof(proof);
    const { col, outcomes } = productsCollection();
    const reads = observeReads();

    const inFlight = col.initialFetch();
    await waitForCondition(
      () => proof.mock.calls.length === 1,
      "preuve en vol",
    );
    armIdentityBarrier();
    gate.resolve();
    await inFlight;

    expect(outcomes).toEqual(["abandoned"]);
    expect(reads).toEqual([]);
    expect(await db.products.get(GHOST_ID)).toBeDefined();
    expect(await db.syncMeta.get("products")).toBeUndefined();
  });

  it("barrière pendant la preuve (échec transport) : abandoned, ni failed ni observation", async () => {
    await db.products.put(ghost());
    const gate = deferred();
    const proof = vi.fn(() => gate.promise);
    setSessionProof(proof);
    const { col, outcomes } = productsCollection();
    const reads = observeReads();

    const inFlight = col.initialFetch();
    await waitForCondition(
      () => proof.mock.calls.length === 1,
      "preuve en vol",
    );
    armIdentityBarrier();
    gate.reject(new TypeError("réseau coupé"));
    await inFlight;

    expect(outcomes).toEqual(["abandoned"]);
    expect(reads).toEqual([]);
    expect(await db.products.get(GHOST_ID)).toBeDefined();
    expect(await db.syncMeta.get("products")).toBeUndefined();
  });

  it("clearLocal pendant la preuve : abandoned, ni curseur ni ok", async () => {
    await db.products.put(ghost());
    const gate = deferred();
    const proof = vi.fn(() => gate.promise);
    setSessionProof(proof);
    const { col, outcomes } = productsCollection();
    const reads = observeReads();

    const inFlight = col.initialFetch();
    await waitForCondition(
      () => proof.mock.calls.length === 1,
      "preuve en vol",
    );
    await col.clearLocal();
    gate.resolve();
    await inFlight;

    expect(outcomes).toEqual(["abandoned"]);
    expect(reads).toEqual([]);
    expect(await db.products.count()).toBe(0);
    expect(await db.syncMeta.get("products")).toBeUndefined();
  });

  it("ligne apparue pendant la preuve (P1) : jamais purgée sans preuve", async () => {
    await db.products.put(ghost());
    const gate = deferred();
    const proof = vi.fn(() => gate.promise);
    setSessionProof(proof);
    const { col, outcomes } = productsCollection();
    const reads = observeReads();

    const inFlight = col.initialFetch();
    await waitForCondition(
      () => proof.mock.calls.length === 1,
      "preuve en vol",
    );
    await db.products.put(ghost(GHOST_B_ID));
    gate.resolve();
    await inFlight;

    expect(await db.products.get(GHOST_ID)).toBeUndefined();
    expect(await db.products.get(GHOST_B_ID)).toBeDefined();
    expect(outcomes).toEqual(["complete"]);
    expect(reads).toEqual([{ outcome: "ok" }]);
  });

  it("credential changé entre le fetch et la preuve : pas de preuve, pas de purge", async () => {
    await db.products.put(ghost());
    const proof = vi.fn(async () => {});
    setSessionProof(proof);
    const { col, outcomes } = productsCollection();
    const reads = observeReads();
    const gate = currentFakePb().deferFetch("products");

    const inFlight = col.initialFetch();
    await waitForCondition(
      () => currentFakePb().fetchCalls("products").length === 1,
      "le fetch est parti",
    );
    currentFakePb().authStore.token = "token-rotation";
    gate.release();
    await inFlight;

    expect(proof).not.toHaveBeenCalled();
    expect(await db.products.get(GHOST_ID)).toBeDefined();
    expect(await db.syncMeta.get("products")).toBeUndefined();
    expect(outcomes).toEqual(["abandoned"]);
    expect(reads).toEqual([]);
  });

  it("deux collections concurrentes partagent une seule preuve en vol", async () => {
    await db.products.put(ghost());
    await db.purchases.put(
      makePurchaseRecord({ id: GHOST_B_ID, eventId: EVENT_A }),
    );
    const gate = deferred();
    const proof = vi.fn(() => gate.promise);
    setSessionProof(proof);
    const { col: productsCol, outcomes: productsOutcomes } =
      productsCollection();
    const purchaseOutcomes: PassOutcome[] = [];
    const purchasesCol = createSyncCollection<Purchases>(
      pb,
      db.purchases,
      "purchases",
      {
        requiresIdentity: true,
        sessionCursor: true,
        onPassOutcome: (outcome) => purchaseOutcomes.push(outcome),
      },
    );

    const inFlight = Promise.all([
      captureRejection(productsCol.initialFetch()),
      captureRejection(purchasesCol.initialFetch()),
    ]);
    await waitForCondition(
      () => proof.mock.calls.length === 1,
      "preuve en vol",
    );
    await waitForTick(5);
    expect(proof).toHaveBeenCalledTimes(1);
    gate.reject(Object.assign(new Error("Unauthorized"), { status: 401 }));
    const thrown = await inFlight;

    expect(thrown[0]).toBeInstanceOf(AuthRefusalError);
    expect(thrown[1]).toBeInstanceOf(AuthRefusalError);
    expect(proof).toHaveBeenCalledTimes(1);
    expect(await db.products.get(GHOST_ID)).toBeDefined();
    expect(await db.purchases.get(GHOST_B_ID)).toBeDefined();
    expect(await db.syncMeta.get("products")).toBeUndefined();
    expect(await db.syncMeta.get("purchases")).toBeUndefined();
    expect(productsOutcomes).toEqual(["failed"]);
    expect(purchaseOutcomes).toEqual(["failed"]);
  });
});

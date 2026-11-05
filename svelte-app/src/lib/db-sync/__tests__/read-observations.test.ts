/**
 * read-observations — classifieur et seam d'émission (aucun DOM, aucun client).
 *
 * Contrats épinglés :
 *  - `status: 0` et `TypeError` sont des échecs de transport ;
 *  - `AbortError` / `isAbort` n'en sont jamais (annulation, auto-cancel SDK) ;
 *  - une `Error` nue et un 4xx/5xx n'en sont pas ;
 *  - l'émission atteint chaque abonné, le désabonnement la coupe, et un
 *    abonné défaillant ne masque pas l'issue aux autres.
 */

import { describe, it, expect, vi } from "vitest";
import {
  emitReadObservation,
  isTransportFailure,
  onReadObservation,
  type ReadObservation,
} from "$lib/db-sync/read-observations";

function clientError(status: number, isAbort = false): Error {
  return Object.assign(new Error(`status ${status}`), {
    status,
    isAbort,
  });
}

describe("isTransportFailure", () => {
  it("status 0 : le serveur n'a pas répondu", () => {
    expect(isTransportFailure(clientError(0))).toBe(true);
  });

  it("TypeError : échec fetch du navigateur", () => {
    expect(isTransportFailure(new TypeError("Failed to fetch"))).toBe(true);
  });

  it("annulation : isAbort ou AbortError ne prouvent rien", () => {
    expect(isTransportFailure(clientError(0, true))).toBe(false);
    expect(isTransportFailure(new DOMException("aborted", "AbortError"))).toBe(
      false,
    );
  });

  it("Error nue (Dexie, erreur locale) : pas un échec de transport", () => {
    expect(isTransportFailure(new Error("Dexie transaction failed"))).toBe(
      false,
    );
  });

  it.each([400, 401, 403, 404, 408, 429, 500, 503])(
    "un %i a reçu une réponse",
    (status) => {
      expect(isTransportFailure(clientError(status))).toBe(false);
    },
  );

  it("une valeur qui n'est pas un objet est ignorée", () => {
    expect(isTransportFailure(null)).toBe(false);
    expect(isTransportFailure(undefined)).toBe(false);
    expect(isTransportFailure("boom")).toBe(false);
  });
});

describe("seam d'émission", () => {
  it("livre chaque observation aux abonnés et coupe au désabonnement", () => {
    const first: ReadObservation[] = [];
    const second: ReadObservation[] = [];
    const stopFirst = onReadObservation((observation) =>
      first.push(observation),
    );
    const stopSecond = onReadObservation((observation) =>
      second.push(observation),
    );

    const observation: ReadObservation = {
      collection: "products",
      outcome: "transport-failure",
    };
    emitReadObservation(observation);

    expect(first).toEqual([observation]);
    expect(second).toEqual([observation]);

    stopFirst();
    emitReadObservation({ collection: "events", outcome: "ok" });

    expect(first).toHaveLength(1);
    expect(second).toHaveLength(2);

    stopSecond();
    expect(second).toHaveLength(2);
  });

  it("un abonné défaillant ne masque pas l'issue aux autres", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const seen: ReadObservation[] = [];
    const stopThrowing = onReadObservation(() => {
      throw new Error("observer boom");
    });
    const stopHealthy = onReadObservation((observation) =>
      seen.push(observation),
    );

    try {
      expect(() =>
        emitReadObservation({ collection: "products", outcome: "ok" }),
      ).not.toThrow();
      expect(seen).toEqual([{ collection: "products", outcome: "ok" }]);
      expect(warn).toHaveBeenCalledOnce();
    } finally {
      stopThrowing();
      stopHealthy();
      warn.mockRestore();
    }
  });
});

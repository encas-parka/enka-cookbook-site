/**
 * @vitest-environment happy-dom
 */

/**
 * reportReadError — échec de lecture traduit par le canal de synchronisation.
 *
 * Contrat : le message parle de ce qui est affiché (cache), jamais de ce qui
 * aurait été enregistré ; le détail technique reste en console.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { toastStub } from "$lib/test/toast-stub";
import { reportReadError } from "../report-read-error";

describe("reportReadError — canal de lecture", () => {
  beforeEach(() => {
    toastStub.reset();
    vi.restoreAllMocks();
  });

  it("un échec réseau parle du cache, jamais d'un enregistrement", () => {
    const message = reportReadError(
      Object.assign(new Error("boom"), {
        status: 0,
      }),
    );

    expect(message).toBe("Serveur injoignable — données du cache");
    expect(message).not.toContain("enregistré");
    expect(toastStub.error).toHaveBeenCalledWith(message);
  });

  it("le détail technique part en console, pas à l'écran", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const err = new Error("Something went wrong.");

    reportReadError(err, { context: "Test.load" });

    expect(consoleSpy).toHaveBeenCalledWith("[read:Test.load]", err);
    expect(toastStub.error.mock.calls[0][0]).not.toContain(
      "Something went wrong.",
    );
  });

  it("une erreur inconnue reste neutre", () => {
    const message = reportReadError(new Error("boom"));

    expect(message).toBe("Une erreur est survenue. Réessayez.");
  });
});

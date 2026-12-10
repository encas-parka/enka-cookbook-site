/**
 * @vitest-environment happy-dom
 */

/**
 * reportActionError — point d'entrée unique du feedback d'erreur d'action
 * (ADR 0009 — messages app-side).
 *
 * Contrat : un message affichable, jamais le texto du SDK ; le détail
 * technique reste en console ; un seul toast par échec.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { toastStub } from "$lib/test/toast-stub";
import { reportActionError } from "../report-action-error";
import { ACTION_FALLBACK_MESSAGE } from "../sync-error-messages";

describe("reportActionError — résolution et émission", () => {
  beforeEach(() => {
    toastStub.reset();
    vi.restoreAllMocks();
  });

  it("le résolveur métier passe avant la classification", () => {
    const message = reportActionError(
      Object.assign(new Error("Failed to create record."), { status: 500 }),
      { resolveDomainMessage: () => "Ce matériel est encore prêté." },
    );

    expect(message).toBe("Ce matériel est encore prêté.");
    expect(toastStub.error).toHaveBeenCalledTimes(1);
    expect(toastStub.error).toHaveBeenCalledWith(
      "Ce matériel est encore prêté.",
    );
  });

  it("un résolveur muet laisse la classification décider", () => {
    const message = reportActionError(
      Object.assign(new Error("Failed to create record."), { status: 0 }),
      { resolveDomainMessage: () => undefined },
    );

    expect(message).toContain("Serveur injoignable");
    expect(message).not.toContain("cache");
  });

  it("une erreur inconnue tombe sur le repli action, jamais sur le texto brut", () => {
    const message = reportActionError(new Error("Something went wrong."));

    expect(message).toBe(ACTION_FALLBACK_MESSAGE);
    expect(toastStub.error).toHaveBeenCalledWith(ACTION_FALLBACK_MESSAGE);
  });

  it("le détail technique part en console, pas à l'écran", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const err = new Error("Something went wrong.");

    reportActionError(err, { context: "Test.gesture" });

    expect(consoleSpy).toHaveBeenCalledWith("[action:Test.gesture]", err);
    expect(toastStub.error.mock.calls[0][0]).not.toContain(
      "Something went wrong.",
    );
  });
});

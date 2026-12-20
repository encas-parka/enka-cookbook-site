/**
 * db-sync — classification des refus d'authentification et canal d'annonce.
 *
 * Table de taxonomie (ADR 0007 — taxonomie d'erreur par opération) : 401
 * partout, 400 sur `authRefresh` ou `response.code === 401`, jamais 403/404/0/
 * Error nue. L'erreur marqueur `AuthRefusalError` est reconnue avant les tests
 * de statut, et le listener est isolé de ses propres exceptions.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import {
  AuthRefusalError,
  isAuthRefusal,
  isAuthRefusalError,
  notifyAuthRefusal,
  setAuthRefusalListener,
} from "$lib/db-sync/auth-refusal";

function errorWithStatus(
  status: number,
  response?: { code?: number },
): Error & { status: number; response?: { code?: number } } {
  return Object.assign(new Error(`status ${status}`), {
    status,
    ...(response ? { response } : {}),
  });
}

afterEach(() => {
  setAuthRefusalListener(null);
  vi.restoreAllMocks();
});

describe("isAuthRefusal — table d'opérations et de statuts", () => {
  it.each([
    ["401 fetch", errorWithStatus(401), "fetch", true],
    ["401 authRefresh", errorWithStatus(401), "authRefresh", true],
    ["400 authRefresh", errorWithStatus(400), "authRefresh", true],
    [
      "400 fetch avec response.code 401",
      errorWithStatus(400, { code: 401 }),
      "fetch",
      true,
    ],
    [
      "400 validation fetch",
      errorWithStatus(400, { code: 400 }),
      "fetch",
      false,
    ],
    ["400 fetch sans corps", errorWithStatus(400), "fetch", false],
    ["403 fetch", errorWithStatus(403), "fetch", false],
    ["403 authRefresh", errorWithStatus(403), "authRefresh", false],
    ["404 fetch", errorWithStatus(404), "fetch", false],
    ["status 0", errorWithStatus(0), "fetch", false],
    ["Error nue", new Error("local"), "fetch", false],
  ] as const)("%s", (_label, err, operation, expected) => {
    expect(isAuthRefusal(err, operation)).toBe(expected);
  });
});

describe("erreur marqueur de preuve de session", () => {
  it("reconnaît le marqueur avant les tests de statut et conserve la cause", () => {
    const cause = errorWithStatus(400, { code: 400 });
    const marked = new AuthRefusalError(cause);

    expect(isAuthRefusalError(marked)).toBe(true);
    expect(isAuthRefusal(marked, "fetch")).toBe(true);
    expect(isAuthRefusal(marked, "authRefresh")).toBe(true);
    expect(marked.cause).toBe(cause);
    // Aucun faux status n'est fabriqué.
    expect((marked as { status?: unknown }).status).toBeUndefined();
  });

  it("reconnaissance structurelle (copie sans prototype)", () => {
    const marked = new AuthRefusalError(errorWithStatus(400));
    const copy = { authRefusal: marked.authRefusal };

    expect(isAuthRefusal(copy, "fetch")).toBe(true);
    expect(isAuthRefusal({ authRefusal: true }, "fetch")).toBe(false);
  });
});

describe("canal auth-refusal", () => {
  it("notifie le listener enregistré puis le retire avec null", () => {
    const listener = vi.fn();
    const err = errorWithStatus(401);
    setAuthRefusalListener(listener);

    notifyAuthRefusal(err);
    expect(listener).toHaveBeenCalledWith(err);

    setAuthRefusalListener(null);
    notifyAuthRefusal(err);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("sans listener : no-op", () => {
    setAuthRefusalListener(null);
    expect(() => notifyAuthRefusal(errorWithStatus(401))).not.toThrow();
  });

  it("isole les exceptions du listener", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    setAuthRefusalListener(() => {
      throw new Error("listener boom");
    });

    expect(() => notifyAuthRefusal(errorWithStatus(401))).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

/**
 * `pb-auth` — connexion par code OTP et marqueur de compte migré.
 *
 * Seam : le client PB est mocké au niveau du module (`$lib/db-sync/pb-sync`),
 * comme pour les autres tests du service. Ce que ces tests épinglent, c'est le
 * contrat de délégation — méthode SDK appelée, arguments transmis, forme
 * normalisée — pas le comportement du SDK lui-même.
 *
 * Contrats épinglés :
 * - `requestOTP(email)` délègue à `requestOTP` du SDK et rend l'`otpId` ;
 * - `authWithOTP(otpId, code)` transmet les deux valeurs et normalise le record ;
 * - `passwordResetRequired` est exposé par `normalizeUser` (login et session).
 */

const mocks = vi.hoisted(() => ({
  requestOTP: vi.fn(),
  authWithOTP: vi.fn(),
  authWithPassword: vi.fn(),
}));

const session = vi.hoisted(() => ({
  record: null as Record<string, unknown> | null,
}));

vi.mock("$lib/db-sync/pb-sync", () => ({
  pb: {
    collection: (name: string) => {
      if (name !== "users")
        throw new Error(`[pb-auth mock] collection inattendue: ${name}`);
      return {
        requestOTP: mocks.requestOTP,
        authWithOTP: mocks.authWithOTP,
        authWithPassword: mocks.authWithPassword,
      };
    },
    get authStore() {
      return {
        get record() {
          return session.record;
        },
      };
    },
  },
}));

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  authWithOTP,
  getCurrentUser,
  loginWithPassword,
  requestOTP,
} from "$lib/services/pb-auth";

beforeEach(() => {
  session.record = null;
  for (const fn of Object.values(mocks)) fn.mockReset();
});

describe("requestOTP", () => {
  it("transmet l'email au SDK et rend l'otpId", async () => {
    mocks.requestOTP.mockResolvedValue({ otpId: "otp_abc123" });

    const otpId = await requestOTP("user@example.org");

    expect(mocks.requestOTP).toHaveBeenCalledWith("user@example.org");
    expect(otpId).toBe("otp_abc123");
  });

  it("laisse remonter l'erreur typée du SDK (429, 400…)", async () => {
    const rateLimited = { status: 429 };
    mocks.requestOTP.mockRejectedValue(rateLimited);

    await expect(requestOTP("user@example.org")).rejects.toBe(rateLimited);
  });
});

describe("authWithOTP", () => {
  it("transmet otpId et code, puis normalise le record de session", async () => {
    mocks.authWithOTP.mockResolvedValue({
      record: {
        id: "user-1",
        email: "user@example.org",
        verified: true,
        passwordResetRequired: true,
      },
    });

    const user = await authWithOTP("otp_abc123", "12345678");

    expect(mocks.authWithOTP).toHaveBeenCalledWith("otp_abc123", "12345678");
    expect(user).toEqual({
      id: "user-1",
      name: "",
      email: "user@example.org",
      emailVerification: true,
      notifyRecipeReviews: false,
      notifyContactRequests: false,
      mailingOptOut: false,
      favorites: undefined,
      passwordResetRequired: true,
    });
  });

  it("laisse remonter l'erreur typée du SDK", async () => {
    const invalid = { status: 400 };
    mocks.authWithOTP.mockRejectedValue(invalid);

    await expect(authWithOTP("otp_abc123", "00000000")).rejects.toBe(invalid);
  });
});

describe("passwordResetRequired — marqueur de compte migré", () => {
  it("vrai quand le record le porte (connexion mot de passe)", async () => {
    mocks.authWithPassword.mockResolvedValue({
      record: {
        id: "user-1",
        email: "user@example.org",
        passwordResetRequired: true,
      },
    });

    const user = await loginWithPassword("user@example.org", "secret");

    expect(user.passwordResetRequired).toBe(true);
  });

  it("faux quand le champ est absent (record antérieur à la migration)", () => {
    session.record = { id: "user-1", email: "user@example.org" };

    expect(getCurrentUser()?.passwordResetRequired).toBe(false);
  });

  it("vrai depuis la session quand le record le porte", () => {
    session.record = {
      id: "user-1",
      email: "user@example.org",
      passwordResetRequired: true,
    };

    expect(getCurrentUser()?.passwordResetRequired).toBe(true);
  });
});

/**
 * `pb-auth` — flux compte : vérification email, mot de passe, profil.
 *
 * Seam : le client PB est mocké au niveau du module (`$lib/db-sync/pb-sync`),
 * comme pour les autres tests du service. Ce que ces tests épinglent, c'est
 * le contrat de délégation — méthode SDK appelée et forme des payloads — pas
 * le comportement du SDK lui-même.
 *
 * Contrats épinglés :
 * - `confirmPasswordReset` duplique `newPassword` en `passwordConfirm` (le
 *   formulaire a déjà validé l'égalité) ;
 * - `changePassword` passe par `update` avec `oldPassword`/`password`/
 *   `passwordConfirm` — les noms de champs PB sont un contrat d'API ;
 * - les fonctions liées à la session lisent l'identité du authStore et
 *   refusent de s'exécuter sans session.
 */

const mocks = vi.hoisted(() => ({
  requestVerification: vi.fn(async () => {}),
  confirmVerification: vi.fn(async () => {}),
  confirmPasswordReset: vi.fn(async () => {}),
  update: vi.fn(async () => ({})),
}));

// Record de session mutable : les tests « sans session » le passent à null.
const session = vi.hoisted(() => ({
  record: { id: "user-1", email: "dev-ghalb@example.org" } as Record<
    string,
    unknown
  > | null,
}));

vi.mock("$lib/db-sync/pb-sync", () => ({
  pb: {
    collection: (name: string) => {
      if (name !== "users")
        throw new Error(`[pb-auth mock] collection inattendue: ${name}`);
      return {
        requestVerification: mocks.requestVerification,
        confirmVerification: mocks.confirmVerification,
        confirmPasswordReset: mocks.confirmPasswordReset,
        update: mocks.update,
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
  requestVerification,
  confirmVerification,
  confirmPasswordReset,
  changePassword,
  updateUserName,
} from "$lib/services/pb-auth";

beforeEach(() => {
  session.record = { id: "user-1", email: "dev-ghalb@example.org" };
  for (const fn of Object.values(mocks)) fn.mockClear();
});

describe("requestVerification", () => {
  it("utilise l'email de la session courante", async () => {
    await requestVerification();

    expect(mocks.requestVerification).toHaveBeenCalledWith("dev-ghalb@example.org");
  });
});

describe("confirmVerification", () => {
  it("transfère le token tel quel", async () => {
    await confirmVerification("tok-123");

    expect(mocks.confirmVerification).toHaveBeenCalledWith("tok-123");
  });
});

describe("confirmPasswordReset", () => {
  it("duplique le nouveau mot de passe en passwordConfirm", async () => {
    await confirmPasswordReset("tok-123", "nouveausecret");

    expect(mocks.confirmPasswordReset).toHaveBeenCalledWith(
      "tok-123",
      "nouveausecret",
      "nouveausecret",
    );
  });
});

describe("changePassword", () => {
  it("passe par update avec les champs PB oldPassword/password/passwordConfirm", async () => {
    await changePassword("ancien", "nouveau");

    expect(mocks.update).toHaveBeenCalledWith("user-1", {
      oldPassword: "ancien",
      password: "nouveau",
      passwordConfirm: "nouveau",
    });
  });
});

describe("updateUserName", () => {
  it("passe par update avec le champ name", async () => {
    await updateUserName("Ghald");

    expect(mocks.update).toHaveBeenCalledWith("user-1", { name: "Ghald" });
  });
});

describe("sans session", () => {
  it("requestVerification rejette sans appeler le SDK", async () => {
    session.record = null;

    await expect(requestVerification()).rejects.toThrow(
      "Utilisateur non authentifié",
    );
    expect(mocks.requestVerification).not.toHaveBeenCalled();
  });

  it("changePassword rejette sans appeler le SDK", async () => {
    session.record = null;

    await expect(changePassword("a", "b")).rejects.toThrow(
      "Utilisateur non authentifié",
    );
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

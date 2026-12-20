/**
 * `pb-auth` — refresh proactif du token et convergence des refus.
 *
 * Seam : le service ne dépend du client PB que via
 * `pb.collection("users").authRefresh()` (rotation) et `pb.authStore` — le
 * module `$lib/db-sync/pb-sync` est mocké. Le canal `auth-refusal` est réel :
 * le listener est branché par le test.
 *
 * Contrats épinglés :
 *  - `refreshAuthToken` passe par `authRefresh()` de la collection users ;
 *  - 401 et 400 d'`authRefresh` notifient le canal puis rejettent ;
 *  - transport (status 0), 500 et erreur locale ne notifient pas ;
 *  - un token remplacé pendant l'appel rend le refus caduc (pas de notification).
 */

const authRefreshMock = vi.hoisted(() => vi.fn(async () => {}));
const authState = vi.hoisted(() => ({ token: "token-1" }));

vi.mock("$lib/db-sync/pb-sync", () => ({
  pb: {
    authStore: authState,
    collection: (name: string) => {
      if (name !== "users")
        throw new Error(`[pb-auth mock] collection inattendue: ${name}`);
      return { authRefresh: authRefreshMock };
    },
  },
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { setAuthRefusalListener } from "$lib/db-sync/auth-refusal";
import { refreshAuthToken } from "$lib/services/pb-auth";

const listener = vi.fn();

function refusal(status: number, code = status): Error {
  return Object.assign(new Error(`status ${status}`), {
    status,
    response: { code, message: "refus" },
  });
}

beforeEach(() => {
  authRefreshMock.mockReset();
  authState.token = "token-1";
  listener.mockClear();
  setAuthRefusalListener(listener);
});

afterEach(() => {
  setAuthRefusalListener(null);
  vi.restoreAllMocks();
});

describe("refreshAuthToken", () => {
  it("passe par authRefresh() de la collection users", async () => {
    await refreshAuthToken();

    expect(authRefreshMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["401", refusal(401)],
    ["400 (token mort)", refusal(400)],
  ])(
    "refus %s : notifie puis rejette l'erreur d'origine",
    async (_label, err) => {
      authRefreshMock.mockRejectedValueOnce(err);

      await expect(refreshAuthToken()).rejects.toBe(err);

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(err);
    },
  );

  it.each([
    ["transport status 0", Object.assign(new Error("down"), { status: 0 })],
    ["500", refusal(500)],
    ["Error locale", new Error("boom")],
  ])("%s : aucune notification, rejet propagé", async (_label, err) => {
    authRefreshMock.mockRejectedValueOnce(err);

    await expect(refreshAuthToken()).rejects.toBe(err);

    expect(listener).not.toHaveBeenCalled();
  });

  it("token remplacé pendant l'appel : le refus ne notifie pas", async () => {
    const err = refusal(401);
    authRefreshMock.mockImplementationOnce(async () => {
      authState.token = "token-nouveau";
      throw err;
    });

    await expect(refreshAuthToken()).rejects.toBe(err);

    expect(listener).not.toHaveBeenCalled();
  });
});

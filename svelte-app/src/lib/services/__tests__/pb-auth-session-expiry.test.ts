/**
 * `pb-auth` — refresh proactif du token (ticket 10, spec §7).
 *
 * Seam : le service ne dépend du client PB que via
 * `pb.collection("users").authRefresh()` (rotation) — le module
 * `$lib/db-sync/pb` est mocké.
 *
 * Contrat épinglé : `refreshAuthToken` passe par `authRefresh()` de la
 * collection users (le SDK sauve la rotation et déclenche onAuthChange même
 * identité).
 */

const authRefreshMock = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("$lib/db-sync/pb-sync", () => ({
  pb: {
    collection: (name: string) => {
      if (name !== "users")
        throw new Error(`[pb-auth mock] collection inattendue: ${name}`);
      return { authRefresh: authRefreshMock };
    },
  },
}));

import { describe, it, expect, beforeEach, vi } from "vitest";
import { refreshAuthToken } from "$lib/services/pb-auth";

beforeEach(() => {
  authRefreshMock.mockClear();
});

describe("refreshAuthToken", () => {
  it("passe par authRefresh() de la collection users", async () => {
    await refreshAuthToken();

    expect(authRefreshMock).toHaveBeenCalledTimes(1);
  });
});

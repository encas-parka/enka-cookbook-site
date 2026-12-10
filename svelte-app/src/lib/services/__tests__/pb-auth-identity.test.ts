/**
 * @vitest-environment happy-dom
 */

/**
 * `pb-auth` — identité et validité du token sont deux notions.
 *
 * Boot avec un token localement expiré : le record reste l'autorité
 * (`getCurrentUser`), tandis que `isAuthenticated` reflète la validité du
 * token (`authStore.isValid`). C'est le refresh proactif de l'orchestrateur qui
 * tranche, jamais une lecture d'identité.
 */

import { vi } from "vitest";

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach } from "vitest";
import { pb } from "$lib/db-sync/pb-sync";
import { getCurrentUser, isAuthenticated } from "$lib/services/pb-auth";

const RECORD = {
  id: "userexpired0001",
  name: "alice",
  email: "alice@dev.local",
  verified: true,
};

beforeEach(() => {
  pb.authStore.clear();
});

describe("identité vs validité du token", () => {
  it("un token localement expiré conserve l'identité mais pas la validité", () => {
    pb.authStore.save("token-localement-expire", RECORD);
    // Le SDK déborderait `isValid` de l'expiration locale des claims ;
    // le mirror de test est piloté explicitement.
    pb.authStore.isValid = false;

    expect(getCurrentUser()?.id).toBe(RECORD.id);
    expect(isAuthenticated()).toBe(false);
  });

  it("un token valide expose la même identité et la validité", () => {
    pb.authStore.save("token-valide", RECORD);

    expect(getCurrentUser()?.id).toBe(RECORD.id);
    expect(isAuthenticated()).toBe(true);
  });

  it("sans record, ni identité ni validité", () => {
    expect(getCurrentUser()).toBeNull();
    expect(isAuthenticated()).toBe(false);
  });
});

import { describe, it, expect } from "vitest";
import { derivePbId, newPbId } from "$lib/utils/pb-id";

/**
 * Id dérivé : même clé → même id (rejeu de projection idempotent), format
 * PocketBase strict (15 caractères `[a-z0-9]`), et dispersion entre clés
 * distinctes.
 */
describe("derivePbId", () => {
  it("est déterministe pour une même clé", () => {
    expect(derivePbId("loan-allocation:abc:def")).toBe(
      derivePbId("loan-allocation:abc:def"),
    );
  });

  it("produit le format d'id PocketBase", () => {
    for (const key of ["a", "loan-header:x:gastro 1/1", "clé accentuée"]) {
      expect(derivePbId(key)).toMatch(/^[a-z0-9]{15}$/);
    }
  });

  it("disperse les clés voisines", () => {
    expect(derivePbId("loan-allocation:loan1:mater1")).not.toBe(
      derivePbId("loan-allocation:loan1:mater2"),
    );
    expect(derivePbId("loan-header:loan1:table")).not.toBe(
      derivePbId("loan-allocation:loan1:table"),
    );
  });

  it("ne collisionne pas avec les ids aléatoires du générateur", () => {
    const derived = new Set(
      Array.from({ length: 200 }, (_, i) => derivePbId(`key-${i}`)),
    );
    expect(derived.size).toBe(200);
    expect(newPbId()).toMatch(/^[a-z0-9]{15}$/);
  });
});

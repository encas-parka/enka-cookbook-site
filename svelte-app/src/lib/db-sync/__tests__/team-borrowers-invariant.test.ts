/**
 * Invariant membre ≠ emprunteur d'équipe — logique pure partagée avec le JSVM
 * (`pocketbase/pb_hooks/lib/team-borrowers-invariant.js`).
 */

import { describe, it, expect } from "vitest";

import * as invariantModule from "../../../../../pocketbase/pb_hooks/lib/team-borrowers-invariant.js";

interface InvariantModule {
  MESSAGES: { memberNotBorrower: string; teamNotFound: string };
  newlyAddedMembers: (previous: unknown, current: unknown) => string[];
  decideBorrowerLine: (input: Record<string, unknown>) => {
    ok: boolean;
    message?: string;
  };
}

const mod = invariantModule as unknown as InvariantModule;

describe("newlyAddedMembers — comparaison original().members", () => {
  it("retourne les seuls utilisateurs entrés dans members, dans l'ordre", () => {
    expect(mod.newlyAddedMembers(["a", "b"], ["a", "b", "c", "d"])).toEqual([
      "c",
      "d",
    ]);
  });

  it("ignore les retraits, les doublons et les valeurs non textuelles", () => {
    expect(
      mod.newlyAddedMembers(["a", "b"], ["b", "c", "c", "", null, "d", "c"]),
    ).toEqual(["c", "d"]);
  });

  it("listes absentes ou invalides : aucune entrée", () => {
    expect(mod.newlyAddedMembers(null, ["a"])).toEqual(["a"]);
    expect(mod.newlyAddedMembers(["a"], null)).toEqual([]);
    expect(mod.newlyAddedMembers(undefined, undefined)).toEqual([]);
  });
});

describe("decideBorrowerLine — aucune ligne pour un membre", () => {
  it("refuse un utilisateur membre de l'équipe", () => {
    expect(
      mod.decideBorrowerLine({
        userId: "user-1",
        teamFound: true,
        teamMembers: ["owner", "user-1"],
      }),
    ).toEqual({ ok: false, message: mod.MESSAGES.memberNotBorrower });
  });

  it("accepte un utilisateur hors des membres", () => {
    expect(
      mod.decideBorrowerLine({
        userId: "user-2",
        teamFound: true,
        teamMembers: ["owner", "member"],
      }),
    ).toEqual({ ok: true });
  });

  it("refuse quand l'équipe est introuvable", () => {
    expect(
      mod.decideBorrowerLine({
        userId: "user-2",
        teamFound: false,
        teamMembers: [],
      }),
    ).toEqual({ ok: false, message: mod.MESSAGES.teamNotFound });
  });
});

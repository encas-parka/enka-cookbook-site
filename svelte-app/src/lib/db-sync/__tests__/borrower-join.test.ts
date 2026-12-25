/**
 * Décision d'adhésion par Lien emprunteur (`lib/borrower-join.js`) — logique
 * pure partagée avec le JSVM (`pocketbase/pb_hooks/borrower-join.pb.js`).
 * Le test importe le module réel chargé par `require()` dans le handler.
 */

import { describe, it, expect } from "vitest";

import * as joinModule from "../../../../../pocketbase/pb_hooks/lib/borrower-join.js";

interface JoinDecision {
  result: string;
  action: "none" | "create";
  teamId: string;
  teamName: string;
  fields: Record<string, string> | null;
}

interface JoinModule {
  decideBorrowerJoin: (facts: Record<string, unknown>) => JoinDecision;
  buildJoinResponse: (decision: JoinDecision) => {
    result: string;
    teamId?: string;
    teamName?: string;
  };
  isUniqueViolation: (err: unknown) => boolean;
}

const mod = joinModule as unknown as JoinModule;

const USER = { id: "user000000001" };
const TEAM = {
  id: "team000000001",
  name: "Les Copains",
  members: ["owner000000001", "member00000001"],
  owners: ["owner000000001"],
};

function facts(overrides: Record<string, unknown> = {}) {
  return {
    auth: USER,
    token: "jeton-valide",
    settings: { linkEnabled: true },
    team: TEAM,
    existingStatus: "",
    ...overrides,
  };
}

describe("decideBorrowerJoin — issues du jeton et de l'identité", () => {
  it("jeton absent ou non résolu : invalid_token sans équipe", () => {
    for (const overrides of [
      { token: "" },
      { token: 42 },
      { settings: null },
      { team: null },
      { team: { id: "", name: "Sans id" } },
    ]) {
      const decision = mod.decideBorrowerJoin(facts(overrides));
      expect(decision.result).toBe("invalid_token");
      expect(decision.action).toBe("none");
      expect(decision.teamId).toBe("");
      expect(mod.buildJoinResponse(decision)).toEqual({
        result: "invalid_token",
      });
    }
  });

  it("lien désactivé : link_disabled, aucune écriture, équipe fournie", () => {
    const decision = mod.decideBorrowerJoin(
      facts({ settings: { linkEnabled: false } }),
    );
    expect(decision).toMatchObject({
      result: "link_disabled",
      action: "none",
      teamId: TEAM.id,
      teamName: TEAM.name,
      fields: null,
    });
    expect(mod.buildJoinResponse(decision)).toEqual({
      result: "link_disabled",
      teamId: TEAM.id,
      teamName: TEAM.name,
    });
  });

  it("appelant membre ou owner : already_member, aucune ligne", () => {
    for (const auth of [{ id: "member00000001" }, { id: "owner000000001" }]) {
      const decision = mod.decideBorrowerJoin(facts({ auth }));
      expect(decision.result).toBe("already_member");
      expect(decision.action).toBe("none");
      expect(decision.fields).toBeNull();
      expect(decision.teamId).toBe(TEAM.id);
    }
  });

  it("lien désactivé passe avant already_member (ordre du contrat)", () => {
    const decision = mod.decideBorrowerJoin(
      facts({
        auth: { id: "member00000001" },
        settings: { linkEnabled: false },
      }),
    );
    expect(decision.result).toBe("link_disabled");
  });

  it("ligne révoquée : revoked, aucune réactivation", () => {
    const decision = mod.decideBorrowerJoin(
      facts({ existingStatus: "revoked" }),
    );
    expect(decision).toMatchObject({
      result: "revoked",
      action: "none",
      teamId: TEAM.id,
      teamName: TEAM.name,
    });
  });

  it("ligne active : already_borrower idempotent", () => {
    const decision = mod.decideBorrowerJoin(
      facts({ existingStatus: "active" }),
    );
    expect(decision).toMatchObject({
      result: "already_borrower",
      action: "none",
      teamId: TEAM.id,
      teamName: TEAM.name,
    });
  });

  it("aucune ligne : joined crée active / source link pour le couple", () => {
    const decision = mod.decideBorrowerJoin(facts());
    expect(decision).toMatchObject({
      result: "joined",
      action: "create",
      teamId: TEAM.id,
      teamName: TEAM.name,
      fields: {
        team: TEAM.id,
        user: USER.id,
        status: "active",
        source: "link",
      },
    });
    expect(mod.buildJoinResponse(decision)).toEqual({
      result: "joined",
      teamId: TEAM.id,
      teamName: TEAM.name,
    });
  });
});

describe("isUniqueViolation — rattrapage ciblé de l'unicité", () => {
  it("reconnaît les formes PocketBase et SQLite de la collision", () => {
    expect(mod.isUniqueViolation("validation_not_unique")).toBe(true);
    expect(
      mod.isUniqueViolation(
        new Error("Value must be unique (idx_team_borrowers_team_user)"),
      ),
    ).toBe(true);
    expect(
      mod.isUniqueViolation("UNIQUE constraint failed: team_borrowers"),
    ).toBe(true);
    expect(mod.isUniqueViolation("something else")).toBe(false);
    expect(mod.isUniqueViolation(null)).toBe(false);
  });
});

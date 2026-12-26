/**
 * Routes `borrower-invite` / `borrower-revoke` — logique pure partagée avec
 * le JSVM (`pocketbase/pb_hooks/lib/borrower-admin.js`), chargée par les
 * handlers `borrower-invite.pb.js` et `borrower-revoke.pb.js`. Le test
 * importe le module réel : pas de copie.
 *
 * Couvre la validation des payloads (emails normalisés/dédoublonnés, borne à
 * 20 ; `borrowerId` requis), le rôle owner, les issues d'invitation par
 * destinataire, le plan de révocation (idempotence), l'annulation des prêts
 * `asked` (statut, tampon de clôture, journal `amended` avec `entryId`
 * serveur), la génération d'`entryId` sans collision et la projection de la
 * ligne.
 */

import { describe, it, expect } from "vitest";

import * as admin from "../../../../../pocketbase/pb_hooks/lib/borrower-admin.js";
import * as trace from "../../../../../pocketbase/pb_hooks/lib/materiel-loan-trace.js";

const ACTOR = { id: "owner0000000001", name: "Camille" };

describe("borrower-admin — validateInvitePayload", () => {
  it("accepte et normalise teamId + emails (espaces, casse, doublons, ordre)", () => {
    expect(
      admin.validateInvitePayload({
        teamId: " team1 ",
        emails: [" A@Example.Test ", "b@example.test", "a@example.test"],
      }),
    ).toEqual({
      ok: true,
      teamId: "team1",
      emails: ["a@example.test", "b@example.test"],
    });
  });

  it("refuse teamId absent, emails non tableau, vide ou sans adresse valide", () => {
    for (const body of [
      {},
      { teamId: "  ", emails: ["a@example.test"] },
      { teamId: "team1" },
      { teamId: "team1", emails: "a@example.test" },
      { teamId: "team1", emails: [] },
      { teamId: "team1", emails: ["   ", "", 42, null] },
    ]) {
      const result = admin.validateInvitePayload(body);
      expect(result.ok).toBe(false);
      expect(result.message).toBeTruthy();
    }
  });

  it("borne à 20 adresses APRÈS normalisation et dédoublonnage", () => {
    const twenty = Array.from({ length: 20 }, (_, i) => `u${i}@example.test`);
    expect(
      admin.validateInvitePayload({ teamId: "team1", emails: twenty }).ok,
    ).toBe(true);
    // 21 saisies dont un doublon de casse → 20 uniques : accepté.
    expect(
      admin.validateInvitePayload({
        teamId: "team1",
        emails: [...twenty, "U0@EXAMPLE.TEST"],
      }).ok,
    ).toBe(true);
    // 21 uniques → refus.
    const twentyOne = [...twenty, "u20@example.test"];
    const refused = admin.validateInvitePayload({
      teamId: "team1",
      emails: twentyOne,
    });
    expect(refused.ok).toBe(false);
    expect(refused.message).toBe(admin.MESSAGES.tooManyEmails);
  });
});

describe("borrower-admin — isOwner / isTeamMember", () => {
  const team = {
    id: "team1",
    owners: ["owner1"],
    members: ["owner1", "member1"],
  };

  it("isOwner ne lit que teams.owners", () => {
    expect(admin.isOwner(team, "owner1")).toBe(true);
    expect(admin.isOwner(team, "member1")).toBe(false);
    expect(admin.isOwner(team, "")).toBe(false);
    expect(admin.isOwner(null, "owner1")).toBe(false);
  });

  it("isTeamMember couvre members et owners", () => {
    expect(admin.isTeamMember(team, "owner1")).toBe(true);
    expect(admin.isTeamMember(team, "member1")).toBe(true);
    expect(admin.isTeamMember(team, "outsider")).toBe(false);
  });
});

describe("borrower-admin — decideInviteOutcome", () => {
  const team = { id: "team1", owners: ["owner1"], members: ["owner1", "m1"] };

  it("compte introuvable → not_found, aucune écriture", () => {
    expect(
      admin.decideInviteOutcome({
        email: "ghost@example.test",
        userId: "",
        team,
        existing: null,
        invitedBy: ACTOR.id,
      }),
    ).toEqual({
      result: "not_found",
      action: "none",
      email: "ghost@example.test",
      fields: null,
    });
  });

  it("membre ou owner de l'équipe → already_member, aucune ligne", () => {
    for (const userId of ["m1", "owner1"]) {
      expect(
        admin.decideInviteOutcome({
          email: `${userId}@example.test`,
          userId,
          team,
          existing: null,
          invitedBy: ACTOR.id,
        }),
      ).toMatchObject({
        result: "already_member",
        action: "none",
        fields: null,
      });
    }
  });

  it("ligne active → already_borrower, aucune écriture", () => {
    expect(
      admin.decideInviteOutcome({
        email: "b@example.test",
        userId: "borrower1",
        team,
        existing: { id: "line1", status: "active" },
        invitedBy: ACTOR.id,
      }),
    ).toMatchObject({
      result: "already_borrower",
      action: "none",
      fields: null,
    });
  });

  it("ligne révoquée → reactivated, champs complets", () => {
    expect(
      admin.decideInviteOutcome({
        email: "b@example.test",
        userId: "borrower1",
        team,
        existing: { id: "line1", status: "revoked" },
        invitedBy: ACTOR.id,
      }),
    ).toEqual({
      result: "reactivated",
      action: "update",
      email: "b@example.test",
      fields: {
        status: "active",
        revokedAt: "",
        revokedBy: "",
        source: "invitation",
        invitedBy: ACTOR.id,
      },
    });
  });

  it("aucune ligne → invited, création active/invitation", () => {
    expect(
      admin.decideInviteOutcome({
        email: "b@example.test",
        userId: "borrower1",
        team,
        existing: null,
        invitedBy: ACTOR.id,
      }),
    ).toEqual({
      result: "invited",
      action: "create",
      email: "b@example.test",
      fields: {
        team: "team1",
        user: "borrower1",
        status: "active",
        source: "invitation",
        invitedBy: ACTOR.id,
      },
    });
  });

  it("buildInviteResponse produit {results: [{email, result}]} défensivement", () => {
    expect(
      admin.buildInviteResponse([
        { email: "a@example.test", result: "invited" },
        { email: "b@example.test", result: "not_found", extra: 1 },
        null,
      ]),
    ).toEqual({
      results: [
        { email: "a@example.test", result: "invited" },
        { email: "b@example.test", result: "not_found" },
        { email: "", result: "" },
      ],
    });
  });
});

describe("borrower-admin — révocation", () => {
  it("validateRevokePayload exige borrowerId", () => {
    expect(admin.validateRevokePayload({ borrowerId: " line1 " })).toEqual({
      ok: true,
      borrowerId: "line1",
    });
    for (const body of [{}, { borrowerId: "  " }, null]) {
      expect(admin.validateRevokePayload(body).ok).toBe(false);
    }
  });

  it("planLineRevoke : active → revoked/revokedAt/revokedBy ; révoquée → noop", () => {
    const nowIso = "2026-12-25T10:00:00.000Z";
    expect(
      admin.planLineRevoke({ status: "active", actor: ACTOR, nowIso }),
    ).toEqual({
      action: "revoke",
      fields: { status: "revoked", revokedAt: nowIso, revokedBy: ACTOR.id },
    });
    expect(
      admin.planLineRevoke({ status: "revoked", actor: ACTOR, nowIso }),
    ).toEqual({ action: "noop", fields: null });
  });

  it("planAskedLoanCancel : canceled, tampon de clôture owner et journal amended fusionné", () => {
    const nowIso = "2026-12-25T10:00:00.000Z";
    const stored = [
      {
        entryId: "entry0000000001",
        at: "2026-12-24T08:00:00.000Z",
        actorId: "borrower1",
        actorName: "Emprunteur",
        action: "amended",
      },
    ];
    const plan = admin.planAskedLoanCancel({
      loan: {
        status: "asked",
        modifications: stored,
        completedAt: "",
        completedById: "",
        completedByName: "",
      },
      actor: ACTOR,
      nowIso,
      entryId: "newentry0000001",
      mergeModifications: trace.mergeModifications,
      decideLoanClosure: trace.decideLoanClosure,
      closureFields: trace.closureFields,
    });

    expect(plan.fields.status).toBe("canceled");
    expect(plan.fields.completedAt).toBe(nowIso);
    expect(plan.fields.completedById).toBe(ACTOR.id);
    expect(plan.fields.completedByName).toBe(ACTOR.name);
    const journal = JSON.parse(plan.fields.modifications);
    expect(journal).toEqual([
      ...stored,
      {
        entryId: "newentry0000001",
        at: nowIso,
        actorId: ACTOR.id,
        actorName: ACTOR.name,
        action: "amended",
      },
    ]);
  });

  it("planAskedLoanCancel exige closureFields injecté", () => {
    expect(() =>
      admin.planAskedLoanCancel({
        loan: { status: "asked", modifications: [] },
        actor: ACTOR,
        nowIso: "2026-12-25T10:00:00.000Z",
        entryId: "newentry0000001",
        mergeModifications: trace.mergeModifications,
        decideLoanClosure: trace.decideLoanClosure,
      }),
    ).toThrow(/closureFields/);
  });

  it("generateEntryId régénère tant que l'entryId est déjà journalisé", () => {
    const sequence = ["taken0000000001", "taken0000000001", "fresh0000000001"];
    let index = 0;
    const generate = () => sequence[index++] ?? "fresh0000000001";
    expect(
      admin.generateEntryId(generate, {
        taken0000000001: true,
      }),
    ).toBe("fresh0000000001");
    expect(index).toBe(3);
  });
});

describe("borrower-admin — projection et unicité", () => {
  it("projectBorrowerLine donne les dix champs exacts", () => {
    const projected = admin.projectBorrowerLine({
      id: "line1",
      team: "team1",
      user: "user1",
      status: "revoked",
      source: "invitation",
      invitedBy: "owner1",
      revokedAt: "2026-12-25 10:00:00.000Z",
      revokedBy: "owner1",
      created: "2026-12-24 09:00:00.000Z",
      updated: "2026-12-25 10:00:00.000Z",
    });
    expect(projected).toEqual({
      id: "line1",
      team: "team1",
      user: "user1",
      status: "revoked",
      source: "invitation",
      invitedBy: "owner1",
      revokedAt: "2026-12-25 10:00:00.000Z",
      revokedBy: "owner1",
      created: "2026-12-24 09:00:00.000Z",
      updated: "2026-12-25 10:00:00.000Z",
    });
    expect(admin.projectBorrowerLine(null)).toEqual({
      id: "",
      team: "",
      user: "",
      status: "",
      source: "",
      invitedBy: "",
      revokedAt: "",
      revokedBy: "",
      created: "",
      updated: "",
    });
  });

  it("isUniqueViolation reconnaît validation_not_unique / must be unique / UNIQUE constraint", () => {
    expect(admin.isUniqueViolation("validation_not_unique")).toBe(true);
    expect(admin.isUniqueViolation(new Error("Value must be unique."))).toBe(
      true,
    );
    expect(admin.isUniqueViolation("UNIQUE constraint failed")).toBe(true);
    expect(admin.isUniqueViolation(new Error("autre erreur"))).toBe(false);
    expect(admin.isUniqueViolation(null)).toBe(false);
  });
});

/**
 * Cohérence du schéma des collections emprunteur (`team_borrowers`,
 * `team_borrower_settings`), du durcissement `materiel_loan` et des hooks
 * associés, sur l'état FINAL des migrations rejouées dans un `vm` avec un app
 * factice (même patron que `team-contact-requests-schema-coherence.test.ts`) :
 * aucune base, aucun serveur.
 */

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { applyMigrations, MIGRATIONS_DIR } from "./harness/migrations-harness";

const HOOKS_DIR = fileURLToPath(
  new URL("../../../../../pocketbase/pb_hooks/", import.meta.url),
);
const hookSource = (name: string) =>
  readFileSync(`${HOOKS_DIR}${name}`, "utf8");

describe("materiel_loan — règles API durcies", () => {
  const app = applyMigrations();
  const loans = app.findCollectionByNameOrId("materiel_loan");

  it("list/view/update/delete : équipe propriétaire seule", () => {
    const hardened =
      '@request.auth.id != "" && ownerId.members ~ @request.auth.id';
    expect(loans.listRule).toBe(hardened);
    expect(loans.viewRule).toBe(hardened);
    expect(loans.updateRule).toBe(hardened);
    expect(loans.deleteRule).toBe(hardened);
  });

  it("create : membre propriétaire ou forme grossière asked (le hook tranche)", () => {
    expect(loans.createRule).toBe(
      '@request.auth.id != "" && (@request.body.ownerId.members ~ @request.auth.id || @request.body.status = "asked")',
    );
  });

  it("aucun droit implicite historique ne subsiste", () => {
    const all = [
      loans.listRule,
      loans.viewRule,
      loans.updateRule,
      loans.deleteRule,
      loans.createRule,
    ].join("\n");
    expect(all).not.toContain("borrowerUser = @request.auth.id");
    expect(all).not.toContain("createdBy = @request.auth.id");
    expect(all).not.toContain("responsibleId = @request.auth.id");
  });

  it("la migration de durcissement précède celle des collections", () => {
    const files = readdirSync(MIGRATIONS_DIR)
      .filter((file) => file.endsWith(".js"))
      .sort();
    const hardening = files.indexOf(
      "1797800700_materiel_loan_rules_hardening.js",
    );
    const collections = files.indexOf("1797800800_team_borrowers.js");
    expect(hardening).toBeGreaterThanOrEqual(0);
    expect(collections).toBeGreaterThan(hardening);
  });
});

describe("team_borrowers — cohérence du schéma", () => {
  const app = applyMigrations();
  const borrowers = app.findCollectionByNameOrId("team_borrowers");

  it("règles API : lecture owners, écritures null (routes serveur seules)", () => {
    expect(borrowers.listRule).toBe(
      '@request.auth.id != "" && team.owners ~ @request.auth.id',
    );
    expect(borrowers.viewRule).toBe(
      '@request.auth.id != "" && team.owners ~ @request.auth.id',
    );
    expect(borrowers.createRule).toBeNull();
    expect(borrowers.updateRule).toBeNull();
    expect(borrowers.deleteRule).toBeNull();
  });

  it("index unique composite (team, user)", () => {
    const indexes = ((borrowers.indexes as string[] | undefined) || []).join(
      "\n",
    );
    expect(indexes).toContain(
      "CREATE UNIQUE INDEX `idx_team_borrowers_team_user` ON `team_borrowers` (`team`, `user`)",
    );
  });

  it("champs du contrat : relations, statuts et dates système", () => {
    const team = borrowers.fields.getByName("team");
    expect(team.type).toBe("relation");
    expect(team.collectionId).toBe("pbc_1568971955");
    expect(team.maxSelect).toBe(1);
    expect(team.required).toBe(true);

    const user = borrowers.fields.getByName("user");
    expect(user.type).toBe("relation");
    expect(user.collectionId).toBe("_pb_users_auth_");
    expect(user.maxSelect).toBe(1);
    expect(user.required).toBe(true);
    expect(user.cascadeDelete).toBe(false);

    const status = borrowers.fields.getByName("status");
    expect(status.type).toBe("select");
    expect(status.required).toBe(true);
    expect(status.maxSelect).toBe(1);
    expect(status.values).toEqual(["active", "revoked"]);

    const source = borrowers.fields.getByName("source");
    expect(source.type).toBe("select");
    expect(source.required).toBe(true);
    expect(source.maxSelect).toBe(1);
    expect(source.values).toEqual(["link", "invitation"]);

    const invitedBy = borrowers.fields.getByName("invitedBy");
    expect(invitedBy.type).toBe("relation");
    expect(invitedBy.collectionId).toBe("_pb_users_auth_");
    expect(invitedBy.required).toBe(false);
    expect(invitedBy.cascadeDelete).toBe(false);

    const revokedAt = borrowers.fields.getByName("revokedAt");
    expect(revokedAt.type).toBe("date");
    expect(revokedAt.required).toBe(false);

    const revokedBy = borrowers.fields.getByName("revokedBy");
    expect(revokedBy.type).toBe("relation");
    expect(revokedBy.collectionId).toBe("_pb_users_auth_");
    expect(revokedBy.required).toBe(false);
    expect(revokedBy.cascadeDelete).toBe(false);

    const created = borrowers.fields.getByName("created");
    expect(created.type).toBe("autodate");
    expect(created.onCreate).toBe(true);
    expect(created.onUpdate).toBe(false);

    const updated = borrowers.fields.getByName("updated");
    expect(updated.type).toBe("autodate");
    expect(updated.onCreate).toBe(true);
    expect(updated.onUpdate).toBe(true);
  });
});

describe("team_borrower_settings — cohérence du schéma", () => {
  const app = applyMigrations();
  const settings = app.findCollectionByNameOrId("team_borrower_settings");

  it("règles API : lecture owners, écritures null", () => {
    expect(settings.listRule).toBe(
      '@request.auth.id != "" && team.owners ~ @request.auth.id',
    );
    expect(settings.viewRule).toBe(
      '@request.auth.id != "" && team.owners ~ @request.auth.id',
    );
    expect(settings.createRule).toBeNull();
    expect(settings.updateRule).toBeNull();
    expect(settings.deleteRule).toBeNull();
  });

  it("index uniques team et token", () => {
    const indexes = ((settings.indexes as string[] | undefined) || []).join(
      "\n",
    );
    expect(indexes).toContain(
      "CREATE UNIQUE INDEX `idx_team_borrower_settings_team` ON `team_borrower_settings` (`team`)",
    );
    expect(indexes).toContain(
      "CREATE UNIQUE INDEX `idx_team_borrower_settings_token` ON `team_borrower_settings` (`token`)",
    );
  });

  it("champs du contrat : jeton, bascules et dates système", () => {
    const team = settings.fields.getByName("team");
    expect(team.type).toBe("relation");
    expect(team.collectionId).toBe("pbc_1568971955");
    expect(team.maxSelect).toBe(1);
    expect(team.required).toBe(true);

    const token = settings.fields.getByName("token");
    expect(token.type).toBe("text");
    expect(token.required).toBe(true);
    expect(token.min).toBe(32);

    const linkEnabled = settings.fields.getByName("linkEnabled");
    expect(linkEnabled.type).toBe("bool");
    expect(linkEnabled.required).toBe(false);

    const allowReturn = settings.fields.getByName("allowBorrowerReturn");
    expect(allowReturn.type).toBe("bool");
    expect(allowReturn.required).toBe(false);

    const rotatedAt = settings.fields.getByName("rotatedAt");
    expect(rotatedAt.type).toBe("date");
    expect(rotatedAt.required).toBe(false);

    const created = settings.fields.getByName("created");
    expect(created.type).toBe("autodate");
    expect(created.onCreate).toBe(true);
    expect(created.onUpdate).toBe(false);

    const updated = settings.fields.getByName("updated");
    expect(updated.type).toBe("autodate");
    expect(updated.onCreate).toBe(true);
    expect(updated.onUpdate).toBe(true);
  });
});

describe("hooks — cascades, invariants et autorité de création", () => {
  it("cascade de suppression d'équipe : purge team_borrowers et team_borrower_settings", () => {
    const source = hookSource("cascade-delete-teams.pb.js");
    expect(source).toContain('"team_borrowers"');
    expect(source).toContain('"team_borrower_settings"');
    expect(source).toContain("team = {:teamId}");
    expect(source).not.toContain("TODO");
  });

  it("suppression de compte : purge les lignes team_borrowers du compte", () => {
    const source = hookSource("account-deletion.pb.js");
    expect(source).toContain('"team_borrowers"');
    expect(source).toContain('"user = {:userId}"');
  });

  it("invariant membre ≠ emprunteur : hooks modèle team_borrowers et teams", () => {
    const source = hookSource("team-borrowers-invariant.pb.js");
    expect(source).toContain('}, "team_borrowers");');
    expect(source).toContain('}, "teams");');
    expect(source).toContain("decideBorrowerLine");
    expect(source).toContain("newlyAddedMembers");
    expect(source).toContain("original()");
  });

  it("hook de création emprunteur : onRecordCreateRequest sur materiel_loan, transactionnel", () => {
    const source = hookSource("borrower-loan-create.pb.js");
    expect(source).toContain("onRecordCreateRequest(");
    expect(source).toContain('}, "materiel_loan");');
    expect(source).toContain("runInTransaction");
    expect(source).toContain("decideBorrowerLoanCreate");
  });

  it("aucune tombstone pour les deux collections hors sync", () => {
    const source = hookSource("tombstones.pb.js");
    expect(source).not.toContain("team_borrower");
  });
});

/**
 * Cohérence des ontologies de groupes entre `users.groupes` et
 * `mailings.groups`, vérifiée sur l'état FINAL des migrations (source de
 * vérité) et sur les types générés.
 *
 * Les migrations sont rejouées dans un `vm` par le harnais partagé
 * (`harness/migrations-harness.ts`) : aucune base, aucun serveur PocketBase.
 * Un changement de choix dans l'Admin UI génère une migration de suivi — ce
 * test échoue si les deux sélecteurs divergent (valeurs ou nombre max) ou si
 * les types générés sont périmés.
 */

import { describe, expect, it } from "vitest";

import {
  MailingsGroupsOptions,
  UsersGroupesOptions,
} from "$lib/types/pb-generated";
import { applyMigrations } from "./harness/migrations-harness";

describe("mailings — cohérence du schéma des groupes", () => {
  const app = applyMigrations();
  const users = app
    .findCollectionByNameOrId("users")
    .fields.getByName("groupes");
  const mailings = app
    .findCollectionByNameOrId("mailings")
    .fields.getByName("groups");

  it("users.groupes et mailings.groupes portent les mêmes choix et la même cardinalité", () => {
    expect(Array.isArray(users.values)).toBe(true);
    expect(users.values && users.values.length).toBeGreaterThan(0);
    expect(users.values).toEqual(mailings.values);
    expect(users.maxSelect).toBe(mailings.maxSelect);
  });

  it("le champ users.groupes reste Hidden et les types générés suivent le schéma", () => {
    expect(users.hidden).toBe(true);
    expect(Object.values(UsersGroupesOptions)).toEqual(users.values);
    expect(Object.values(MailingsGroupsOptions)).toEqual(mailings.values);
  });

  it("les champs au rôle non évident portent un texte d'aide", () => {
    const documented = [
      ["users", "groupes"],
      ["users", "mailingOptOut"],
      ["mailings", "audience"],
      ["mailings", "groups"],
      ["mailings", "status"],
      ["mailings", "dispatched"],
      ["mailings", "dispatchCount"],
      ["mailings", "audienceSnapshot"],
      ["mailings", "results"],
      ["mailings", "lastError"],
    ];
    for (const [collection, field] of documented) {
      const annotated = app
        .findCollectionByNameOrId(collection)
        .fields.getByName(field);
      expect(
        typeof annotated.help === "string" && annotated.help.trim().length > 0,
        `${collection}.${field} sans texte d'aide`,
      ).toBe(true);
    }
  });
});

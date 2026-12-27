/**
 * Coherence du schema `events` — opt-in par equipe (`publicTeams`), miroir
 * `listedPublicly` et quatre champs publics distincts (etat FINAL des
 * migrations rejouees dans un `vm` avec un app factice, meme patron que
 * `team-pages-schema-coherence.test.ts`) : aucune base, aucun serveur.
 */

import { describe, expect, it } from "vitest";
import { applyMigrations } from "./harness/migrations-harness";

describe("events — champs publics optionnels", () => {
  const app = applyMigrations();
  const events = app.findCollectionByNameOrId("events");

  it("ajoute listedPublicly et les quatre champs publics, tous optionnels", () => {
    const listed = events.fields.getByName("listedPublicly");
    expect(listed.type).toBe("bool");
    expect(listed.required).toBe(false);

    const description = events.fields.getByName("publicDescription");
    expect(description.type).toBe("text");
    expect(description.required).toBe(false);
    expect(description.max).toBe(2000);

    const dateStart = events.fields.getByName("publicDateStart");
    expect(dateStart.type).toBe("date");
    expect(dateStart.required).toBe(false);

    const dateEnd = events.fields.getByName("publicDateEnd");
    expect(dateEnd.type).toBe("date");
    expect(dateEnd.required).toBe(false);

    const location = events.fields.getByName("publicLocation");
    expect(location.type).toBe("text");
    expect(location.required).toBe(false);
    expect(location.max).toBe(200);

    const publicTeams = events.fields.getByName("publicTeams");
    expect(publicTeams.type).toBe("json");
    expect(publicTeams.required).toBe(false);
  });

  it("ne modifie aucune regle API d'events", () => {
    expect(events.listRule).toBe(
      '@request.auth.id != "" && (teams.members ?~ @request.auth.id || guestUsers ~ @request.auth.id || createdBy = @request.auth.id)',
    );
    expect(events.viewRule).toBe(
      '@request.auth.id != "" && (teams.members ?~ @request.auth.id || guestUsers ~ @request.auth.id || createdBy = @request.auth.id)',
    );
    expect(events.updateRule).toBe(
      '@request.auth.id != "" && (teams.members ?~ @request.auth.id || guestUsers ~ @request.auth.id || createdBy = @request.auth.id)',
    );
    expect(String(events.createRule)).toContain("@request.body.createdBy");
    expect(String(events.deleteRule)).toContain("createdBy = @request.auth.id");
  });
});

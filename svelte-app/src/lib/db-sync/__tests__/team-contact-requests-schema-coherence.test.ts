/**
 * Coherence du schema `team_contact_requests` (et de la cascade de suppression
 * des equipes) sur l'etat FINAL des migrations, rejouees dans un `vm` avec un
 * app factice (meme patron que `team-pages-schema-coherence.test.ts`) :
 * aucune base, aucun serveur.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { applyMigrations } from "./harness/migrations-harness";

const CASCADE_HOOK = fileURLToPath(
  new URL(
    "../../../../../pocketbase/pb_hooks/cascade-delete-teams.pb.js",
    import.meta.url,
  ),
);

describe("team_contact_requests — coherence du schema", () => {
  const app = applyMigrations();
  const requests = app.findCollectionByNameOrId("team_contact_requests");

  it("regles API : lecture membres, create null, update partiel garde, delete owners", () => {
    expect(requests.listRule).toBe(
      '@request.auth.id != "" && team.members ~ @request.auth.id',
    );
    expect(requests.viewRule).toBe(
      '@request.auth.id != "" && team.members ~ @request.auth.id',
    );
    expect(requests.createRule).toBeNull();
    expect(requests.deleteRule).toBe(
      '@request.auth.id != "" && team.owners ~ @request.auth.id',
    );

    const updateRule = String(requests.updateRule);
    expect(updateRule).toContain("team.members ~ @request.auth.id");
    expect(updateRule).toContain("@request.body.team:changed = false");
    expect(updateRule).toContain("@request.body.senderName:changed = false");
    expect(updateRule).toContain("@request.body.senderEmail:changed = false");
    expect(updateRule).toContain("@request.body.message:changed = false");
    expect(updateRule).toContain("@request.body.messages:changed = false");
    expect(updateRule).not.toContain("replies");
    expect(updateRule).toContain(
      '@request.body.status = status || (@request.body.status = "read" && status = "new") || (@request.body.status = "archived" && status != "archived")',
    );
  });

  it("index (team, updated) et unique replyToken", () => {
    const indexes = ((requests.indexes as string[] | undefined) || []).join(
      "\n",
    );
    expect(indexes).toContain(
      "CREATE INDEX `idx_team_contact_requests_team_updated` ON `team_contact_requests` (`team`, `updated`)",
    );
    expect(indexes).toContain(
      "CREATE UNIQUE INDEX `idx_team_contact_requests_reply_token` ON `team_contact_requests` (`replyToken`)",
    );
  });

  it("champs du contrat spec § 4.2", () => {
    const team = requests.fields.getByName("team");
    expect(team.type).toBe("relation");
    expect(team.collectionId).toBe("pbc_1568971955");
    expect(team.maxSelect).toBe(1);
    expect(team.required).toBe(true);

    const senderName = requests.fields.getByName("senderName");
    expect(senderName.type).toBe("text");
    expect(senderName.required).toBe(true);
    expect(senderName.max).toBe(100);

    const senderEmail = requests.fields.getByName("senderEmail");
    expect(senderEmail.type).toBe("email");
    expect(senderEmail.required).toBe(true);

    const message = requests.fields.getByName("message");
    expect(message.type).toBe("text");
    expect(message.required).toBe(true);
    expect(message.max).toBe(4000);

    const requestType = requests.fields.getByName("requestType");
    expect(requestType.type).toBe("select");
    expect(requestType.required).toBe(false);
    expect(requestType.maxSelect).toBe(1);
    expect(requestType.values).toEqual(["event", "other"]);

    const eventDate = requests.fields.getByName("eventDate");
    expect(eventDate.type).toBe("date");
    expect(eventDate.required).toBe(false);

    const eventCovers = requests.fields.getByName("eventCovers");
    expect(eventCovers.type).toBe("number");
    expect(eventCovers.required).toBe(false);
    expect(eventCovers.onlyInt).toBe(true);
    expect(eventCovers.min).toBe(0);
    expect(eventCovers.max).toBe(10000);

    const eventLocation = requests.fields.getByName("eventLocation");
    expect(eventLocation.type).toBe("text");
    expect(eventLocation.required).toBe(false);
    expect(eventLocation.max).toBe(200);

    const status = requests.fields.getByName("status");
    expect(status.type).toBe("select");
    expect(status.required).toBe(true);
    expect(status.maxSelect).toBe(1);
    expect(status.values).toEqual(["new", "read", "answered", "archived"]);

    const messages = requests.fields.getByName("messages");
    expect(messages.type).toBe("json");
    expect(messages.required).toBe(false);
    expect(() => requests.fields.getByName("replies")).toThrow(
      /Champ introuvable: replies/,
    );

    const subject = requests.fields.getByName("subject");
    expect(subject.type).toBe("text");
    expect(subject.required).toBe(false);
    expect(subject.max).toBe(150);

    const replyToken = requests.fields.getByName("replyToken");
    expect(replyToken.type).toBe("text");
    expect(replyToken.required).toBe(false);
    expect(replyToken.hidden).toBe(true);

    const created = requests.fields.getByName("created");
    expect(created.type).toBe("autodate");
    expect(created.onCreate).toBe(true);
    expect(created.onUpdate).toBe(false);

    const updated = requests.fields.getByName("updated");
    expect(updated.type).toBe("autodate");
    expect(updated.onCreate).toBe(true);
    expect(updated.onUpdate).toBe(true);
  });

  it("la cascade de suppression des equipes purge team_contact_requests", () => {
    const source = readFileSync(CASCADE_HOOK, "utf8");
    expect(source).toContain('"team_contact_requests"');
    expect(source).toContain("team = {:teamId}");
    expect(source).not.toContain("TODO");
  });
});

describe("users.notifyContactRequests — opt-in des demandes de contact", () => {
  const app = applyMigrations();
  const users = app.findCollectionByNameOrId("users");

  it("champ bool optionnel, absent des enregistrements anterieurs (defaut faux)", () => {
    const field = users.fields.getByName("notifyContactRequests");
    expect(field.type).toBe("bool");
    expect(field.required).toBe(false);
  });
});

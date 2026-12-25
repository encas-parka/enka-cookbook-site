/**
 * Conversation de contact par lien a jeton — parsing du fil, chronologie
 * minimale (aucun corps de message), validation visiteur et view-model.
 * Le test importe les modules reels du JSVM.
 *
 * Les instants sont fixes en UTC et le calcul vise Europe/Paris sans lire le
 * fuseau du processus : ces cas restent verts sous `TZ=UTC` et un fuseau
 * decale (ex. `TZ=Pacific/Kiritimati`).
 */

import { describe, expect, it } from "vitest";

import * as conversationModule from "../../../../../pocketbase/pb_hooks/lib/team-conversation.js";
import * as viewModule from "../../../../../pocketbase/pb_hooks/lib/team-pages-view.js";

interface Message {
  at: string;
  author: "team" | "visitor";
  byName: string;
  body: string;
  emailOk: boolean;
}

const conversation = conversationModule as unknown as {
  VISITOR_REPLY_MAX: number;
  parseMessages: (raw: unknown) => Message[];
  buildTimeline: (record: unknown) => Array<{
    date: string;
    author: "team" | "visitor";
  }>;
  validateVisitorReply: (raw: unknown) => {
    valid: boolean;
    value: string;
    error: string;
  };
};

interface ConversationModel {
  title: string;
  teamName: string;
  subject: string;
  entries: Array<{ dateText: string; authorText: string }>;
  confirmation: boolean;
  confirmationText: string;
  formAction: string;
  values: { body: string };
  errors: Record<string, string>;
  aria: { body: string };
  errorList: string[];
  hasErrors: boolean;
  robots: string;
  associationEmail: string;
}

const view = viewModule as unknown as {
  buildConversationModel: (
    options: Record<string, unknown>,
  ) => ConversationModel;
};

const BASE_ACTION = "/cantines/cantine-du-port/conversation/Jeton123";

function fakeRecord(data: Record<string, unknown>) {
  return {
    getString(name: string) {
      const value = data[name];
      if (value === undefined || value === null) return "";
      return String(value);
    },
  };
}

describe("parseMessages", () => {
  it("lit tableau deja parse, chaine JSON, absence et JSON invalide sans exception", () => {
    const entries = [
      {
        at: "2026-12-24 09:00:00.000Z",
        author: "team",
        byName: "Owner",
        body: "Oui",
        emailOk: true,
      },
    ];
    expect(conversation.parseMessages(entries)).toEqual(entries);
    expect(conversation.parseMessages(JSON.stringify(entries))).toEqual(
      entries,
    );
    expect(conversation.parseMessages("")).toEqual([]);
    expect(conversation.parseMessages(null)).toEqual([]);
    expect(conversation.parseMessages(undefined)).toEqual([]);
    expect(conversation.parseMessages("pas-du-json")).toEqual([]);
    expect(conversation.parseMessages({})).toEqual([]);
    expect(conversation.parseMessages([null, 3, "x"])).toEqual([]);
  });

  it("author absent ou inconnu vaut team, emailOk ne vaut que pour team", () => {
    const parsed = conversation.parseMessages([
      { at: 1, body: "sans auteur" },
      {
        at: "2026-01-01T00:00:00.000Z",
        author: "visitor",
        byName: "",
        body: "visiteur",
        emailOk: true,
      },
      {
        at: "2026-01-02T00:00:00.000Z",
        author: "inconnu",
        byName: 42,
        body: null,
        emailOk: "true",
      },
      {
        at: "2026-01-03T00:00:00.000Z",
        author: "team",
        emailOk: true,
      },
    ]);

    expect(parsed).toEqual([
      {
        at: "1",
        author: "team",
        byName: "",
        body: "sans auteur",
        emailOk: false,
      },
      {
        at: "2026-01-01T00:00:00.000Z",
        author: "visitor",
        byName: "",
        body: "visiteur",
        emailOk: false,
      },
      {
        at: "2026-01-02T00:00:00.000Z",
        author: "team",
        byName: "42",
        body: "",
        emailOk: false,
      },
      {
        at: "2026-01-03T00:00:00.000Z",
        author: "team",
        byName: "",
        body: "",
        emailOk: true,
      },
    ]);
  });
});

describe("buildTimeline — chronologie minimale", () => {
  it("premiere entree = created (visiteur), puis chaque message avec son auteur", () => {
    const record = fakeRecord({
      created: "2026-12-20 10:00:00.000Z",
      messages: JSON.stringify([
        {
          at: "2026-12-21 09:00:00.000Z",
          author: "team",
          byName: "Membre Secret",
          body: "Contenu secret equipe",
          emailOk: true,
        },
        {
          at: "2026-12-22 12:00:00.000Z",
          author: "visitor",
          byName: "",
          body: "Contenu secret visiteur",
          emailOk: false,
        },
      ]),
    });

    const timeline = conversation.buildTimeline(record);
    expect(timeline).toEqual([
      { date: "2026-12-20 10:00:00.000Z", author: "visitor" },
      { date: "2026-12-21 09:00:00.000Z", author: "team" },
      { date: "2026-12-22 12:00:00.000Z", author: "visitor" },
    ]);
    const serialized = JSON.stringify(timeline);
    expect(serialized).not.toContain("Contenu secret");
    expect(serialized).not.toContain("Membre Secret");
    expect(serialized).not.toContain("body");
    expect(serialized).not.toContain("byName");
    for (const entry of timeline) {
      expect(Object.keys(entry).sort()).toEqual(["author", "date"]);
    }
  });
});

describe("validateVisitorReply — corps 1..2000", () => {
  it("refuse vide ou espaces, normalise CRLF et trim", () => {
    for (const raw of [undefined, null, "", "   ", "\r\n\t "]) {
      const result = conversation.validateVisitorReply(raw);
      expect(result.valid, String(raw)).toBe(false);
      expect(result.value).toBe("");
      expect(result.error).toBe("Écrivez votre réponse.");
    }

    const ok = conversation.validateVisitorReply("  Bonjour\r\nligne 2 \r ");
    expect(ok.valid).toBe(true);
    expect(ok.value).toBe("Bonjour\nligne 2");
    expect(ok.error).toBe("");
  });

  it("borne a 2000 caracteres", () => {
    const atLimit = conversation.validateVisitorReply(
      "x".repeat(conversation.VISITOR_REPLY_MAX),
    );
    expect(conversation.VISITOR_REPLY_MAX).toBe(2000);
    expect(atLimit.valid).toBe(true);
    expect(atLimit.value).toHaveLength(2000);

    const tooLong = conversation.validateVisitorReply(
      "x".repeat(conversation.VISITOR_REPLY_MAX + 1),
    );
    expect(tooLong.valid).toBe(false);
    expect(tooLong.error).toContain("2000");
    expect(tooLong.value).toHaveLength(2001);
  });
});

describe("buildConversationModel — page minimale du lien", () => {
  it("expose titre, equipe, objet, chronologie date/canal et formulaire", () => {
    const model = view.buildConversationModel({
      page: { name: "Cantine du Port" },
      subject: "Fête de quartier",
      timeline: [
        { date: "2026-12-20 10:00:00.000Z", author: "visitor" },
        { date: "2026-12-21 09:00:00.000Z", author: "team" },
        { date: "2026-12-22 12:00:00.000Z", author: "visitor" },
      ],
      confirmation: false,
      associationEmail: "contact@enka.test",
      formAction: BASE_ACTION,
      form: { values: { body: "" }, errors: {} },
    });

    expect(model.title).toBe(
      "Conversation avec Cantine du Port | Enka Cookbook",
    );
    expect(model.teamName).toBe("Cantine du Port");
    expect(model.subject).toBe("Fête de quartier");
    expect(model.robots).toBe("noindex");
    expect(model.formAction).toBe(BASE_ACTION);
    expect(model.entries).toEqual([
      { dateText: "20 décembre 2026", authorText: "Votre message" },
      {
        dateText: "21 décembre 2026",
        authorText: "Réponse de l'équipe (envoyée par email)",
      },
      {
        dateText: "22 décembre 2026",
        authorText: "Votre message (envoyé depuis cette page)",
      },
    ]);
    expect(model.confirmation).toBe(false);
    expect(model.confirmationText).toBe("");
    expect(model.values).toEqual({ body: "" });
    expect(model.errors).toEqual({});
    expect(model.errorList).toEqual([]);
    expect(model.hasErrors).toBe(false);
    expect(model.aria).toEqual({ body: "body-hint" });
  });

  it("ne recopie aucun corps, nom, email ni champ interne du visiteur", () => {
    const record = fakeRecord({
      created: "2026-12-20 10:00:00.000Z",
      senderName: "Nom Visiteur Secret",
      senderEmail: "visiteur.secret@example.test",
      subject: "Objet public",
      messages: JSON.stringify([
        {
          at: "2026-12-21 09:00:00.000Z",
          author: "team",
          byName: "Membre Equipe",
          body: "Corps equipe confidentiel",
          emailOk: true,
        },
        {
          at: "2026-12-22 12:00:00.000Z",
          author: "visitor",
          byName: "Nom Visiteur Secret",
          body: "Corps visiteur confidentiel",
          emailOk: false,
        },
      ]),
    });

    const model = view.buildConversationModel({
      page: { name: "Cantine du Port", contactEmail: "secret-page@enka.test" },
      subject: "Objet public",
      timeline: conversation.buildTimeline(record),
      confirmation: true,
      associationEmail: "contact@enka.test",
      formAction: BASE_ACTION,
      form: { values: { body: "" }, errors: {} },
    });

    const serialized = JSON.stringify(model);
    expect(serialized).not.toContain("Nom Visiteur Secret");
    expect(serialized).not.toContain("visiteur.secret@example.test");
    expect(serialized).not.toContain("Corps equipe confidentiel");
    expect(serialized).not.toContain("Corps visiteur confidentiel");
    expect(serialized).not.toContain("Membre Equipe");
    expect(serialized).not.toContain("secret-page@enka.test");
    expect(serialized).not.toContain("byName");
    for (const entry of model.entries) {
      expect(Object.keys(entry).sort()).toEqual(["authorText", "dateText"]);
    }
    expect(model.confirmation).toBe(true);
    expect(model.confirmationText).toBe(
      "Votre réponse a bien été envoyée à l'équipe.",
    );
  });

  it("sans nom d'equipe : titre et entete generiques, objet vide omis", () => {
    const model = view.buildConversationModel({
      page: { name: "   " },
      subject: "",
      timeline: [],
      associationEmail: "contact@enka.test",
      formAction: BASE_ACTION,
    });
    expect(model.title).toBe("Conversation | Enka Cookbook");
    expect(model.teamName).toBe("");
    expect(model.subject).toBe("");
    expect(model.entries).toEqual([]);
  });

  it("journee locale Europe/Paris (hiver +1, ete +2) sans fuseau processus", () => {
    const entries = [
      { date: "2026-12-24 09:00:00.000Z", author: "visitor" },
      { date: "2026-12-24 23:30:00.000Z", author: "team" },
      { date: "2026-07-01 22:30:00.000Z", author: "team" },
      { date: "pas-une-date", author: "team" },
    ];
    const model = view.buildConversationModel({
      page: { name: "Cantine" },
      timeline: entries,
      associationEmail: "contact@enka.test",
      formAction: BASE_ACTION,
    });
    expect(model.entries.map((entry) => entry.dateText)).toEqual([
      "24 décembre 2026",
      "25 décembre 2026",
      "2 juillet 2026",
      "",
    ]);
  });

  it("erreur de formulaire : valeur conservee, resume et aria", () => {
    const model = view.buildConversationModel({
      page: { name: "Cantine du Port" },
      timeline: [],
      associationEmail: "contact@enka.test",
      formAction: BASE_ACTION,
      form: {
        values: { body: "x".repeat(2001) },
        errors: { body: "La réponse ne doit pas dépasser 2000 caractères." },
      },
    });

    expect(model.values.body).toBe("x".repeat(2001));
    expect(model.errors).toEqual({
      body: "La réponse ne doit pas dépasser 2000 caractères.",
    });
    expect(model.errorList).toEqual([
      "La réponse ne doit pas dépasser 2000 caractères.",
    ]);
    expect(model.hasErrors).toBe(true);
    expect(model.aria).toEqual({ body: "body-error body-hint" });
  });
});

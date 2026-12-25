/**
 * Notification d'une nouvelle demande de contact — destinataires, dedoublonnage,
 * dry-run, echec best-effort et contenu de l'email (import direct des libs).
 */

import { describe, expect, it } from "vitest";

import * as notificationsModule from "../../../../../pocketbase/pb_hooks/lib/contact-notifications.js";
import * as templatesModule from "../../../../../pocketbase/pb_hooks/lib/email-templates.js";

interface Recipient {
  userId: string;
  email: string;
}

interface NotificationResult {
  ok: boolean;
  skipped: string;
  dryRun: boolean;
  recipients: Recipient[];
  sent: number;
  failed: number;
  error: string;
}

const notifications = notificationsModule as unknown as {
  DRY_RUN_PREFIX: string;
  collectRecipientUserIds: (team: Record<string, unknown>) => string[];
  collectRecipientEmails: (options: {
    app: unknown;
    team: unknown;
  }) => Recipient[];
  notifyNewContactRequest: (
    options: Record<string, unknown>,
  ) => NotificationResult;
  notifyContactVisitorReply: (
    options: Record<string, unknown>,
  ) => NotificationResult;
};

const templates = templatesModule as unknown as {
  buildContactRequestEmail: (options: Record<string, unknown>) => {
    subject: string;
    html: string;
  };
};

interface FakeRecord {
  id: string;
  getString: (name: string) => string;
  getStringSlice: (name: string) => string[];
  getBool: (name: string) => boolean;
}

function fakeRecord(data: Record<string, unknown>): FakeRecord {
  return {
    id: String(data.id ?? ""),
    getString(name: string) {
      const value = data[name];
      return value === undefined || value === null ? "" : String(value);
    },
    getStringSlice(name: string) {
      const value = data[name];
      return Array.isArray(value) ? value.map(String) : [];
    },
    getBool(name: string) {
      return data[name] === true;
    },
  };
}

function fakeApp(users: Record<string, Record<string, unknown>>) {
  return {
    findRecordById(collection: string, id: string) {
      if (collection === "users" && users[id]) return fakeRecord(users[id]);
      throw new Error(`record introuvable: ${collection}/${id}`);
    },
  };
}

function fixtures() {
  const users: Record<string, Record<string, unknown>> = {
    u1: { id: "u1", email: "owner1@example.test", name: "Owner One" },
    u2: { id: "u2", email: "owner2@example.test", name: "Owner Two" },
    u3: { id: "u3", email: "member@example.test", name: "Membre" },
  };
  const team = fakeRecord({
    id: "team1",
    name: "Cantine du Port & Cie",
    owners: ["u1", "u2", "u1", "u-absent"],
  });
  const request = fakeRecord({
    id: "req1",
    team: "team1",
    senderName: "Camille Dupont",
    senderEmail: "camille@example.test",
    message: "Bonjour !\n\nPouvez-vous cuisiner samedi ?",
  });
  return { users, team, request };
}

describe("collectRecipientEmails", () => {
  it("owners toujours notifies union membres opt-in, une personne dedoublonnee", () => {
    const users: Record<string, Record<string, unknown>> = {
      u1: { id: "u1", email: "owner1@example.test" },
      u2: {
        id: "u2",
        email: "owner2@example.test",
        notifyContactRequests: true,
      },
      u3: {
        id: "u3",
        email: "member-optin@example.test",
        notifyContactRequests: true,
      },
      u4: {
        id: "u4",
        email: "member-default@example.test",
        notifyContactRequests: false,
      },
      u5: { id: "u5", email: "member-absent@example.test" },
    };
    const team = fakeRecord({
      id: "team1",
      owners: ["u1", "u2", "u2"],
      members: ["u1", "u2", "u3", "u4", "u5", "u-absent"],
    });

    expect(notifications.collectRecipientUserIds(team, fakeApp(users))).toEqual(
      ["u1", "u2", "u3"],
    );
    expect(
      notifications.collectRecipientEmails({
        app: fakeApp(users),
        team,
      }),
    ).toEqual([
      { userId: "u1", email: "owner1@example.test" },
      { userId: "u2", email: "owner2@example.test" },
      { userId: "u3", email: "member-optin@example.test" },
    ]);
  });

  it("sans app, seuls les owners sont retenus", () => {
    const team = fakeRecord({
      id: "team1",
      owners: ["u1"],
      members: ["u1", "u3"],
    });
    expect(notifications.collectRecipientUserIds(team)).toEqual(["u1"]);
  });

  it("resout les owners, dedoublonne par personne et ignore les comptes introuvables", () => {
    const { users, team } = fixtures();
    const recipients = notifications.collectRecipientEmails({
      app: fakeApp(users),
      team,
    });
    expect(recipients).toEqual([
      { userId: "u1", email: "owner1@example.test" },
      { userId: "u2", email: "owner2@example.test" },
    ]);
  });

  it("dedoublonne par email (insensible a la casse) et ignore un compte sans email", () => {
    const users: Record<string, Record<string, unknown>> = {
      u1: { id: "u1", email: "same@example.test" },
      u2: { id: "u2", email: "SAME@example.test" },
      u3: { id: "u3", email: "" },
    };
    const team = fakeRecord({ id: "team1", owners: ["u1", "u2", "u3"] });
    const recipients = notifications.collectRecipientEmails({
      app: fakeApp(users),
      team,
    });
    expect(recipients).toEqual([{ userId: "u1", email: "same@example.test" }]);
  });
});

describe("notifyNewContactRequest", () => {
  it("envoi reel : destinataires owners union membre opt-in, membre sans preference exclu", () => {
    const users: Record<string, Record<string, unknown>> = {
      u1: { id: "u1", email: "owner@example.test" },
      u3: {
        id: "u3",
        email: "member-optin@example.test",
        notifyContactRequests: true,
      },
      u4: {
        id: "u4",
        email: "member-default@example.test",
        notifyContactRequests: false,
      },
    };
    const team = fakeRecord({
      id: "team1",
      name: "Equipe Test",
      owners: ["u1"],
      members: ["u1", "u3", "u4"],
    });
    const request = fakeRecord({
      id: "req1",
      team: "team1",
      senderName: "Camille",
      senderEmail: "camille@example.test",
      message: "Bonjour",
    });
    const sentTo: string[] = [];
    const result = notifications.notifyNewContactRequest({
      app: fakeApp(users),
      team,
      request,
      templates,
      mailer: {
        sendBatch(emails: Array<{ to: string }>) {
          for (const email of emails) sentTo.push(email.to);
          return emails.map((email) => ({ to: email.to, ok: true }));
        },
      },
      baseUrl: "https://enka.test",
      dryRun: false,
      log: () => {},
    });

    expect(result.ok).toBe(true);
    expect(sentTo).toEqual(["owner@example.test", "member-optin@example.test"]);
  });

  it("dry-run : aucun SMTP, succes simule loge, destinataires owners", () => {
    const { users, team, request } = fixtures();
    const logs: string[] = [];
    let mailerCalls = 0;
    const result = notifications.notifyNewContactRequest({
      app: fakeApp(users),
      team,
      request,
      templates,
      mailer: {
        sendBatch() {
          mailerCalls += 1;
          return [];
        },
      },
      baseUrl: "https://enka.test",
      dryRun: true,
      log: (message: string) => logs.push(message),
    });

    expect(mailerCalls).toBe(0);
    expect(result.ok).toBe(true);
    expect(result.dryRun).toBe(true);
    expect(result.sent).toBe(2);
    expect(result.recipients.map((r) => r.email)).toEqual([
      "owner1@example.test",
      "owner2@example.test",
    ]);
    const dryLog = logs.find((line) =>
      line.includes(notifications.DRY_RUN_PREFIX),
    );
    expect(dryLog).toBeTruthy();
    expect(dryLog).toContain("req1");
    expect(dryLog).toContain("owner1@example.test");
    expect(dryLog).not.toContain("member@example.test");
  });

  it("envoi reel : un lot BCC unique, contenu identique, lien tableau de bord", () => {
    const { users, team, request } = fixtures();
    const sent: Array<{ to: string; subject: string; html: string }> = [];
    const logs: string[] = [];
    const result = notifications.notifyNewContactRequest({
      app: fakeApp(users),
      team,
      request,
      templates,
      mailer: {
        sendBatch(
          emails: Array<{ to: string; subject: string; html: string }>,
        ) {
          for (const email of emails) sent.push(email);
          return emails.map((email) => ({ to: email.to, ok: true }));
        },
      },
      baseUrl: "https://enka.test",
      dryRun: false,
      log: (message: string) => logs.push(message),
    });

    expect(result.ok).toBe(true);
    expect(result.sent).toBe(2);
    expect(result.failed).toBe(0);
    expect(sent.map((email) => email.to)).toEqual([
      "owner1@example.test",
      "owner2@example.test",
    ]);
    expect(sent[0]!.subject).toBe(
      "Nouvelle demande de contact — Cantine du Port & Cie",
    );
    expect(sent[0]!.html).toBe(sent[1]!.html);
    expect(sent[0]!.html).toContain(
      "https://enka.test/dashboard/teams/team1/contact/req1",
    );
    expect(sent[0]!.html).toContain("répondre depuis le tableau de bord");
    expect(sent[0]!.html).toContain("Camille Dupont");
    expect(logs).toEqual([]);
  });

  it("base URL absente : notification sautee avec log, aucun envoi", () => {
    const { users, team, request } = fixtures();
    const logs: string[] = [];
    let mailerCalls = 0;
    const result = notifications.notifyNewContactRequest({
      app: fakeApp(users),
      team,
      request,
      templates,
      mailer: {
        sendBatch() {
          mailerCalls += 1;
          return [];
        },
      },
      baseUrl: "",
      dryRun: false,
      log: (message: string) => logs.push(message),
    });

    expect(mailerCalls).toBe(0);
    expect(result.ok).toBe(false);
    expect(result.skipped).toBe("base-url");
    expect(logs.some((line) => line.includes("ENKA_BASE_URL"))).toBe(true);
  });

  it("aucun destinataire : saut logue, aucun envoi", () => {
    const users: Record<string, Record<string, unknown>> = {};
    const team = fakeRecord({ id: "team1", owners: [] });
    const { request } = fixtures();
    const logs: string[] = [];
    const result = notifications.notifyNewContactRequest({
      app: fakeApp(users),
      team,
      request,
      templates,
      mailer: {
        sendBatch() {
          throw new Error("ne doit pas etre appele");
        },
      },
      baseUrl: "https://enka.test",
      dryRun: false,
      log: (message: string) => logs.push(message),
    });

    expect(result.ok).toBe(false);
    expect(result.skipped).toBe("no-recipients");
    expect(logs.length).toBe(1);
  });

  it("echec du mailer (ok false ou exception) : best-effort, aucune exception", () => {
    const { users, team, request } = fixtures();
    const partial = notifications.notifyNewContactRequest({
      app: fakeApp(users),
      team,
      request,
      templates,
      mailer: {
        sendBatch(emails: Array<{ to: string }>) {
          return emails.map((email, index) => ({
            to: email.to,
            ok: index === 0,
            error: index === 0 ? undefined : "refus factice",
          }));
        },
      },
      baseUrl: "https://enka.test",
      dryRun: false,
    });
    expect(partial.ok).toBe(false);
    expect(partial.sent).toBe(1);
    expect(partial.failed).toBe(1);

    const logs: string[] = [];
    const thrown = notifications.notifyNewContactRequest({
      app: fakeApp(users),
      team,
      request,
      templates,
      mailer: {
        sendBatch() {
          throw new Error("SMTP indisponible");
        },
      },
      baseUrl: "https://enka.test",
      dryRun: false,
      log: (message: string) => logs.push(message),
    });
    expect(thrown.ok).toBe(false);
    expect(thrown.failed).toBe(2);
    expect(thrown.error).toContain("SMTP indisponible");
    expect(logs.some((line) => line.includes("SMTP indisponible"))).toBe(true);
  });

  it("proposition d'événement : les champs événement de la demande nourrissent la notification", () => {
    const { users, team } = fixtures();
    const request = fakeRecord({
      id: "req-event",
      team: "team1",
      senderName: "Camille",
      senderEmail: "camille@example.test",
      message: "Proposition de cantine",
      requestType: "event",
      eventDate: "2026-06-20 00:00:00.000Z",
      eventCovers: 40,
      eventLocation: "Salle <b>des fêtes</b>",
    });
    const sent: Array<{ subject: string; html: string }> = [];
    const result = notifications.notifyNewContactRequest({
      app: fakeApp(users),
      team,
      request,
      templates,
      mailer: {
        sendBatch(emails: Array<{ subject: string; html: string }>) {
          for (const email of emails) sent.push(email);
          return emails.map((email) => ({
            to: "owner@example.test",
            ok: true,
          }));
        },
      },
      baseUrl: "https://enka.test",
      dryRun: false,
      log: () => {},
    });

    expect(result.ok).toBe(true);
    expect(sent).toHaveLength(2);
    expect(sent[0]!.html).toContain("Proposition d&#039;événement");
    expect(sent[0]!.html).toContain("20/06/2026");
    expect(sent[0]!.html).toContain("Couverts : <strong>40</strong>");
    expect(sent[0]!.html).toContain(
      "Lieu : <strong>Salle &lt;b&gt;des fêtes&lt;/b&gt;</strong>",
    );
  });

  it("template en echec : saut propre, aucun envoi", () => {
    const { users, team, request } = fixtures();
    const logs: string[] = [];
    const result = notifications.notifyNewContactRequest({
      app: fakeApp(users),
      team,
      request,
      templates: {
        buildContactRequestEmail() {
          throw new Error("baseUrl manquant");
        },
      },
      mailer: {
        sendBatch() {
          throw new Error("ne doit pas etre appele");
        },
      },
      baseUrl: "https://enka.test",
      dryRun: false,
      log: (message: string) => logs.push(message),
    });
    expect(result.ok).toBe(false);
    expect(result.skipped).toBe("template");
    expect(logs.some((line) => line.includes("template"))).toBe(true);
  });
});

describe("buildContactRequestEmail", () => {
  it("echappe les donnees du visiteur et de l'equipe, lien absolu et mention de reponse", () => {
    const { subject, html } = templates.buildContactRequestEmail({
      teamName: `<script>alert("team")</script> & Cie`,
      senderName: `<img src=x onerror=alert(1)> Camille`,
      senderEmail: `camille+"x"@example.test`,
      message: `<b>Bonjour</b>\n<script>alert("msg")</script>`,
      teamId: "team1",
      requestId: "req1",
      baseUrl: "https://enka.test/",
    });

    expect(subject).toContain("<script>");
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<b>Bonjour</b>");
    expect(html).toContain(
      "&lt;script&gt;alert(&quot;msg&quot;)&lt;/script&gt;",
    );
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt; Camille");
    expect(html).toContain("&lt;b&gt;Bonjour&lt;/b&gt;");
    expect(html).toContain(
      "https://enka.test/dashboard/teams/team1/contact/req1",
    );
    expect(html).not.toContain("https://enka.test//dashboard");
    expect(html).toContain("répondre depuis le tableau de bord");
  });

  it("proposition d'événement : type, date, couverts et lieu annoncés, tout échappé", () => {
    const { subject, html } = templates.buildContactRequestEmail({
      teamName: "Les Marmitons",
      senderName: "Camille",
      senderEmail: "camille@example.test",
      message: "Bonjour",
      requestType: "event",
      eventDate: "2026-06-20 00:00:00.000Z",
      eventCovers: 40,
      eventLocation: `<b>Salle</b> & <img src=x onerror=alert(1)>`,
      teamId: "team1",
      requestId: "req1",
      baseUrl: "https://enka.test",
    });

    expect(subject).toBe("Nouvelle demande de contact — Les Marmitons");
    expect(html).toContain("Proposition d&#039;événement");
    expect(html).toContain("Date de l'événement");
    expect(html).toContain("20/06/2026");
    expect(html).toContain("Couverts : <strong>40</strong>");
    expect(html).toContain(
      "Lieu : <strong>&lt;b&gt;Salle&lt;/b&gt; &amp; &lt;img src=x onerror=alert(1)&gt;</strong>",
    );
    expect(html).not.toContain("<b>Salle</b>");
    expect(html).not.toContain("<img src=x");
  });

  it("autre demande : type affiché sans bloc événement", () => {
    const { html } = templates.buildContactRequestEmail({
      teamName: "Les Marmitons",
      senderName: "Camille",
      senderEmail: "camille@example.test",
      message: "Question",
      requestType: "other",
      eventDate: "2026-06-20",
      eventCovers: 40,
      eventLocation: "Salle des fêtes",
      teamId: "team1",
      requestId: "req1",
      baseUrl: "https://enka.test",
    });

    expect(html).toContain("Type : <strong>Autre demande</strong>");
    expect(html).not.toContain("Date de l");
    expect(html).not.toContain("Couverts :");
    expect(html).not.toContain("Salle des fêtes");
  });

  it("exige une base URL (echec ferme)", () => {
    expect(() =>
      templates.buildContactRequestEmail({
        teamName: "Cantine",
        senderName: "Camille",
        senderEmail: "camille@example.test",
        message: "Bonjour",
        teamId: "team1",
        requestId: "req1",
        baseUrl: "",
      }),
    ).toThrow(/baseUrl/);
  });
});

describe("notifyNewContactRequest — objet transmis", () => {
  it("transmet l'objet de la demande au template (sujet et ligne du corps)", () => {
    const { users, team } = fixtures();
    const request = fakeRecord({
      id: "req-subject",
      team: "team1",
      senderName: "Camille",
      senderEmail: "camille@example.test",
      subject: "Fête de quartier",
      message: "Bonjour",
    });
    const sent: Array<{ subject: string; html: string }> = [];
    const result = notifications.notifyNewContactRequest({
      app: fakeApp(users),
      team,
      request,
      templates,
      mailer: {
        sendBatch(emails: Array<{ subject: string; html: string }>) {
          for (const email of emails) sent.push(email);
          return emails.map((email) => ({
            to: "owner@example.test",
            ok: true,
          }));
        },
      },
      baseUrl: "https://enka.test",
      dryRun: false,
      log: () => {},
    });

    expect(result.ok).toBe(true);
    expect(sent[0]!.subject).toBe(
      "Cantine du Port & Cie - contact : Fête de quartier",
    );
    expect(sent[0]!.html).toContain(
      "Objet : <strong>Fête de quartier</strong>",
    );
  });
});

describe("notifyContactVisitorReply", () => {
  it("envoi reel : owners union membre opt-in, contenu echappe, lien dashboard", () => {
    const users: Record<string, Record<string, unknown>> = {
      u1: { id: "u1", email: "owner@example.test" },
      u3: {
        id: "u3",
        email: "member-optin@example.test",
        notifyContactRequests: true,
      },
      u4: {
        id: "u4",
        email: "member-default@example.test",
        notifyContactRequests: false,
      },
    };
    const team = fakeRecord({
      id: "team1",
      name: "Equipe Test",
      owners: ["u1"],
      members: ["u1", "u3", "u4"],
    });
    const request = fakeRecord({
      id: "req1",
      team: "team1",
      senderName: "Camille <b>&</b>",
      subject: "Fête <script>",
    });
    const sent: Array<{ to: string; subject: string; html: string }> = [];
    const result = notifications.notifyContactVisitorReply({
      app: fakeApp(users),
      team,
      request,
      body: "Réponse du visiteur\n<script>alert(1)</script>",
      templates,
      mailer: {
        sendBatch(
          emails: Array<{ to: string; subject: string; html: string }>,
        ) {
          for (const email of emails) sent.push(email);
          return emails.map((email) => ({ to: email.to, ok: true }));
        },
      },
      baseUrl: "https://enka.test",
      dryRun: false,
      log: () => {},
    });

    expect(result.ok).toBe(true);
    expect(result.sent).toBe(2);
    expect(result.failed).toBe(0);
    expect(sent.map((email) => email.to)).toEqual([
      "owner@example.test",
      "member-optin@example.test",
    ]);
    expect(sent[0]!.subject).toBe("Equipe Test - contact : Fête <script>");
    expect(sent[0]!.html).toBe(sent[1]!.html);
    expect(sent[0]!.html).toContain("Le visiteur a répondu");
    expect(sent[0]!.html).toContain(
      "https://enka.test/dashboard/teams/team1/contact/req1",
    );
    expect(sent[0]!.html).toContain("Camille &lt;b&gt;&amp;&lt;/b&gt;");
    expect(sent[0]!.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(sent[0]!.html).not.toContain("<script>alert(1)");
  });

  it("dry-run : aucun SMTP, succes simule loge, destinataires owners", () => {
    const { users, team, request } = fixtures();
    const logs: string[] = [];
    let mailerCalls = 0;
    const result = notifications.notifyContactVisitorReply({
      app: fakeApp(users),
      team,
      request,
      body: "Bonjour",
      templates,
      mailer: {
        sendBatch() {
          mailerCalls += 1;
          return [];
        },
      },
      baseUrl: "https://enka.test",
      dryRun: true,
      log: (message: string) => logs.push(message),
    });

    expect(mailerCalls).toBe(0);
    expect(result.ok).toBe(true);
    expect(result.dryRun).toBe(true);
    expect(result.sent).toBe(2);
    const dryLog = logs.find((line) =>
      line.includes(notifications.DRY_RUN_PREFIX),
    );
    expect(dryLog).toBeTruthy();
    expect(dryLog).toContain("req1");
    expect(dryLog).toContain("owner1@example.test");
    expect(dryLog).not.toContain("member@example.test");
  });

  it("base URL absente : notification sautee avec log, aucun envoi", () => {
    const { users, team, request } = fixtures();
    const logs: string[] = [];
    let mailerCalls = 0;
    const result = notifications.notifyContactVisitorReply({
      app: fakeApp(users),
      team,
      request,
      body: "Bonjour",
      templates,
      mailer: {
        sendBatch() {
          mailerCalls += 1;
          return [];
        },
      },
      baseUrl: "",
      dryRun: false,
      log: (message: string) => logs.push(message),
    });

    expect(mailerCalls).toBe(0);
    expect(result.ok).toBe(false);
    expect(result.skipped).toBe("base-url");
    expect(logs.some((line) => line.includes("ENKA_BASE_URL"))).toBe(true);
  });

  it("aucun destinataire ou template en echec : saut propre", () => {
    const { team, request } = fixtures();
    const noRecipients = notifications.notifyContactVisitorReply({
      app: fakeApp({}),
      team: fakeRecord({ id: "team1", owners: [] }),
      request,
      body: "Bonjour",
      templates,
      mailer: {
        sendBatch() {
          throw new Error("ne doit pas etre appele");
        },
      },
      baseUrl: "https://enka.test",
      dryRun: false,
      log: () => {},
    });
    expect(noRecipients.skipped).toBe("no-recipients");

    const templateError = notifications.notifyContactVisitorReply({
      app: fakeApp({
        u1: { id: "u1", email: "owner@example.test" },
      }),
      team,
      request,
      body: "Bonjour",
      templates: {
        buildContactVisitorReplyNotificationEmail() {
          throw new Error("template casse");
        },
      },
      mailer: {
        sendBatch() {
          throw new Error("ne doit pas etre appele");
        },
      },
      baseUrl: "https://enka.test",
      dryRun: false,
      log: () => {},
    });
    expect(templateError.skipped).toBe("template");
  });
});

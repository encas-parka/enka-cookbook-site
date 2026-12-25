/**
 * Notifications email des Emprunteurs d'equipe — destinataires owners
 * dedoublonnes, dry-run, saut motive (baseUrl vide, aucun destinataire),
 * echec mailer avale (fail-open), contenu sans email d'autrui et liens exacts
 * (import direct des libs serveur).
 */

import { describe, expect, it } from "vitest";

import * as notificationsModule from "../../../../../pocketbase/pb_hooks/lib/borrower-notifications.js";
import * as templatesModule from "../../../../../pocketbase/pb_hooks/lib/email-templates.js";

interface Recipient {
  userId: string;
  email: string;
}

interface NotificationResult {
  ok: boolean;
  kind: string;
  skipped: string;
  dryRun: boolean;
  recipients: Recipient[];
  sent: number;
  failed: number;
  error: string;
}

interface BuiltEmail {
  subject: string;
  html: string;
  link: string;
}

const notifications = notificationsModule as unknown as {
  DRY_RUN_PREFIX: string;
  LOG_PREFIX: string;
  KINDS: Record<string, string>;
  collectOwnerRecipientIds: (team: unknown) => string[];
  collectOwnerRecipients: (options: {
    app: unknown;
    team: unknown;
  }) => Recipient[];
  normalizeRecipients: (raw: unknown) => Recipient[];
  notifyNewBorrower: (options: Record<string, unknown>) => NotificationResult;
  notifyNewBorrowerLoan: (
    options: Record<string, unknown>,
  ) => NotificationResult;
  notifyBorrowerInvitation: (
    options: Record<string, unknown>,
  ) => NotificationResult;
  notifyBorrowerRevocation: (
    options: Record<string, unknown>,
  ) => NotificationResult;
};

const templates = templatesModule as unknown as {
  getBaseUrl: () => string;
  buildNewBorrowerEmail: (options: Record<string, unknown>) => BuiltEmail;
  buildBorrowerLoanRequestEmail: (
    options: Record<string, unknown>,
  ) => BuiltEmail;
  buildBorrowerInvitationEmail: (
    options: Record<string, unknown>,
  ) => BuiltEmail;
  buildBorrowerRevocationEmail: (
    options: Record<string, unknown>,
  ) => BuiltEmail;
};

interface FakeRecord {
  id: string;
  getString: (name: string) => string;
  getStringSlice: (name: string) => string[];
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

function teamFixture() {
  const users: Record<string, Record<string, unknown>> = {
    u1: { id: "u1", email: "owner1@example.test", name: "Owner One" },
    u2: { id: "u2", email: "owner2@example.test", name: "Owner Two" },
    u3: { id: "u3", email: "member@example.test", name: "Membre" },
  };
  const team = fakeRecord({
    id: "team1",
    name: "Cantine du Port & Cie",
    owners: ["u1", "u2", "u1", "u-absent"],
    members: ["u1", "u2", "u3"],
  });
  return { users, team };
}

function okMailer(sent: Array<{ to: string; subject: string; html: string }>) {
  return {
    sendBatch(emails: Array<{ to: string; subject: string; html: string }>) {
      for (const email of emails) sent.push(email);
      return emails.map((email) => ({ to: email.to, ok: true }));
    },
  };
}

function noMailer(counter: { calls: number }) {
  return {
    sendBatch() {
      counter.calls += 1;
      return [];
    },
  };
}

describe("collectOwnerRecipients", () => {
  it("resout les owners seuls, dedoublonne par personne puis par email (insensible a la casse)", () => {
    const users: Record<string, Record<string, unknown>> = {
      u1: { id: "u1", email: "owner1@example.test" },
      u2: { id: "u2", email: "SAME@example.test" },
      u3: { id: "u3", email: "same@example.test" },
      u4: { id: "u4", email: "" },
      u5: {
        id: "u5",
        email: "member@example.test",
        notifyContactRequests: true,
      },
    };
    const team = fakeRecord({
      id: "team1",
      owners: ["u1", "u2", "u2", "u3", "u4", "u-absent"],
      members: ["u1", "u2", "u3", "u4", "u5"],
    });
    expect(notifications.collectOwnerRecipientIds(team)).toEqual([
      "u1",
      "u2",
      "u3",
      "u4",
      "u-absent",
    ]);
    expect(
      notifications.collectOwnerRecipients({
        app: fakeApp(users),
        team,
      }),
    ).toEqual([
      { userId: "u1", email: "owner1@example.test" },
      { userId: "u2", email: "SAME@example.test" },
    ]);
    // Le membre opt-in n'est jamais notifie (owners seuls en v1).
    const emails = notifications
      .collectOwnerRecipients({ app: fakeApp(users), team })
      .map((r) => r.email);
    expect(emails).not.toContain("member@example.test");
  });

  it("accepte un objet simple owners et ignore les comptes introuvables", () => {
    const recipients = notifications.collectOwnerRecipients({
      app: fakeApp({ u1: { email: "a@example.test" } }),
      team: { id: "team1", owners: ["u1", "ghost"] },
    });
    expect(recipients).toEqual([{ userId: "u1", email: "a@example.test" }]);
  });
});

describe("normalizeRecipients", () => {
  it("dedoublonne les emails a la casse et ignore les entrees vides", () => {
    expect(
      notifications.normalizeRecipients([
        " Owner@Example.test ",
        { userId: "u2", email: "owner@example.test" },
        { userId: "u3", email: "" },
        null,
        { userId: "u4", email: "second@example.test" },
      ]),
    ).toEqual([
      { userId: "", email: "Owner@Example.test" },
      { userId: "u4", email: "second@example.test" },
    ]);
  });
});

describe("notifyNewBorrower", () => {
  it("envoi reel : owners en lot, sujet et lien dashboard, nom du compte seul", () => {
    const { users, team } = teamFixture();
    const sent: Array<{ to: string; subject: string; html: string }> = [];
    const logs: string[] = [];
    const result = notifications.notifyNewBorrower({
      recipients: notifications.collectOwnerRecipients({
        app: fakeApp(users),
        team,
      }),
      team,
      borrowerName: "Camille Dupont",
      borrowerEmail: "camille@example.test",
      templates,
      mailer: okMailer(sent),
      baseUrl: "https://enka.test",
      dryRun: false,
      log: (message: string) => logs.push(message),
    });

    expect(result.ok).toBe(true);
    expect(result.kind).toBe("new-borrower");
    expect(result.sent).toBe(2);
    expect(result.failed).toBe(0);
    expect(sent.map((e) => e.to)).toEqual([
      "owner1@example.test",
      "owner2@example.test",
    ]);
    expect(sent[0]!.subject).toBe(
      "Nouvel emprunteur : Camille Dupont — Cantine du Port & Cie",
    );
    expect(sent[0]!.html).toContain("https://enka.test/dashboard");
    expect(sent[0]!.html).toContain("Camille Dupont");
    expect(sent[0]!.html).toContain("Cantine du Port &amp; Cie");
    expect(sent[0]!.html).not.toContain("camille@example.test");
    expect(sent[0]!.html).not.toContain("owner1@example.test");
    expect(sent[0]!.html).not.toContain("@");
    expect(logs).toEqual([]);
  });

  it("dry-run : aucun appel au mailer, succes simule loge (kind, destinataires, sujet, lien)", () => {
    const { users, team } = teamFixture();
    const counter = { calls: 0 };
    const logs: string[] = [];
    const result = notifications.notifyNewBorrower({
      recipients: notifications.collectOwnerRecipients({
        app: fakeApp(users),
        team,
      }),
      team,
      borrowerName: "Camille Dupont",
      templates,
      mailer: noMailer(counter),
      baseUrl: "https://enka.test",
      dryRun: true,
      log: (message: string) => logs.push(message),
    });

    expect(counter.calls).toBe(0);
    expect(result.ok).toBe(true);
    expect(result.dryRun).toBe(true);
    expect(result.sent).toBe(2);
    const dryLog = logs.find((line) =>
      line.includes(notifications.DRY_RUN_PREFIX),
    );
    expect(dryLog).toBeTruthy();
    expect(dryLog).toContain("kind=new-borrower");
    expect(dryLog).toContain(
      "destinataires=owner1@example.test,owner2@example.test",
    );
    expect(dryLog).toContain("sujet=Nouvel emprunteur : Camille Dupont");
    expect(dryLog).toContain("lien=https://enka.test/dashboard");
  });

  it("baseUrl vide : envoi saute et logue, aucun appel au mailer", () => {
    const { users, team } = teamFixture();
    const counter = { calls: 0 };
    const logs: string[] = [];
    const result = notifications.notifyNewBorrower({
      recipients: notifications.collectOwnerRecipients({
        app: fakeApp(users),
        team,
      }),
      team,
      borrowerName: "Camille",
      templates,
      mailer: noMailer(counter),
      baseUrl: "  ",
      dryRun: false,
      log: (message: string) => logs.push(message),
    });

    expect(counter.calls).toBe(0);
    expect(result.ok).toBe(false);
    expect(result.skipped).toBe("base-url");
    expect(logs.some((line) => line.includes("baseUrl"))).toBe(true);
  });

  it("aucun destinataire : envoi saute et logue, aucun appel au mailer", () => {
    const { team } = teamFixture();
    const counter = { calls: 0 };
    const logs: string[] = [];
    const result = notifications.notifyNewBorrower({
      recipients: [],
      team,
      borrowerName: "Camille",
      templates,
      mailer: noMailer(counter),
      baseUrl: "https://enka.test",
      dryRun: false,
      log: (message: string) => logs.push(message),
    });

    expect(counter.calls).toBe(0);
    expect(result.ok).toBe(false);
    expect(result.skipped).toBe("no-recipients");
    expect(logs.length).toBe(1);
    expect(logs[0]).toContain("aucun destinataire");
  });

  it("echec mailer partiel ou exception : avale et logue, aucune exception", () => {
    const { users, team } = teamFixture();
    const recipients = notifications.collectOwnerRecipients({
      app: fakeApp(users),
      team,
    });
    const partialLogs: string[] = [];
    const partial = notifications.notifyNewBorrower({
      recipients,
      team,
      borrowerName: "Camille",
      templates,
      mailer: {
        sendBatch(emails: Array<{ to: string }>) {
          return emails.map((email, index) => ({
            to: email.to,
            ok: index === 0,
            error: index === 0 ? undefined : "compte supprimé",
          }));
        },
      },
      baseUrl: "https://enka.test",
      dryRun: false,
      log: (message: string) => partialLogs.push(message),
    });
    expect(partial.ok).toBe(false);
    expect(partial.sent).toBe(1);
    expect(partial.failed).toBe(1);
    expect(
      partialLogs.some(
        (line) =>
          line.includes("échec envoi") &&
          line.includes("owner2@example.test") &&
          line.includes("compte supprimé"),
      ),
    ).toBe(true);

    const thrownLogs: string[] = [];
    const thrown = notifications.notifyNewBorrower({
      recipients,
      team,
      borrowerName: "Camille",
      templates,
      mailer: {
        sendBatch() {
          throw new Error("SMTP indisponible");
        },
      },
      baseUrl: "https://enka.test",
      dryRun: false,
      log: (message: string) => thrownLogs.push(message),
    });
    expect(thrown.ok).toBe(false);
    expect(thrown.failed).toBe(2);
    expect(thrown.error).toContain("SMTP indisponible");
    expect(thrownLogs.some((line) => line.includes("SMTP indisponible"))).toBe(
      true,
    );
  });

  it("template en echec : saut propre, aucun envoi", () => {
    const { users, team } = teamFixture();
    const counter = { calls: 0 };
    const logs: string[] = [];
    const result = notifications.notifyNewBorrower({
      recipients: notifications.collectOwnerRecipients({
        app: fakeApp(users),
        team,
      }),
      team,
      borrowerName: "Camille",
      templates: {
        buildNewBorrowerEmail() {
          throw new Error("baseUrl manquant");
        },
      },
      mailer: noMailer(counter),
      baseUrl: "https://enka.test",
      dryRun: false,
      log: (message: string) => logs.push(message),
    });
    expect(counter.calls).toBe(0);
    expect(result.ok).toBe(false);
    expect(result.skipped).toBe("template");
    expect(logs.some((line) => line.includes("template"))).toBe(true);
  });
});

describe("notifyNewBorrowerLoan / invitation / revocation — liens et variantes", () => {
  it("nouvelle Demande d'emprunt : lien exact vers le pret, contenu eclaire", () => {
    const { users, team } = teamFixture();
    const sent: Array<{ to: string; subject: string; html: string }> = [];
    const result = notifications.notifyNewBorrowerLoan({
      recipients: notifications.collectOwnerRecipients({
        app: fakeApp(users),
        team,
      }),
      team,
      borrowerName: "Camille Dupont",
      loan: {
        id: "loan1",
        startDate: "2027-01-10",
        endDate: "2027-01-12",
        materiels: [
          {
            materielId: "m1",
            materielName: "Ballon <b>sonde</b>",
            quantity: 2,
          },
        ],
        notes: "Merci\npour le prêt",
        borrowerEmail: "camille@example.test",
      },
      templates,
      mailer: okMailer(sent),
      baseUrl: "https://enka.test",
      dryRun: false,
      log: () => {},
    });

    expect(result.ok).toBe(true);
    expect(result.kind).toBe("borrower-loan-request");
    expect(sent).toHaveLength(2);
    expect(sent[0]!.subject).toBe(
      "Nouvelle demande d'emprunt : Camille Dupont — Cantine du Port & Cie",
    );
    expect(sent[0]!.html).toContain(
      "https://enka.test/dashboard/loans/team1/loan/loan1",
    );
    expect(sent[0]!.html).not.toContain("//dashboard");
    expect(sent[0]!.html).toContain("Ballon &lt;b&gt;sonde&lt;/b&gt;");
    expect(sent[0]!.html).toContain("Merci<br>pour le prêt");
    expect(sent[0]!.html).toContain("10/01/2027");
    expect(sent[0]!.html).toContain("12/01/2027");
    expect(sent[0]!.html).not.toContain("@");
  });

  it("invitation : lien exact vers l'Espace emprunteur, variante invitee puis reactivee", () => {
    const { users, team } = teamFixture();
    const inviteSent: Array<{ to: string; subject: string; html: string }> = [];
    const invite = notifications.notifyBorrowerInvitation({
      recipients: [{ userId: "u3", email: "invite@example.test" }],
      team,
      reactivated: false,
      templates,
      mailer: okMailer(inviteSent),
      baseUrl: "https://enka.test",
      dryRun: false,
      log: () => {},
    });
    expect(invite.ok).toBe(true);
    expect(invite.kind).toBe("borrower-invitation");
    expect(inviteSent[0]!.to).toBe("invite@example.test");
    expect(inviteSent[0]!.subject).toBe(
      "Invitation emprunteur — Cantine du Port & Cie",
    );
    expect(inviteSent[0]!.html).toContain("https://enka.test/emprunter/team1");
    expect(inviteSent[0]!.html).toContain("Invitation emprunteur");
    expect(inviteSent[0]!.html).not.toContain("invite@example.test");
    expect(inviteSent[0]!.html).not.toContain("@");

    const reactivatedSent: Array<{
      to: string;
      subject: string;
      html: string;
    }> = [];
    const reactivated = notifications.notifyBorrowerInvitation({
      recipients: [{ userId: "u4", email: "back@example.test" }],
      team,
      reactivated: true,
      templates,
      mailer: okMailer(reactivatedSent),
      baseUrl: "https://enka.test",
      dryRun: false,
      log: () => {},
    });
    expect(reactivated.ok).toBe(true);
    expect(reactivatedSent[0]!.subject).toBe(
      "Accès emprunteur réactivé — Cantine du Port & Cie",
    );
    expect(reactivatedSent[0]!.html).toContain(
      "https://enka.test/emprunter/team1",
    );
    expect(reactivatedSent[0]!.html).toContain("réactivé");
    expect(users).toBeTruthy();
  });

  it("revocation : lien exact vers l'Espace emprunteur, destinataire unique", () => {
    const { team } = teamFixture();
    const sent: Array<{ to: string; subject: string; html: string }> = [];
    const result = notifications.notifyBorrowerRevocation({
      recipients: [{ userId: "u3", email: "revoked@example.test" }],
      team,
      templates,
      mailer: okMailer(sent),
      baseUrl: "https://enka.test",
      dryRun: false,
      log: () => {},
    });
    expect(result.ok).toBe(true);
    expect(result.kind).toBe("borrower-revocation");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe("revoked@example.test");
    expect(sent[0]!.subject).toBe(
      "Accès emprunteur retiré — Cantine du Port & Cie",
    );
    expect(sent[0]!.html).toContain("https://enka.test/emprunter/team1");
    expect(sent[0]!.html).toContain("retiré");
    expect(sent[0]!.html).not.toContain("revoked@example.test");
    expect(sent[0]!.html).not.toContain("@");
  });

  it("destinataire supprime apres resolution (snapshot fige) : echec avale et logue, sans exception ni rejeu", () => {
    const { team } = teamFixture();
    const sent: string[] = [];
    const logs: string[] = [];
    const result = notifications.notifyBorrowerRevocation({
      // Snapshot resolu dans la transaction : le compte peut avoir disparu
      // avant l'envoi, la tentative part quand meme et l'echec est avale.
      recipients: [{ userId: "deleted-user", email: "gone@example.test" }],
      team,
      templates,
      mailer: {
        sendBatch(emails: Array<{ to: string }>) {
          for (const email of emails) sent.push(email.to);
          return emails.map((email) => ({
            to: email.to,
            ok: false,
            error: "compte supprimé",
          }));
        },
      },
      baseUrl: "https://enka.test",
      dryRun: false,
      log: (message: string) => logs.push(message),
    });
    expect(sent).toEqual(["gone@example.test"]);
    expect(result.ok).toBe(false);
    expect(result.failed).toBe(1);
    expect(result.sent).toBe(0);
    expect(
      logs.some(
        (line) =>
          line.includes("échec envoi") &&
          line.includes("gone@example.test") &&
          line.includes("compte supprimé"),
      ),
    ).toBe(true);
  });
});

describe("constructeurs d'emails emprunteur", () => {
  it("nouvel emprunteur : echappe, lien absolu exact, baseUrl requis et slash final normalise", () => {
    const built = templates.buildNewBorrowerEmail({
      teamName: `<script>alert("team")</script> & Cie`,
      borrowerName: `<img src=x onerror=alert(1)> Camille`,
      borrowerEmail: "secret@example.test",
      baseUrl: "https://enka.test/",
    });
    expect(built.link).toBe("https://enka.test/dashboard");
    expect(built.subject).toContain("Camille");
    expect(built.html).not.toContain("<script>alert");
    expect(built.html).not.toContain("<img src=x");
    expect(built.html).toContain("&lt;img src=x onerror=alert(1)&gt; Camille");
    expect(built.html).toContain("https://enka.test/dashboard");
    expect(built.html).not.toContain("https://enka.test//dashboard");
    expect(built.html).not.toContain("secret@example.test");
    expect(() =>
      templates.buildNewBorrowerEmail({ teamName: "T", baseUrl: "" }),
    ).toThrow(/baseUrl/);
  });

  it("nouvelle Demande d'emprunt : lien exact, periodes et items echappes", () => {
    const built = templates.buildBorrowerLoanRequestEmail({
      teamName: "Les <b>Marmitons</b>",
      borrowerName: "Camille",
      teamId: "team1",
      loanId: "loan1",
      startDate: "2027-01-10 00:00:00.000Z",
      endDate: "2027-01-12",
      materiels: [{ materielName: "<i>Tente</i>", quantity: 3 }],
      notes: "<b>Note</b>",
      borrowerEmail: "secret@example.test",
      baseUrl: "https://enka.test/",
    });
    expect(built.link).toBe(
      "https://enka.test/dashboard/loans/team1/loan/loan1",
    );
    expect(built.subject).toBe(
      "Nouvelle demande d'emprunt : Camille — Les <b>Marmitons</b>",
    );
    expect(built.html).toContain("du 10/01/2027 au 12/01/2027");
    expect(built.html).toContain(
      "<strong>3 ×</strong> &lt;i&gt;Tente&lt;/i&gt;",
    );
    expect(built.html).toContain("&lt;b&gt;Note&lt;/b&gt;");
    expect(built.html).toContain(
      "https://enka.test/dashboard/loans/team1/loan/loan1",
    );
    expect(built.html).toContain("Les &lt;b&gt;Marmitons&lt;/b&gt;");
    expect(built.html).not.toContain("secret@example.test");
    expect(() =>
      templates.buildBorrowerLoanRequestEmail({
        teamName: "T",
        teamId: "team1",
        loanId: "loan1",
        baseUrl: "",
      }),
    ).toThrow(/baseUrl/);
  });

  it("invitation et revocation : liens exacts, variantes et echappement", () => {
    const invite = templates.buildBorrowerInvitationEmail({
      teamName: `Cantine & <b>Cie</b>`,
      teamId: "team1",
      baseUrl: "https://enka.test/",
    });
    expect(invite.link).toBe("https://enka.test/emprunter/team1");
    expect(invite.subject).toBe("Invitation emprunteur — Cantine & <b>Cie</b>");
    expect(invite.html).toContain("https://enka.test/emprunter/team1");
    expect(invite.html).toContain("Cantine &amp; &lt;b&gt;Cie&lt;/b&gt;");
    expect(invite.html).not.toContain("<b>Cie</b>");

    const reactivated = templates.buildBorrowerInvitationEmail({
      teamName: "Cantine",
      teamId: "team1",
      reactivated: true,
      baseUrl: "https://enka.test",
    });
    expect(reactivated.link).toBe("https://enka.test/emprunter/team1");
    expect(reactivated.subject).toBe("Accès emprunteur réactivé — Cantine");
    expect(reactivated.html).toContain("Accès emprunteur réactivé");

    const revocation = templates.buildBorrowerRevocationEmail({
      teamName: "Cantine & <b>Cie</b>",
      teamId: "team1",
      baseUrl: "https://enka.test/",
    });
    expect(revocation.link).toBe("https://enka.test/emprunter/team1");
    expect(revocation.subject).toBe(
      "Accès emprunteur retiré — Cantine & <b>Cie</b>",
    );
    expect(revocation.html).toContain("https://enka.test/emprunter/team1");
    expect(revocation.html).toContain("Cantine &amp; &lt;b&gt;Cie&lt;/b&gt;");
    expect(revocation.html).not.toContain("<b>Cie</b>");
    expect(() =>
      templates.buildBorrowerRevocationEmail({
        teamName: "T",
        teamId: "team1",
        baseUrl: "",
      }),
    ).toThrow(/baseUrl/);
  });

  it("getBaseUrl : repli bruyant vers la prod quand ENKA_BASE_URL manque", () => {
    const previousOs = (globalThis as Record<string, unknown>).$os;
    const previousApp = (globalThis as Record<string, unknown>).$app;
    const errors: string[] = [];
    try {
      (globalThis as Record<string, unknown>).$os = {
        getenv: () => "",
      };
      (globalThis as Record<string, unknown>).$app = {
        logger: () => ({
          error(message: string) {
            errors.push(message);
          },
        }),
      };
      expect(templates.getBaseUrl()).toBe("https://enka-cookbook.app");
      expect(errors.some((line) => line.includes("ENKA_BASE_URL"))).toBe(true);

      (globalThis as Record<string, unknown>).$os = {
        getenv: () => "https://configure.test",
      };
      expect(templates.getBaseUrl()).toBe("https://configure.test");
    } finally {
      if (previousOs === undefined) {
        delete (globalThis as Record<string, unknown>).$os;
      } else {
        (globalThis as Record<string, unknown>).$os = previousOs;
      }
      if (previousApp === undefined) {
        delete (globalThis as Record<string, unknown>).$app;
      } else {
        (globalThis as Record<string, unknown>).$app = previousApp;
      }
    }
  });
});

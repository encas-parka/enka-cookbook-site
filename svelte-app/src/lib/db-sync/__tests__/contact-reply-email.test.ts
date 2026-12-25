/**
 * Reponse a une demande de contact — template `buildContactReplyEmail` et
 * `mailer.sendEmail`/`sendBatch` avec `replyTo` (globals PocketBase
 * remplaces : aucun serveur ni SMTP).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as mailerModule from "../../../../../pocketbase/pb_hooks/lib/mailer.js";
import * as templatesModule from "../../../../../pocketbase/pb_hooks/lib/email-templates.js";

interface SentMessage {
  from?: { address?: string };
  to?: Array<{ address?: string }>;
  bcc?: Array<{ address?: string }>;
  subject?: string;
  html?: string;
  headers?: Record<string, string>;
}

const mailer = mailerModule as unknown as {
  sendEmail: (options: Record<string, unknown>) => {
    ok: boolean;
    error?: string;
  };
  sendBatch: (
    emails: Array<Record<string, unknown>>,
    senderName?: string,
  ) => Array<{ to: string; ok: boolean; error?: string }>;
};

const templates = templatesModule as unknown as {
  TEAM_SUBJECT_MAX: number;
  buildContactSubject: (options: Record<string, unknown>) => string;
  buildContactRequestEmail: (options: Record<string, unknown>) => {
    subject: string;
    html: string;
  };
  buildContactReplyEmail: (options: Record<string, unknown>) => {
    subject: string;
    html: string;
  };
  buildContactVisitorReplyNotificationEmail: (
    options: Record<string, unknown>,
  ) => { subject: string; html: string };
};

let sent: SentMessage[] = [];

class FakeMailerMessage {
  [key: string]: unknown;
  constructor(data: SentMessage) {
    Object.assign(this, data);
  }
}

function installGlobals(): void {
  sent = [];
  const $app = {
    settings: () => ({ meta: { senderAddress: "support@example.test" } }),
    newMailClient: () => ({
      send: (message: SentMessage) => {
        sent.push({ ...message });
      },
    }),
    logger: () => ({ info: vi.fn(), error: vi.fn() }),
  };
  class FakeInternalServerError extends Error {}
  vi.stubGlobal("$app", $app);
  vi.stubGlobal("MailerMessage", FakeMailerMessage);
  vi.stubGlobal("InternalServerError", FakeInternalServerError);
}

beforeEach(() => {
  installGlobals();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("buildContactReplyEmail", () => {
  it("sujet Re : votre demande à {team}, corps echappe", () => {
    const { subject, html } = templates.buildContactReplyEmail({
      teamName: `<script>alert("team")</script> & Cie`,
      senderName: `<img src=x onerror=alert(1)> Camille`,
      body: `Bonjour <b>Camille</b>\n\nNous cuisinons samedi & dimanche.`,
      contactEmail: "equipe@example.test",
      includeContactEmail: false,
    });

    expect(subject).toBe(
      `Re : votre demande à <script>alert("team")</script> & Cie`,
    );
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<b>Camille</b>");
    expect(html).toContain(
      "&lt;script&gt;alert(&quot;team&quot;)&lt;/script&gt;",
    );
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt; Camille");
    expect(html).toContain("&lt;b&gt;Camille&lt;/b&gt;");
    expect(html).toContain("Nous cuisinons samedi &amp; dimanche.");
    expect(html).not.toContain("equipe@example.test");
  });

  it("includeContactEmail cite l'adresse de l'equipe dans le corps (repli Reply-To)", () => {
    const { html } = templates.buildContactReplyEmail({
      teamName: "Les Marmitons",
      senderName: "Camille",
      body: "Oui, samedi !",
      contactEmail: "equipe@example.test",
      includeContactEmail: true,
    });

    expect(html).toContain("equipe@example.test");
    expect(html).toContain('href="mailto:equipe@example.test"');
  });

  it("sans nom d'equipe : sujet generique", () => {
    const { subject } = templates.buildContactReplyEmail({
      teamName: "",
      body: "Bonjour",
    });
    expect(subject).toBe("Re : votre demande");
  });
});

describe("mailer — replyTo", () => {
  it("sendEmail pose headers Reply-To apres validation stricte", () => {
    const result = mailer.sendEmail({
      to: "camille@example.test",
      subject: "Re : votre demande à l'équipe",
      html: "<p>Bonjour</p>",
      replyTo: "  equipe@example.test  ",
    });

    expect(result.ok).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.headers).toEqual({ "Reply-To": "equipe@example.test" });
    expect(sent[0]?.to).toEqual([{ address: "camille@example.test" }]);
  });

  it("sendEmail sans replyTo ne pose aucun en-tete", () => {
    mailer.sendEmail({
      to: "camille@example.test",
      subject: "Sujet",
      html: "<p>Bonjour</p>",
    });
    expect(sent[0]?.headers).toBeUndefined();
  });

  it("sendEmail refuse un replyTo avec CR/LF ou invalide, sans envoi", () => {
    for (const replyTo of [
      "equipe@example.test\r\nBcc: pirate@example.test",
      "pas-un-email",
      "a@b",
      "x".repeat(255) + "@example.test",
    ]) {
      const result = mailer.sendEmail({
        to: "camille@example.test",
        subject: "Sujet",
        html: "<p>Bonjour</p>",
        replyTo,
      });
      expect(result.ok, replyTo).toBe(false);
      expect(result.error).toContain("Reply-To");
    }
    expect(sent).toHaveLength(0);
  });

  it("sendBatch regroupe par contenu et replyTo identiques", () => {
    const results = mailer.sendBatch([
      {
        to: "a@example.test",
        subject: "S1",
        html: "<p>A</p>",
        replyTo: "equipe@example.test",
      },
      {
        to: "b@example.test",
        subject: "S1",
        html: "<p>A</p>",
        replyTo: "equipe@example.test",
      },
      {
        to: "c@example.test",
        subject: "S1",
        html: "<p>A</p>",
        replyTo: "autre@example.test",
      },
    ]);

    expect(results.map((r) => r.ok)).toEqual([true, true, true]);
    expect(sent).toHaveLength(2);
    expect(sent[0]?.bcc).toEqual([
      { address: "a@example.test" },
      { address: "b@example.test" },
    ]);
    expect(sent[0]?.headers).toEqual({ "Reply-To": "equipe@example.test" });
    expect(sent[1]?.bcc).toEqual([{ address: "c@example.test" }]);
    expect(sent[1]?.headers).toEqual({ "Reply-To": "autre@example.test" });
  });
});

describe("buildContactSubject — objet construit", () => {
  it("equipe + type + objet, sans equipe le type seul", () => {
    expect(
      templates.buildContactSubject({
        teamName: "Les Marmitons",
        requestType: "other",
        subject: "Question",
      }),
    ).toBe("Les Marmitons - contact : Question");
    expect(
      templates.buildContactSubject({
        teamName: "Les Marmitons",
        requestType: "event",
        subject: "Fête de quartier",
      }),
    ).toBe("Les Marmitons - proposition : Fête de quartier");
    expect(
      templates.buildContactSubject({
        teamName: "",
        requestType: "event",
        subject: "Fête",
      }),
    ).toBe("proposition : Fête");
    expect(
      templates.buildContactSubject({
        teamName: "  ",
        requestType: "other",
        subject: "Question",
      }),
    ).toBe("contact : Question");
  });

  it("normalise les retours a la ligne et un objet vide rend une chaine vide", () => {
    expect(
      templates.buildContactSubject({
        teamName: "Equipe\nTest",
        requestType: "other",
        subject: "  Objet\r\nligne deux  ",
      }),
    ).toBe("Equipe Test - contact : Objet ligne deux");
    expect(
      templates.buildContactSubject({ teamName: "Equipe", subject: "   " }),
    ).toBe("");
    expect(templates.buildContactSubject({})).toBe("");
  });

  it("tronque le nom d'equipe a 30 caracteres avec un point de suspension", () => {
    const teamName = "x".repeat(templates.TEAM_SUBJECT_MAX + 5);
    const subject = templates.buildContactSubject({
      teamName,
      requestType: "event",
      subject: "Objet",
    });
    const prefix = "x".repeat(templates.TEAM_SUBJECT_MAX - 1) + "…";
    expect(templates.TEAM_SUBJECT_MAX).toBe(30);
    expect(subject).toBe(prefix + " - proposition : Objet");
    expect(subject.slice(0, templates.TEAM_SUBJECT_MAX)).toBe(prefix);
  });
});

describe("buildContactReplyEmail — objet, lien de conversation et opt-out", () => {
  it("sujet Re : objet construit (contact/proposition), repli sans objet", () => {
    const eventReply = templates.buildContactReplyEmail({
      teamName: "Les Marmitons",
      requestType: "event",
      subject: "Fête de quartier",
      senderName: "Camille",
      body: "Oui",
    });
    expect(eventReply.subject).toBe(
      "Re : Les Marmitons - proposition : Fête de quartier",
    );

    const contactReply = templates.buildContactReplyEmail({
      teamName: "Les Marmitons",
      requestType: "other",
      subject: "Question",
      body: "Oui",
    });
    expect(contactReply.subject).toBe(
      "Re : Les Marmitons - contact : Question",
    );

    const noSubject = templates.buildContactReplyEmail({
      teamName: "Les Marmitons",
      body: "Oui",
    });
    expect(noSubject.subject).toBe("Re : votre demande à Les Marmitons");
  });

  it("replyUrl : bouton Repondre a l'equipe et phrase de conversation", () => {
    const { html } = templates.buildContactReplyEmail({
      teamName: "Les Marmitons",
      senderName: "Camille",
      body: "Oui, samedi !",
      subject: "Question",
      replyUrl:
        "https://enka.test/cantines/les-marmitons/conversation/Token123",
    });

    expect(html).toContain(
      'href="https://enka.test/cantines/les-marmitons/conversation/Token123"',
    );
    expect(html).toContain("Répondre à l'équipe");
    expect(html).toContain("répondre à l'équipe depuis cette page");
    expect(html).not.toContain("Répondez directement");
  });

  it("replyByEmail : pas de bouton, phrase d'invitation directe", () => {
    const { html } = templates.buildContactReplyEmail({
      teamName: "Les Marmitons",
      body: "Oui, samedi !",
      replyUrl: "https://enka.test/cantines/les-marmitons/conversation/T",
      replyByEmail: true,
    });

    expect(html).toContain(
      "Répondez directement à cet email pour joindre l'équipe.",
    );
    expect(html).not.toContain("conversation/T");
    expect(html).not.toContain("Répondre à l'équipe");
  });

  it("replyUrl echappe la valeur dans le lien", () => {
    const { html } = templates.buildContactReplyEmail({
      teamName: "Equipe",
      body: "Oui",
      replyUrl: 'https://enka.test/c/" onmouseover="alert(1)',
    });
    expect(html).not.toContain('onmouseover="alert(1)');
    expect(html).toContain("&quot; onmouseover=&quot;alert(1)");
  });
});

describe("buildContactVisitorReplyNotificationEmail", () => {
  it("sujet construit, titre, lien dashboard et echappement", () => {
    const { subject, html } =
      templates.buildContactVisitorReplyNotificationEmail({
        teamName: "Les Marmitons",
        senderName: `<img src=x onerror=alert(1)> Camille`,
        body: `Réponse <b>du visiteur</b>\n\nSeconde ligne & Cie`,
        subject: "Fête <script>",
        teamId: "team-1",
        requestId: "req-2",
        baseUrl: "https://enka.test/",
      });

    expect(subject).toBe("Les Marmitons - contact : Fête <script>");
    expect(html).toContain("Le visiteur a répondu");
    expect(html).toContain("De : <strong>");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt; Camille");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("Réponse &lt;b&gt;du visiteur&lt;/b&gt;");
    expect(html).not.toContain("<b>du visiteur</b>");
    expect(html).toContain("Seconde ligne &amp; Cie");
    expect(html).toContain("Fête &lt;script&gt;");
    expect(html).toContain(
      'href="https://enka.test/dashboard/teams/team-1/contact/req-2"',
    );
    expect(html).toContain("Voir la demande");
  });

  it("sans objet : repli « Nouvelle reponse a une demande de contact — equipe »", () => {
    const { subject } = templates.buildContactVisitorReplyNotificationEmail({
      teamName: "Les Marmitons",
      senderName: "Camille",
      body: "Oui",
      teamId: "team-1",
      requestId: "req-2",
      baseUrl: "https://enka.test",
    });
    expect(subject).toBe(
      "Nouvelle réponse à une demande de contact — Les Marmitons",
    );

    const withoutTeam = templates.buildContactVisitorReplyNotificationEmail({
      teamName: "",
      senderName: "Camille",
      body: "Oui",
      teamId: "team-1",
      requestId: "req-2",
      baseUrl: "https://enka.test",
    });
    expect(withoutTeam.subject).toBe(
      "Nouvelle réponse à une demande de contact",
    );
  });

  it("exige une base URL (echec ferme)", () => {
    expect(() =>
      templates.buildContactVisitorReplyNotificationEmail({
        teamName: "Equipe",
        senderName: "Camille",
        body: "Oui",
        teamId: "team-1",
        requestId: "req-2",
        baseUrl: "",
      }),
    ).toThrow(/baseUrl/);
  });
});

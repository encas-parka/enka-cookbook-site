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
  buildContactReplyEmail: (options: Record<string, unknown>) => {
    subject: string;
    html: string;
  };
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

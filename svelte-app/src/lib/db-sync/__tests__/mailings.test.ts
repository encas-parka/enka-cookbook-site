/**
 * Campagnes d'emails — contrats du runner chargé par le hook JSVM.
 *
 * Le test importe le module réel (`pocketbase/pb_hooks/lib/mailings.js`) et
 * lui fournit des users et un mailer factices : aucune base ni SMTP impliqué.
 * Les cas couvrent l'union des groupes, l'opt-out, les comptes sans email,
 * l'idempotence, le rejeu partiel et le découpage en lots.
 */

import { describe, expect, it, vi } from "vitest";

import * as mailingsModule from "../../../../../pocketbase/pb_hooks/lib/mailings.js";

interface User {
  id: string;
  email: string;
  groupes?: string[];
  mailingOptOut?: boolean;
}

interface Campaign {
  audience: "all" | "groups";
  groups?: string[];
  status: string;
  dispatched?: boolean;
  subject?: string;
  bodyHtml?: string;
  results?: unknown[] | string;
  lastError?: string;
  dispatchCount?: number;
}

interface MailerCall {
  to: string;
  subject: string;
  html: string;
}

const mailings = mailingsModule as unknown as {
  DEFAULT_BATCH_SIZE: number;
  resolveAudience: (
    campaign: Campaign,
    users: User[],
  ) => Array<{ userId: string; email: string }>;
  shouldDispatch: (campaign: Campaign) => boolean;
  selectPending: (
    audience: Array<{ email: string }>,
    prior: unknown[],
  ) => Array<{ email: string }>;
  chunk: <T>(items: T[], size: number) => T[][];
  runMailing: (options: {
    enabled?: boolean;
    campaign: Campaign;
    users: User[];
    mailer: { sendBatch: (emails: MailerCall[], sender?: string) => unknown[] };
    batchSize?: number;
    now?: string;
  }) => {
    enabled: boolean;
    dispatched: boolean;
    status: string;
    audience: Array<{ userId: string; email: string }>;
    results: Array<{ email: string; ok: boolean; error?: string }>;
    batches: number;
    emails: number;
    sent: number;
    failed: number;
    skipped: number;
    lastError: string;
  };
};

const SUBJECT = "Nouvelles du collectif";
const HTML = "<p>Bonjour à toutes et à tous</p>";

function campaign(init: Partial<Campaign> = {}): Campaign {
  return {
    audience: "groups",
    groups: ["cuisine", "appro"],
    status: "sending",
    dispatched: false,
    subject: SUBJECT,
    bodyHtml: HTML,
    ...init,
  };
}

function user(id: string, email: string, groupes: string[] = []): User {
  return { id, email, groupes, mailingOptOut: false };
}

function makeMailer(
  opts: {
    failEmails?: string[];
    throwEmails?: string[];
  } = {},
) {
  const calls: MailerCall[][] = [];
  const fail = opts.failEmails || [];
  const boom = opts.throwEmails || [];
  return {
    calls,
    sendBatch(emails: MailerCall[], _sender?: string) {
      calls.push(emails.map((e) => ({ ...e })));
      for (const email of emails) {
        if (boom.includes(email.to)) {
          throw new Error("SMTP indisponible pour " + email.to);
        }
      }
      return emails.map((e) => ({
        to: e.to,
        ok: !fail.includes(e.to),
        error: fail.includes(e.to) ? "refus SMTP" : undefined,
      }));
    },
  };
}

function run(
  current: Campaign,
  users: User[],
  mailer: ReturnType<typeof makeMailer>,
  batchSize?: number,
) {
  return mailings.runMailing({
    enabled: true,
    campaign: current,
    users,
    mailer,
    batchSize,
    now: "2026-12-10T09:00:00.000Z",
  });
}

describe("mailings — audience", () => {
  it("l'union des groupes est dédupliquée par email", () => {
    const users = [
      user("u1", "a@dev.local", ["cuisine", "appro"]),
      user("u2", "b@dev.local", ["appro"]),
      user("u3", "c@dev.local", ["cuisine"]),
      user("u4", "d@dev.local", ["logistique"]),
      user("u5", "A@DEV.LOCAL", ["cuisine", "appro"]),
    ];

    const audience = mailings.resolveAudience(campaign(), users);
    expect(audience.map((a) => a.email)).toEqual([
      "a@dev.local",
      "b@dev.local",
      "c@dev.local",
    ]);
    expect(audience.map((a) => a.userId)).toEqual(["u1", "u2", "u3"]);
  });

  it("l'audience « all » prend tous les comptes, l'opt-out et les sans email exclus", () => {
    const users = [
      user("u1", "a@dev.local"),
      { id: "u2", email: "b@dev.local", mailingOptOut: true },
      user("u3", "", ["cuisine"]),
      user("u4", "c@dev.local", ["logistique"]),
    ];

    expect(
      mailings
        .resolveAudience(campaign({ audience: "all" }), users)
        .map((a) => a.email),
    ).toEqual(["a@dev.local", "c@dev.local"]);
  });

  it("un opt-out est exclu même d'un groupe ciblé, et un groupe vide n'envoie rien", () => {
    const users = [
      {
        id: "u1",
        email: "a@dev.local",
        groupes: ["cuisine"],
        mailingOptOut: true,
      },
      user("u2", "b@dev.local", ["cuisine"]),
    ];
    expect(
      mailings.resolveAudience(campaign(), users).map((a) => a.email),
    ).toEqual(["b@dev.local"]);

    const empty = campaign({ groups: [] });
    const mailer = makeMailer();
    const summary = run(empty, users, mailer);
    expect(summary.dispatched).toBe(true);
    expect(summary.status).toBe("failed");
    expect(summary.lastError.trim().length).toBeGreaterThan(0);
    expect(mailer.calls).toHaveLength(0);
  });
});

describe("mailings — idempotence", () => {
  it("une transition explicite envoie une fois ; la réécriture et une re-sauvegarde n'envoient pas", () => {
    const users = [user("u1", "a@dev.local", ["cuisine"])];
    const current = campaign();
    const mailer = makeMailer();

    const first = run(current, users, mailer);
    expect(first.dispatched).toBe(true);
    expect(first.status).toBe("sent");
    expect(mailer.calls).toHaveLength(1);

    // Le hook réécrit la campagne avec ses champs de trace.
    const rewritten: Campaign = {
      ...current,
      status: first.status,
      dispatched: true,
      results: first.results,
    };
    expect(mailings.shouldDispatch(rewritten)).toBe(false);
    expect(run(rewritten, users, mailer).dispatched).toBe(false);
    expect(mailer.calls).toHaveLength(1);

    // Une re-sauvegarde qui repose `sending` sans rouvrir le verrou ne part pas.
    const resaved = { ...rewritten, status: "sending" };
    expect(run(resaved, users, mailer).dispatched).toBe(false);
    expect(mailer.calls).toHaveLength(1);

    // Un brouillon ne part jamais.
    expect(run(campaign({ status: "draft" }), users, mailer).dispatched).toBe(
      false,
    );
    expect(mailer.calls).toHaveLength(1);
  });

  it("sans flag d'envoi, aucun envoi ni lecture d'audience", () => {
    const mailer = makeMailer();
    const summary = mailings.runMailing({
      enabled: false,
      campaign: campaign(),
      users: [user("u1", "a@dev.local", ["cuisine"])],
      mailer,
    });
    expect(summary.enabled).toBe(false);
    expect(summary.dispatched).toBe(false);
    expect(mailer.calls).toHaveLength(0);
  });
});

describe("mailings — rejeu", () => {
  it("ne renvoie qu'aux échecs et conserve les succès", () => {
    const users = [
      user("u1", "a@dev.local", ["cuisine"]),
      user("u2", "b@dev.local", ["cuisine"]),
      user("u3", "c@dev.local", ["cuisine"]),
    ];
    const firstMailer = makeMailer({ failEmails: ["b@dev.local"] });
    const first = run(campaign(), users, firstMailer);
    expect(first.sent).toBe(2);
    expect(first.failed).toBe(1);
    expect(first.status).toBe("failed");

    const replayed = campaign({
      status: "sending",
      dispatched: false,
      results: first.results,
    });
    const replayMailer = makeMailer();
    const second = run(replayed, users, replayMailer);

    expect(replayMailer.calls).toHaveLength(1);
    expect(replayMailer.calls[0].map((e) => e.to)).toEqual(["b@dev.local"]);
    expect(second.skipped).toBe(2);
    expect(second.results.map((r) => [r.email, r.ok])).toEqual([
      ["a@dev.local", true],
      ["b@dev.local", true],
      ["c@dev.local", true],
    ]);
    expect(second.status).toBe("sent");
  });

  it("les résultats sont stockés en JSON brut et relus tels quels", () => {
    const users = [user("u1", "a@dev.local", ["cuisine"])];
    const first = run(campaign(), users, makeMailer());
    const stored = JSON.stringify(first.results);
    const replayed = campaign({ results: stored });
    expect(mailings.selectPending(first.audience, JSON.parse(stored))).toEqual(
      [],
    );
    expect(mailings.shouldDispatch(replayed)).toBe(true);
    expect(run(replayed, users, makeMailer()).skipped).toBe(1);
  });
});

describe("mailings — lots", () => {
  it("découpe en lots bornés et continue après un lot en échec", () => {
    const users = Array.from({ length: 12 }, (_, i) =>
      user("u" + i, `u${i}@dev.local`, ["cuisine"]),
    );
    const mailer = makeMailer({
      failEmails: ["u2@dev.local"],
      throwEmails: ["u7@dev.local"],
    });
    const summary = run(campaign(), users, mailer, 5);

    expect(mailer.calls.map((batch) => batch.length)).toEqual([5, 5, 2]);
    expect(summary.batches).toBe(3);
    expect(summary.emails).toBe(12);
    expect(summary.sent).toBe(6);
    expect(summary.failed).toBe(6);
    expect(summary.status).toBe("failed");
    expect(summary.lastError).toContain("SMTP indisponible pour u7@dev.local");
    expect(summary.results).toHaveLength(12);
    // Le lot qui lève est marqué en échec, les lots suivants sont bien envoyés.
    expect(summary.results.find((r) => r.email === "u7@dev.local")?.ok).toBe(
      false,
    );
    expect(summary.results.find((r) => r.email === "u10@dev.local")?.ok).toBe(
      true,
    );
  });

  it("la taille de lot est plafonnée et le défaut est documenté", () => {
    expect(mailings.DEFAULT_BATCH_SIZE).toBe(50);
    expect(mailings.chunk([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
    const users = Array.from({ length: 1200 }, (_, i) =>
      user("u" + i, `u${i}@dev.local`, ["cuisine"]),
    );
    const mailer = makeMailer();
    const summary = run(campaign(), users, mailer, 5000);
    expect(summary.batches).toBe(2);
    expect(mailer.calls.map((b) => b.length)).toEqual([1000, 200]);
  });

  it("un envoi sans destinataire n'appelle pas le mailer et le dit", () => {
    const mailer = makeMailer();
    const summary = run(
      campaign(),
      [user("u1", "a@dev.local", ["logistique"])],
      mailer,
    );
    expect(mailer.calls).toHaveLength(0);
    expect(summary.audience).toEqual([]);
    expect(summary.results).toEqual([]);
    expect(summary.status).toBe("failed");
    // Le champ doit expliquer l'absence d'envoi sans dépendre de son libellé.
    expect(summary.lastError.trim().length).toBeGreaterThan(0);
    // La transition est consommée : le verrou est posé, rien ne repart seul.
    expect(summary.dispatched).toBe(true);
  });

  it("une audience entièrement en opt-out est un envoi vide, consommé et expliqué", () => {
    const users = [
      { id: "u1", email: "a@dev.local", groupes: ["vip"], mailingOptOut: true },
      { id: "u2", email: "b@dev.local", groupes: ["vip"], mailingOptOut: true },
    ];
    const mailer = makeMailer();
    const summary = run(campaign({ audience: "all" }), users, mailer);
    expect(mailer.calls).toHaveLength(0);
    expect(summary.status).toBe("failed");
    expect(summary.lastError.trim().length).toBeGreaterThan(0);
    expect(summary.dispatched).toBe(true);
  });
});

it("la garde de transition est pure et sans effet de bord", () => {
  const dispatch = vi.fn(mailings.shouldDispatch);
  expect(dispatch(campaign())).toBe(true);
  expect(dispatch(campaign({ dispatched: true }))).toBe(false);
  expect(dispatch(campaign({ status: "sent" }))).toBe(false);
  expect(dispatch(campaign({ status: "failed" }))).toBe(false);
  expect(dispatch).toHaveBeenCalledTimes(4);
});

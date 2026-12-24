/**
 * Route `borrower-settings` — logique pure partagée avec le JSVM
 * (`pocketbase/pb_hooks/lib/borrower-settings.js`), chargée par le handler
 * `borrower-settings.pb.js`. Le test importe le module réel : pas de copie.
 *
 * Couvre la validation du payload, le rôle owner (`teams.owners` seulement),
 * l'état résultant par action (`ensure` / `update` / `rotate`, ligne absente
 * ou existante : défauts de création, jeton frais, `rotatedAt`, booléens
 * préservés), la forme exacte de la réponse, la génération de jeton avec
 * retry sur collision et la reconnaissance de l'erreur d'unicité.
 */

import { describe, it, expect } from "vitest";

import * as settings from "../../../../../pocketbase/pb_hooks/lib/borrower-settings.js";

interface SettingsSnapshot {
  token: string;
  linkEnabled: boolean;
  allowBorrowerReturn: boolean;
  rotatedAt: string;
}

interface ValidationResult {
  ok: boolean;
  teamId?: string;
  action?: string;
  fields?: Record<string, boolean>;
  message?: string;
}

const NOW = "2026-12-25T10:00:00.000Z";
const TOKEN = "A".repeat(48);

function existing(overrides: Partial<SettingsSnapshot> = {}): SettingsSnapshot {
  return {
    token: "B".repeat(48),
    linkEnabled: true,
    allowBorrowerReturn: false,
    rotatedAt: "",
    ...overrides,
  };
}

describe("borrower-settings — validatePayload", () => {
  it("accepte les trois actions et normalise teamId", () => {
    expect(
      settings.validatePayload({ teamId: " team1 ", action: "ensure" }),
    ).toEqual({ ok: true, teamId: "team1", action: "ensure", fields: {} });
    expect(
      settings.validatePayload({
        teamId: "team1",
        action: "update",
        linkEnabled: false,
      }),
    ).toEqual({
      ok: true,
      teamId: "team1",
      action: "update",
      fields: { linkEnabled: false },
    });
    expect(
      settings.validatePayload({ teamId: "team1", action: "rotate" }),
    ).toEqual({ ok: true, teamId: "team1", action: "rotate", fields: {} });
  });

  it("refuse teamId absent, action inconnue, booléen non booléen et update vide", () => {
    for (const body of [
      {},
      { action: "ensure" },
      { teamId: "   ", action: "ensure" },
      { teamId: "team1", action: "delete" },
      { teamId: "team1" },
    ]) {
      const result = settings.validatePayload(body) as ValidationResult;
      expect(result.ok).toBe(false);
      expect(result.message).toBeTruthy();
    }

    const wrongBool = settings.validatePayload({
      teamId: "team1",
      action: "update",
      linkEnabled: "yes",
    }) as ValidationResult;
    expect(wrongBool.ok).toBe(false);

    const emptyUpdate = settings.validatePayload({
      teamId: "team1",
      action: "update",
    }) as ValidationResult;
    expect(emptyUpdate.ok).toBe(false);
    expect(emptyUpdate.message).toBe(settings.MESSAGES.updateEmpty);
  });

  it("ignore les booléens sur ensure et rotate (seul update les lit)", () => {
    expect(
      settings.validatePayload({
        teamId: "team1",
        action: "ensure",
        linkEnabled: false,
      }),
    ).toEqual({ ok: true, teamId: "team1", action: "ensure", fields: {} });
    expect(
      settings.validatePayload({
        teamId: "team1",
        action: "rotate",
        allowBorrowerReturn: true,
      }),
    ).toEqual({ ok: true, teamId: "team1", action: "rotate", fields: {} });
  });
});

describe("borrower-settings — applyAction", () => {
  const ensureInput = { teamId: "team1", action: "ensure", fields: {} };

  it("ligne absente + ensure : défauts de création et jeton frais", () => {
    expect(settings.applyAction(null, ensureInput, NOW, TOKEN)).toEqual({
      teamId: "team1",
      token: TOKEN,
      linkEnabled: true,
      allowBorrowerReturn: false,
      rotatedAt: "",
    });
  });

  it("ligne absente + update : défauts puis booléens appliqués, jeton frais", () => {
    const input = {
      teamId: "team1",
      action: "update",
      fields: { linkEnabled: false, allowBorrowerReturn: true },
    };
    expect(settings.applyAction(null, input, NOW, TOKEN)).toEqual({
      teamId: "team1",
      token: TOKEN,
      linkEnabled: false,
      allowBorrowerReturn: true,
      rotatedAt: "",
    });
  });

  it("ligne absente + rotate : jeton frais et rotatedAt posé, défauts booléens", () => {
    const input = { teamId: "team1", action: "rotate", fields: {} };
    expect(settings.applyAction(null, input, NOW, TOKEN)).toEqual({
      teamId: "team1",
      token: TOKEN,
      linkEnabled: true,
      allowBorrowerReturn: false,
      rotatedAt: NOW,
    });
  });

  it("ensure sur ligne existante : état inchangé", () => {
    const current = existing({ allowBorrowerReturn: true });
    expect(settings.applyAction(current, ensureInput, NOW, "")).toEqual({
      teamId: "team1",
      token: current.token,
      linkEnabled: true,
      allowBorrowerReturn: true,
      rotatedAt: "",
    });
  });

  it("update sur ligne existante : ne touche ni au jeton ni à rotatedAt", () => {
    const current = existing({
      token: "C".repeat(48),
      linkEnabled: true,
      allowBorrowerReturn: true,
      rotatedAt: "2026-12-20 08:00:00.000Z",
    });
    const input = {
      teamId: "team1",
      action: "update",
      fields: { linkEnabled: false },
    };
    expect(settings.applyAction(current, input, NOW, "")).toEqual({
      teamId: "team1",
      token: "C".repeat(48),
      linkEnabled: false,
      allowBorrowerReturn: true,
      rotatedAt: "2026-12-20 08:00:00.000Z",
    });
  });

  it("rotate sur ligne existante : nouveau jeton et rotatedAt, booléens préservés", () => {
    const current = existing({
      token: "C".repeat(48),
      linkEnabled: false,
      allowBorrowerReturn: true,
    });
    const input = { teamId: "team1", action: "rotate", fields: {} };
    const result = settings.applyAction(current, input, NOW, TOKEN);
    expect(result).toEqual({
      teamId: "team1",
      token: TOKEN,
      linkEnabled: false,
      allowBorrowerReturn: true,
      rotatedAt: NOW,
    });
    expect(result.token).not.toBe(current.token);
  });
});

describe("borrower-settings — buildResponse", () => {
  it("normalise les champs et garde la forme exacte de la réponse", () => {
    expect(settings.buildResponse("team1", null)).toEqual({
      teamId: "team1",
      token: "",
      linkEnabled: false,
      allowBorrowerReturn: false,
      rotatedAt: "",
    });
    expect(
      settings.buildResponse("team1", {
        token: TOKEN,
        linkEnabled: true,
        allowBorrowerReturn: true,
        rotatedAt: NOW,
      }),
    ).toEqual({
      teamId: "team1",
      token: TOKEN,
      linkEnabled: true,
      allowBorrowerReturn: true,
      rotatedAt: NOW,
    });
    expect(Object.keys(settings.buildResponse("team1", {}))).toEqual([
      "teamId",
      "token",
      "linkEnabled",
      "allowBorrowerReturn",
      "rotatedAt",
    ]);
  });
});

describe("borrower-settings — isOwner", () => {
  it("n'accepte que teams.owners (jamais members)", () => {
    expect(settings.isOwner({ owners: ["u1", "u2"] }, "u2")).toBe(true);
    expect(settings.isOwner({ owners: ["u1"] }, "u2")).toBe(false);
    expect(settings.isOwner({ owners: [] }, "u1")).toBe(false);
    expect(settings.isOwner(null, "u1")).toBe(false);
    expect(settings.isOwner({ owners: ["u1"] }, "")).toBe(false);
  });
});

describe("borrower-settings — generateToken", () => {
  it("alphabet alphanumérique et longueur 48", () => {
    expect(settings.TOKEN_LENGTH).toBe(48);
    expect(settings.TOKEN_ALPHABET).toMatch(/^[A-Za-z0-9]+$/);
  });

  it("régénère tant que le jeton est pris, rend le premier libre", () => {
    const candidates = ["T".repeat(48), "U".repeat(48), "V".repeat(48)];
    let index = 0;
    const seenArguments: Array<[number, string]> = [];
    const token = settings.generateToken(
      (length: number, alphabet: string) => {
        seenArguments.push([length, alphabet]);
        const value = candidates[index];
        index += 1;
        return value;
      },
      (value: string) => value === "T".repeat(48) || value === "U".repeat(48),
    );
    expect(token).toBe("V".repeat(48));
    expect(seenArguments).toEqual([
      [48, settings.TOKEN_ALPHABET],
      [48, settings.TOKEN_ALPHABET],
      [48, settings.TOKEN_ALPHABET],
    ]);
  });

  it("échoue (chaîne vide) après épuisement des tentatives", () => {
    const token = settings.generateToken(
      () => "T".repeat(48),
      () => true,
    );
    expect(token).toBe("");
    let calls = 0;
    settings.generateToken(
      () => {
        calls += 1;
        return "T".repeat(48);
      },
      () => true,
    );
    expect(calls).toBe(settings.TOKEN_MAX_ATTEMPTS);
  });

  it("refuse un jeton de mauvaise longueur", () => {
    const token = settings.generateToken(
      (_length: number, _alphabet: string) => "court",
      () => false,
    );
    expect(token).toBe("");
  });
});

describe("borrower-settings — isUniqueViolation", () => {
  it("reconnaît les formes PocketBase et SQLite de collision unique", () => {
    expect(
      settings.isUniqueViolation(
        new Error(
          'Failed to create new record: field "team": Value must be unique.',
        ),
      ),
    ).toBe(true);
    expect(
      settings.isUniqueViolation(
        new Error("validation_not_unique: idx_team_borrower_settings_team"),
      ),
    ).toBe(true);
    expect(
      settings.isUniqueViolation(
        new Error("UNIQUE constraint failed: team_borrower_settings.token"),
      ),
    ).toBe(true);
  });

  it("laisse passer les autres erreurs", () => {
    expect(
      settings.isUniqueViolation(
        new Error("Failed to save record: missing required field"),
      ),
    ).toBe(false);
    expect(settings.isUniqueViolation(null)).toBe(false);
  });
});

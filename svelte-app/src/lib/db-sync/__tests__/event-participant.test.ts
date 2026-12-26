/**
 * Prédicat participant d'un événement — lib pure autonome
 * `pocketbase/pb_hooks/lib/event-participant.js` : créateur, `guestUsers`,
 * membres des équipes liées (`teamsMembers` aplatis).
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import * as participantModule from "../../../../../pocketbase/pb_hooks/lib/event-participant.js";

interface ParticipantModule {
  isEventParticipant: (
    eventFact: {
      createdBy?: string;
      guestUsers?: string[];
      teamsMembers?: string[];
    },
    userId: string,
  ) => boolean;
}

const mod = participantModule as unknown as ParticipantModule;

const EMPTY_FACT = { createdBy: "", guestUsers: [], teamsMembers: [] };

describe("isEventParticipant — prédicat participant", () => {
  it("créateur de l'événement", () => {
    expect(
      mod.isEventParticipant(
        { ...EMPTY_FACT, createdBy: "u-creator" },
        "u-creator",
      ),
    ).toBe(true);
    expect(
      mod.isEventParticipant(
        { ...EMPTY_FACT, createdBy: "u-creator" },
        "u-other",
      ),
    ).toBe(false);
  });

  it("invité (`guestUsers`)", () => {
    expect(
      mod.isEventParticipant(
        { ...EMPTY_FACT, guestUsers: ["u-guest", "u-guest2"] },
        "u-guest2",
      ),
    ).toBe(true);
    expect(
      mod.isEventParticipant({ ...EMPTY_FACT, guestUsers: ["u-guest"] }, "u-x"),
    ).toBe(false);
  });

  it("membre d'une équipe liée (`teamsMembers` aplatis)", () => {
    expect(
      mod.isEventParticipant(
        { ...EMPTY_FACT, teamsMembers: ["u-m1", "u-m2", "u-m3"] },
        "u-m3",
      ),
    ).toBe(true);
    expect(
      mod.isEventParticipant(
        { ...EMPTY_FACT, teamsMembers: ["u-m1", "u-m2"] },
        "u-outsider",
      ),
    ).toBe(false);
  });

  it("aucun des trois rôles → false ; fait vide ou userId vide → false", () => {
    expect(mod.isEventParticipant(EMPTY_FACT, "u-x")).toBe(false);
    expect(mod.isEventParticipant(EMPTY_FACT, "")).toBe(false);
    expect(
      mod.isEventParticipant(
        { createdBy: "", guestUsers: [], teamsMembers: [] },
        "",
      ),
    ).toBe(false);
    expect(mod.isEventParticipant(null, "u-x")).toBe(false);
    expect(mod.isEventParticipant({}, "u-x")).toBe(false);
  });

  it("un seul rôle suffit, les faits partiels sont tolérés", () => {
    expect(mod.isEventParticipant({ createdBy: "u-1" }, "u-1")).toBe(true);
    expect(mod.isEventParticipant({ guestUsers: ["u-1"] }, "u-1")).toBe(true);
    expect(mod.isEventParticipant({ teamsMembers: ["u-1"] }, "u-1")).toBe(true);
  });

  it("lib pure autonome : aucun require ni $app", () => {
    const source = readFileSync(
      fileURLToPath(
        new URL(
          "../../../../../pocketbase/pb_hooks/lib/event-participant.js",
          import.meta.url,
        ),
      ),
      "utf8",
    );
    const code = source
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/\brequire\s*\(/);
    expect(code).not.toContain("$app");
  });
});

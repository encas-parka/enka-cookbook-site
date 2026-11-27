/**
 * Limite client de `teamdocs.content` — même unité que PocketBase : les points
 * de code (runes), ni les octets ni les unités UTF-16.
 *
 * Bordure 10 000 / 10 001, emoji compté 1, message nul sous la limite et
 * formatage fr-FR des compteurs.
 */

import { describe, it, expect } from "vitest";
import {
  TEAMDOC_CONTENT_MAX_LENGTH,
  formatTeamdocCount,
  teamdocContentError,
  teamdocContentLength,
} from "../teamdocs";

/** `Intl` produit une espace fine insécable : on la ramène à l'espace ASCII. */
function plain(value: string): string {
  return value.replace(/[\u202f\u00a0\s]/g, " ");
}

describe("teamdocContentLength", () => {
  it("compte les points de code, pas les unités UTF-16", () => {
    expect(teamdocContentLength("")).toBe(0);
    expect(teamdocContentLength("abc")).toBe(3);
    expect("🔥".length).toBe(2);
    expect(teamdocContentLength("🔥")).toBe(1);
    expect(teamdocContentLength("a🔥b")).toBe(3);
  });

  it("un texte de 6 000 emoji reste sous la limite malgré 12 000 unités", () => {
    const text = "🔥".repeat(6000);
    expect(text.length).toBe(12000);
    expect(teamdocContentLength(text)).toBe(6000);
    expect(teamdocContentError(text)).toBeNull();
  });
});

describe("teamdocContentError", () => {
  it("accepte exactement la limite", () => {
    const text = "a".repeat(TEAMDOC_CONTENT_MAX_LENGTH);
    expect(teamdocContentError(text)).toBeNull();
  });

  it("accepte exactement la limite en emoji", () => {
    expect(
      teamdocContentError("🔥".repeat(TEAMDOC_CONTENT_MAX_LENGTH)),
    ).toBeNull();
  });

  it("refuse un point de code de plus", () => {
    const text = "a".repeat(TEAMDOC_CONTENT_MAX_LENGTH + 1);
    const message = teamdocContentError(text);

    expect(message).not.toBeNull();
    expect(plain(message!)).toBe(
      "Le document dépasse la limite de 10 000 caractères (10 001).",
    );
  });

  it("refuse 10 001 emoji (points de code, pas unités)", () => {
    const message = teamdocContentError(
      "🔥".repeat(TEAMDOC_CONTENT_MAX_LENGTH + 1),
    );

    expect(plain(message!)).toContain("(10 001)");
  });
});

describe("formatTeamdocCount", () => {
  it("groupe les milliers en fr-FR", () => {
    expect(plain(formatTeamdocCount(0))).toBe("0");
    expect(plain(formatTeamdocCount(1234))).toBe("1 234");
    expect(plain(formatTeamdocCount(TEAMDOC_CONTENT_MAX_LENGTH))).toBe(
      "10 000",
    );
    expect(plain(formatTeamdocCount(12345))).toBe("12 345");
  });
});

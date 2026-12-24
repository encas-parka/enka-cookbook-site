import { describe, it, expect } from "vitest";
import { formatContactRequestDate } from "../contact-request-status";
import { formatDateDayMonthShort } from "../date-helpers";

describe("formatContactRequestDate", () => {
  it("rend une chaîne vide pour une valeur vide ou invalide", () => {
    expect(formatContactRequestDate(null)).toBe("");
    expect(formatContactRequestDate(undefined)).toBe("");
    expect(formatContactRequestDate("")).toBe("");
    expect(formatContactRequestDate("pas-une-date")).toBe("");
  });

  it("rend une date PocketBase à espace comme sa forme ISO T", () => {
    expect(formatContactRequestDate("2026-12-24 12:00:00.000Z")).toBe(
      formatContactRequestDate("2026-12-24T12:00:00.000Z"),
    );
  });

  it("délègue à formatDateDayMonthShort", () => {
    expect(formatContactRequestDate("2026-12-24 12:00:00.000Z")).toBe(
      formatDateDayMonthShort("2026-12-24 12:00:00.000Z"),
    );
    expect(formatContactRequestDate("2026-12-24 12:00:00.000Z", true)).toBe(
      formatDateDayMonthShort("2026-12-24 12:00:00.000Z", { withTime: true }),
    );
  });

  it("ajoute l'heure locale uniquement quand withTime est vrai", () => {
    const withTime = formatContactRequestDate("2026-12-24 12:00:00.000Z", true);
    expect(withTime).toContain(":");
    expect(formatContactRequestDate("2026-12-24 12:00:00.000Z")).not.toContain(
      ":",
    );
  });
});

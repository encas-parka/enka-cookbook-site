import { describe, it, expect } from "vitest";
import {
  contactRequestStatusLabel,
  contactRequestTypeLabel,
  formatContactRequestDate,
  formatContactRequestEventDate,
} from "../contact-request-status";
import { formatDateDayMonthShort } from "../date-helpers";

describe("contactRequestStatusLabel", () => {
  it("new vaut À traiter, les autres libellés restent inchangés", () => {
    expect(contactRequestStatusLabel("new")).toBe("À traiter");
    expect(contactRequestStatusLabel("read")).toBe("Lue");
    expect(contactRequestStatusLabel("answered")).toBe("Répondue");
    expect(contactRequestStatusLabel("archived")).toBe("Archivée");
  });
});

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

describe("contactRequestTypeLabel", () => {
  it("seule la proposition d'événement porte un badge", () => {
    expect(contactRequestTypeLabel("event")).toBe("Proposition d'événement");
    expect(contactRequestTypeLabel("other")).toBe("");
    expect(contactRequestTypeLabel(undefined)).toBe("");
    expect(contactRequestTypeLabel("inconnu")).toBe("");
  });
});

describe("formatContactRequestEventDate", () => {
  it("rend le jour complet en français depuis une date PocketBase ou une saisie", () => {
    expect(formatContactRequestEventDate("2026-06-20")).toBe("20 juin 2026");
    expect(formatContactRequestEventDate("2026-06-20 00:00:00.000Z")).toBe(
      "20 juin 2026",
    );
  });

  it("rend une chaîne vide pour une valeur absente ou invalide", () => {
    expect(formatContactRequestEventDate(null)).toBe("");
    expect(formatContactRequestEventDate(undefined)).toBe("");
    expect(formatContactRequestEventDate("")).toBe("");
    expect(formatContactRequestEventDate("pas-une-date")).toBe("");
  });
});

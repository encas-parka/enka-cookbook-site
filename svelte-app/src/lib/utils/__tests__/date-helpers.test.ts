import { describe, it, expect } from "vitest";
import {
  addCalendarDays,
  extractDate,
  formatDateDayMonthShort,
  formatDateRange,
  formatDateRelativeShort,
  isValidInputDay,
  normalizeInputDay,
  toInputDate,
  todayInputDate,
} from "../date-helpers";

describe("toInputDate", () => {
  it("extrait la date du format PocketBase (séparateur espace)", () => {
    expect(toInputDate("2026-05-08 00:00:00.000Z")).toBe("2026-05-08");
    expect(toInputDate("2026-12-31 14:30:00.123Z")).toBe("2026-12-31");
  });

  it("extrait la date du format ISO 8601 (séparateur T)", () => {
    expect(toInputDate("2026-05-08T00:00:00.000Z")).toBe("2026-05-08");
    expect(toInputDate("2026-05-08T22:15:00")).toBe("2026-05-08");
  });

  it("laisse une date YYYY-MM-DD pure inchangée (idempotent)", () => {
    expect(toInputDate("2026-05-08")).toBe("2026-05-08");
  });

  it("renvoie une chaîne vide pour une valeur vide, null ou non-date", () => {
    expect(toInputDate("")).toBe("");
    expect(toInputDate(null)).toBe("");
    expect(toInputDate(undefined)).toBe("");
    expect(toInputDate("pas-une-date")).toBe("");
  });
});

describe("extractDate", () => {
  it("reste compatible avec les datetimes ISO `T` (JSON repas écrit côté client)", () => {
    expect(extractDate("2026-10-14T20:00:00.000Z")).toBe("2026-10-14");
  });

  it("extrait aussi la date des records PocketBase (espace)", () => {
    expect(extractDate("2026-05-08 00:00:00.000Z")).toBe("2026-05-08");
  });
});

describe("isValidInputDay", () => {
  it("valide un jour calendaire réel, bissextile compris", () => {
    expect(isValidInputDay("2024-02-29")).toBe(true);
    expect(isValidInputDay("2026-12-25")).toBe(true);
  });

  it("rejette un jour qui déborde du calendrier", () => {
    expect(isValidInputDay("2026-02-29")).toBe(false);
    expect(isValidInputDay("2026-13-01")).toBe(false);
  });

  it("rejette une forme incomplète ou vide", () => {
    expect(isValidInputDay("2026-1-1")).toBe(false);
    expect(isValidInputDay("")).toBe(false);
    expect(isValidInputDay("pas-une-date")).toBe(false);
  });

  it("accepte un datetime ISO en préfixe", () => {
    expect(isValidInputDay("2026-12-25T10:00")).toBe(true);
    expect(isValidInputDay("2026-02-29T10:00")).toBe(false);
  });
});

describe("normalizeInputDay", () => {
  it("rend le jour canonique d'un préfixe valide", () => {
    expect(normalizeInputDay("2026-12-25")).toBe("2026-12-25");
    expect(normalizeInputDay("2026-12-25T10:00")).toBe("2026-12-25");
    expect(normalizeInputDay("2026-12-25 08:00:00.000Z")).toBe("2026-12-25");
  });

  it("rend une chaîne vide pour une date invalide ou absente", () => {
    expect(normalizeInputDay("2026-02-29")).toBe("");
    expect(normalizeInputDay("2026-13-01")).toBe("");
    expect(normalizeInputDay("2026-1-1")).toBe("");
    expect(normalizeInputDay("")).toBe("");
    expect(normalizeInputDay(null)).toBe("");
    expect(normalizeInputDay(undefined)).toBe("");
  });
});

describe("todayInputDate", () => {
  it("rend le jour local au format input, sans bascule UTC", () => {
    // 23 h 30 locales : toISOString() pourrait déjà être le lendemain en UTC.
    expect(todayInputDate(new Date(2026, 10, 11, 23, 30))).toBe("2026-11-11");
  });
});

describe("addCalendarDays", () => {
  it("décale une journée locale sans passer par UTC", () => {
    expect(addCalendarDays("2026-11-12", 1)).toBe("2026-11-13");
    expect(addCalendarDays("2026-11-01", -1)).toBe("2026-10-31");
    expect(addCalendarDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("accepte un datetime PocketBase et rend une journée", () => {
    expect(addCalendarDays("2026-11-12 08:00:00.000Z", 1)).toBe("2026-11-13");
  });

  it("laisse une valeur non datée inchangée", () => {
    expect(addCalendarDays("pas-une-date", 1)).toBe("pas-une-date");
  });
});

describe("formatDateRelativeShort", () => {
  const NOW = new Date(2026, 11, 12, 12, 0);
  const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

  it("gradue la durée de « à l'instant » à « 23 h »", () => {
    expect(formatDateRelativeShort(ago(30 * 1000), NOW)).toBe("à l'instant");
    expect(formatDateRelativeShort(ago(5 * 60 * 1000), NOW)).toBe("5 min");
    expect(formatDateRelativeShort(ago(59 * 60 * 1000), NOW)).toBe("59 min");
    expect(formatDateRelativeShort(ago(3 * 60 * 60 * 1000), NOW)).toBe("3 h");
    expect(formatDateRelativeShort(ago(23 * 60 * 60 * 1000), NOW)).toBe("23 h");
  });

  it("bascule sur les jours calendaires après 24 h", () => {
    expect(formatDateRelativeShort("2026-12-11T11:00:00", NOW)).toBe("hier");
    expect(formatDateRelativeShort("2026-12-10T18:00:00", NOW)).toBe("2 j");
    expect(formatDateRelativeShort("2026-12-06T08:00:00", NOW)).toBe("6 j");
    expect(formatDateRelativeShort("2026-12-05T08:00:00", NOW)).toBe("05/12");
  });

  it("ajoute l'année seulement si elle diffère de l'année courante", () => {
    expect(formatDateRelativeShort("2026-01-02T08:00:00", NOW)).toBe("02/01");
    expect(formatDateRelativeShort("2025-12-05T08:00:00", NOW)).toBe(
      "05/12/2025",
    );
  });

  it("rend une chaîne vide sans date exploitable", () => {
    expect(formatDateRelativeShort(null, NOW)).toBe("");
    expect(formatDateRelativeShort(undefined, NOW)).toBe("");
    expect(formatDateRelativeShort("pas-une-date", NOW)).toBe("");
  });
});

describe("formatDateDayMonthShort", () => {
  it("rend une date PocketBase à espace comme sa forme ISO T", () => {
    const expected = new Date("2026-12-24T12:00:00.000Z").toLocaleDateString(
      "fr-FR",
      { day: "numeric", month: "short" },
    );
    expect(formatDateDayMonthShort("2026-12-24 12:00:00.000Z")).toBe(expected);
    expect(formatDateDayMonthShort("2026-12-24T12:00:00.000Z")).toBe(expected);
  });

  it("ajoute l'heure locale sur deux chiffres avec withTime", () => {
    const expected = new Date("2026-12-24T12:00:00.000Z").toLocaleDateString(
      "fr-FR",
      { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" },
    );
    const withTime = formatDateDayMonthShort("2026-12-24 12:00:00.000Z", {
      withTime: true,
    });
    expect(withTime).toBe(expected);
    expect(withTime).toContain(":");
    expect(formatDateDayMonthShort("2026-12-24 12:00:00.000Z")).not.toContain(
      ":",
    );
  });

  it("rend une chaîne vide pour une valeur vide ou invalide", () => {
    expect(formatDateDayMonthShort(null)).toBe("");
    expect(formatDateDayMonthShort("")).toBe("");
    expect(formatDateDayMonthShort("pas-une-date")).toBe("");
  });
});

describe("formatDateRange", () => {
  const NOW = new Date(2026, 0, 1);

  it("même jour : « Le … »", () => {
    expect(formatDateRange("2026-03-12", "2026-03-12", NOW)).toBe("Le 12 mars");
    expect(formatDateRange("2027-03-12", "2027-03-12", NOW)).toBe(
      "Le 12 mars 2027",
    );
  });

  it("même mois : le mois n'est écrit qu'une fois", () => {
    expect(formatDateRange("2026-03-12", "2026-03-14", NOW)).toBe(
      "Du 12 au 14 mars",
    );
    expect(formatDateRange("2027-03-12", "2027-03-14", NOW)).toBe(
      "Du 12 au 14 mars 2027",
    );
  });

  it("mois différents : les deux mois, l'année sur la fin si utile", () => {
    expect(formatDateRange("2026-03-12", "2026-04-14", NOW)).toBe(
      "Du 12 mars au 14 avr.",
    );
    expect(formatDateRange("2027-03-12", "2027-04-14", NOW)).toBe(
      "Du 12 mars au 14 avr. 2027",
    );
  });

  it("années différentes : les deux années", () => {
    expect(formatDateRange("2026-12-30", "2027-01-02", NOW)).toBe(
      "Du 30 déc. 2026 au 2 janv. 2027",
    );
  });

  it("borne unique : « Le … » ou « Jusqu'au … »", () => {
    expect(formatDateRange("2026-03-12", null, NOW)).toBe("Le 12 mars");
    expect(formatDateRange(null, "2026-03-14", NOW)).toBe("Jusqu'au 14 mars");
  });

  it("extrait la journée des datetimes PocketBase", () => {
    expect(
      formatDateRange(
        "2026-03-12 00:00:00.000Z",
        "2026-03-14 00:00:00.000Z",
        NOW,
      ),
    ).toBe("Du 12 au 14 mars");
  });

  it("rend une chaîne vide sans date exploitable", () => {
    expect(formatDateRange(null, undefined, NOW)).toBe("");
    expect(formatDateRange("", "", NOW)).toBe("");
  });
});

import { describe, expect, it } from "vitest";
import {
  EVENT_PUBLIC_DESCRIPTION_MAX,
  EVENT_PUBLIC_LOCATION_MAX,
  validateEventPublicFields,
} from "../event-public-fields";

const VALID = {
  description: "Description publique",
  location: "Lieu public",
  dateStart: "2026-12-24",
  dateEnd: "2026-12-26",
};

describe("validateEventPublicFields — bornes et dates publiques", () => {
  it("accepte des champs publics valides", () => {
    expect(validateEventPublicFields(VALID)).toBeNull();
  });

  it("refuse une description ou un lieu au-delà de la borne serveur", () => {
    expect(
      validateEventPublicFields({
        ...VALID,
        description: "x".repeat(EVENT_PUBLIC_DESCRIPTION_MAX + 1),
      }),
    ).toContain("description publique");
    expect(
      validateEventPublicFields({
        ...VALID,
        location: "x".repeat(EVENT_PUBLIC_LOCATION_MAX + 1),
      }),
    ).toContain("lieu public");
    expect(
      validateEventPublicFields({
        ...VALID,
        description: "x".repeat(EVENT_PUBLIC_DESCRIPTION_MAX),
        location: "x".repeat(EVENT_PUBLIC_LOCATION_MAX),
      }),
    ).toBeNull();
  });

  it("exige une date de début publique et une fin postérieure ou égale", () => {
    expect(validateEventPublicFields({ ...VALID, dateStart: "  " })).toContain(
      "date de début publique",
    );
    expect(
      validateEventPublicFields({ ...VALID, dateEnd: "2026-12-23" }),
    ).toContain("date de fin publique");
    expect(
      validateEventPublicFields({
        ...VALID,
        dateEnd: VALID.dateStart,
      }),
    ).toBeNull();
  });

  it("n'exige pas de date quand l'opt-in public n'est pas requis", () => {
    expect(
      validateEventPublicFields(
        { ...VALID, dateStart: "", dateEnd: "2026-12-23" },
        { requireStartDate: false },
      ),
    ).toBeNull();
  });
});

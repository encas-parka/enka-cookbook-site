import { describe, it, expect } from "vitest";
import { normalizeText } from "../normalize-text";

describe("normalizeText", () => {
  it("retire les diacritiques et passe en minuscules", () => {
    expect(normalizeText("Été à Noël")).toBe("ete a noel");
  });

  it("normalise la casse", () => {
    expect(normalizeText("CAMILLE")).toBe("camille");
    expect(normalizeText("Été")).toBe(normalizeText("été"));
  });

  it("rend une chaîne vide pour une chaîne vide et préserve les espaces", () => {
    expect(normalizeText("")).toBe("");
    expect(normalizeText("   ")).toBe("   ");
  });
});

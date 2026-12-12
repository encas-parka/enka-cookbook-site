/**
 * @vitest-environment happy-dom
 */
/**
 * documentsSeen — contrat du point « non lu » partagé par toutes les surfaces.
 * Un bug plausible (clé d'utilisateur oubliée, date de vue ignorée) doit
 * rougir ici sans monter de composant.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { documentsSeen } from "../seen.svelte";

const doc = (id: string, updated: string) => ({ id, updated });

describe("documentsSeen", () => {
  beforeEach(() => {
    localStorage.clear();
    documentsSeen.reset();
  });

  it("jamais ouvert sur cet appareil : non lu", () => {
    expect(
      documentsSeen.isUnread(doc("d1", "2026-06-08T10:00:00.000Z"), "u1"),
    ).toBe(true);
  });

  it("marquer vu efface le point et persiste la date", () => {
    const updated = "2026-06-08T10:00:00.000Z";
    const item = doc("d1", updated);
    documentsSeen.markSeen(item, "u1");

    expect(documentsSeen.isUnread(item, "u1")).toBe(false);
    expect(localStorage.getItem("teamdocs:seen:u1:d1")).toBe(
      String(Date.parse(updated)),
    );
  });

  it("une modification postérieure à la vue rallume le point", () => {
    documentsSeen.markSeen(doc("d1", "2026-06-08T10:00:00.000Z"), "u1");
    expect(
      documentsSeen.isUnread(doc("d1", "2026-06-09T10:00:00.000Z"), "u1"),
    ).toBe(true);
  });

  it("isolation par utilisateur sur le même appareil", () => {
    const item = doc("d1", "2026-06-08T10:00:00.000Z");
    documentsSeen.markSeen(item, "u1");

    expect(documentsSeen.isUnread(item, "u1")).toBe(false);
    expect(documentsSeen.isUnread(item, "u2")).toBe(true);
  });

  it("sans utilisateur, aucun document n'est non lu", () => {
    expect(
      documentsSeen.isUnread(doc("d1", "2026-06-08T10:00:00.000Z"), ""),
    ).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { resetLinkSentMessage } from "../messages";

describe("resetLinkSentMessage", () => {
  it("nomme l'adresse et rappelle de vérifier le dossier spam", () => {
    const message = resetLinkSentMessage("alice@example.org");

    expect(message).toContain("alice@example.org");
    expect(message).toContain("lien de réinitialisation");
    expect(message).toContain("dossier spam");
  });

  it("reste correct sans adresse", () => {
    expect(resetLinkSentMessage("")).toContain("vient de vous être envoyé.");
  });
});

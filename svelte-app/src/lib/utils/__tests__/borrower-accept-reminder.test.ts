import { describe, it, expect } from "vitest";
import {
  BORROWER_RETURN_SETTING_NAME,
  buildBorrowerAcceptReminder,
  isBorrowerDepositedLoan,
} from "../borrower-accept-reminder";

const MEMBERS = [
  { id: "member-a", userId: "member-a", name: "Alice" },
  { id: "member-b", userId: "member-b", name: "Bob" },
];

describe("isBorrowerDepositedLoan — prêt déposé par un emprunteur", () => {
  it("borrowerUser hors des membres de l'équipe → prêt emprunteur", () => {
    expect(
      isBorrowerDepositedLoan({ borrowerUser: "borrower-x" }, MEMBERS),
    ).toBe(true);
  });

  it("borrowerUser membre de l'équipe → faux", () => {
    expect(isBorrowerDepositedLoan({ borrowerUser: "member-a" }, MEMBERS)).toBe(
      false,
    );
  });

  it("borrowerUser vide ou nul (historique) → faux", () => {
    expect(isBorrowerDepositedLoan({ borrowerUser: "" }, MEMBERS)).toBe(false);
    expect(isBorrowerDepositedLoan({ borrowerUser: null }, MEMBERS)).toBe(
      false,
    );
    expect(isBorrowerDepositedLoan({}, MEMBERS)).toBe(false);
    expect(isBorrowerDepositedLoan({ borrowerUser: undefined }, MEMBERS)).toBe(
      false,
    );
  });
});

describe("buildBorrowerAcceptReminder — contenu du rappel", () => {
  it("nomme le réglage, son effet et le chemin pour le changer", () => {
    const reminder = buildBorrowerAcceptReminder();
    expect(reminder).toContain(BORROWER_RETURN_SETTING_NAME);
    expect(reminder).toContain(
      "seul un membre de l'équipe peut enregistrer le retour",
    );
    expect(reminder).toContain("onglet « Emprunteurs »");
  });
});

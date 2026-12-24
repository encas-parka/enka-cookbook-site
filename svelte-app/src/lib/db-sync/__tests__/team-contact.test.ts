/**
 * Formulaire public de contact — normalisation, validation et curseur de
 * retention. Le test importe le module reel du hook (aucune copie TS).
 */

import { describe, expect, it } from "vitest";

import * as contactModule from "../../../../../pocketbase/pb_hooks/lib/team-contact.js";

interface Evaluation {
  honeypot: boolean;
  valid: boolean;
  values: { senderName: string; senderEmail: string; message: string };
  errors: Record<string, string>;
  errorList: Array<{ field: string; message: string }>;
}

const contact = contactModule as unknown as {
  SENDER_NAME_MAX: number;
  SENDER_EMAIL_MAX: number;
  MESSAGE_MAX: number;
  FIELD_ORDER: string[];
  evaluateSubmission: (raw: Record<string, unknown>) => Evaluation;
  isValidEmail: (value: unknown) => boolean;
  computeRetentionCutoff: (now?: Date | string | number) => string;
};

describe("evaluateSubmission — normalisation et validation", () => {
  it("normalise espaces, fins de ligne et accepte une soumission valide", () => {
    const result = contact.evaluateSubmission({
      senderName: "  Camille   Dupont \n",
      senderEmail: "  Camille@Example.TEST ",
      message: "  Bonjour !\r\n\r\nPouvez-vous cuisiner samedi ?\r\n",
    });

    expect(result.honeypot).toBe(false);
    expect(result.valid).toBe(true);
    expect(result.values).toEqual({
      senderName: "Camille Dupont",
      senderEmail: "Camille@Example.TEST",
      message: "Bonjour !\n\nPouvez-vous cuisiner samedi ?",
    });
    expect(result.errors).toEqual({});
    expect(result.errorList).toEqual([]);
  });

  it("signale chaque champ requis vide, dans l'ordre stable du formulaire", () => {
    const result = contact.evaluateSubmission({
      senderName: "   ",
      senderEmail: "",
      message: " \n ",
    });

    expect(result.valid).toBe(false);
    expect(Object.keys(result.errors)).toEqual(contact.FIELD_ORDER);
    expect(result.errors.senderName).toContain("nom");
    expect(result.errors.senderEmail).toContain("email");
    expect(result.errors.message).toContain("message");
    expect(result.errorList).toEqual([
      { field: "senderName", message: result.errors.senderName },
      { field: "senderEmail", message: result.errors.senderEmail },
      { field: "message", message: result.errors.message },
    ]);
  });

  it("borne le nom et le message aux limites du schema", () => {
    const nameTooLong = contact.evaluateSubmission({
      senderName: "n".repeat(contact.SENDER_NAME_MAX + 1),
      senderEmail: "a@b.test",
      message: "ok",
    });
    expect(nameTooLong.errors.senderName).toContain(
      String(contact.SENDER_NAME_MAX),
    );
    expect(nameTooLong.errorList.map((e) => e.field)).toEqual(["senderName"]);

    const nameAtLimit = contact.evaluateSubmission({
      senderName: "n".repeat(contact.SENDER_NAME_MAX),
      senderEmail: "a@b.test",
      message: "ok",
    });
    expect(nameAtLimit.valid).toBe(true);

    const messageTooLong = contact.evaluateSubmission({
      senderName: "Camille",
      senderEmail: "a@b.test",
      message: "m".repeat(contact.MESSAGE_MAX + 1),
    });
    expect(messageTooLong.errors.message).toContain(
      String(contact.MESSAGE_MAX),
    );

    const messageAtLimit = contact.evaluateSubmission({
      senderName: "Camille",
      senderEmail: "a@b.test",
      message: "m".repeat(contact.MESSAGE_MAX),
    });
    expect(messageAtLimit.valid).toBe(true);
  });

  it("refuse les emails invalides, CR/LF et au-dela de 254 caracteres", () => {
    const invalidEmails = [
      "pas-un-email",
      "a@b",
      "a b@c.fr",
      "a@b.c\r\nBcc: x@y.fr",
      "a@b.c\nx@y.fr",
      "x".repeat(contact.SENDER_EMAIL_MAX - 4) + "@b.fr",
    ];
    for (const senderEmail of invalidEmails) {
      const result = contact.evaluateSubmission({
        senderName: "Camille",
        senderEmail,
        message: "Bonjour",
      });
      expect(result.valid, `email=${JSON.stringify(senderEmail)}`).toBe(false);
      expect(result.errors.senderEmail).toBeTruthy();
    }

    expect(contact.isValidEmail("camille@example.test")).toBe(true);
    expect(contact.isValidEmail("  camille@example.test  ")).toBe(true);
    expect(contact.isValidEmail("camille@example.test\r\n")).toBe(false);
    expect(contact.isValidEmail("")).toBe(false);
  });

  it("champ piege rempli : drapeau honeypot, aucune erreur, aucune valeur exploitee", () => {
    const result = contact.evaluateSubmission({
      senderName: "",
      senderEmail: "pas-un-email",
      message: "",
      website: "https://spam.example",
    });

    expect(result.honeypot).toBe(true);
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual({});
    expect(result.errorList).toEqual([]);
  });

  it("champ piege vide ou espaces : soumission normale", () => {
    const result = contact.evaluateSubmission({
      senderName: "Camille",
      senderEmail: "camille@example.test",
      message: "Bonjour",
      website: "   ",
    });
    expect(result.honeypot).toBe(false);
    expect(result.valid).toBe(true);
  });
});

describe("computeRetentionCutoff", () => {
  it("retranche 12 mois (365 jours) et rend une date au format PocketBase (espace)", () => {
    expect(contact.computeRetentionCutoff("2026-12-24T12:00:00.000Z")).toBe(
      "2025-12-24 12:00:00.000Z",
    );
  });

  it("reste deterministe sur une date invalide (repli maintenant)", () => {
    const cutoff = contact.computeRetentionCutoff("pas-une-date");
    expect(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(cutoff)).toBe(
      true,
    );
  });
});

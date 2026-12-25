/**
 * Formulaire public de contact — normalisation, validation (dont type de
 * demande et champs d'événement) et curseur de rétention. Le test importe le
 * module réel du hook (aucune copie TS).
 */

import { describe, expect, it } from "vitest";

import * as contactModule from "../../../../../pocketbase/pb_hooks/lib/team-contact.js";

interface EvaluationValues {
  senderName: string;
  senderEmail: string;
  subject: string;
  message: string;
  requestType: "event" | "other";
  eventDate: string;
  eventCovers: string;
  eventLocation: string;
}

interface Evaluation {
  honeypot: boolean;
  valid: boolean;
  values: EvaluationValues;
  errors: Record<string, string>;
  errorList: Array<{ field: string; message: string }>;
}

const contact = contactModule as unknown as {
  SENDER_NAME_MAX: number;
  SENDER_EMAIL_MAX: number;
  SUBJECT_MAX: number;
  MESSAGE_MAX: number;
  REPLY_BODY_MAX: number;
  REPLY_TOKEN_LENGTH: number;
  REPLY_TOKEN_ALPHABET: string;
  EVENT_LOCATION_MAX: number;
  EVENT_COVERS_MAX: number;
  FIELD_ORDER: string[];
  REQUEST_TYPES: string[];
  evaluateSubmission: (raw: Record<string, unknown>) => Evaluation;
  normalizeRequestType: (raw: unknown) => "event" | "other";
  isValidEventDate: (value: unknown) => boolean;
  normalizeEventCovers: (raw: unknown) => string;
  normalizeSubject: (raw: unknown) => string;
  isValidEmail: (value: unknown) => boolean;
  generateReplyToken: (randomFn: (n: number, a: string) => unknown) => string;
  computeRetentionCutoff: (now?: string | Date | number) => string;
};

const VALID_BASE = {
  senderName: "Camille",
  senderEmail: "camille@example.test",
  subject: "Question",
  message: "Bonjour",
};

describe("evaluateSubmission — normalisation et validation", () => {
  it("normalise espaces, fins de ligne et accepte une soumission valide", () => {
    const result = contact.evaluateSubmission({
      senderName: "  Camille   Dupont \n",
      senderEmail: "  Camille@Example.TEST ",
      subject: "  Fête\r\nde\tquartier ",
      message: "  Bonjour !\r\n\r\nPouvez-vous cuisiner samedi ?\r\n",
    });

    expect(result.honeypot).toBe(false);
    expect(result.valid).toBe(true);
    expect(result.values).toEqual({
      senderName: "Camille Dupont",
      senderEmail: "Camille@Example.TEST",
      subject: "Fête de quartier",
      message: "Bonjour !\n\nPouvez-vous cuisiner samedi ?",
      requestType: "other",
      eventDate: "",
      eventCovers: "",
      eventLocation: "",
    });
    expect(result.errors).toEqual({});
    expect(result.errorList).toEqual([]);
  });

  it("signale chaque champ requis vide, dans l'ordre stable du formulaire", () => {
    const result = contact.evaluateSubmission({
      senderName: "   ",
      senderEmail: "",
      subject: " ",
      message: " \n ",
    });

    expect(result.valid).toBe(false);
    expect(Object.keys(result.errors)).toEqual(
      contact.FIELD_ORDER.filter((field) => field in result.errors),
    );
    expect(result.errors.senderName).toContain("nom");
    expect(result.errors.senderEmail).toContain("email");
    expect(result.errors.subject).toBe("Indiquez l'objet de votre message.");
    expect(result.errors.message).toContain("message");
    expect(result.errorList).toEqual([
      { field: "senderName", message: result.errors.senderName },
      { field: "senderEmail", message: result.errors.senderEmail },
      { field: "subject", message: result.errors.subject },
      { field: "message", message: result.errors.message },
    ]);
  });

  it("borne le nom et le message aux limites du schema", () => {
    const nameTooLong = contact.evaluateSubmission({
      ...VALID_BASE,
      senderName: "n".repeat(contact.SENDER_NAME_MAX + 1),
    });
    expect(nameTooLong.errors.senderName).toContain(
      String(contact.SENDER_NAME_MAX),
    );
    expect(nameTooLong.errorList.map((e) => e.field)).toEqual(["senderName"]);

    const nameAtLimit = contact.evaluateSubmission({
      ...VALID_BASE,
      senderName: "n".repeat(contact.SENDER_NAME_MAX),
    });
    expect(nameAtLimit.valid).toBe(true);

    const messageTooLong = contact.evaluateSubmission({
      ...VALID_BASE,
      message: "m".repeat(contact.MESSAGE_MAX + 1),
    });
    expect(messageTooLong.errors.message).toContain(
      String(contact.MESSAGE_MAX),
    );

    const messageAtLimit = contact.evaluateSubmission({
      ...VALID_BASE,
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
        ...VALID_BASE,
        senderEmail,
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
      requestType: "event",
      eventDate: "2026-06-20",
      website: "https://spam.example",
    });

    expect(result.honeypot).toBe(true);
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual({});
    expect(result.errorList).toEqual([]);
    expect(result.values.requestType).toBe("event");
  });

  it("champ piege vide ou espaces : soumission normale", () => {
    const result = contact.evaluateSubmission({
      ...VALID_BASE,
      website: "   ",
    });
    expect(result.honeypot).toBe(false);
    expect(result.valid).toBe(true);
  });
});

describe("evaluateSubmission — type de demande et champs d'événement", () => {
  it("type inconnu ou vide -> other", () => {
    expect(contact.REQUEST_TYPES).toEqual(["event", "other"]);
    for (const raw of [undefined, null, "", "  ", "festival", "EVENT"]) {
      expect(contact.normalizeRequestType(raw), String(raw)).toBe("other");
    }
    expect(contact.normalizeRequestType(" event ")).toBe("event");

    const result = contact.evaluateSubmission({
      ...VALID_BASE,
      requestType: "festival",
    });
    expect(result.valid).toBe(true);
    expect(result.values.requestType).toBe("other");
  });

  it("other : les champs événement sont jetés, valeurs normalisées vides, aucune erreur", () => {
    const result = contact.evaluateSubmission({
      ...VALID_BASE,
      requestType: "other",
      eventDate: "2026-06-20",
      eventCovers: "40",
      eventLocation: "Salle des fêtes",
    });

    expect(result.valid).toBe(true);
    expect(result.errors).toEqual({});
    expect(result.values.requestType).toBe("other");
    expect(result.values.eventDate).toBe("");
    expect(result.values.eventCovers).toBe("");
    expect(result.values.eventLocation).toBe("");
  });

  it("proposition d'événement complète : date, couverts, lieu normalisés", () => {
    const result = contact.evaluateSubmission({
      ...VALID_BASE,
      requestType: "event",
      eventDate: " 2026-06-20 ",
      eventCovers: " 40 ",
      eventLocation: "  Salle   des fêtes \n",
    });

    expect(result.valid).toBe(true);
    expect(result.errors).toEqual({});
    expect(result.values.requestType).toBe("event");
    expect(result.values.eventDate).toBe("2026-06-20");
    expect(result.values.eventCovers).toBe("40");
    expect(result.values.eventLocation).toBe("Salle des fêtes");
  });

  it("événement sans date : date requise, valeur conservée vide", () => {
    const result = contact.evaluateSubmission({
      ...VALID_BASE,
      requestType: "event",
      eventDate: "   ",
      eventCovers: "40",
      eventLocation: "Salle des fêtes",
    });

    expect(result.valid).toBe(false);
    expect(result.values.eventDate).toBe("");
    expect(result.errors.eventDate).toContain("date");
    expect(result.errorList).toEqual([
      { field: "eventDate", message: result.errors.eventDate },
    ]);
  });

  it("date invalide (format ou jour inexistant) : refusée, saisie conservée pour l'écho", () => {
    for (const eventDate of [
      "demain",
      "20/06/2026",
      "2026-13-01",
      "2026-02-31",
      "2026-00-10",
      "2026-06-20T10:00:00Z",
    ]) {
      expect(contact.isValidEventDate(eventDate), eventDate).toBe(false);
      const result = contact.evaluateSubmission({
        ...VALID_BASE,
        requestType: "event",
        eventDate,
      });
      expect(result.valid, eventDate).toBe(false);
      expect(result.values.eventDate).toBe(eventDate);
      expect(result.errors.eventDate).toContain("date valide");
    }

    expect(contact.isValidEventDate("2026-06-20")).toBe(true);
    expect(contact.isValidEventDate("2028-02-29")).toBe(true);
    expect(contact.isValidEventDate("2026-02-29")).toBe(false);
  });

  it("couverts : entier optionnel, 0 ou vide = non renseigné", () => {
    for (const raw of [undefined, null, "", "   ", "0", " 00 "]) {
      expect(contact.normalizeEventCovers(raw), String(raw)).toBe("");
      const result = contact.evaluateSubmission({
        ...VALID_BASE,
        requestType: "event",
        eventDate: "2026-06-20",
        eventCovers: raw,
      });
      expect(result.valid, String(raw)).toBe(true);
      expect(result.values.eventCovers, String(raw)).toBe("");
    }

    const atLimit = contact.evaluateSubmission({
      ...VALID_BASE,
      requestType: "event",
      eventDate: "2026-06-20",
      eventCovers: String(contact.EVENT_COVERS_MAX),
    });
    expect(atLimit.valid).toBe(true);
    expect(atLimit.values.eventCovers).toBe(String(contact.EVENT_COVERS_MAX));
  });

  it("couverts non entiers ou hors bornes : refusés, saisie conservée", () => {
    for (const eventCovers of [
      "2.5",
      "-3",
      "abc",
      String(contact.EVENT_COVERS_MAX + 1),
      "999999",
    ]) {
      const result = contact.evaluateSubmission({
        ...VALID_BASE,
        requestType: "event",
        eventDate: "2026-06-20",
        eventCovers,
      });
      expect(result.valid, eventCovers).toBe(false);
      expect(result.errors.eventCovers, eventCovers).toBeTruthy();
      expect(result.values.eventCovers, eventCovers).toBe(eventCovers);
    }

    const nonInteger = contact.evaluateSubmission({
      ...VALID_BASE,
      requestType: "event",
      eventDate: "2026-06-20",
      eventCovers: "2.5",
    });
    expect(nonInteger.errors.eventCovers).toContain("entier");

    const tooMany = contact.evaluateSubmission({
      ...VALID_BASE,
      requestType: "event",
      eventDate: "2026-06-20",
      eventCovers: String(contact.EVENT_COVERS_MAX + 1),
    });
    expect(tooMany.errors.eventCovers).toContain(
      String(contact.EVENT_COVERS_MAX),
    );
  });

  it("lieu : borne 200 caractères, espaces compactés", () => {
    const atLimit = contact.evaluateSubmission({
      ...VALID_BASE,
      requestType: "event",
      eventDate: "2026-06-20",
      eventLocation: "l".repeat(contact.EVENT_LOCATION_MAX),
    });
    expect(atLimit.valid).toBe(true);
    expect(atLimit.values.eventLocation).toHaveLength(
      contact.EVENT_LOCATION_MAX,
    );

    const tooLong = contact.evaluateSubmission({
      ...VALID_BASE,
      requestType: "event",
      eventDate: "2026-06-20",
      eventLocation: "l".repeat(contact.EVENT_LOCATION_MAX + 1),
    });
    expect(tooLong.valid).toBe(false);
    expect(tooLong.errors.eventLocation).toContain(
      String(contact.EVENT_LOCATION_MAX),
    );
  });

  it("errorList suit FIELD_ORDER (événement puis coordonnées)", () => {
    const result = contact.evaluateSubmission({
      senderName: "",
      senderEmail: "",
      message: "",
      requestType: "event",
      eventDate: "",
      eventCovers: "2.5",
      eventLocation: "l".repeat(contact.EVENT_LOCATION_MAX + 1),
    });

    expect(result.valid).toBe(false);
    expect(contact.FIELD_ORDER).toEqual([
      "eventDate",
      "eventCovers",
      "eventLocation",
      "senderName",
      "senderEmail",
      "subject",
      "message",
    ]);
    expect(result.errorList.map((entry) => entry.field)).toEqual(
      contact.FIELD_ORDER,
    );
  });
});

describe("evaluateSubmission — objet et jeton de conversation", () => {
  it("objet requis : vide ou espaces uniquement", () => {
    for (const subject of [undefined, null, "", "   ", "\n\t"]) {
      const result = contact.evaluateSubmission({
        ...VALID_BASE,
        subject,
      });
      expect(result.valid, String(subject)).toBe(false);
      expect(result.errors.subject).toBe("Indiquez l'objet de votre message.");
      expect(result.errorList.map((entry) => entry.field)).toEqual(["subject"]);
    }
  });

  it("objet borne a 150 caracteres, frontiere acceptee", () => {
    const atLimit = contact.evaluateSubmission({
      ...VALID_BASE,
      subject: "o".repeat(contact.SUBJECT_MAX),
    });
    expect(atLimit.valid).toBe(true);
    expect(atLimit.values.subject).toHaveLength(contact.SUBJECT_MAX);

    const tooLong = contact.evaluateSubmission({
      ...VALID_BASE,
      subject: "o".repeat(contact.SUBJECT_MAX + 1),
    });
    expect(tooLong.valid).toBe(false);
    expect(tooLong.errors.subject).toContain(String(contact.SUBJECT_MAX));
  });

  it("objet sur une ligne : CR/LF et controles remplaces par un espace puis trim", () => {
    expect(contact.normalizeSubject("  Fête\r\nde\tquartier\u0007  ")).toBe(
      "Fête de quartier",
    );
    expect(contact.normalizeSubject(null)).toBe("");
    expect(contact.normalizeSubject(undefined)).toBe("");
  });

  it("generateReplyToken transmet longueur et alphabet au hasard injecte", () => {
    const calls: Array<{ length: number; alphabet: string }> = [];
    const token = contact.generateReplyToken((length, alphabet) => {
      calls.push({ length, alphabet });
      return "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6";
    });

    expect(token).toBe("A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6");
    expect(calls).toEqual([
      {
        length: contact.REPLY_TOKEN_LENGTH,
        alphabet: contact.REPLY_TOKEN_ALPHABET,
      },
    ]);
    expect(contact.REPLY_TOKEN_LENGTH).toBe(32);
    expect(contact.REPLY_TOKEN_ALPHABET).toBe(
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789",
    );
    expect(contact.generateReplyToken(() => null)).toBe("");
    expect(contact.generateReplyToken(() => 42)).toBe("42");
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

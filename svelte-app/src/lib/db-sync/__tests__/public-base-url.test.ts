/**
 * Configuration publique de la fonctionnalite — echec ferme.
 *
 * Le test importe le module reel charge par `require()` dans le handler :
 * pas de copie TS, le test et le serveur tranchent avec le meme code.
 */

import { afterEach, describe, expect, it } from "vitest";

import * as envModule from "../../../../../pocketbase/pb_hooks/lib/public-base-url.js";

const envLib = envModule as unknown as {
  normalizePublicBaseUrl: (raw: unknown) => string;
  getPublicBaseUrl: () => string;
  isValidEmailAddress: (value: unknown) => boolean;
  normalizeContactEmail: (raw: unknown) => string;
  getPublicContactEmail: () => string;
};

const originalOs = (globalThis as Record<string, unknown>).$os;

afterEach(() => {
  if (originalOs === undefined) {
    delete (globalThis as Record<string, unknown>).$os;
  } else {
    (globalThis as Record<string, unknown>).$os = originalOs;
  }
});

describe("normalizePublicBaseUrl", () => {
  it("retire le slash final et conserve port et chemin", () => {
    expect(envLib.normalizePublicBaseUrl("https://enka.test/")).toBe(
      "https://enka.test",
    );
    expect(envLib.normalizePublicBaseUrl("http://localhost:5173///")).toBe(
      "http://localhost:5173",
    );
    expect(envLib.normalizePublicBaseUrl("https://enka.test/base/")).toBe(
      "https://enka.test/base",
    );
  });

  it("echoue ferme sur une valeur absente ou invalide, sans repli", () => {
    for (const invalid of [
      "",
      "   ",
      "enka.test",
      "ftp://enka.test",
      "https://",
      "https://enka.test/?x=1",
      "https://enka.test/#ancre",
      "https://enka.test/a b",
    ]) {
      expect(() => envLib.normalizePublicBaseUrl(invalid), invalid).toThrow();
    }
  });
});

describe("adresse email de contact", () => {
  it("accepte une adresse simple, refuse CR/LF et les formats incomplets", () => {
    expect(envLib.isValidEmailAddress("contact@enka.test")).toBe(true);
    expect(envLib.isValidEmailAddress("contact@enka.test\r\nBcc: x@y.fr")).toBe(
      false,
    );
    expect(envLib.isValidEmailAddress("contact@enka.test\n")).toBe(false);
    expect(envLib.isValidEmailAddress("contact")).toBe(false);
    expect(envLib.isValidEmailAddress("contact@localhost")).toBe(false);
    expect(envLib.isValidEmailAddress("")).toBe(false);
  });

  it("normalise l'adresse et echoue ferme si absente ou invalide", () => {
    expect(envLib.normalizeContactEmail("  contact@enka.test  ")).toBe(
      "contact@enka.test",
    );
    expect(() => envLib.normalizeContactEmail("")).toThrow();
    expect(() => envLib.normalizeContactEmail("pas-un-email")).toThrow();
  });
});

describe("lecture de l'environnement ($os)", () => {
  it("leve une erreur quand les variables sont absentes", () => {
    delete (globalThis as Record<string, unknown>).$os;
    expect(() => envLib.getPublicBaseUrl()).toThrow();
    expect(() => envLib.getPublicContactEmail()).toThrow();
  });

  it("lit et normalise les variables presentes", () => {
    const env: Record<string, string> = {
      ENKA_BASE_URL: "https://enka.test/",
      ENKA_PUBLIC_CONTACT_EMAIL: "contact@enka.test",
    };
    (globalThis as Record<string, unknown>).$os = {
      getenv: (name: string) => env[name] ?? "",
    };
    expect(envLib.getPublicBaseUrl()).toBe("https://enka.test");
    expect(envLib.getPublicContactEmail()).toBe("contact@enka.test");
  });
});

/**
 * @vitest-environment happy-dom
 */

import { beforeEach, describe, expect, it } from "vitest";
import {
  hasLegacyAppwriteIdentity,
  readLegacyAppwriteEmail,
} from "../legacy-appwrite";

const USER_ID_KEY = "appwrite-user-id";
const USER_EMAIL_KEY = "appwrite-user-email";
const COOKIE_FALLBACK_KEY = "cookieFallback";

/** Copie fidèle de `localStorage` pour vérifier qu'aucune écriture n'a lieu. */
function snapshot(): Record<string, string> {
  const entries: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key !== null) entries[key] = localStorage.getItem(key) ?? "";
  }
  return entries;
}

/**
 * Remplit une base IndexedDB nommée `EnkaDB` : elle prouve qu'un cache public
 * de l'ancienne app existe, mais ne doit jamais être lu comme un signal
 * d'authentification.
 */
async function seedEnkaDB(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open("EnkaDB", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("recipes")) {
        db.createObjectStore("recipes");
      }
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("recipes", "readwrite");
      tx.objectStore("recipes").put({ title: "Tarte" }, "recipe-1");
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

describe("hasLegacyAppwriteIdentity", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("détecte appwrite-user-id non vide", () => {
    localStorage.setItem(USER_ID_KEY, "696b7acb0037bde79e3f_user");

    expect(hasLegacyAppwriteIdentity()).toBe(true);
  });

  it("détecte appwrite-user-email seul non vide", () => {
    localStorage.setItem(USER_EMAIL_KEY, "alice@example.com");

    expect(hasLegacyAppwriteIdentity()).toBe(true);
  });

  it("détecte cookieFallback portant une clé a_session_*", () => {
    localStorage.setItem(
      COOKIE_FALLBACK_KEY,
      JSON.stringify({ a_session_696b7acb0037bde79e3f: "secret" }),
    );

    expect(hasLegacyAppwriteIdentity()).toBe(true);
  });

  it("ignore un cookieFallback sans clé a_session_*", () => {
    localStorage.setItem(COOKIE_FALLBACK_KEY, JSON.stringify({ other: "x" }));

    expect(hasLegacyAppwriteIdentity()).toBe(false);
  });

  it("retourne faux sur un JSON invalide, sans lever", () => {
    localStorage.setItem(COOKIE_FALLBACK_KEY, "{pas du json");

    expect(() => hasLegacyAppwriteIdentity()).not.toThrow();
    expect(hasLegacyAppwriteIdentity()).toBe(false);
  });

  it.each(["", "   ", "undefined", "null", " undefined "])(
    "traite la valeur %j comme absente",
    (value) => {
      localStorage.setItem(USER_ID_KEY, value);
      localStorage.setItem(USER_EMAIL_KEY, value);

      expect(hasLegacyAppwriteIdentity()).toBe(false);
    },
  );

  it("retourne faux sans aucun signal", () => {
    expect(hasLegacyAppwriteIdentity()).toBe(false);
  });

  it("retourne faux quand seule EnkaDB existe (IndexedDB ignoré)", async () => {
    await seedEnkaDB();

    expect(localStorage.length).toBe(0);
    expect(hasLegacyAppwriteIdentity()).toBe(false);
  });

  it("n'utilise pas enka-cutover-resolved comme signal", () => {
    localStorage.setItem("enka-cutover-resolved", "true");

    expect(hasLegacyAppwriteIdentity()).toBe(false);
  });

  it("reste en lecture seule : aucune clé créée, modifiée ni supprimée", () => {
    localStorage.setItem(USER_ID_KEY, "user-1");
    localStorage.setItem(USER_EMAIL_KEY, "alice@example.com");
    localStorage.setItem(COOKIE_FALLBACK_KEY, JSON.stringify({ other: "x" }));
    const before = snapshot();

    hasLegacyAppwriteIdentity();
    readLegacyAppwriteEmail();

    expect(snapshot()).toEqual(before);
    expect(localStorage.getItem("enka-cutover-resolved")).toBeNull();
  });
});

describe("readLegacyAppwriteEmail", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("renvoie l'email legacy non vide", () => {
    localStorage.setItem(USER_EMAIL_KEY, "alice@example.com");

    expect(readLegacyAppwriteEmail()).toBe("alice@example.com");
  });

  it("renvoie null sans email", () => {
    expect(readLegacyAppwriteEmail()).toBeNull();
  });

  it.each(["", "   ", "undefined", "null"])(
    "renvoie null pour la valeur %j",
    (value) => {
      localStorage.setItem(USER_EMAIL_KEY, value);

      expect(readLegacyAppwriteEmail()).toBeNull();
    },
  );

  it("n'est pas influencé par l'identifiant seul", () => {
    localStorage.setItem(USER_ID_KEY, "user-1");

    expect(readLegacyAppwriteEmail()).toBeNull();
  });
});

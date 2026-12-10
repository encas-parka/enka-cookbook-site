/**
 * @vitest-environment happy-dom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { safeStorage } from "../safe-storage";

const KEY = "enka-test-key";

/** Stockage dont tous les accès lèvent : navigation privée / cookies bloqués. */
function deniedStorage(): Storage {
  const denied = () => {
    throw new Error("SecurityError: storage denied");
  };
  return {
    getItem: denied,
    setItem: denied,
    removeItem: denied,
    clear: denied,
    key: denied,
    get length(): number {
      return denied();
    },
  } as unknown as Storage;
}

describe("safeStorage", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  describe("stockage disponible", () => {
    it("écrit, relit et supprime une valeur", () => {
      safeStorage.set(KEY, "alice");
      expect(safeStorage.get(KEY)).toBe("alice");

      safeStorage.remove(KEY);
      expect(safeStorage.get(KEY)).toBeNull();
      expect(localStorage.getItem(KEY)).toBeNull();
    });

    it("renvoie null pour une clé absente", () => {
      expect(safeStorage.get(KEY)).toBeNull();
    });

    it("conserve la forme brute de la valeur écrite", () => {
      safeStorage.set(KEY, "1");
      expect(localStorage.getItem(KEY)).toBe("1");
    });
  });

  describe("stockage indisponible", () => {
    it("ne lève pas et lit null sans localStorage (SSR, worker)", () => {
      vi.stubGlobal("localStorage", undefined);

      expect(() => safeStorage.set(KEY, "alice")).not.toThrow();
      expect(safeStorage.get(KEY)).toBeNull();
      expect(() => safeStorage.remove(KEY)).not.toThrow();
    });

    it("ne lève pas quand tous les accès sont refusés", () => {
      vi.stubGlobal("localStorage", deniedStorage());

      expect(() => safeStorage.set(KEY, "alice")).not.toThrow();
      expect(safeStorage.get(KEY)).toBeNull();
      expect(() => safeStorage.remove(KEY)).not.toThrow();
    });

    it("ne lève pas quand l'accès à la propriété localStorage est refusé", () => {
      const original = Object.getOwnPropertyDescriptor(window, "localStorage");
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        get() {
          throw new Error("SecurityError: access denied");
        },
      });

      try {
        expect(() => safeStorage.set(KEY, "alice")).not.toThrow();
        expect(safeStorage.get(KEY)).toBeNull();
        expect(() => safeStorage.remove(KEY)).not.toThrow();
      } finally {
        if (original) Object.defineProperty(window, "localStorage", original);
      }
    });

    it("ne lève pas sur un quota plein (setItem refusé)", () => {
      vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      });

      expect(() => safeStorage.set(KEY, "alice")).not.toThrow();
      expect(localStorage.getItem(KEY)).toBeNull();
    });

    it("lit null quand getItem est refusé", () => {
      vi.spyOn(window.localStorage, "getItem").mockImplementation(() => {
        throw new DOMException("Denied", "SecurityError");
      });

      expect(safeStorage.get(KEY)).toBeNull();
    });

    it("ne lève pas quand removeItem est refusé", () => {
      vi.spyOn(window.localStorage, "removeItem").mockImplementation(() => {
        throw new DOMException("Denied", "SecurityError");
      });

      expect(() => safeStorage.remove(KEY)).not.toThrow();
    });
  });
});

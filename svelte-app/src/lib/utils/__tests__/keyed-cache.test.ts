/**
 * `createKeyedCache` — cache mémoire TTL par clé, à garde d'identité.
 *
 * Contrats épinglés : fraîcheur/expiration/`force`, compteur de lectures en
 * vol par clé, erreur de lecture par clé (aucune fuite entre clés, cache
 * précédent conservé, pas d'exception), résultat et erreur ignorés si
 * l'identité change pendant le vol, `setEntry` remplace et réarme le TTL,
 * `setIdentity` ne vide que sur un vrai changement, `softReset` vide tout.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createKeyedCache } from "../keyed-cache.svelte";

const TTL_MS = 60_000;
const NOW_MS = Date.parse("2026-12-25T09:00:00.000Z");
const KEY_A = "team-a";
const KEY_B = "team-b";
const USER_ID = "user-1";
const OTHER_USER_ID = "user-2";
const NETWORK_ERROR_MESSAGE = "Serveur injoignable — données du cache";

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.restoreAllMocks();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  consoleError.mockRestore();
});

function deferred<T = void>(): {
  promise: Promise<T>;
  resolve(value: T): void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("createKeyedCache — lecture et TTL", () => {
  it("load met la valeur en cache et marque la clé chargée", async () => {
    const fetch = vi.fn(async (key: string) => `valeur:${key}`);
    const cache = createKeyedCache<string>({ ttlMs: TTL_MS, fetch });
    cache.setIdentity(USER_ID);

    expect(cache.has(KEY_A)).toBe(false);
    expect(cache.value(KEY_A)).toBeUndefined();

    await cache.load(KEY_A);

    expect(cache.has(KEY_A)).toBe(true);
    expect(cache.value(KEY_A)).toBe(`valeur:${KEY_A}`);
    expect(cache.readError(KEY_A)).toBeNull();
    expect(cache.isLoading(KEY_A)).toBe(false);
  });

  it("dans le TTL, ne refetch pas ; à l'expiration, refetch ; force contourne", async () => {
    let now = NOW_MS;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const fetch = vi.fn(async () => `fetch@${now}`);
    const cache = createKeyedCache<string>({ ttlMs: TTL_MS, fetch });
    cache.setIdentity(USER_ID);

    await cache.load(KEY_A);
    expect(cache.value(KEY_A)).toBe(`fetch@${NOW_MS}`);
    expect(fetch).toHaveBeenCalledTimes(1);

    // Dans la fenêtre stricte : pas de refetch.
    now += TTL_MS - 1;
    await cache.load(KEY_A);
    expect(fetch).toHaveBeenCalledTimes(1);

    // À la borne exacte, l'entrée est expirée.
    now += 1;
    await cache.load(KEY_A);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(cache.value(KEY_A)).toBe(`fetch@${NOW_MS + TTL_MS}`);

    // `force` contourne un cache encore frais.
    await cache.load(KEY_A, { force: true });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(cache.value(KEY_A)).toBe(`fetch@${NOW_MS + TTL_MS}`);
  });

  it("compteur en vol : deux load concurrents d'une même clé, suppression à 0", async () => {
    const firstGate = deferred<string>();
    const secondGate = deferred<string>();
    let call = 0;
    const fetch = vi.fn(async () => {
      call += 1;
      return call === 1 ? firstGate.promise : secondGate.promise;
    });
    const cache = createKeyedCache<string>({ ttlMs: TTL_MS, fetch });
    cache.setIdentity(USER_ID);

    const first = cache.load(KEY_A);
    const second = cache.load(KEY_A);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(cache.isLoading(KEY_A)).toBe(true);
    expect(cache.isLoading(KEY_B)).toBe(false);

    firstGate.resolve("premier");
    await first;
    expect(cache.isLoading(KEY_A)).toBe(true);

    secondGate.resolve("second");
    await second;
    expect(cache.isLoading(KEY_A)).toBe(false);
    expect(cache.value(KEY_A)).toBe("second");
  });

  it("échec de lecture : readError de la clé, cache précédent conservé, pas d'exception", async () => {
    const fetch = vi.fn(async () => "valeur");
    const cache = createKeyedCache<string>({ ttlMs: TTL_MS, fetch });
    cache.setIdentity(USER_ID);
    await cache.load(KEY_A);

    fetch.mockRejectedValueOnce(new TypeError("réseau indisponible"));

    await expect(cache.load(KEY_A, { force: true })).resolves.toBeUndefined();

    expect(cache.readError(KEY_A)).toBe(NETWORK_ERROR_MESSAGE);
    expect(cache.value(KEY_A)).toBe("valeur");
    expect(cache.isLoading(KEY_A)).toBe(false);
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining(KEY_A),
      expect.any(TypeError),
    );
  });

  it("l'erreur est par clé : le succès d'une autre clé ne l'efface pas", async () => {
    const fetch = vi.fn(async (key: string) => {
      if (key === KEY_A) throw new TypeError("réseau indisponible");
      return `valeur:${key}`;
    });
    const cache = createKeyedCache<string>({ ttlMs: TTL_MS, fetch });
    cache.setIdentity(USER_ID);

    await cache.load(KEY_A);
    expect(cache.readError(KEY_A)).toBe(NETWORK_ERROR_MESSAGE);
    expect(cache.has(KEY_A)).toBe(false);
    expect(cache.readError(KEY_B)).toBeNull();

    await cache.load(KEY_B);
    expect(cache.value(KEY_B)).toBe(`valeur:${KEY_B}`);
    expect(cache.readError(KEY_B)).toBeNull();
    expect(cache.readError(KEY_A)).toBe(NETWORK_ERROR_MESSAGE);
  });

  it("readError est effacée au début d'un rechargement", async () => {
    let errorDuringFetch: string | null = "non lu";
    let shouldFail = true;
    const cache = createKeyedCache<string>({
      ttlMs: TTL_MS,
      fetch: async () => {
        errorDuringFetch = cache.readError(KEY_A);
        if (shouldFail) throw new TypeError("réseau indisponible");
        return "rétabli";
      },
    });
    cache.setIdentity(USER_ID);

    await cache.load(KEY_A);
    expect(cache.readError(KEY_A)).toBe(NETWORK_ERROR_MESSAGE);

    shouldFail = false;
    await cache.load(KEY_A, { force: true });

    expect(errorDuringFetch).toBeNull();
    expect(cache.readError(KEY_A)).toBeNull();
    expect(cache.value(KEY_A)).toBe("rétabli");
  });
});

describe("createKeyedCache — garde d'identité", () => {
  it("valeur d'une identité quittée pendant le vol ignorée", async () => {
    const gate = deferred<string>();
    const fetch = vi.fn(async () => gate.promise);
    const cache = createKeyedCache<string>({ ttlMs: TTL_MS, fetch });
    cache.setIdentity(USER_ID);

    const pending = cache.load(KEY_A);
    cache.setIdentity(OTHER_USER_ID);
    gate.resolve("ancienne session");
    await pending;

    expect(cache.has(KEY_A)).toBe(false);
    expect(cache.value(KEY_A)).toBeUndefined();
    expect(cache.isLoading(KEY_A)).toBe(false);
    expect(cache.readError(KEY_A)).toBeNull();
  });

  it("échec tardif d'une identité quittée : erreur ignorée", async () => {
    let rejectFetch!: (err: unknown) => void;
    const fetch = vi.fn(
      () =>
        new Promise<string>((_, reject) => {
          rejectFetch = reject;
        }),
    );
    const cache = createKeyedCache<string>({ ttlMs: TTL_MS, fetch });
    cache.setIdentity(USER_ID);

    const pending = cache.load(KEY_A);
    cache.setIdentity(OTHER_USER_ID);
    rejectFetch(new TypeError("réseau indisponible"));
    await pending;

    expect(cache.readError(KEY_A)).toBeNull();
    expect(cache.has(KEY_A)).toBe(false);
    expect(cache.isLoading(KEY_A)).toBe(false);
    expect(consoleError).toHaveBeenCalled();
  });

  it("captureIdentity / isSameIdentity : la capture détecte un changement", () => {
    const cache = createKeyedCache<string>({
      ttlMs: TTL_MS,
      fetch: async () => "valeur",
    });
    cache.setIdentity(USER_ID);

    const captured = cache.captureIdentity();
    expect(captured).toBe(USER_ID);
    expect(cache.isSameIdentity(captured)).toBe(true);

    cache.setIdentity(OTHER_USER_ID);
    expect(cache.isSameIdentity(captured)).toBe(false);
    expect(cache.isSameIdentity(cache.captureIdentity())).toBe(true);
  });

  it("setIdentity : même identité ne vide pas, changement vide tout", async () => {
    const fetch = vi.fn(async (key: string) => {
      if (key === KEY_A) return "valeur";
      throw new TypeError("réseau indisponible");
    });
    const cache = createKeyedCache<string>({ ttlMs: TTL_MS, fetch });
    cache.setIdentity(USER_ID);

    await cache.load(KEY_A);
    await cache.load(KEY_B);
    expect(cache.has(KEY_A)).toBe(true);
    expect(cache.readError(KEY_B)).toBe(NETWORK_ERROR_MESSAGE);

    cache.setIdentity(USER_ID);
    expect(cache.has(KEY_A)).toBe(true);
    expect(cache.value(KEY_A)).toBe("valeur");
    expect(cache.readError(KEY_B)).toBe(NETWORK_ERROR_MESSAGE);

    cache.setIdentity(OTHER_USER_ID);
    expect(cache.has(KEY_A)).toBe(false);
    expect(cache.value(KEY_A)).toBeUndefined();
    expect(cache.readError(KEY_B)).toBeNull();
    expect(cache.isLoading(KEY_A)).toBe(false);
  });

  it("clearIdentity vide tout et oublie l'identité", async () => {
    const cache = createKeyedCache<string>({
      ttlMs: TTL_MS,
      fetch: async () => "valeur",
    });
    cache.setIdentity(USER_ID);
    await cache.load(KEY_A);

    cache.clearIdentity();

    expect(cache.captureIdentity()).toBeNull();
    expect(cache.has(KEY_A)).toBe(false);
    expect(cache.value(KEY_A)).toBeUndefined();
  });

  it("softReset vide tout y compris l'identité", async () => {
    const cache = createKeyedCache<string>({
      ttlMs: TTL_MS,
      fetch: async (key) => {
        if (key === KEY_A) return "valeur";
        throw new TypeError("réseau indisponible");
      },
    });
    cache.setIdentity(USER_ID);
    await cache.load(KEY_A);
    await cache.load(KEY_B);

    cache.softReset();

    expect(cache.captureIdentity()).toBeNull();
    expect(cache.has(KEY_A)).toBe(false);
    expect(cache.readError(KEY_B)).toBeNull();
    expect(cache.isLoading(KEY_A)).toBe(false);
  });
});

describe("createKeyedCache — setEntry", () => {
  it("remplace la valeur, réarme le TTL et n'appelle pas fetch", async () => {
    let now = NOW_MS;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const fetch = vi.fn(async () => "serveur");
    const cache = createKeyedCache<string>({ ttlMs: TTL_MS, fetch });
    cache.setIdentity(USER_ID);

    cache.setEntry(KEY_A, "écriture locale");

    expect(cache.has(KEY_A)).toBe(true);
    expect(cache.value(KEY_A)).toBe("écriture locale");

    now += TTL_MS - 1;
    await cache.load(KEY_A);
    expect(fetch).not.toHaveBeenCalled();
    expect(cache.value(KEY_A)).toBe("écriture locale");

    now += 1;
    await cache.load(KEY_A);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(cache.value(KEY_A)).toBe("serveur");
  });

  it("setEntry efface l'erreur de lecture de la clé, pas celle des autres clés", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("réseau indisponible");
    });
    const cache = createKeyedCache<string>({ ttlMs: TTL_MS, fetch });
    cache.setIdentity(USER_ID);

    await cache.load(KEY_A);
    await cache.load(KEY_B);
    expect(cache.readError(KEY_A)).toBe(NETWORK_ERROR_MESSAGE);
    expect(cache.readError(KEY_B)).toBe(NETWORK_ERROR_MESSAGE);

    cache.setEntry(KEY_A, "écriture locale");

    expect(cache.readError(KEY_A)).toBeNull();
    expect(cache.value(KEY_A)).toBe("écriture locale");
    expect(cache.readError(KEY_B)).toBe(NETWORK_ERROR_MESSAGE);
  });

  it("invalidate retire l'entrée : la clé redevient non chargée et refetch au prochain load", async () => {
    const fetch = vi.fn(async () => "valeur");
    const cache = createKeyedCache<string>({ ttlMs: TTL_MS, fetch });
    cache.setIdentity(USER_ID);
    await cache.load(KEY_A);
    expect(cache.has(KEY_A)).toBe(true);

    cache.invalidate(KEY_A);

    expect(cache.has(KEY_A)).toBe(false);
    expect(cache.value(KEY_A)).toBeUndefined();

    // Même dans le TTL, sans entrée le chargement refetch.
    await cache.load(KEY_A);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(cache.value(KEY_A)).toBe("valeur");

    // Invalider une clé absente est un no-op.
    cache.invalidate(KEY_B);
    expect(cache.has(KEY_B)).toBe(false);
    expect(cache.has(KEY_A)).toBe(true);
  });
});

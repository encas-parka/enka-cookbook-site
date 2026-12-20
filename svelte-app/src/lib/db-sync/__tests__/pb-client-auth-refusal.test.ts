/**
 * @vitest-environment happy-dom
 */

/**
 * Client PocketBase — convergence des 401 par `afterSend`.
 *
 * Câblage réel : vrai `PocketBase` (singleton `$lib/db-sync/pb`, sans mock du
 * SDK) + `fetch` mocké. Seul le jeton encore courant portant une identité
 * signale le refus (présence `expired` + canal `auth-refusal`) ; un 401 tardif
 * d'un ancien jeton, sans record, ou une réponse 2xx ne notifie jamais.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { RecordModel } from "pocketbase";
import { setAuthRefusalListener } from "$lib/db-sync/auth-refusal";
import { pb } from "$lib/db-sync/pb";
import { presence } from "$lib/db-sync/presence";

const RECORD = {
  id: "userauthref00001",
  email: "alice@example.test",
  collectionName: "users",
} as unknown as RecordModel;

const listener = vi.fn();

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function fetchReturning(response: Response) {
  return vi.fn(async () => response) as unknown as typeof fetch;
}

function send(fetchMock: typeof fetch, headers?: Record<string, string>) {
  return pb.send("/api/collections/items/records", {
    fetch: fetchMock,
    ...(headers ? { headers } : {}),
  });
}

beforeEach(() => {
  listener.mockClear();
  setAuthRefusalListener(listener);
  pb.authStore.clear();
  presence.reset();
});

afterEach(() => {
  setAuthRefusalListener(null);
  pb.authStore.clear();
  presence.reset();
  vi.restoreAllMocks();
});

describe("pb.afterSend — 401 corrélé au jeton courant", () => {
  it("401 avec le jeton courant et un record : présence expired + listener", async () => {
    pb.authStore.save("token-courant", RECORD);
    const fetchMock = fetchReturning(
      jsonResponse(401, { status: 401, message: "Unauthorized" }),
    );

    await expect(send(fetchMock)).rejects.toMatchObject({ status: 401 });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(presence.state.auth).toBe("expired");
    expect(presence.state.server).toBe("reachable");
    expect(presence.status).toBe("expired");
  });

  it("401 d'un autre jeton que le courant : rien", async () => {
    pb.authStore.save("token-courant", RECORD);
    const fetchMock = fetchReturning(
      jsonResponse(401, { status: 401, message: "Unauthorized" }),
    );

    await expect(
      send(fetchMock, { Authorization: "token-ancien" }),
    ).rejects.toMatchObject({ status: 401 });

    expect(listener).not.toHaveBeenCalled();
    expect(presence.state.auth).toBe("ok");
    expect(presence.status).toBeNull();
  });

  it("401 sans record (session absente) : rien", async () => {
    pb.authStore.save("token-courant", null);
    const fetchMock = fetchReturning(
      jsonResponse(401, { status: 401, message: "Unauthorized" }),
    );

    await expect(send(fetchMock)).rejects.toMatchObject({ status: 401 });

    expect(listener).not.toHaveBeenCalled();
    expect(presence.state.auth).toBe("ok");
    expect(presence.status).toBeNull();
  });

  it("401 tardif après remplacement du jeton (re-login) : rien", async () => {
    pb.authStore.save("token-ancien", RECORD);
    const fetchMock = vi.fn(async () => {
      pb.authStore.save("token-nouveau", RECORD);
      return jsonResponse(401, { status: 401, message: "Unauthorized" });
    }) as unknown as typeof fetch;

    await expect(send(fetchMock)).rejects.toMatchObject({ status: 401 });

    expect(listener).not.toHaveBeenCalled();
    expect(presence.state.auth).toBe("ok");
    expect(presence.status).toBeNull();
  });

  it("réponse 2xx : présence joignable, jamais de refus", async () => {
    pb.authStore.save("token-courant", RECORD);
    const fetchMock = fetchReturning(jsonResponse(200, { items: [] }));

    await send(fetchMock);

    expect(listener).not.toHaveBeenCalled();
    expect(presence.state.server).toBe("reachable");
    expect(presence.state.auth).toBe("ok");
    expect(presence.status).toBeNull();
  });
});

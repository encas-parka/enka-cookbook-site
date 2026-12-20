/**
 * @vitest-environment happy-dom
 */

/**
 * Client PocketBase de l'app — contrat de session.
 *
 * Le SDK ≥ 0.29 vide `authStore` lui-même sur toute réponse 401. L'app le
 * désactive : le 401 est un canal de l'orchestrateur de session (statut
 * « expired » + réauthentification, identité et caches conservés — ADR 0007,
 * ADR 0021, docs/flux-session.md § Contrat de statut), pas un logout implicite.
 *
 * Deux contrats épinglés :
 *  - le singleton de l'app (`$lib/db-sync/pb`) a le réglage désactivé ;
 *  - le comportement du SDK réel sur 401 est bien celui-là (défaut : clear,
 *    opt-out respecté) — un bump du SDK qui changerait la sémantique rougit ici.
 *
 * Contrat d'écriture du record courant : `users.update` du record porté par
 * `authStore.record` appelle `authStore.save` (record fusionné) et notifie
 * `onChange` — c'est ce qui met à jour l'identité de session sans refresh
 * explicite après un `users.update` du compte connecté.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, vi } from "vitest";
import { pb } from "$lib/db-sync/pb";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";

const unauthorized = async (): Promise<Response> =>
  new Response(JSON.stringify({ status: 401, message: "Unauthorized" }), {
    status: 401,
    headers: { "Content-Type": "application/json" },
  });

describe("client PocketBase — 401 et authStore", () => {
  it("le singleton de l'app désactive le clear automatique du SDK", () => {
    expect(currentFakePb().enableAutoClearAuthStore).toBe(false);
    expect(typeof pb.afterSend).toBe("function");
  });

  it("SDK réel : clear sur 401 par défaut, conservé avec l'opt-out", async () => {
    const { default: RealPocketBase } =
      await vi.importActual<typeof import("pocketbase")>("pocketbase");

    const seed = (client: InstanceType<typeof RealPocketBase>) => {
      client.authStore.save("token-u1", null);
    };

    const defaultClient = new RealPocketBase("http://pb.test");
    seed(defaultClient);
    await expect(
      defaultClient.send("/api/collections/items/records", {
        fetch: unauthorized,
      }),
    ).rejects.toMatchObject({ status: 401 });
    expect(defaultClient.authStore.token).toBe("");

    const optedOut = new RealPocketBase("http://pb.test");
    seed(optedOut);
    optedOut.autoClearAuthStore(false);
    await expect(
      optedOut.send("/api/collections/items/records", {
        fetch: unauthorized,
      }),
    ).rejects.toMatchObject({ status: 401 });
    expect(optedOut.authStore.token).toBe("token-u1");
  });
});

describe("SDK réel — `users.update` du record courant", () => {
  it("réécrit `authStore.record` et notifie `onChange`", async () => {
    const { default: RealPocketBase } =
      await vi.importActual<typeof import("pocketbase")>("pocketbase");

    const client = new RealPocketBase("http://pb.test");
    const initial = {
      id: "u1",
      collectionId: "users",
      collectionName: "users",
      email: "alice@dev.local",
      name: "Alice",
    };
    client.authStore.save("token-u1", initial);

    const saved = vi.spyOn(client.authStore, "save");
    const changes: Array<{ token: string; record: unknown }> = [];
    client.authStore.onChange((token, record) => {
      changes.push({ token, record });
    });

    const updated = { ...initial, name: "Alice modifiée" };
    const ok = async (): Promise<Response> =>
      new Response(JSON.stringify(updated), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });

    await client.collection("users").update(
      "u1",
      { name: "Alice modifiée" },
      {
        fetch: ok,
      },
    );

    expect(saved).toHaveBeenCalledWith(
      "token-u1",
      expect.objectContaining({ id: "u1", name: "Alice modifiée" }),
    );
    expect(changes).toContainEqual({
      token: "token-u1",
      record: expect.objectContaining({ id: "u1", name: "Alice modifiée" }),
    });
    expect(client.authStore.record).toMatchObject({
      id: "u1",
      name: "Alice modifiée",
    });
  });
});

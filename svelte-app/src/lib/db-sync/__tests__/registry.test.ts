/**
 * SyncRegistry — registre des participants de sync (ADR 0005).
 *
 * Unit test pur : aucun module de store n'est importé ici — le singleton
 * `syncRegistry` est vide à l'entrée du fichier (isolation vitest par
 * fichier de test). Les participants utilisés sont des stubs minimaux.
 *
 * Le registre ne décrit que des capacités de DONNÉES : le temps réel vit au
 * superviseur de session (ADR 0011), pas ici.
 */
import { describe, it, expect } from "vitest";
import {
  syncRegistry,
  registeredCollectionNames,
  declareSyncedCollection,
  type SyncParticipant,
} from "$lib/db-sync/registry";

const participant = (
  overrides: Partial<SyncParticipant> = {},
): SyncParticipant => ({
  id: "p1",
  scope: "auth-scoped",
  ...overrides,
});

describe("SyncRegistry", () => {
  it("get() retrouve un participant enregistré, undefined sinon", () => {
    syncRegistry.register(participant({ id: "alpha" }));

    expect(syncRegistry.get("alpha")?.id).toBe("alpha");
    expect(syncRegistry.get("inconnu")).toBeUndefined();
  });

  it("register est idempotent par id — ré-enregistrer remplace", () => {
    syncRegistry.register(participant({ id: "beta", scope: "public" }));
    syncRegistry.register(participant({ id: "beta", scope: "auth-scoped" }));

    const beta = syncRegistry.get("beta");
    expect(beta?.scope).toBe("auth-scoped");
    expect(syncRegistry.all().filter((p) => p.id === "beta")).toHaveLength(1);
  });

  it("all() énumère tout le registre, byScope filtre par scope", () => {
    syncRegistry.register(participant({ id: "pub", scope: "public" }));
    syncRegistry.register(participant({ id: "evt", scope: "event-scoped" }));

    const allIds = syncRegistry.all().map((p) => p.id);
    expect(allIds).toEqual(expect.arrayContaining(["pub", "evt"]));

    const publicIds = syncRegistry.byScope("public").map((p) => p.id);
    expect(publicIds).toContain("pub");
    expect(publicIds).not.toContain("evt");
  });

  it("withCapability ne retourne que les participants qui déclarent la capacité", () => {
    syncRegistry.register(
      participant({ id: "avec-purge", purgeLocal: async () => {} }),
    );
    syncRegistry.register(participant({ id: "sans-purge" }));

    const withPurge = syncRegistry
      .withCapability("purgeLocal")
      .map((p) => p.id);
    expect(withPurge).toContain("avec-purge");
    expect(withPurge).not.toContain("sans-purge");
  });

  it("withCapability lit les getters dynamiquement", () => {
    let armed = false;
    syncRegistry.register({
      id: "dynamique",
      scope: "auth-scoped",
      get resetCursorAndSync() {
        return armed ? async () => {} : undefined;
      },
    });

    expect(
      syncRegistry.withCapability("resetCursorAndSync").map((p) => p.id),
    ).not.toContain("dynamique");
    armed = true;
    expect(
      syncRegistry.withCapability("resetCursorAndSync").map((p) => p.id),
    ).toContain("dynamique");
  });
});

describe("registeredCollectionNames", () => {
  it("déduplique et accumule les déclarations", () => {
    const before = registeredCollectionNames().length;

    declareSyncedCollection("collection_x");
    declareSyncedCollection("collection_x");
    declareSyncedCollection("collection_y");

    const names = registeredCollectionNames();
    expect(names).toHaveLength(before + 2);
    expect(names.filter((n) => n === "collection_x")).toHaveLength(1);
  });
});

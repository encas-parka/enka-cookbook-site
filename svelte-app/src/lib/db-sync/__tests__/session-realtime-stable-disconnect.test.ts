/**
 * session-realtime — auditeur de déconnexion stable enregistré par le
 * câblage app.
 *
 * Le foyer accepte des auditeurs AVANT que l'instance de session existe
 * (GlobalState s'enregistre au chargement du module) : l'abonnement est porté
 * à la création. Le désabonnement doit libérer les deux côtés — le `Set` du
 * module et le transport — sinon l'auditeur fantôme du transport empêche
 * l'adaptateur de rendre `pb.realtime.onDisconnect` à son propriétaire
 * précédent.
 */

const { sdkRef } = vi.hoisted(() => ({
  sdkRef: { current: null as unknown },
}));

vi.mock("$lib/db-sync/pb", async () => {
  const { FakeRealtime } = await import("./harness/fake-sdk-realtime");
  const sdk = new FakeRealtime();
  sdk.isConnected = true;
  sdkRef.current = sdk;
  return { pb: { realtime: sdk } };
});

import { describe, expect, it, vi } from "vitest";
import type { FakeRealtime } from "./harness/fake-sdk-realtime";
import {
  getSessionRealtime,
  onSessionStableDisconnect,
} from "$lib/db-sync/session-realtime";

const sdk = () => sdkRef.current as FakeRealtime;

describe("session-realtime — auditeur de déconnexion stable", () => {
  it("enregistré avant la création, l'abonnement est porté puis libéré des deux côtés", () => {
    const listener = vi.fn();
    const off = onSessionStableDisconnect(listener);
    // Rien n'est créé à l'enregistrement : le câblage ne doit pas armer le
    // transport au chargement du module.
    expect(sdk().onDisconnect).toBeUndefined();

    getSessionRealtime();
    expect(sdk().onDisconnect).toBeDefined();

    off();
    // Dernier auditeur retiré : la propriété retourne à sa valeur précédente.
    expect(sdk().onDisconnect).toBeUndefined();
  });

  it("enregistré après la création, il est attaché et retiré de même", () => {
    getSessionRealtime();
    const listener = vi.fn();
    const off = onSessionStableDisconnect(listener);
    expect(sdk().onDisconnect).toBeDefined();

    off();
    expect(sdk().onDisconnect).toBeUndefined();
  });

  it("deux auditeurs : la propriété n'est rendue qu'au dernier", () => {
    getSessionRealtime();
    const offA = onSessionStableDisconnect(() => {});
    const offB = onSessionStableDisconnect(() => {});

    offA();
    expect(sdk().onDisconnect).toBeDefined();
    offB();
    expect(sdk().onDisconnect).toBeUndefined();
  });
});

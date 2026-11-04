/**
 * write-guard — règle unique d'écriture hors ligne (ADR 0009 §5).
 *
 * Contrat : la connectivité vient du signal réactif du navigateur ; hors
 * ligne, le geste est refusé avec un toast explicite, sans rien écrire. La
 * lecture n'est pas concernée.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("svelte/reactivity/window", () => ({
  online: { current: true },
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { online } from "svelte/reactivity/window";
import { toastStub } from "$lib/test/toast-stub";
import {
  OFFLINE_WRITE_MESSAGE,
  allowWrite,
  isOnline,
} from "../write-guard.svelte";

const onlineState = online as unknown as { current: boolean | undefined };

describe("write-guard — écritures désactivées hors ligne", () => {
  beforeEach(() => {
    onlineState.current = true;
    toastStub.reset();
  });

  it("en ligne : le geste passe, aucun message", () => {
    expect(isOnline()).toBe(true);
    expect(allowWrite()).toBe(true);
    expect(toastStub.warning).not.toHaveBeenCalled();
  });

  it("hors ligne : le geste est refusé avec le message unique", () => {
    onlineState.current = false;

    expect(isOnline()).toBe(false);
    expect(allowWrite()).toBe(false);
    expect(toastStub.warning).toHaveBeenCalledWith(OFFLINE_WRITE_MESSAGE, {
      autoCloseDelay: 3000,
    });
  });

  it("un état indéterminé (avant hydratation) ne bloque pas la lecture ni l'écriture", () => {
    onlineState.current = undefined;

    expect(isOnline()).toBe(true);
    expect(allowWrite()).toBe(true);
  });
});

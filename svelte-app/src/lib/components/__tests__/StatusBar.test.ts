/**
 * @vitest-environment happy-dom
 */

/**
 * StatusBar — projection de la présence et de l'état de session.
 *
 * Le composant ne possède plus d'état : il affiche le statut composé de
 * `StatusBarStore` (`expired` porté par l'état de session, le reste par
 * `presence`) et le lock d'édition. Contrats épinglés :
 *  - priorité et libellés inchangés : expired > offline > unreachable >
 *    realtime-down > lock by other > lock by me ; « connecté » silencieux ;
 *  - une preuve positive (PB_CONNECT, 2xx) fait disparaître la dégradation
 *    sans attendre un resync ;
 *  - `offline → online` ne réaffiche pas l'ancien statut : rien avant la
 *    première observation (grâce silencieuse).
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { flushSync } from "svelte";
import { cleanupSvelte, mountSvelte } from "$lib/test/mount-svelte";
import { presence } from "$lib/db-sync/presence";
import { startPresenceRuntime } from "$lib/db-sync/presence-runtime";
import { sessionState } from "$lib/stores/globalstate/session-state.svelte";
import { statusBarStore } from "$lib/stores/StatusBarStore.svelte";
import StatusBar from "../ui/StatusBar.svelte";

/** Texte du badge unique (`role="status"`), null quand rien n'est affiché. */
function badgeText(root: HTMLElement): string | null {
  const badge = root.querySelector('[role="status"]');
  return badge?.textContent?.trim() ?? null;
}

function render(): HTMLElement {
  const target = mountSvelte(StatusBar);
  flushSync();
  return target;
}

let stopRuntime: (() => void) | null = null;

beforeEach(() => {
  presence.reset();
  sessionState.markAnonymous();
  statusBarStore.clearLockStatus();
});

afterEach(() => {
  stopRuntime?.();
  stopRuntime = null;
  cleanupSvelte();
  statusBarStore.clearLockStatus();
  presence.reset();
  sessionState.markAnonymous();
});

describe("StatusBar — priorité et libellés", () => {
  it("silencieux sans observation et pour un état sain", () => {
    const target = render();
    expect(badgeText(target)).toBeNull();

    presence.recordPass("complete");
    flushSync();
    expect(badgeText(target)).toBeNull();
  });

  it("serveur indisponible, puis réfuté par PB_CONNECT", () => {
    const target = render();

    presence.recordPass("incomplete");
    flushSync();
    expect(badgeText(target)).toBe("Serveur indisponible");

    // Le serveur vient d'émettre sur le flux : la dégradation tombe.
    presence.recordSseUp();
    flushSync();
    expect(badgeText(target)).toBeNull();
  });

  it("temps réel indisponible, et sa priorité sous serveur indisponible", () => {
    const target = render();

    presence.recordSseDown();
    flushSync();
    expect(badgeText(target)).toBe("Temps réel indisponible");

    presence.recordPass("incomplete");
    flushSync();
    expect(badgeText(target)).toBe("Serveur indisponible");
  });

  it("une réponse 2xx efface « serveur indisponible » sans resync", () => {
    const target = render();

    presence.recordPass("incomplete");
    flushSync();
    expect(badgeText(target)).toBe("Serveur indisponible");

    presence.recordHttpResponse(200);
    flushSync();
    expect(badgeText(target)).toBeNull();
  });

  it("hors ligne prioritaire sur les dégradations, session expirée au-dessus", () => {
    const target = render();

    presence.recordPass("incomplete");
    presence.recordNetwork(false);
    flushSync();
    expect(badgeText(target)).toBe("Hors ligne");

    sessionState.markActive();
    sessionState.markExpired();
    flushSync();
    expect(badgeText(target)).toBe("Session expirée");

    sessionState.markActive();
    flushSync();
    expect(badgeText(target)).toBe("Hors ligne");
  });

  it("lock d'édition : affiché sans problème de connectivité, masqué par lui", () => {
    const target = render();

    statusBarStore.setLockStatus({ type: "locked-by-me" });
    flushSync();
    expect(badgeText(target)).toBe("Édition en cours");

    statusBarStore.setLockStatus({
      type: "locked-by-other",
      userName: "Marion",
    });
    flushSync();
    expect(badgeText(target)).toBe("Édition par Marion");

    presence.recordPass("incomplete");
    flushSync();
    expect(badgeText(target)).toBe("Serveur indisponible");
  });
});

describe("StatusBar — transition réseau", () => {
  it("offline → online ne réaffiche pas l'ancien statut", () => {
    stopRuntime = startPresenceRuntime({
      isSessionActive: () => true,
      checkHealth: async () => ({}),
    });
    const target = render();

    presence.recordPass("incomplete");
    flushSync();
    expect(badgeText(target)).toBe("Serveur indisponible");

    window.dispatchEvent(new Event("offline"));
    flushSync();
    expect(badgeText(target)).toBe("Hors ligne");

    window.dispatchEvent(new Event("online"));
    flushSync();
    // Grâce silencieuse : rien tant qu'aucune observation n'est arrivée.
    expect(badgeText(target)).toBeNull();

    presence.recordPass("incomplete");
    flushSync();
    expect(badgeText(target)).toBe("Serveur indisponible");
  });
});

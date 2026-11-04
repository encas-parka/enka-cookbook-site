/**
 * @vitest-environment jsdom
 */

/**
 * RetryNotice — action « Réessayer » d'une page dont l'initialisation a
 * échoué (ADR 0004, ADR 0009 §2).
 *
 * Contrat : le message est rendu tel quel, le clic déclenche `onRetry`, et le
 * bouton est désactivé pendant la relance (double-clic impossible).
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte, getByText } from "$lib/test/mount-svelte";
import RetryNotice from "../RetryNotice.svelte";

describe("RetryNotice — action « Réessayer »", () => {
  afterEach(() => cleanupSvelte());

  it("affiche le message et déclenche onRetry au clic", () => {
    const onRetry = vi.fn();
    const target = mountSvelte(RetryNotice, {
      message: "Impossible de charger les données.",
      onRetry,
    });

    expect(target.textContent).toContain("Impossible de charger les données.");
    const button = getByText(
      target,
      "button",
      "Réessayer",
    ) as HTMLButtonElement;
    button.click();
    flushSync();

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("désactive le bouton pendant la relance", () => {
    const target = mountSvelte(RetryNotice, {
      message: "Impossible de charger les données.",
      retrying: true,
      onRetry: vi.fn(),
    });

    const button = getByText(
      target,
      "button",
      "Réessayer",
    ) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });
});

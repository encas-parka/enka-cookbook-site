/**
 * @vitest-environment happy-dom
 */

/**
 * `createScopedInit` — cycle d'initialisation d'une page à périmètre.
 *
 * Le contrat que les pages consomment : seul `ready`/`stale` marque le
 * périmètre ; `failed` ouvre « Réessayer » sans re-marquer ; un re-run de
 * l'effet ne relance ni une passe en vol ni un échec (pas de boucle).
 *
 * Seam : sonde minimale (docs/svelte-app-testing.md) qui rend `doneFor`/`failedFor` et le bouton
 * de relance ; l'init et le retry sont des doubles pilotés par le test.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { bindableProps } from "$lib/test/bindable-props.svelte";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import type { InitVerdict } from "$lib/stores/init-verdict";
import ScopedInitProbe from "../scoped-init-probe.svelte";

const KEY_A = "event-a";
const KEY_B = "event-b";

function text(target: HTMLElement, testId: string): string {
  return (
    target.querySelector(`[data-testid="${testId}"]`)?.textContent?.trim() ?? ""
  );
}

describe("createScopedInit — verdict d'initialisation de page", () => {
  afterEach(() => cleanupSvelte());

  it.each<InitVerdict>(["ready", "stale"])(
    "%s marque le périmètre une seule fois",
    async (verdict) => {
      const init = vi.fn(async () => verdict);
      const holder = bindableProps({
        scopeKey: KEY_A,
        init,
        retry: vi.fn(async () => "ready" as InitVerdict),
      });
      const target = mountSvelte(ScopedInitProbe, holder);

      await waitForCondition(
        () => text(target, "done") === KEY_A,
        "périmètre marqué",
        100,
        flushSync,
      );
      await waitForTick(10);
      expect(init).toHaveBeenCalledTimes(1);
      expect(text(target, "failed")).toBe("");
    },
  );

  it("failed ne relance pas l'init en boucle et ouvre l'action Réessayer", async () => {
    const init = vi.fn(async () => "failed" as InitVerdict);
    const retry = vi.fn(async () => "ready" as InitVerdict);
    const holder = bindableProps({ scopeKey: KEY_A, init, retry });
    const target = mountSvelte(ScopedInitProbe, holder);

    await waitForCondition(
      () => text(target, "failed") === KEY_A,
      "échec exposé",
      100,
      flushSync,
    );
    // Plusieurs re-runs de l'effet (état modifié, ticks) : un seul essai.
    await waitForTick(20);
    expect(init).toHaveBeenCalledTimes(1);

    (
      target.querySelector('[data-testid="retry"]') as HTMLButtonElement
    ).click();
    flushSync();

    await waitForCondition(
      () => text(target, "done") === KEY_A,
      "périmètre rétabli par le retry",
      100,
      flushSync,
    );
    expect(retry).toHaveBeenCalledTimes(1);
    expect(retry).toHaveBeenCalledWith(KEY_A);
    expect(text(target, "failed")).toBe("");
  });

  it("un changement de périmètre initialise une fois le nouveau", async () => {
    const init = vi.fn(async (key: string) =>
      key === KEY_A ? ("ready" as InitVerdict) : ("failed" as InitVerdict),
    );
    const holder = bindableProps({
      scopeKey: KEY_A,
      init,
      retry: vi.fn(async () => "ready" as InitVerdict),
    });
    const target = mountSvelte(ScopedInitProbe, holder);

    await waitForCondition(
      () => text(target, "done") === KEY_A,
      "premier périmètre marqué",
      100,
      flushSync,
    );

    holder.scopeKey = KEY_B;
    flushSync();

    await waitForCondition(
      () => text(target, "failed") === KEY_B,
      "second périmètre tenté",
      100,
      flushSync,
    );
    expect(init.mock.calls.map(([key]) => key)).toEqual([KEY_A, KEY_B]);
  });
});

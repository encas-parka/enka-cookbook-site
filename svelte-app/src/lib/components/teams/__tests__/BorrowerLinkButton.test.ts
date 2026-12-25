/**
 * @vitest-environment happy-dom
 */

/**
 * BorrowerLinkButton — bouton d'ouverture de la modale du Lien emprunteur.
 *
 * Contrats épinglés :
 *  - le bouton porte le marqueur stable d'ouverture et n'appelle rien avant le
 *    clic ;
 *  - clic → le callback `onopen` est appelé.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import BorrowerLinkButton from "../BorrowerLinkButton.svelte";

afterEach(() => {
  cleanupSvelte();
});

describe("BorrowerLinkButton — signal d'ouverture", () => {
  it("le clic appelle le callback onopen", () => {
    const onopen = vi.fn();
    const target = mountSvelte(BorrowerLinkButton, { onopen });

    const open = target.querySelector<HTMLButtonElement>(
      '[data-action="open-borrower-link"]',
    );
    expect(open).not.toBeNull();
    expect(onopen).not.toHaveBeenCalled();

    open!.click();
    flushSync();

    expect(onopen).toHaveBeenCalledTimes(1);
  });
});

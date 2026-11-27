/**
 * @vitest-environment jsdom
 */

/**
 * `MarkdownEditorAdvanced` — compteur optionnel `maxLength`.
 *
 * Contrat : sans `maxLength`, la surface est inchangée ; fourni, le compteur
 * affiche la longueur en points de code (format fr-FR), passe en erreur au
 * dépassement et le texte de l'utilisateur n'est jamais tronqué.
 *
 * TipTap monte en jsdom (docs/svelte-app-testing.md § Pièges mesurés) : pas de
 * mock de l'éditeur.
 */

import { describe, it, expect, afterEach } from "vitest";
import { bindableProps } from "$lib/test/bindable-props.svelte";
import { cleanupSvelte, mountSvelte } from "$lib/test/mount-svelte";
import {
  TEAMDOC_CONTENT_MAX_LENGTH,
  formatTeamdocCount,
} from "$lib/utils/teamdocs";
import MarkdownEditorAdvanced from "../MarkdownEditorAdvanced.svelte";

function counter(target: HTMLElement): HTMLElement | null {
  return target.querySelector<HTMLElement>("[data-teamdoc-count]");
}

describe("MarkdownEditorAdvanced — compteur maxLength", () => {
  afterEach(() => {
    cleanupSvelte();
  });

  it("n'affiche aucun compteur sans maxLength", () => {
    const holder = bindableProps({ value: "texte" });
    const target = mountSvelte(MarkdownEditorAdvanced, holder);

    expect(counter(target)).toBeNull();
  });

  it("affiche la longueur formatée sous la limite", () => {
    const holder = bindableProps({
      value: "a".repeat(1234),
      maxLength: TEAMDOC_CONTENT_MAX_LENGTH,
    });
    const target = mountSvelte(MarkdownEditorAdvanced, holder);

    const span = counter(target);
    expect(span?.textContent?.trim()).toBe(
      `${formatTeamdocCount(1234)} / ${formatTeamdocCount(
        TEAMDOC_CONTENT_MAX_LENGTH,
      )}`,
    );
    expect(span?.getAttribute("aria-live")).toBeNull();
    expect(span?.classList.contains("text-error")).toBe(false);
  });

  it("annonce l'erreur (role=alert) sans lire le compteur à chaque frappe", () => {
    const holder = bindableProps({
      value: "texte",
      maxLength: TEAMDOC_CONTENT_MAX_LENGTH,
      error: "Le document dépasse la limite.",
    });
    const target = mountSvelte(MarkdownEditorAdvanced, holder);

    const alert = target.querySelector('[role="alert"]');
    expect(alert?.textContent?.trim()).toBe("Le document dépasse la limite.");
    expect(counter(target)?.getAttribute("aria-live")).toBeNull();
  });

  it("passe en erreur au dépassement sans tronquer le texte", () => {
    const overLimit = "a".repeat(TEAMDOC_CONTENT_MAX_LENGTH + 1);
    const holder = bindableProps({
      value: overLimit,
      maxLength: TEAMDOC_CONTENT_MAX_LENGTH,
    });
    const target = mountSvelte(MarkdownEditorAdvanced, holder);

    const span = counter(target);
    expect(span?.textContent?.trim()).toBe(
      `${formatTeamdocCount(
        TEAMDOC_CONTENT_MAX_LENGTH + 1,
      )} / ${formatTeamdocCount(TEAMDOC_CONTENT_MAX_LENGTH)}`,
    );
    expect(span?.classList.contains("text-error")).toBe(true);
    expect(holder.value).toBe(overLimit);
  });
});

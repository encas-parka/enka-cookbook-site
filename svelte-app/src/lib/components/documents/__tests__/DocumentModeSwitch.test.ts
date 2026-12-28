/**
 * @vitest-environment happy-dom
 */

/**
 * DocumentModeSwitch — bascule Lire / Éditer : l'état actif est annoncé par
 * `aria-pressed` et le geste avant la navigation est porté par les callbacks.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanupSvelte, getByText, mountSvelte } from "$lib/test/mount-svelte";
import DocumentModeSwitch from "../DocumentModeSwitch.svelte";

afterEach(cleanupSvelte);

describe("DocumentModeSwitch", () => {
  it("annonce le mode courant et déclenche la lecture", () => {
    const onRead = vi.fn();
    const onEdit = vi.fn();
    const target = mountSvelte(DocumentModeSwitch, {
      mode: "edit",
      canEdit: true,
      onRead,
      onEdit,
    });

    const read = getByText(target, "button", "Lire");
    const edit = getByText(target, "button", "Éditer");
    expect(read.getAttribute("aria-pressed")).toBe("false");
    expect(edit.getAttribute("aria-pressed")).toBe("true");

    read.click();
    expect(onRead).toHaveBeenCalledTimes(1);
    expect(onEdit).not.toHaveBeenCalled();
  });

  it("sans droit d'écriture, Éditer est désactivé et n'émet aucune navigation", () => {
    const onEdit = vi.fn();
    const target = mountSvelte(DocumentModeSwitch, {
      mode: "read",
      canEdit: false,
      disabledReason: "Verrouillé par Aline",
      onRead: vi.fn(),
      onEdit,
    });

    const edit = getByText(target, "button", "Éditer") as HTMLButtonElement;
    expect(edit.disabled).toBe(true);
    edit.click();
    expect(onEdit).not.toHaveBeenCalled();
  });
});

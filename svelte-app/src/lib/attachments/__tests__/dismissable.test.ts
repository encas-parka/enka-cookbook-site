/**
 * @vitest-environment happy-dom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { dismissable } from "../dismissable.svelte";

function makeDetails(): HTMLDetailsElement {
  const details = document.createElement("details");
  details.open = true;
  details.innerHTML = `
    <summary>Menu</summary>
    <button type="button">Action</button>
  `;
  document.body.appendChild(details);
  return details;
}

function clickOutside(): void {
  document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
}

function pressEscape(): void {
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
}

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("dismissable", () => {
  it("ferme sur un pointerdown extérieur", () => {
    const onDismiss = vi.fn();
    const details = makeDetails();
    dismissable({ onDismiss })(details);

    clickOutside();

    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("ne ferme pas sur un pointerdown intérieur", () => {
    const onDismiss = vi.fn();
    const details = makeDetails();
    dismissable({ onDismiss })(details);

    details
      .querySelector("button")
      ?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));

    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("ferme sur Échap et rend le focus au déclencheur", () => {
    const onDismiss = vi.fn();
    const details = makeDetails();
    const summary = details.querySelector("summary");
    const action = details.querySelector("button");
    dismissable({ onDismiss, returnFocusTo: "summary" })(details);

    action?.focus();
    pressEscape();

    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(summary);
  });

  it("nettoie ses écouteurs au démontage", () => {
    const onDismiss = vi.fn();
    const details = makeDetails();
    const cleanup = dismissable({ onDismiss })(details);

    cleanup?.();
    clickOutside();
    pressEscape();

    expect(onDismiss).not.toHaveBeenCalled();
  });
});

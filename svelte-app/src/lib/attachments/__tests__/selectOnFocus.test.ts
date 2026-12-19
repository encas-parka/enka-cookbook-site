/**
 * @vitest-environment happy-dom
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { selectOnFocus } from "../selectOnFocus.svelte";

afterEach(() => {
  document.body.innerHTML = "";
});

function makeInput(): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "number";
  input.value = "12";
  document.body.appendChild(input);
  return input;
}

describe("selectOnFocus", () => {
  it("sélectionne le contenu à la prise de focus", () => {
    const input = makeInput();
    const select = vi.spyOn(input, "select");
    selectOnFocus(input);

    input.focus();

    expect(select).toHaveBeenCalledTimes(1);
  });

  it("cesse d'écouter après le cleanup", () => {
    const input = makeInput();
    const select = vi.spyOn(input, "select");
    const cleanup = selectOnFocus(input);
    cleanup?.();

    input.focus();

    expect(select).not.toHaveBeenCalled();
  });
});

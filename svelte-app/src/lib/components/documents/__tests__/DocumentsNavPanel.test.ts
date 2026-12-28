/**
 * @vitest-environment happy-dom
 */

/**
 * DocumentsNavPanel — menu latéral de navigation des documents : document
 * courant annoncé par `aria-current`, clic vers la route de lecture du
 * document choisi, et création masquée sans droit.
 */
const routerMock = vi.hoisted(() => ({ navigateTo: vi.fn() }));

vi.mock("$lib/router", () => routerMock);
vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: { userId: "u1" },
}));

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupSvelte, mountSvelte } from "$lib/test/mount-svelte";
import DocumentsNavPanel from "../DocumentsNavPanel.svelte";

const docs = [
  { id: "d1", title: "Premier", updated: "2026-12-01T10:00:00.000Z", tags: [] },
  { id: "d2", title: "Second", updated: "2026-12-02T10:00:00.000Z", tags: [] },
] as never;

const readPath = (id: string) => `/documents/team1/${id}`;

beforeEach(() => routerMock.navigateTo.mockReset());
afterEach(cleanupSvelte);

describe("DocumentsNavPanel", () => {
  it("marque le document courant et navigue vers la lecture de l'autre", () => {
    const target = mountSvelte(DocumentsNavPanel, {
      docs,
      currentDocId: "d1",
      readPath,
      listPath: "/documents/team1",
    });

    const current = target.querySelector('a[data-doc-id="d1"]');
    const other = target.querySelector('a[data-doc-id="d2"]');
    expect(current).not.toBeNull();
    expect(other).not.toBeNull();
    expect(current.getAttribute("aria-current")).toBe("page");
    expect(other.getAttribute("aria-current")).toBeNull();

    other.click();
    expect(routerMock.navigateTo).toHaveBeenCalledWith("/documents/team1/d2");
  });

  it("n'offre pas la création sans droit", () => {
    const target = mountSvelte(DocumentsNavPanel, {
      docs,
      readPath,
      listPath: "/documents/team1",
      createPath: "/createdocument/team1/new",
      canCreate: false,
    });

    expect(
      target.querySelector('a[href="/createdocument/team1/new"]'),
    ).toBeNull();
  });
});

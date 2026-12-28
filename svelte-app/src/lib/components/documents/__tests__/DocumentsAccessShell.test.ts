/**
 * @vitest-environment happy-dom
 */
/**
 * DocumentsAccessShell (mobile) — contrat observable : la modale plein écran
 * porte le titre du tag, le corps et le pied partagés, et sa fermeture passe
 * par la garde (brouillon sale) avant de fermer. Aucune assertion de classe ou
 * de géométrie : le rendu visuel reste au click-through.
 */
import { flushSync } from "svelte";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { Teamdocs } from "$lib/types/pb";

const ctx = vi.hoisted(() => ({
  isMobile: true,
  documents: [] as Teamdocs[],
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    get isMobile() {
      return ctx.isMobile;
    },
    userId: "u1",
  },
}));

vi.mock("$lib/stores/TeamdocsStore.svelte", () => ({
  teamdocsStore: {
    isInitialized: true,
    syncFailed: null,
    getEventDocumentsByTag: (eventId: string, tag: string) =>
      ctx.documents.filter(
        (doc) => doc.eventId === eventId && doc.tags?.includes(tag),
      ),
  },
}));

vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: { getEventById: () => ({ id: "evt1", name: "Événement test" }) },
}));

import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { makeTeamdocsRecord } from "$lib/stores/__tests__/harness/fixtures";
import { documentsAccess } from "$lib/documents/documents-access.svelte";
import { documentsSeen } from "$lib/documents/seen.svelte";
import DocumentsAccessShell from "../DocumentsAccessShell.svelte";

const config = {
  eventId: "evt1",
  tag: "produit",
  tagLabel: "Produits",
  canEdit: true,
};

describe("DocumentsAccessShell — modale mobile", () => {
  beforeEach(() => {
    localStorage.clear();
    documentsSeen.reset();
    documentsAccess.reset();
    ctx.isMobile = true;
    ctx.documents = [
      makeTeamdocsRecord({
        id: "doc1",
        eventId: "evt1",
        tags: ["produit"],
        title: "Doc produit",
      }),
    ];
  });

  afterEach(() => {
    cleanupSvelte();
    documentsAccess.reset();
  });

  it("porte le titre, le corps et le pied partagés", () => {
    documentsAccess.register(config);
    documentsAccess.open();
    const target = mountSvelte(DocumentsAccessShell);
    flushSync();

    expect(target.textContent).toContain("Documents #produits");
    expect(target.querySelector('[data-action="panel-all"]')).not.toBeNull();
    expect(target.querySelector('[data-action="panel-create"]')).not.toBeNull();
    expect(target.querySelector('[data-doc-id="doc1"]')).not.toBeNull();
  });

  it("fermer depuis le header passe par la garde et peut être refusé", async () => {
    documentsAccess.register(config);
    documentsAccess.open();
    const guard = vi.fn(async () => false);
    documentsAccess.registerCloseGuard(guard);

    const target = mountSvelte(DocumentsAccessShell);
    flushSync();
    const close = target.querySelector<HTMLButtonElement>(
      '[aria-label="Retour"]',
    );
    if (!close) throw new Error("Fermeture du header introuvable");
    close.click();
    flushSync();
    await Promise.resolve();

    expect(guard).toHaveBeenCalledTimes(1);
    expect(documentsAccess.isOpen).toBe(true);
  });
});

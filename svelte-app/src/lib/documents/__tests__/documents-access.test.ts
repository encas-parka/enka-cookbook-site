/**
 * @vitest-environment happy-dom
 */
/**
 * documentsAccess — contrat du slot transverse lu par le dock et le rail :
 * une seule inscription active, ouverture sur le document le plus récent,
 * sélection qui marque « vu ». Ce sont des effets observables du store, pas
 * du câblage de composant.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import type { Teamdocs } from "$lib/types/pb";

const ctx = vi.hoisted(() => ({
  userId: "u1" as string | null,
  documents: [] as Teamdocs[],
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    get userId() {
      return ctx.userId;
    },
  },
}));

vi.mock("$lib/stores/TeamdocsStore.svelte", () => ({
  teamdocsStore: {
    getEventDocumentsByTag: (eventId: string, tag: string) =>
      ctx.documents.filter(
        (doc) => doc.eventId === eventId && doc.tags?.includes(tag),
      ),
  },
}));

import { documentsAccess } from "../documents-access.svelte";
import { documentsSeen } from "../seen.svelte";
import { makeTeamdocsRecord } from "$lib/stores/__tests__/harness/fixtures";
import { TEST_EVENT_ID } from "$lib/stores/__tests__/harness/fixtures";

const config = {
  eventId: TEST_EVENT_ID,
  tag: "produit",
  tagLabel: "Produits",
  canEdit: true,
};

describe("documentsAccess", () => {
  beforeEach(() => {
    localStorage.clear();
    documentsSeen.reset();
    documentsAccess.reset();
    ctx.userId = "u1";
    ctx.documents = [
      makeTeamdocsRecord({
        id: "old",
        eventId: TEST_EVENT_ID,
        tags: ["produit"],
        updated: "2026-06-01T00:00:00.000Z",
      }),
      makeTeamdocsRecord({
        id: "new",
        eventId: TEST_EVENT_ID,
        tags: ["produit"],
        updated: "2026-06-08T00:00:00.000Z",
      }),
      makeTeamdocsRecord({
        id: "otherTag",
        eventId: TEST_EVENT_ID,
        tags: ["recette"],
        updated: "2026-06-09T00:00:00.000Z",
      }),
    ];
  });

  it("inscription active puis nettoyage", () => {
    expect(documentsAccess.active).toBe(false);
    const cleanup = documentsAccess.register(config);
    expect(documentsAccess.active).toBe(true);
    expect(documentsAccess.docCount).toBe(2);

    cleanup();
    expect(documentsAccess.active).toBe(false);
    expect(documentsAccess.docCount).toBe(0);
  });

  it("une seconde inscription remplace la première, le vieux cleanup est sans effet", () => {
    const first = documentsAccess.register(config);
    documentsAccess.register({ ...config, tag: "recette" });
    first();

    expect(documentsAccess.active).toBe(true);
    expect(documentsAccess.config?.tag).toBe("recette");
  });

  it("ouverture sur le document le plus récent, marqué vu", () => {
    documentsAccess.register(config);
    expect(documentsAccess.isOpen).toBe(false);
    expect(documentsAccess.hasUnread).toBe(true);

    documentsAccess.open();

    expect(documentsAccess.isOpen).toBe(true);
    expect(documentsAccess.selectedDocId).toBe("new");
    expect(documentsSeen.isUnread(ctx.documents[1], "u1")).toBe(false);
    expect(documentsAccess.hasUnread).toBe(true); // l'ancien reste non lu
  });

  it("sélectionner un document le marque vu et le fermeture garde la sélection", () => {
    documentsAccess.register(config);
    documentsAccess.open();
    documentsAccess.select("old");
    expect(documentsSeen.isUnread(ctx.documents[0], "u1")).toBe(false);
    expect(documentsAccess.selectedDocId).toBe("old");

    documentsAccess.close();
    expect(documentsAccess.isOpen).toBe(false);
    expect(documentsAccess.selectedDocId).toBe("old");
  });

  it("sans document de page, l'ouverture est un no-op", () => {
    ctx.documents = [];
    documentsAccess.register(config);
    documentsAccess.open();

    expect(documentsAccess.isOpen).toBe(false);
    expect(documentsAccess.selectedDocId).toBeNull();
  });

  it("garde de fermeture : refus = tiroir ouvert, accord = fermeture", async () => {
    documentsAccess.register(config);
    documentsAccess.open();
    const guard = vi.fn(async () => false);
    const cleanup = documentsAccess.registerCloseGuard(guard);

    expect(await documentsAccess.requestClose()).toBe(false);
    expect(documentsAccess.isOpen).toBe(true);

    guard.mockResolvedValueOnce(true);
    expect(await documentsAccess.requestClose()).toBe(true);
    expect(documentsAccess.isOpen).toBe(false);

    cleanup();
    documentsAccess.open();
    expect(await documentsAccess.requestClose()).toBe(true);
  });

  it("changement de doc sous garde : refus conserve la sélection", async () => {
    documentsAccess.register(config);
    documentsAccess.open();
    documentsAccess.registerCloseGuard(async () => false);

    expect(await documentsAccess.requestSelect("old")).toBe(false);
    expect(documentsAccess.selectedDocId).toBe("new");
  });

  it("nettoyage tardif d'un ancien garde n'efface pas le courant", async () => {
    documentsAccess.register(config);
    documentsAccess.open();
    const oldCleanup = documentsAccess.registerCloseGuard(async () => false);
    documentsAccess.registerCloseGuard(async () => true);
    oldCleanup();

    expect(await documentsAccess.requestClose()).toBe(true);
    expect(documentsAccess.isOpen).toBe(false);
  });

  it("actions d'édition : un seul enregistrement, nettoyage tardif sans effet", () => {
    const first = {
      valid: true,
      dirty: true,
      saving: false,
      onCancel: vi.fn(),
      onSave: vi.fn(),
    };
    const cleanup = documentsAccess.registerEditActions(first);
    expect(documentsAccess.editActions).toBe(first);

    const second = { ...first, onSave: vi.fn() };
    documentsAccess.registerEditActions(second);
    cleanup();
    expect(documentsAccess.editActions).toBe(second);
  });
});

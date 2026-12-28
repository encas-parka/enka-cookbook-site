/**
 * @vitest-environment happy-dom
 */
/**
 * DocumentsPanel — contrat du contenu partagé : liste de la page, aperçu du
 * document sélectionné, bascule en édition et garde de sortie. La session est
 * doublée : on vérifie les effets du panneau (acquisition explicite, retour à
 * l'aperçu, confirmation sur brouillon sale), pas la primitive de bail, déjà
 * couverte par les suites lock-lifecycle des pages.
 */
import { flushSync } from "svelte";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { Teamdocs } from "$lib/types/pb";

const ctx = vi.hoisted(() => ({
  userId: "u1" as string | null,
  documents: [] as Teamdocs[],
  dirty: false,
  loading: false,
  syncFailed: false as boolean | null,
  retry: vi.fn(async () => {}),
  createEventDocument: vi.fn(
    async (data: Partial<Teamdocs>, eventId: string): Promise<Teamdocs> => {
      const doc = {
        id: "createdDoc",
        created: "2026-06-10 00:00:00.000Z",
        updated: "2026-06-10 00:00:00.000Z",
        title: data.title ?? "",
        content: data.content ?? null,
        status: "doc",
        teamId: null,
        eventId,
        tags: data.tags ?? null,
      } as Teamdocs;
      ctx.documents = [...ctx.documents, doc];
      return doc;
    },
  ),
}));

const sessionMock = vi.hoisted(() => ({
  title: "Doc récent",
  content: "Contenu du récent",
  tags: [] as string[],
  load: vi.fn(async () => ({ found: true as const })),
  enterEdit: vi.fn(async () => ({
    acquired: true,
    unmounted: false,
    holderName: null,
  })),
  save: vi.fn(async () => ({ action: "saved" as const })),
  cancel: vi.fn(async () => {}),
  destroy: vi.fn(),
  scheduleAutosave: vi.fn(),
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
    isInitialized: true,
    get syncFailed() {
      return ctx.syncFailed;
    },
    loading: false,
    retry: ctx.retry,
    getEventDocumentsByTag: (eventId: string, tag: string) =>
      ctx.documents.filter(
        (doc) => doc.eventId === eventId && doc.tags?.includes(tag),
      ),
    createEventDocument: ctx.createEventDocument,
  },
}));

vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: {
    getEventById: () => ({ id: "evt1", name: "Événement test" }),
  },
}));

vi.mock("$lib/utils/write-guard.svelte", () => ({
  allowWrite: () => true,
  isOnline: () => true,
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("$lib/documents/document-edit-session.svelte", () => ({
  createDocumentEditSession: () => ({
    get title() {
      return sessionMock.title;
    },
    set title(value: string) {
      sessionMock.title = value;
    },
    get content() {
      return sessionMock.content;
    },
    set content(value: string) {
      sessionMock.content = value;
    },
    get tags() {
      return sessionMock.tags;
    },
    set tags(value: string[]) {
      sessionMock.tags = value;
    },
    get dirty() {
      return ctx.dirty;
    },
    get valid() {
      return true;
    },
    get saving() {
      return false;
    },
    get canEdit() {
      return true;
    },
    get contentError() {
      return null;
    },
    get loading() {
      return ctx.loading;
    },
    get lockedByOthers() {
      return false;
    },
    get blockedByLease() {
      return false;
    },
    get holderName() {
      return null;
    },
    load: sessionMock.load,
    enterEdit: sessionMock.enterEdit,
    save: sessionMock.save,
    cancel: sessionMock.cancel,
    destroy: sessionMock.destroy,
    scheduleAutosave: sessionMock.scheduleAutosave,
  }),
}));

import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { toastStub } from "$lib/test/toast-stub";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { makeTeamdocsRecord } from "$lib/stores/__tests__/harness/fixtures";
import { documentsAccess } from "$lib/documents/documents-access.svelte";
import { documentsSeen } from "$lib/documents/seen.svelte";
import DocumentsPanel from "../DocumentsPanel.svelte";

const config = {
  eventId: "evt1",
  tag: "produit",
  tagLabel: "Produits",
  canEdit: true,
};

function mountPanel(canEdit = true) {
  documentsAccess.register({ ...config, canEdit });
  documentsAccess.open();
  const target = mountSvelte(DocumentsPanel);
  flushSync();
  return target;
}

async function clickAndSettle(button: HTMLButtonElement | null): Promise<void> {
  if (!button) throw new Error("Bouton introuvable");
  button.click();
  await waitForTick(4);
  flushSync();
}

describe("DocumentsPanel", () => {
  beforeEach(() => {
    localStorage.clear();
    documentsSeen.reset();
    documentsAccess.reset();
    ctx.userId = "u1";
    ctx.dirty = false;
    ctx.loading = false;
    ctx.syncFailed = false;
    ctx.retry.mockClear();
    ctx.createEventDocument.mockClear();
    toastStub.reset();
    sessionMock.tags = [];
    for (const fn of [
      sessionMock.load,
      sessionMock.enterEdit,
      sessionMock.save,
      sessionMock.cancel,
      sessionMock.destroy,
      sessionMock.scheduleAutosave,
    ]) {
      fn.mockClear();
    }
    ctx.documents = [
      makeTeamdocsRecord({
        id: "old",
        eventId: "evt1",
        tags: ["produit"],
        title: "Ancien doc",
        updated: "2026-06-01T00:00:00.000Z",
      }),
      makeTeamdocsRecord({
        id: "new",
        eventId: "evt1",
        tags: ["produit"],
        title: "Doc récent",
        content: "Contenu du récent",
        updated: "2026-06-08T00:00:00.000Z",
      }),
      makeTeamdocsRecord({
        id: "other",
        eventId: "evt1",
        tags: ["recette"],
        updated: "2026-06-09T00:00:00.000Z",
      }),
    ];
  });

  afterEach(() => {
    cleanupSvelte();
    documentsAccess.reset();
  });

  it("liste les docs de la page et présélectionne le plus récent", () => {
    const target = mountPanel();
    const items = Array.from(
      target.querySelectorAll<HTMLElement>("[data-doc-id]"),
    ).map((el) => el.dataset.docId);
    expect(items).toEqual(["new", "old"]);
    expect(
      target
        .querySelector<HTMLElement>('[data-doc-id="new"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(target.textContent).toContain("Contenu du récent");
    expect(sessionMock.enterEdit).not.toHaveBeenCalled();
  });

  it("sélectionner un autre doc le marque vu", async () => {
    const target = mountPanel();
    await clickAndSettle(
      target.querySelector<HTMLButtonElement>('[data-doc-id="old"]'),
    );

    expect(
      target
        .querySelector<HTMLElement>('[data-doc-id="old"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(localStorage.getItem("teamdocs:seen:u1:old")).toBe(
      String(Date.parse("2026-06-01T00:00:00.000Z")),
    );
  });

  it("liens d'aperçu : index, Éditer et Nouveau sont des boutons", async () => {
    const target = mountPanel();
    expect(
      target.querySelector('[data-action="panel-all"]')?.getAttribute("href"),
    ).toBe("/event/evt1/documents");
    expect(
      target.querySelector<HTMLButtonElement>('[data-action="panel-create"]')
        ?.tagName,
    ).toBe("BUTTON");
    const edit = target.querySelector<HTMLButtonElement>(
      '[data-action="panel-edit"]',
    );
    expect(edit?.tagName).toBe("BUTTON");

    await clickAndSettle(edit);
    expect(sessionMock.enterEdit).toHaveBeenCalledTimes(1);
    expect(target.querySelector('[data-action="editor-save"]')).not.toBeNull();
    expect(target.querySelector('[data-action="panel-create"]')).toBeNull();
  });

  it("création : tag de la page pré-coché, Créer écrit puis revient à l'aperçu", async () => {
    const target = mountPanel();
    await clickAndSettle(
      target.querySelector<HTMLButtonElement>('[data-action="panel-create"]'),
    );

    expect(documentsAccess.creating).toBe(true);
    const titleInput = target.querySelector<HTMLInputElement>(
      'input[placeholder="Titre du document"]',
    );
    if (!titleInput) throw new Error("Champ titre introuvable");
    titleInput.value = "Nouveau doc";
    titleInput.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();

    await clickAndSettle(
      target.querySelector<HTMLButtonElement>('[data-action="editor-save"]'),
    );

    expect(ctx.createEventDocument).toHaveBeenCalledWith(
      { title: "Nouveau doc", content: "", tags: ["produit"] },
      "evt1",
      expect.anything(),
    );
    expect(documentsAccess.creating).toBe(false);
    expect(documentsAccess.selectedDocId).toBe("createdDoc");
    expect(target.textContent).toContain("Nouveau doc");
  });

  it("création abandonnée sur brouillon sale : confirmation avant de quitter", async () => {
    const target = mountPanel();
    await clickAndSettle(
      target.querySelector<HTMLButtonElement>('[data-action="panel-create"]'),
    );
    const titleInput = target.querySelector<HTMLInputElement>(
      'input[placeholder="Titre du document"]',
    );
    if (!titleInput) throw new Error("Champ titre introuvable");
    titleInput.value = "Brouillon";
    titleInput.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();

    await clickAndSettle(
      target.querySelector<HTMLButtonElement>('[data-action="editor-cancel"]'),
    );

    expect(target.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(documentsAccess.creating).toBe(true);
    expect(ctx.createEventDocument).not.toHaveBeenCalled();
  });

  it("l'en-tête mène à la page du document sélectionné", async () => {
    const target = mountPanel();
    expect(
      target
        .querySelector('[data-action="panel-open-page"]')
        ?.getAttribute("href"),
    ).toBe("/event/evt1/document/new");

    await clickAndSettle(
      target.querySelector<HTMLButtonElement>('[data-doc-id="old"]'),
    );
    expect(
      target
        .querySelector('[data-action="panel-open-page"]')
        ?.getAttribute("href"),
    ).toBe("/event/evt1/document/old");
  });

  it("lien en-tête : brouillon sale → confirmation, pas de sortie", async () => {
    ctx.dirty = true;
    const target = mountPanel();
    await clickAndSettle(
      target.querySelector<HTMLButtonElement>('[data-action="panel-edit"]'),
    );
    const link = target.querySelector<HTMLAnchorElement>(
      '[data-action="panel-open-page"]',
    );
    if (!link) throw new Error("Lien introuvable");
    link.click();
    await waitForTick(4);
    flushSync();

    expect(target.querySelector('[role="alertdialog"]')).not.toBeNull();
  });

  it("Enregistrer ramène à l'aperçu", async () => {
    ctx.dirty = true;
    const target = mountPanel();
    await clickAndSettle(
      target.querySelector<HTMLButtonElement>('[data-action="panel-edit"]'),
    );
    await clickAndSettle(
      target.querySelector<HTMLButtonElement>('[data-action="editor-save"]'),
    );

    expect(sessionMock.save).toHaveBeenCalledTimes(1);
    expect(target.querySelector('[data-action="editor-save"]')).toBeNull();
    expect(target.querySelector('[data-action="panel-edit"]')).not.toBeNull();
    expect(target.textContent).toContain("Contenu du récent");
  });

  it("brouillon sale : la fermeture demande confirmation et ne ferme pas", async () => {
    ctx.dirty = true;
    const target = mountPanel();
    await clickAndSettle(
      target.querySelector<HTMLButtonElement>('[data-action="panel-edit"]'),
    );

    const closing = documentsAccess.requestClose();
    flushSync();
    expect(documentsAccess.isOpen).toBe(true);
    const dialog = target.querySelector('[role="alertdialog"]');
    expect(dialog).not.toBeNull();
    const stay = Array.from(
      target.querySelectorAll<HTMLButtonElement>("button"),
    ).find((button) => button.textContent?.includes("Continuer l'édition"));
    if (!stay) throw new Error("Confirmation introuvable");
    stay.click();
    await closing;
    flushSync();

    expect(documentsAccess.isOpen).toBe(true);
    expect(target.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it("brouillon sale : changer de doc est gardé", async () => {
    ctx.dirty = true;
    const target = mountPanel();
    await clickAndSettle(
      target.querySelector<HTMLButtonElement>('[data-action="panel-edit"]'),
    );

    const changing = documentsAccess.requestSelect("old");
    flushSync();
    expect(documentsAccess.selectedDocId).toBe("new");
    expect(target.querySelector('[role="alertdialog"]')).not.toBeNull();
    const leave = Array.from(
      target.querySelectorAll<HTMLButtonElement>("button"),
    ).find((button) =>
      button.textContent?.includes("Quitter sans sauvegarder"),
    );
    if (!leave) throw new Error("Confirmation introuvable");
    leave.click();
    await changing;
    await waitForTick(3);
    flushSync();

    expect(documentsAccess.selectedDocId).toBe("old");
    expect(target.querySelector('[data-action="editor-save"]')).toBeNull();
  });

  it("sans droit d'édition, pas de bouton Éditer ni de Nouveau", () => {
    const target = mountPanel(false);
    expect(target.querySelector('[data-action="panel-create"]')).toBeNull();
    expect(target.querySelector('[data-action="panel-edit"]')).toBeNull();
    expect(target.querySelector('[data-action="panel-all"]')).not.toBeNull();
  });

  it("état vide quand la page n'a aucun document", () => {
    ctx.documents = [];
    const target = mountPanel();
    expect(
      target.querySelector('[data-state="empty"]')?.textContent?.trim(),
    ).toBe("Aucun document lié");
  });

  it("sans verdict de passe et sans document : spinner, pas de faux vide", () => {
    ctx.documents = [];
    ctx.syncFailed = null;
    const target = mountPanel();
    expect(target.querySelector('[role="status"]')).not.toBeNull();
    expect(target.querySelector('[data-state="empty"]')).toBeNull();
  });

  it("passe en échec sans document : RetryNotice au lieu d'un faux vide", async () => {
    ctx.documents = [];
    ctx.syncFailed = true;
    const target = mountPanel();
    expect(target.querySelector('[data-state="empty"]')).toBeNull();
    const retryButton = Array.from(
      target.querySelectorAll<HTMLButtonElement>("button"),
    ).find((button) => button.textContent?.includes("Réessayer"));
    if (!retryButton) throw new Error("Bouton Réessayer introuvable");
    await clickAndSettle(retryButton);
    expect(ctx.retry).toHaveBeenCalledTimes(1);
  });

  it("formulaire monté seulement après le chargement (Tiptap reçoit le contenu)", async () => {
    ctx.loading = true;
    const target = mountPanel();
    await clickAndSettle(
      target.querySelector<HTMLButtonElement>('[data-action="panel-edit"]'),
    );

    expect(target.querySelector('[role="status"]')).not.toBeNull();
    expect(
      target.querySelector('input[placeholder="Titre du document"]'),
    ).toBeNull();
  });

  it("en édition, le pied porte Annuler/Enregistrer et masque Nouveau", async () => {
    ctx.dirty = true;
    const target = mountPanel();
    await clickAndSettle(
      target.querySelector<HTMLButtonElement>('[data-action="panel-edit"]'),
    );

    expect(
      target.querySelector('[data-action="editor-cancel"]'),
    ).not.toBeNull();
    const save = target.querySelector<HTMLButtonElement>(
      '[data-action="editor-save"]',
    );
    expect(save).not.toBeNull();
    expect(save?.disabled).toBe(false);
    expect(target.querySelector('[data-action="panel-create"]')).toBeNull();
  });

  it("Annuler sur brouillon sale demande confirmation et reste en édition", async () => {
    ctx.dirty = true;
    const target = mountPanel();
    await clickAndSettle(
      target.querySelector<HTMLButtonElement>('[data-action="panel-edit"]'),
    );

    const cancel = target.querySelector<HTMLButtonElement>(
      '[data-action="editor-cancel"]',
    );
    if (!cancel) throw new Error("Annuler introuvable");
    cancel.click();
    flushSync();

    expect(target.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(target.querySelector('[data-action="editor-save"]')).not.toBeNull();
    expect(sessionMock.cancel).not.toHaveBeenCalled();
  });
});

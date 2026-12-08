/**
 * @vitest-environment jsdom
 */

/**
 * EventShareModal — la modale d'invitation du slot transverse.
 *
 * Contrat :
 *  - montée fermée, elle ne charge rien ;
 *  - l'ouverture déclenche `getOrEnsureShareLinks(eventId, userId)` et montre
 *    l'état de chargement, puis les liens ;
 *  - une erreur réseau affiche l'état d'erreur, sans lien ;
 *  - Copier passe par le presse-papier, Partager par `shareLink` ;
 *  - la fermeture referme la modale via le store.
 *
 * Seam : vrai composant + vrai `ShareLinkBlock` ; service d'invitation doublé
 * (états contrôlés), GlobalState doublé (ModalContainer lit `isMobile`),
 * `navigator` redéfini (jsdom sans partage ni presse-papier).
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: { isMobile: false },
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("$lib/services/pb-invitations", () => ({
  getOrEnsureShareLinks: vi.fn(),
}));

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import { getOrEnsureShareLinks } from "$lib/services/pb-invitations";
import { eventShareStore } from "$lib/stores/EventShareStore.svelte";
import { toastStub } from "$lib/test/toast-stub";
import { cleanupSvelte, mountSvelte } from "$lib/test/mount-svelte";
import EventShareModal from "../EventShareModal.svelte";

const ensureLinks = vi.mocked(getOrEnsureShareLinks);
const share = vi.fn<(data?: ShareData) => Promise<void>>();
const writeText = vi.fn<(text: string) => Promise<void>>();

const absolute = (path: string) => new URL(path, window.location.href).href;

function stubShare(impl: (() => Promise<void>) | undefined): void {
  Object.defineProperty(navigator, "share", {
    configurable: true,
    writable: true,
    value: impl,
  });
}

function stubClipboard(impl: (() => Promise<void>) | undefined): void {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    writable: true,
    value: impl ? { writeText: impl } : undefined,
  });
}

function open(eventId = "event-a", userId = "user-a"): void {
  eventShareStore.register({ eventId, canEdit: true, userId });
  eventShareStore.openModal();
}

function button(target: HTMLElement, label: string): HTMLButtonElement {
  const found = target.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`,
  );
  if (!found) throw new Error(`Bouton « ${label} » introuvable`);
  return found;
}

beforeEach(() => {
  eventShareStore.reset();
  ensureLinks.mockReset();
  toastStub.reset();
  share.mockReset();
  writeText.mockReset();
  stubShare(undefined);
  stubClipboard(undefined);
});

afterEach(() => {
  cleanupSvelte();
  vi.restoreAllMocks();
});

describe("EventShareModal — chargement", () => {
  it("fermée au montage : aucun dialogue et aucun appel réseau", () => {
    const target = mountSvelte(EventShareModal);

    expect(target.querySelector('[role="dialog"]')).toBeNull();
    expect(ensureLinks).not.toHaveBeenCalled();
  });

  it("à l'ouverture : état de chargement, puis les liens de l'événement", async () => {
    let resolve!: (links: string[]) => void;
    ensureLinks.mockReturnValue(
      new Promise<string[]>((r) => {
        resolve = r;
      }),
    );
    const target = mountSvelte(EventShareModal);

    open();
    flushSync();

    expect(target.querySelector('[role="dialog"]')).not.toBeNull();
    expect(target.textContent).toContain("Chargement du lien");
    expect(ensureLinks).toHaveBeenCalledWith("event-a", "user-a");

    resolve(["link-a"]);
    await vi.waitFor(() => {
      expect(
        target.querySelector('button[aria-label="Copier"]'),
      ).not.toBeNull();
    });
    expect(target.textContent).toContain(absolute("/join/link-a"));
    expect(target.textContent).not.toContain("Chargement du lien");
  });

  it("une erreur réseau affiche l'état d'erreur, sans lien", async () => {
    ensureLinks.mockRejectedValue(new Error("boom"));
    const target = mountSvelte(EventShareModal);

    open();
    flushSync();

    await vi.waitFor(() => {
      expect(target.querySelector('[role="alert"]')).not.toBeNull();
    });
    expect(target.textContent).toContain(
      "Impossible de récupérer le lien de partage",
    );
    expect(target.querySelector('button[aria-label="Copier"]')).toBeNull();
  });
});

describe("EventShareModal — actions du lien", () => {
  it("Copier écrit le lien dans le presse-papier", async () => {
    ensureLinks.mockResolvedValue(["link-a"]);
    writeText.mockResolvedValue();
    stubClipboard(writeText);
    const target = mountSvelte(EventShareModal);

    open();
    flushSync();
    await vi.waitFor(() => {
      expect(
        target.querySelector('button[aria-label="Copier"]'),
      ).not.toBeNull();
    });

    button(target, "Copier").click();
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(absolute("/join/link-a"));
    });
    expect(toastStub.success).toHaveBeenCalledWith(
      "Lien copié dans le presse-papier !",
    );
  });

  it("Partager ouvre la feuille native avec le lien absolu", async () => {
    ensureLinks.mockResolvedValue(["link-a"]);
    share.mockResolvedValue();
    stubShare(share);
    const target = mountSvelte(EventShareModal);

    open();
    flushSync();
    await vi.waitFor(() => {
      expect(
        target.querySelector('button[aria-label="Partager"]'),
      ).not.toBeNull();
    });

    button(target, "Partager").click();
    await vi.waitFor(() => {
      expect(share).toHaveBeenCalledWith(
        expect.objectContaining({ url: absolute("/join/link-a") }),
      );
    });
  });

  it("la fermeture referme la modale via le store", async () => {
    ensureLinks.mockResolvedValue(["link-a"]);
    const target = mountSvelte(EventShareModal);

    open();
    flushSync();
    expect(eventShareStore.open).toBe(true);

    button(target, "Retour").click();
    flushSync();

    expect(eventShareStore.open).toBe(false);
    expect(target.querySelector('[role="dialog"]')).toBeNull();
  });
});

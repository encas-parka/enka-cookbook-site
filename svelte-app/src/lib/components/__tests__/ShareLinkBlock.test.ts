/**
 * @vitest-environment happy-dom
 */

/**
 * ShareLinkBlock — rendu, copie et partage du lien d'invitation.
 *
 * Contrat (partagé par la modale d'invitation et les réglages d'édition) :
 *  - l'alerte explicative est toujours rendue ;
 *  - `status` pilote l'état : chargement, erreur, prêt ;
 *  - chaque lien expose « Copier » (presse-papier, toast) et « Partager »
 *    (`shareLink`. feuille native, sinon repli copie) ;
 *  - la liste vide affiche le message d'indisponibilité.
 *
 * Seam : vrai composant monté seul ; `navigator.share`/`clipboard` redéfinis
 * par `Object.defineProperty` (non fournis par l'environnement simulé), toast doublé.
 */

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import { toastStub } from "$lib/test/toast-stub";
import { cleanupSvelte, mountSvelte } from "$lib/test/mount-svelte";
import ShareLinkBlock from "../ShareLinkBlock.svelte";

const share = vi.fn<(data?: ShareData) => Promise<void>>();
const writeText = vi.fn<(text: string) => Promise<void>>();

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

const absolute = (path: string) => new URL(path, window.location.href).href;

function button(target: HTMLElement, label: string): HTMLButtonElement {
  const found = target.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`,
  );
  if (!found) throw new Error(`Bouton « ${label} » introuvable`);
  return found;
}

beforeEach(() => {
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

describe("ShareLinkBlock — rendu", () => {
  it("l'alerte explicative est toujours présente", () => {
    const target = mountSvelte(ShareLinkBlock, { links: [] });

    expect(target.textContent).toContain(
      "Le lien d'invitation permet de rejoindre l'événement",
    );
  });

  it("un lien par identifiant, avec Copier et Partager", () => {
    const target = mountSvelte(ShareLinkBlock, {
      links: ["link-a", "link-b"],
    });

    const urls = [...target.querySelectorAll(".font-mono")].map((el) =>
      el.textContent?.trim(),
    );
    expect(urls).toEqual([absolute("/join/link-a"), absolute("/join/link-b")]);
    expect(target.querySelectorAll('button[aria-label="Copier"]')).toHaveLength(
      2,
    );
    expect(
      target.querySelectorAll('button[aria-label="Partager"]'),
    ).toHaveLength(2);
  });

  it("liste vide : message d'indisponibilité fourni", () => {
    const target = mountSvelte(ShareLinkBlock, {
      links: [],
      emptyMessage: "Lien indisponible.",
    });

    expect(target.textContent).toContain("Lien indisponible.");
    expect(target.querySelector('button[aria-label="Copier"]')).toBeNull();
  });

  it("chargement : spinner et texte, aucun lien", () => {
    const target = mountSvelte(ShareLinkBlock, {
      links: [],
      status: "loading",
    });

    expect(target.textContent).toContain("Chargement du lien");
    expect(target.querySelector(".loading-spinner")).not.toBeNull();
    expect(target.querySelector('button[aria-label="Copier"]')).toBeNull();
  });

  it("erreur : message d'erreur, aucun lien", () => {
    const target = mountSvelte(ShareLinkBlock, {
      links: [],
      status: "error",
      errorMessage: "Échec réseau.",
    });

    expect(target.querySelector('[role="alert"]')?.textContent).toContain(
      "Échec réseau.",
    );
    expect(target.querySelector('button[aria-label="Copier"]')).toBeNull();
  });
});

describe("ShareLinkBlock — copie", () => {
  it("Copier écrit le lien absolu et annonce la copie", async () => {
    writeText.mockResolvedValue();
    stubClipboard(writeText);
    const target = mountSvelte(ShareLinkBlock, { links: ["link-a"] });

    button(target, "Copier").click();
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(absolute("/join/link-a"));
    });
    flushSync();

    expect(toastStub.success).toHaveBeenCalledWith(
      "Lien copié dans le presse-papier !",
    );
  });

  it("Copier refusé : sonne l'erreur", async () => {
    writeText.mockRejectedValue(new Error("refusé"));
    stubClipboard(writeText);
    const target = mountSvelte(ShareLinkBlock, { links: ["link-a"] });

    button(target, "Copier").click();
    await vi.waitFor(() => {
      expect(toastStub.error).toHaveBeenCalledWith(
        "Impossible de copier le lien",
      );
    });
  });
});

describe("ShareLinkBlock — partage", () => {
  it("Partager passe par la feuille native quand elle existe", async () => {
    share.mockResolvedValue();
    stubShare(share);
    const target = mountSvelte(ShareLinkBlock, {
      links: ["link-a"],
      shareTitle: "Invitation",
    });

    button(target, "Partager").click();
    await vi.waitFor(() => {
      expect(share).toHaveBeenCalledWith({
        title: "Invitation",
        text: undefined,
        url: absolute("/join/link-a"),
      });
    });
    expect(writeText).not.toHaveBeenCalled();
  });

  it("sans partage natif : repli copie avec son toast", async () => {
    writeText.mockResolvedValue();
    stubClipboard(writeText);
    const target = mountSvelte(ShareLinkBlock, { links: ["link-a"] });

    button(target, "Partager").click();
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(absolute("/join/link-a"));
    });
    expect(toastStub.success).toHaveBeenCalledWith(
      "Lien copié dans le presse-papier !",
    );
  });
});

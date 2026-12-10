/**
 * @vitest-environment happy-dom
 */

/**
 * share-utils — issue réelle de l'export et unicité du toast.
 *
 * Contrat : `downloadFile` retourne `shared` quand `navigator.share` prend la
 * main, `downloaded` au repli, `cancelled` quand l'utilisateur annule ; il est
 * le seul écrivain du toast, dont le message porte le nom du fichier et
 * l'issue. Un partage annulé ne notifie rien.
 *
 * Seul test qui exerce directement le module ; `LoanCard.test.ts` le mocke.
 * D'où le test unitaire direct : `navigator.share`/`canShare` simulés, URL de
 * blob stubée (pas de navigation d'ancre dans l'environnement simulé).
 */

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toastStub } from "$lib/test/toast-stub";
import {
  downloadFile,
  shareLink,
  shareOrDownload,
  toSlug,
} from "../share-utils";

const share = vi.fn<(data?: ShareData) => Promise<void>>();
const canShare = vi.fn<(data?: ShareData) => boolean>();
const createObjectURL = vi.fn<(blob: Blob) => string>(() => "blob:export");
const revokeObjectURL = vi.fn<(url: string) => void>();
const writeText = vi.fn<(text: string) => Promise<void>>();

/** Installe `navigator.share`/`canShare` ; `undefined` retire la capacité. */
function stubShare(
  shareImpl: (() => Promise<void>) | undefined,
  canShareImpl: (() => boolean) | undefined,
): void {
  Object.defineProperty(navigator, "share", {
    configurable: true,
    writable: true,
    value: shareImpl,
  });
  Object.defineProperty(navigator, "canShare", {
    configurable: true,
    writable: true,
    value: canShareImpl,
  });
}

/** Installe (ou retire) `navigator.clipboard.writeText`. */
function stubClipboard(writeTextImpl: (() => Promise<void>) | undefined): void {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    writable: true,
    value: writeTextImpl ? { writeText: writeTextImpl } : undefined,
  });
}

beforeEach(() => {
  toastStub.reset();
  share.mockReset();
  canShare.mockReset();
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  writeText.mockReset();
  stubClipboard(undefined);

  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    writable: true,
    value: createObjectURL,
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    writable: true,
    value: revokeObjectURL,
  });
  // L'environnement de test tenterait une navigation réelle au clic de l'ancre de repli.
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("downloadFile — issue du partage natif", () => {
  it("partage accepté : renvoie « shared », nomme le fichier, ne télécharge pas", async () => {
    share.mockResolvedValue();
    canShare.mockReturnValue(true);
    stubShare(share, canShare);

    const outcome = await downloadFile(
      "contenu",
      "courses.md",
      "text/markdown",
    );

    expect(outcome).toBe("shared");
    expect(share).toHaveBeenCalledOnce();
    expect(share.mock.calls[0][0]?.title).toBe("courses");
    expect(toastStub.success).toHaveBeenCalledWith(
      "Fichier « courses.md » partagé",
    );
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("annulation : renvoie « cancelled », aucun toast ni téléchargement", async () => {
    share.mockRejectedValue(new DOMException("annulé", "AbortError"));
    canShare.mockReturnValue(true);
    stubShare(share, canShare);

    const outcome = await downloadFile(
      "contenu",
      "courses.md",
      "text/markdown",
    );

    expect(outcome).toBe("cancelled");
    expect(toastStub.success).not.toHaveBeenCalled();
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("erreur de partage autre : retombe sur le téléchargement", async () => {
    share.mockRejectedValue(new Error("échec du partage"));
    canShare.mockReturnValue(true);
    stubShare(share, canShare);

    const outcome = await downloadFile(
      "contenu",
      "courses.md",
      "text/markdown",
    );

    expect(outcome).toBe("downloaded");
    expect(toastStub.success).toHaveBeenCalledWith(
      "Fichier « courses.md » téléchargé",
    );
    expect(createObjectURL).toHaveBeenCalledOnce();
  });
});

describe("downloadFile — repli téléchargement", () => {
  it("sans partage natif : télécharge et nomme l'issue réelle", async () => {
    stubShare(undefined, undefined);

    const outcome = await downloadFile("contenu", "materiel.csv", "text/csv");

    expect(outcome).toBe("downloaded");
    expect(toastStub.success).toHaveBeenCalledWith(
      "Fichier « materiel.csv » téléchargé",
    );
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:export");
  });

  it("partage présent mais fichier refusé par canShare : télécharge", async () => {
    share.mockResolvedValue();
    canShare.mockReturnValue(false);
    stubShare(share, canShare);

    const outcome = await downloadFile("contenu", "materiel.csv", "text/csv");

    expect(outcome).toBe("downloaded");
    expect(share).not.toHaveBeenCalled();
    expect(createObjectURL).toHaveBeenCalledOnce();
  });
});

describe("shareOrDownload", () => {
  it("délègue en Markdown et retourne l'issue du téléchargement", async () => {
    stubShare(undefined, undefined);

    const outcome = await shareOrDownload("# Titre", "document.md");

    expect(outcome).toBe("downloaded");
    const blob = createObjectURL.mock.calls[0][0];
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe("text/markdown;charset=utf-8");
  });
});

describe("toSlug", () => {
  it("produit un slug ASCII inchangé", () => {
    expect(toSlug("Recette A")).toBe("recette-a");
    expect(toSlug("--Déjà  propre--")).toBe("deja-propre");
  });

  it("supprime les diacritiques et déplie les ligatures", () => {
    expect(toSlug("Crème brûlée")).toBe("creme-brulee");
    expect(toSlug("Œufs à la coque")).toBe("oeufs-a-la-coque");
    expect(toSlug("Tarte à l'ancienne")).toBe("tarte-a-l-ancienne");
  });
});

describe("shareLink", () => {
  const absolute = (path: string) => new URL(path, window.location.href).href;

  it("partage natif accepté : renvoie « shared » avec un lien absolu", async () => {
    share.mockResolvedValue();
    stubShare(share, undefined);

    const outcome = await shareLink("/recipe/abc", {
      title: "Recette",
      text: "Une recette",
    });

    expect(outcome).toBe("shared");
    expect(share).toHaveBeenCalledWith({
      title: "Recette",
      text: "Une recette",
      url: absolute("/recipe/abc"),
    });
    expect(writeText).not.toHaveBeenCalled();
    expect(toastStub.success).not.toHaveBeenCalled();
  });

  it("annulation : renvoie « cancelled » sans copier ni notifier", async () => {
    share.mockRejectedValue(new DOMException("annulé", "AbortError"));
    stubShare(share, undefined);

    const outcome = await shareLink("/recipe/abc");

    expect(outcome).toBe("cancelled");
    expect(writeText).not.toHaveBeenCalled();
    expect(toastStub.success).not.toHaveBeenCalled();
    expect(toastStub.error).not.toHaveBeenCalled();
  });

  it("sans partage natif : copie le lien absolu et le dit", async () => {
    stubShare(undefined, undefined);
    writeText.mockResolvedValue();
    stubClipboard(writeText);

    const outcome = await shareLink("/recipe/abc");

    expect(outcome).toBe("copied");
    expect(writeText).toHaveBeenCalledWith(absolute("/recipe/abc"));
    expect(toastStub.success).toHaveBeenCalledWith(
      "Lien copié dans le presse-papier !",
    );
  });

  it("erreur de partage autre : retombe sur la copie", async () => {
    share.mockRejectedValue(new Error("échec du partage"));
    stubShare(share, undefined);
    writeText.mockResolvedValue();
    stubClipboard(writeText);

    const outcome = await shareLink("/recipe/abc");

    expect(outcome).toBe("copied");
    expect(writeText).toHaveBeenCalledWith(absolute("/recipe/abc"));
  });

  it("copie impossible : renvoie « cancelled » et sonne l'erreur", async () => {
    stubShare(undefined, undefined);
    writeText.mockRejectedValue(new Error("refusé"));
    stubClipboard(writeText);

    const outcome = await shareLink("/recipe/abc");

    expect(outcome).toBe("cancelled");
    expect(toastStub.error).toHaveBeenCalledWith(
      "Impossible de copier le lien",
    );
    expect(toastStub.success).not.toHaveBeenCalled();
  });
});

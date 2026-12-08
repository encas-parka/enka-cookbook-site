/**
 * @vitest-environment jsdom
 */

/**
 * share-utils — issue réelle de l'export et unicité du toast.
 *
 * Contrat : `downloadFile` retourne `shared` quand `navigator.share` prend la
 * main, `downloaded` au repli, `cancelled` quand l'utilisateur annule ; il est
 * le seul écrivain du toast, dont le message porte le nom du fichier et
 * l'issue. Un partage annulé ne notifie rien.
 *
 * Aucun autre test ne double ce module (`LoanCard.test.ts` le mocke), d'où le
 * test unitaire direct : `navigator.share`/`canShare` simulés, URL de blob
 * stubée (jsdom n'implémente ni `createObjectURL` ni la navigation d'ancre).
 */

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toastStub } from "$lib/test/toast-stub";
import { downloadFile, shareOrDownload } from "../share-utils";

const share = vi.fn<(data?: ShareData) => Promise<void>>();
const canShare = vi.fn<(data?: ShareData) => boolean>();
const createObjectURL = vi.fn<(blob: Blob) => string>(() => "blob:export");
const revokeObjectURL = vi.fn<(url: string) => void>();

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

beforeEach(() => {
  toastStub.reset();
  share.mockReset();
  canShare.mockReset();
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();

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
  // jsdom tenterait une navigation réelle au clic de l'ancre de repli.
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

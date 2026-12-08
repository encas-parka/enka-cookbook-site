import { toastService } from "$lib/services/toast.service.svelte";

export const materielTypeLabels: Record<string, string> = {
  electronic: "Électronique",
  manual: "Manuel",
  other: "Autre",
  tools: "Outils",
  dish: "Vaisselle",
  cooking: "Cuisine",
  gaz: "Gaz",
  hygiene: "Hygiène",
};

/**
 * Issue d'un export : partage natif accepté, téléchargement de repli, ou
 * annulation par l'utilisateur — ce dernier cas ne produit aucun toast.
 */
export type ExportOutcome = "shared" | "downloaded" | "cancelled";

/**
 * Slug de nom de fichier : ASCII, minuscules, séparateurs `-`.
 *
 * Les diacritiques sont supprimés par décomposition NFD (`Crème` → `creme`) et
 * les ligatures dépliées (`Œufs` → `oeufs`) ; le comportement ASCII est
 * inchangé.
 */
export function toSlug(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[œŒ]/g, "oe")
    .replace(/[æÆ]/g, "ae")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Annonce l'issue réelle avec le nom du fichier — seule source du toast d'export. */
function notifyExport(
  filename: string,
  outcome: Exclude<ExportOutcome, "cancelled">,
): void {
  toastService.success(
    outcome === "shared"
      ? `Fichier « ${filename} » partagé`
      : `Fichier « ${filename} » téléchargé`,
  );
}

/**
 * Download or share a file with arbitrary content and MIME type.
 *
 * Seul écrivain du toast d'export : le message porte le nom du fichier et
 * l'issue réelle (partage natif ou téléchargement). Les appelants ne
 * composent aucun message. Un partage annulé par l'utilisateur ne notifie
 * rien ; une erreur de partage autre qu'une annulation retombe sur le
 * téléchargement.
 */
export async function downloadFile(
  content: string,
  filename: string,
  mimeType: string,
): Promise<ExportOutcome> {
  const file = new File([content], filename, { type: mimeType });

  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({
        files: [file],
        title: filename.replace(/\.[^.]+$/, ""),
      });
      notifyExport(filename, "shared");
      return "shared";
    } catch (err) {
      // `navigator.share` rejette une `DOMException` d'annulation, pas
      // toujours une `Error` selon l'environnement : le nom porte le contrat.
      if ((err as { name?: unknown } | null)?.name === "AbortError") {
        return "cancelled";
      }
    }
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  notifyExport(filename, "downloaded");
  return "downloaded";
}

/**
 * Download or share a Markdown file (convenience wrapper).
 */
export async function shareOrDownload(
  markdown: string,
  filename: string,
): Promise<ExportOutcome> {
  return downloadFile(markdown, filename, "text/markdown;charset=utf-8");
}

/**
 * Issue du partage d'un lien : feuille native acceptée, copie presse-papier, ou
 * geste abandonné (annulation utilisateur ou copie impossible).
 */
export type ShareLinkOutcome = "shared" | "copied" | "cancelled";

export interface ShareLinkOptions {
  title?: string;
  text?: string;
}

/**
 * Copie explicite d'un lien dans le presse-papier, avec son toast — seule
 * source de ce retour pour une copie demandée par l'utilisateur (le bouton
 * « Copier »), distincte du repli de `shareLink`. `url` peut être relatif.
 */
export async function copyLink(url: string): Promise<boolean> {
  const absoluteUrl = new URL(url, window.location.href).href;
  try {
    await navigator.clipboard.writeText(absoluteUrl);
    toastService.success("Lien copié dans le presse-papier !");
    return true;
  } catch {
    toastService.error("Impossible de copier le lien");
    return false;
  }
}

/**
 * Partage d'un lien : feuille native quand elle existe, sinon copie dans le
 * presse-papier avec toast.
 *
 * Comme `downloadFile`, le helper est seul écrivain de son toast : un partage
 * natif accepté ou annulé ne notifie rien, le repli copie annonce le lien
 * copié, un échec de copie sonne l'erreur. `url` peut être relatif — il est
 * résolu contre la page, le lien partagé ou copié devant être absolu.
 */
export async function shareLink(
  url: string,
  { title, text }: ShareLinkOptions = {},
): Promise<ShareLinkOutcome> {
  const absoluteUrl = new URL(url, window.location.href).href;

  if (navigator.share) {
    try {
      await navigator.share({ title, text, url: absoluteUrl });
      return "shared";
    } catch (err) {
      // Même contrat d'annulation que `downloadFile` : le nom porte le sens.
      if ((err as { name?: unknown } | null)?.name === "AbortError") {
        return "cancelled";
      }
    }
  }

  return (await copyLink(absoluteUrl)) ? "copied" : "cancelled";
}

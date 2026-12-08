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

export function toSlug(text: string): string {
  return text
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

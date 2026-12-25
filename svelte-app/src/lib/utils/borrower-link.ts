/**
 * Lien emprunteur d'une équipe — construction de l'URL et rendu du QR code,
 * côté client uniquement.
 *
 * L'URL est l'adresse complète de l'Espace emprunteur
 * (`/emprunter/{teamId}?token={token}`) bâtie sur l'origine de l'application :
 * le QR code encode exactement cette chaîne (généré en SVG par `uqr`, sans
 * réseau ni dépendance native). Le jeton vient du serveur : il n'est jamais
 * fabriqué ici.
 */

import { renderSVG } from "uqr";

/** Chemin de l'Espace emprunteur (route publique côté SPA). */
export const BORROWER_SPACE_PATH = "/emprunter";

/** Options de rendu SVG du QR (correction d'erreur moyenne, marge de 2 modules). */
export const BORROWER_QR_OPTIONS = {
  ecc: "M",
  border: 2,
  pixelSize: 8,
} as const;

/**
 * URL complète du Lien emprunteur : `{origin}/emprunter/{teamId}?token={token}`.
 * `origin` par défaut = origine courante de l'application (`window.location.origin`).
 */
export function buildBorrowerLinkUrl(
  teamId: string,
  token: string,
  origin?: string,
): string {
  const rawOrigin =
    origin ?? (typeof window !== "undefined" ? window.location.origin : "");
  const base = rawOrigin.replace(/\/+$/, "");
  return `${base}${BORROWER_SPACE_PATH}/${encodeURIComponent(
    String(teamId ?? ""),
  )}?token=${encodeURIComponent(String(token ?? ""))}`;
}

/** Rendu SVG du QR code encodant exactement `url`. */
export function renderBorrowerQrSvg(url: string): string {
  return renderSVG(url, { ...BORROWER_QR_OPTIONS });
}

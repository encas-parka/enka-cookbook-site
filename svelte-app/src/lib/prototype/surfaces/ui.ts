/**
 * PROTOTYPE — helpers de rendu partagés par les variantes (données et
 * primitives only ; la structure reste propre à chaque variante).
 */

export type BtnMode = "soft" | "outline" | "solid";
export type SepMode = "marge" | "filet" | "label";
export type HoverMode = "neutre" | "accent" | "ring1" | "ring2";
export type FormMode = "plat" | "creux" | "champs";
export type WellMode = "plein" | "aplati";

export const BTN_MODES: { key: BtnMode; label: string }[] = [
  { key: "soft", label: "soft" },
  { key: "outline", label: "outline" },
  { key: "solid", label: "plein" },
];

export const SEP_MODES: { key: SepMode; label: string }[] = [
  { key: "marge", label: "marge" },
  { key: "filet", label: "filet" },
  { key: "label", label: "label" },
];

export const HOVER_MODES: { key: HoverMode; label: string }[] = [
  { key: "accent", label: "bord. accent" },
  { key: "neutre", label: "bord. neutre" },
  { key: "ring1", label: "ring 1" },
  { key: "ring2", label: "ring 2" },
];

export const FORM_MODES: { key: FormMode; label: string }[] = [
  { key: "plat", label: "plat" },
  { key: "creux", label: "groupes creux" },
  { key: "champs", label: "champs creux" },
];

export const WELL_MODES: { key: WellMode; label: string }[] = [
  { key: "plein", label: "plein" },
  { key: "aplati", label: "aplati" },
];

/**
 * Traitement des actions primaires. `soft` est laissé tel quel : DaisyUI le
 * compose sur base-100 en dur, donc il s'efface sur tout autre fond.
 */
export function btn(mode: BtnMode, extra = ""): string {
  const base = `btn btn-sm ${extra}`.trim();
  switch (mode) {
    case "outline":
      return `${base} btn-outline btn-primary`;
    case "solid":
      return `${base} btn-primary`;
    default:
      return `${base} btn-soft btn-primary`;
  }
}

/** Filet de section : porté par la section (filet) ou par son titre (label). */
export function sepWrapper(sep: SepMode, first: boolean): string {
  if (first || sep !== "filet") return "";
  return "border-line border-t pt-6";
}

/**
 * Signal de survol d'une rangée. Le filet neutre (1.23 → 1.88:1) a été jugé
 * indiscernable sur une bordure de 1 px : le ring ajoute de la surface et de
 * la chroma, qui accrochent l'œil bien avant le contraste de luminance.
 */
export function hoverClass(mode: HoverMode): string {
  switch (mode) {
    case "accent":
      return "hover:border-accent/60";
    case "ring1":
      return "hover:ring-1 hover:ring-accent/40";
    case "ring2":
      return "hover:ring-2 hover:ring-accent/60";
    default:
      return "hover:border-base-content/25";
  }
}

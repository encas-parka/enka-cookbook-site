import type { Component } from "svelte";
import type { LucideProps } from "@lucide/svelte";

/**
 * Entrée d'export partagée par les deux rendus (`ExportMenu` pour un menu,
 * `ExportButton` pour un bouton isolé).
 *
 * `id` est la clé de rendu ; `label` le libellé visible ; `onSelect` l'action
 * exécutée, le rendu se chargeant de fermer le menu avant de l'appeler.
 */
export interface ExportEntry {
  id: string;
  label: string;
  icon: Component<LucideProps>;
  onSelect: () => void;
}

<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * Cadre de colonne de contenu : centrage, palier de largeur et gouttière
   * communs. Le palier suit l'archétype de contenu, jamais les données
   * affichées — `full` est réservé aux surfaces extensibles (kanban,
   * calendrier, affiche).
   */

  type Width = "reading" | "work" | "wide" | "full";

  interface Props {
    children?: Snippet;
    width?: Width;
    padded?: boolean;
    class?: string;
  }

  let {
    children,
    width = "work",
    padded = true,
    class: className = "",
  }: Props = $props();

  const WIDTH_CLASS: Record<Width, string> = {
    reading: "max-w-5xl",
    work: "max-w-6xl",
    wide: "max-w-7xl",
    full: "",
  };

  const widthClass = $derived(WIDTH_CLASS[width]);
</script>

<div class="mx-auto {widthClass} {padded ? 'p-4 pb-20' : ''} {className}">
  {@render children?.()}
</div>

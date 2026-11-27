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

  // Le padding bas inclut la barre d'actions mobile quand elle est montée :
  // `--dock-h` vaut 0 sinon, donc 5rem à l'identique (app.css).
  const paddingClass = $derived(
    padded ? "p-4 pb-[calc(5rem+var(--dock-h))]" : "",
  );
</script>

<div class="mx-auto {widthClass} {paddingClass} {className}">
  {@render children?.()}
</div>

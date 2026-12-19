<script lang="ts">
  /**
   * Coque des actions découvrables : une surface N1, une rangée par action.
   *
   * Les rangées sont des `ActionRow` — liens et déclencheurs peuvent cohabiter
   * dans la même liste (le dashboard en mêle deux destinations et une modale).
   * La coque ne connaît ni les actions ni leur sémantique : elle porte la
   * surface, les séparateurs et le débordement arrondi.
   *
   * `variant="primary"` marque la surface de l'action principale de la page
   * (bordure primaire, à accorder avec `ActionRow variant="primary"`).
   */
  import type { Snippet } from "svelte";

  type Variant = "default" | "primary";

  interface Props {
    /** Rangées `ActionRow`. */
    children: Snippet;
    /** `primary` : surface de l'action principale de la page. Défaut : N1 neutre. */
    variant?: Variant;
    class?: string;
  }

  let {
    children,
    variant = "default",
    class: className = "",
  }: Props = $props();

  // Classes écrites en clair : Tailwind scanne le source.
  const BORDER_CLASSES: Record<Variant, string> = {
    default: "border-line",
    primary: "border-primary/40",
  };
</script>

<div
  class="bg-base-100/80 divide-line rounded-box divide-y overflow-hidden border shadow-sm {BORDER_CLASSES[
    variant
  ]} {className}"
>
  {@render children()}
</div>

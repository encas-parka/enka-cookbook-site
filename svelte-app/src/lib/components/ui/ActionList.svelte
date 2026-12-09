<script lang="ts">
  /**
   * Coque des actions découvrables : une surface N1, une rangée par action.
   *
   * Les rangées sont des `ActionRow` — liens et déclencheurs peuvent cohabiter
   * dans la même liste (le dashboard en mêle deux destinations et une modale).
   * La coque ne connaît ni les actions ni leur sémantique : elle porte la
   * surface, les séparateurs et le débordement arrondi.
   */
  import type { Snippet } from "svelte";

  interface Props {
    /** Rangées `ActionRow`. */
    children: Snippet;
    class?: string;
  }

  let { children, class: className = "" }: Props = $props();
</script>

<div
  class="border-line bg-base-100/80 divide-line rounded-box divide-y overflow-hidden border shadow-sm {className}"
>
  {@render children()}
</div>

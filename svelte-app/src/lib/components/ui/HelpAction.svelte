<script lang="ts">
  import type { Component } from "svelte";
  import type { LucideProps } from "@lucide/svelte";

  /**
   * Référence visuelle à un contrôle de l'interface dans une aide.
   *
   * - `label` : libellé visible du contrôle. Ne jamais inventer un libellé
   *   qui n'existe pas dans l'interface.
   * - Sans `label` : le contrôle est une icône seule ; la phrase autour doit
   *   nommer l'action. `shape="circle"` reprend la forme d'un `btn-circle`.
   */
  interface Props {
    icon?: Component<LucideProps>;
    label?: string;
    shape?: "chip" | "circle";
    class?: string;
  }

  let { icon, label, shape = "chip", class: className = "" }: Props = $props();

  let Icon = $derived(icon);
  const iconOnlyClass = $derived(
    shape === "circle" ? "size-5 rounded-full" : "rounded-md px-1 py-0.5",
  );
</script>

{#if label}
  <span
    class="border-primary/80 bg-base-200/70 text-base-content inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 align-baseline text-xs font-medium {className}"
  >
    {#if Icon}
      <Icon class="size-4 shrink-0" aria-hidden="true" />
    {/if}
    {label}
  </span>
{:else if Icon}
  <span
    class="border-primary/80 bg-base-200/70 text-base-content inline-flex shrink-0 items-center justify-center border align-middle {iconOnlyClass} {className}"
    aria-hidden="true"
  >
    <Icon class="size-4" />
  </span>
{/if}

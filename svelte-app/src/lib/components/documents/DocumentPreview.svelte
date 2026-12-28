<script lang="ts">
  import type { Snippet } from "svelte";
  import SvelteMarkdown from "@humanspeak/svelte-markdown";

  /**
   * Aperçu d'un document : rangée du titre puis carte markdown. Le libellé de
   * contexte est fourni par la page (événement ou équipe) ; `meta` porte ce qui
   * est propre à la page, rendu sous la rangée du titre (badges de tags côté
   * équipe, rien côté événement).
   *
   * `compact` est réservé au panneau : rendu à plat (sans carte), marges
   * réduites et zone qui occupe la hauteur disponible. Les pages gardent le
   * rendu historique par défaut.
   */
  interface Props {
    title: string;
    content: string;
    contextLabel: string;
    contextName?: string;
    meta?: Snippet;
    headerActions?: Snippet;
    compact?: boolean;
  }

  let {
    title,
    content,
    contextLabel,
    contextName,
    meta,
    headerActions,
    compact = false,
  }: Props = $props();

  const headerClass = $derived(
    compact
      ? "mb-2 flex items-center justify-between gap-4"
      : "mb-6 flex items-center justify-between gap-4",
  );
  const cardClass = $derived(
    compact
      ? "prose max-w-none min-h-0 flex-1 overflow-auto p-2"
      : "prose bg-base-100 max-w-none rounded-lg p-6 shadow border-neutral/20 border print:border-0",
  );
</script>

<div class={headerClass}>
  <div class={["flex-1", { "space-y-2": meta !== undefined }]}>
    <div
      class="border-line flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b px-3 pb-1"
    >
      <h1 class="text-base font-medium">{title}</h1>
      <p class="text-sm opacity-70">
        {contextLabel} : <span class="font-medium">{contextName ?? ""}</span>
      </p>
    </div>
    {@render meta?.()}
  </div>
</div>
<div class={cardClass}>
  {#if headerActions}
    <div class="-mt-5 -mr-5 flex shrink-0 justify-end print:hidden">
      {@render headerActions()}
    </div>
  {/if}
  {#if content}
    <SvelteMarkdown source={content} />
  {:else}
    <p class="text-sm opacity-70">Aucun contenu</p>
  {/if}
</div>

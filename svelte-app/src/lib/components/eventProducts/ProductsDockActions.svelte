<script lang="ts">
  import {
    FileSpreadsheet,
    FileText,
    LayoutGrid,
    List,
    Printer,
  } from "@lucide/svelte";
  import { tooltip } from "$lib/attachments/tooltip.svelte";
  import ExportMenu from "$lib/components/ui/ExportMenu.svelte";
  import type { ExportEntry } from "$lib/components/ui/export-entry";

  /**
   * Actions de la barre mobile de la page Produits, composées par la page
   * dans `dockActions` : bascule carte / compact puis menu « Plus d'actions »
   * (exports et impression).
   *
   * `viewMode` est le même état que celui de la liste (remonté dans la page,
   * `bind:viewMode`) : la barre et le contenu lisent une seule source. Le
   * toggle annonce l'action et reflète le mode courant ; `aria-pressed` est
   * vrai en vue compacte.
   *
   * L'impression n'appelle jamais `window.print()` ici : elle ouvre le modal
   * de choix de sections de la page, comme le bouton du header.
   */
  interface Props {
    viewMode?: "card" | "compact";
    onExportText: () => void;
    onExportExcel: () => void;
    onPrint: () => void;
  }

  let {
    viewMode = $bindable<"card" | "compact">("card"),
    onExportText,
    onExportExcel,
    onPrint,
  }: Props = $props();

  const compact = $derived(viewMode === "compact");
  const toggleLabel = $derived(
    compact ? "Passer en vue cartes" : "Passer en vue compacte",
  );

  // Libellés préfixés : le menu du dock cohabite avec Imprimer et les ajouts.
  const exportEntries = $derived<ExportEntry[]>([
    {
      id: "markdown",
      label: "Exporter en Markdown",
      icon: FileText,
      onSelect: onExportText,
    },
    {
      id: "csv",
      label: "Exporter en CSV (Excel)",
      icon: FileSpreadsheet,
      onSelect: onExportExcel,
    },
  ]);

  function toggleViewMode() {
    viewMode = compact ? "card" : "compact";
  }
</script>

<button
  type="button"
  class="btn btn-ghost"
  data-dock-icon
  aria-pressed={compact}
  aria-label={toggleLabel}
  {@attach tooltip({ text: toggleLabel, placement: "top" })}
  onclick={toggleViewMode}
>
  {#if compact}
    <List class="size-5 shrink-0" />
  {:else}
    <LayoutGrid class="size-5 shrink-0" />
  {/if}
</button>

<ExportMenu
  label="Plus d'actions"
  tooltipPlacement="top"
  triggerAttrs={{ "data-dock-icon": "", "data-dock-overflow": "" }}
  menuClass="w-56"
  entries={exportEntries}
>
  {#snippet extra(close)}
    <li>
      <button
        type="button"
        onclick={() => {
          close();
          onPrint();
        }}
      >
        <Printer class="size-4 shrink-0" />
        Imprimer
      </button>
    </li>
  {/snippet}
</ExportMenu>

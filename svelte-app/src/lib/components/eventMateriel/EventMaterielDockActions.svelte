<script lang="ts">
  import {
    ClipboardCopy,
    FileSpreadsheet,
    FileText,
    ListPlus,
    Plus,
    Printer,
  } from "@lucide/svelte";
  import ExportMenu from "$lib/components/ui/ExportMenu.svelte";
  import type { ExportEntry } from "$lib/components/ui/export-entry";

  /**
   * Actions de la barre mobile de la page Matériel d'événement, composées par
   * la page dans `dockActions`. Le menu « Plus d'actions » est une seconde
   * porte d'entrée sur les handlers de la page : exports, impression, ajout
   * d'item, ajouts multiples (catalogue) et import depuis une équipe. Il ne
   * porte aucun état propre — l'état des modales reste celui de la page.
   *
   * L'impression ouvre le modal de choix de la page (`printModalOpen`), jamais
   * `window.print()` directement. Les équipes importables et leur mention de
   * réservation existante sont fournies par la page, qui les calcule déjà pour
   * le menu d'ajout du contenu.
   *
   * Les portes de création (ajout, catalogue, import d'équipe) sont gardées par
   * `canEdit` : un participant non autorisé ne voit que l'export et
   * l'impression, actions sans écriture (US29, « édition = récompense de la
   * confirmation »).
   */
  interface DockTeam {
    id: string;
    name: string;
    hasReservation?: boolean;
  }

  interface Props {
    onExportText: () => void;
    onExportExcel: () => void;
    onPrint: () => void;
    onAddItem: () => void;
    onOpenCatalog: () => void;
    onImportTeam: (teamId?: string) => void;
    teams?: DockTeam[];
    /**
     * Droit d'édition de l'événement : seules les portes de création (ajout,
     * catalogue, import d'équipe) en dépendent. Les exports et l'impression
     * restent disponibles pour tous — ils ne créent rien.
     */
    canEdit: boolean;
  }

  let {
    onExportText,
    onExportExcel,
    onPrint,
    onAddItem,
    onOpenCatalog,
    onImportTeam,
    teams = [],
    canEdit,
  }: Props = $props();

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
</script>

<ExportMenu
  label="Plus d'actions"
  tooltipPlacement="top"
  triggerAttrs={{ "data-dock-icon": "", "data-dock-overflow": "" }}
  menuClass="w-64"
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
    {#if canEdit}
      <li>
        <button
          type="button"
          onclick={() => {
            close();
            onAddItem();
          }}
        >
          <Plus class="size-4 shrink-0" />
          Ajouter un item
        </button>
      </li>
      <li>
        <button
          type="button"
          onclick={() => {
            close();
            onOpenCatalog();
          }}
        >
          <ListPlus class="size-4 shrink-0" />
          Ajouts multiples (catalogue)
        </button>
      </li>
      {#if teams.length === 1}
        <li>
          <button
            type="button"
            onclick={() => {
              close();
              onImportTeam();
            }}
          >
            <ClipboardCopy class="size-4 shrink-0" />
            Importer depuis {teams[0].name}
            {#if teams[0].hasReservation}
              <span class="text-base-content/50 text-xs"
                >(réservation existante)</span
              >
            {/if}
          </button>
        </li>
      {:else if teams.length > 1}
        <li class="menu-title">Importer depuis</li>
        {#each teams as team (team.id)}
          <li>
            <button
              type="button"
              onclick={() => {
                close();
                onImportTeam(team.id);
              }}
            >
              <ClipboardCopy class="size-4 shrink-0" />
              {team.name}
              {#if team.hasReservation}
                <span class="text-base-content/50 text-xs">(résa.)</span>
              {/if}
            </button>
          </li>
        {/each}
      {/if}
    {/if}
  {/snippet}
</ExportMenu>

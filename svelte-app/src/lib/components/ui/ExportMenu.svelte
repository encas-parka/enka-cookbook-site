<script lang="ts">
  import { Download } from "@lucide/svelte";
  import type { Snippet } from "svelte";
  import ActionMenu from "./ActionMenu.svelte";
  import type { ExportEntry } from "./export-entry";

  /**
   * Menu d'export : rend un `ActionMenu` dont les entrées viennent du modèle
   * `ExportEntry`, et referme le menu avant chaque action.
   *
   * Deux usages du même modèle :
   * - header de page, sans `label` : déclencheur visible « Exporter »
   *   (icône + texte), la classe `triggerClass` portant l'accent `primary` ;
   * - menu du dock, avec `label` et `triggerAttrs` marqués : le déclencheur est
   *   le bouton « … » d'`ActionMenu`, et les entrées d'export cohabitent avec
   *   `extra` (Imprimer, ajouts, imports).
   *
   * `extra` reçoit `close` pour que l'appelant garde la fermeture du menu sur
   * ses propres entrées.
   */
  interface Props {
    entries: ExportEntry[];
    /** Nom accessible du déclencheur d'icône seule (menu du dock). */
    label?: string;
    triggerClass?: string;
    menuClass?: string;
    /** Côté du tooltip du déclencheur icône seule (voir `ActionMenu`). */
    tooltipPlacement?: "top" | "bottom" | "left";
    triggerAttrs?: Record<string, string>;
    /** Déclencheur personnalisé ; sans lui, icône + « Exporter » si `label` est absent. */
    trigger?: Snippet;
    /** Entrées supplémentaires placées après les exports ; reçoit `close`. */
    extra?: Snippet<[() => void]>;
  }

  let {
    entries,
    label,
    triggerClass,
    menuClass,
    tooltipPlacement,
    triggerAttrs,
    trigger,
    extra,
  }: Props = $props();
</script>

{#snippet defaultTrigger()}
  <Download size={18} />
  <span>Exporter</span>
{/snippet}

<ActionMenu
  {label}
  {triggerClass}
  {menuClass}
  {tooltipPlacement}
  {triggerAttrs}
  trigger={trigger ?? (label ? undefined : defaultTrigger)}
>
  {#snippet items(close)}
    {#each entries as entry (entry.id)}
      {@const Icon = entry.icon}
      <li>
        <button
          type="button"
          onclick={() => {
            close();
            entry.onSelect();
          }}
        >
          <Icon class="size-4 shrink-0" />
          {entry.label}
        </button>
      </li>
    {/each}
    {#if extra}
      {@render extra(close)}
    {/if}
  {/snippet}
</ActionMenu>

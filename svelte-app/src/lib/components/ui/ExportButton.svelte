<script lang="ts">
  import { tooltip } from "$lib/attachments/tooltip.svelte";
  import type { ExportEntry } from "./export-entry";
  import { HEADER_UTILITY_CIRCLE } from "./header-utility";

  /**
   * Bouton d'export isolé. Trois surfaces :
   * - libellé (défaut) : `variant` porte l'accent (`primary` par défaut) ;
   * - `dockIcon` : marqueur de barre, libellé masqué en CSS, nom par
   *   `ariaLabel`, tooltip `top` ;
   * - `iconOnly` : cercle `secondary` soft du header (`header-utility.ts`),
   *   libellé hors du DOM, nom par `ariaLabel`, tooltip `bottom`.
   *
   * `variant` ne s'applique qu'aux formes libellée et barre : le cercle du
   * header porte une peau fixe, identique à l'impression (`PrintButton`).
   */
  interface Props {
    entry: ExportEntry;
    variant?: "primary" | "outline";
    /** Nom accessible ; requis quand la barre masque le libellé. */
    ariaLabel?: string;
    dockIcon?: boolean;
    /** Cercle icône seule : libellé masqué, nom par `ariaLabel`. */
    iconOnly?: boolean;
    disabled?: boolean;
  }

  let {
    entry,
    variant = "primary",
    ariaLabel,
    dockIcon = false,
    iconOnly = false,
    disabled = false,
  }: Props = $props();

  const Icon = $derived(entry.icon);
  /** Nom accessible du cercle : `ariaLabel` explicite, sinon le libellé d'entrée. */
  const name = $derived(ariaLabel ?? entry.label);
  const classes = $derived(
    iconOnly
      ? HEADER_UTILITY_CIRCLE
      : `btn btn-${variant} btn-soft btn-primary border-primary/40 btn-sm`,
  );
</script>

<button
  type="button"
  class={classes}
  onclick={entry.onSelect}
  aria-label={iconOnly || dockIcon ? name : ariaLabel}
  data-dock-icon={dockIcon ? "" : undefined}
  {@attach (iconOnly || dockIcon) &&
    tooltip({ text: name, placement: iconOnly ? "bottom" : "top" })}
  {disabled}
>
  <Icon size={18} />
  {#if !iconOnly}
    <span>{entry.label}</span>
  {/if}
</button>

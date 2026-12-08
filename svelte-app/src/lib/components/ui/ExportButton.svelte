<script lang="ts">
  import type { ExportEntry } from "./export-entry";

  /**
   * Bouton d'export isolé (pages d'édition) : `primary` dans le header,
   * `outline` dans le dock — l'accent plein reste réservé au CTA de la page.
   *
   * `dockIcon` pose `data-dock-icon` : la barre mobile masque le libellé et
   * garde le nom accessible porté par `ariaLabel`.
   *
   * `iconOnly` rend un cercle d'icône seule hors barre (header compact) : le
   * libellé quitte le DOM et `aria-label` + `title` natif portent le nom.
   */
  interface Props {
    entry: ExportEntry;
    variant?: "primary" | "outline";
    /** Nom accessible ; requis quand la barre masque le libellé. */
    ariaLabel?: string;
    dockIcon?: boolean;
    /** Cercle icône seule : libellé masqué, nom par `ariaLabel`/`title`. */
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
</script>

<button
  type="button"
  class="btn btn-{variant} btn-sm"
  class:btn-circle={iconOnly}
  onclick={entry.onSelect}
  aria-label={iconOnly ? name : ariaLabel}
  title={iconOnly ? name : undefined}
  data-dock-icon={dockIcon ? "" : undefined}
  {disabled}
>
  <Icon size={18} />
  {#if !iconOnly}
    <span>{entry.label}</span>
  {/if}
</button>

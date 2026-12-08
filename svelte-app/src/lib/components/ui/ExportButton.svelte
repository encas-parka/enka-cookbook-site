<script lang="ts">
  import type { ExportEntry } from "./export-entry";

  /**
   * Bouton d'export isolé (pages d'édition) : `primary` dans le header,
   * `outline` dans le dock — l'accent plein reste réservé au CTA de la page.
   *
   * `dockIcon` pose `data-dock-icon` : la barre mobile masque le libellé et
   * garde le nom accessible porté par `ariaLabel`.
   */
  interface Props {
    entry: ExportEntry;
    variant?: "primary" | "outline";
    /** Nom accessible ; requis quand la barre masque le libellé. */
    ariaLabel?: string;
    dockIcon?: boolean;
    disabled?: boolean;
  }

  let {
    entry,
    variant = "primary",
    ariaLabel,
    dockIcon = false,
    disabled = false,
  }: Props = $props();

  const Icon = $derived(entry.icon);
</script>

<button
  type="button"
  class="btn btn-{variant} btn-sm"
  onclick={entry.onSelect}
  aria-label={ariaLabel}
  data-dock-icon={dockIcon ? "" : undefined}
  {disabled}
>
  <Icon size={18} />
  <span>{entry.label}</span>
</button>

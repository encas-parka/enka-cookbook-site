<script lang="ts">
  import { Printer } from "@lucide/svelte";
  import { tooltip } from "$lib/attachments/tooltip.svelte";
  import { HEADER_UTILITY_CIRCLE } from "./header-utility";

  /**
   * Bouton d'impression : cercle `secondary` soft du header, ou marqueur de
   * barre `dockIcon` sur le modèle d'`ExportButton` (même peau `outline`).
   *
   * `label` porte le nom accessible (`aria-label`) et le texte du tooltip
   * (`bottom` en header, `top` dans la barre) ; le clic n'est pas une
   * impression tant que l'appelant n'a pas décidé de l'ouvrir
   * (préparation d'impression, `window.print()`…).
   */
  interface Props {
    label: string;
    onclick: () => void;
    dockIcon?: boolean;
    disabled?: boolean;
  }

  let { label, onclick, dockIcon = false, disabled = false }: Props = $props();
</script>

<button
  type="button"
  class={dockIcon
    ? "btn btn-outline btn-soft btn-primary border-primary/40 btn-sm"
    : HEADER_UTILITY_CIRCLE}
  data-dock-icon={dockIcon ? "" : undefined}
  {onclick}
  aria-label={label}
  {@attach tooltip({ text: label, placement: dockIcon ? "top" : "bottom" })}
  {disabled}
>
  <Printer size={18} />
</button>

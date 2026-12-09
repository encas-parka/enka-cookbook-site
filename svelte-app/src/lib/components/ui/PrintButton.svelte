<script lang="ts">
  import { Printer } from "@lucide/svelte";
  import { tooltip } from "$lib/attachments/tooltip.svelte";
  import { HEADER_UTILITY_CIRCLE } from "./header-utility";

  /**
   * Bouton d'impression du header : cercle `secondary` soft, icône seule.
   *
   * `label` porte le nom accessible (`aria-label`) et le tooltip `bottom` ;
   * le clic n'est pas une impression tant que l'appelant n'a pas décidé de
   * l'ouvrir (préparation d'impression, `window.print()`…).
   */
  interface Props {
    label: string;
    onclick: () => void;
    disabled?: boolean;
  }

  let { label, onclick, disabled = false }: Props = $props();
</script>

<button
  type="button"
  class={HEADER_UTILITY_CIRCLE}
  {onclick}
  aria-label={label}
  {@attach tooltip({ text: label, placement: "bottom" })}
  {disabled}
>
  <Printer size={18} />
</button>

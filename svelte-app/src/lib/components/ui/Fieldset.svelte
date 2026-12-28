<script lang="ts">
  import { type Component, type Snippet } from "svelte";

  interface Props {
    legend: string;
    /** Surface voulue : `bg-base-100` sur panneau `base-200`, `bg-inherit` en séparateur. */
    bgClass: string;
    children?: () => any;
    iconComponent?: Component<{ size?: number; class?: string }>;
    legendSize?: string;
    legendFont?: string;
    iconSize?: number;
    /**
     * Profondeur N1 : `shadow-sm` sur la surface. Absent (défaut) = fieldset
     * plat, le profil des filtres, leftPanels et formulaires.
     */
    shadow?: boolean;
    /** Nom stable de la section, exposé en `data-section` (seam de test). */
    section?: string;
    /** Contenu additionnel dans la légende (badge « modifié », compteur…). */
    legendExtra?: Snippet;
  }
  let {
    legend,
    bgClass,
    children,
    iconComponent,
    legendSize = "text-base",
    legendFont = "font-medium",
    iconSize = 18,
    shadow = false,
    section,
    legendExtra,
  }: Props = $props();
</script>

<!-- `min-w-0` neutralise le `min-width: min-content` par défaut du fieldset :
     dans une colonne flex étroite, sans lui il s'élargit et déborde. -->
<fieldset
  class="text-sm {bgClass} rounded-box border-line min-w-0 border-y-2 p-4 md:border print:p-2 {shadow
    ? 'shadow-sm'
    : ''}"
  data-section={section}
>
  <legend
    class="fieldset-legend {legendFont} {bgClass} rounded-box border-line text-base-content/80 border-t px-4 py-1 print:text-sm {legendSize}"
  >
    {#if iconComponent}
      {const IconComp = $derived(iconComponent)}
      <IconComp size={iconSize} class="mr-.5"></IconComp>
    {/if}
    {legend}
    {@render legendExtra?.()}
  </legend>
  {@render children?.()}
</fieldset>

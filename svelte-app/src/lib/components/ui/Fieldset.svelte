<script lang="ts">
  import { type Component, type Snippet } from "svelte";

  interface Props {
    legend: string;
    children?: () => any;
    /**
     * Contenu aligné à droite de la légende : la légende occupe alors toute
     * la largeur (rangée stats, bascule de section). Absent, la légende reste
     * une pastille à sa largeur de contenu.
     */
    legendRight?: Snippet;
    bgClass?: string;
    iconComponent?: Component<{ size?: number; class?: string }>;
    legendSize?: string;
    legendFont?: string;
    iconSize?: number;
    /** Nom stable de la section, exposé en `data-section` (seam de test). */
    section?: string;
    class?: string;
  }
  let {
    legend,
    children,
    legendRight,
    bgClass = "bg-base-100",
    iconComponent,
    legendSize = "text-base",
    legendFont = "font-medium",
    iconSize = 16,
    section,
    class: className = "",
  }: Props = $props();
</script>

<fieldset
  class="text-sm {bgClass}  rounded-box border-line border-y-2 p-4 md:border print:p-2 {className}"
  data-section={section}
>
  <legend
    class="fieldset-legend {legendFont} {bgClass} rounded-box border-line text-base-content/80 border-t px-4 py-1 print:text-sm {legendSize} {legendRight
      ? 'w-full'
      : ''}"
  >
    <span class="inline-flex items-center">
      {#if iconComponent}
        {@const IconComp = iconComponent}
        <IconComp size={iconSize} class="mr-1"></IconComp>
      {/if}
      {legend}
    </span>
    {#if legendRight}
      <span class="min-w-0">
        {@render legendRight()}
      </span>
    {/if}
  </legend>
  {@render children?.()}
</fieldset>

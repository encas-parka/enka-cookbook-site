<script lang="ts">
  /**
   * Section N2 d'une carte N1 : surface, en-tête et rythme en un seul endroit.
   *
   * Desktop : tuile `base-200` bordée. Sous `md`, la tuile s'aplatit (fond,
   * rayon et padding tombent) et la frontière est portée par le filet
   * `border-line-strong` + `pt-6` ; le conteneur qui empile les sections
   * apporte `gap-10`.
   *
   * Le titre est un `h3` en `text-base font-semibold` : `card-title` le
   * ramenait à la taille du titre de carte, ce qui effaçait la hiérarchie.
   */
  import type { Component, Snippet } from "svelte";
  import type { LucideProps } from "@lucide/svelte";

  interface Props {
    /** Nom stable de la section, exposé en `data-section` (seam de test). */
    section: string;
    title: string;
    icon: Component<LucideProps>;
    /** Ligne d'explication sous le titre (contexte, compteur). */
    subtitle?: string;
    /** Actions alignées à droite de l'en-tête. */
    actions?: Snippet;
    /** Pied de section (CTA), aligné à droite et poussé en bas. */
    footer?: Snippet;
    /** Classes d'instance (largeur, marges) ; la surface reste celle de la section. */
    class?: string;
    children: Snippet;
  }

  let {
    section,
    title,
    icon: Icon,
    subtitle,
    actions,
    footer,
    class: className = "",
    children,
  }: Props = $props();
</script>

<section
  class="bg-base-200 rounded-box border-line max-md:border-line-strong flex flex-col gap-3 p-4 max-md:rounded-none max-md:border-t max-md:bg-transparent max-md:p-0 max-md:pt-6 md:border {className}"
  data-section={section}
>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <div class="min-w-0">
      <h3 class="flex items-center gap-2 text-base font-semibold">
        <Icon class="text-primary size-5 shrink-0" aria-hidden="true" />
        {title}
      </h3>
      {#if subtitle}
        <p class="text-base-content/60 mt-1 text-sm" data-subtitle>
          {subtitle}
        </p>
      {/if}
    </div>
    {#if actions}
      <div class="ms-auto flex flex-wrap items-center justify-end gap-1">
        {@render actions()}
      </div>
    {/if}
  </div>

  {@render children()}

  {#if footer}
    <div class="mt-auto flex justify-end">
      {@render footer()}
    </div>
  {/if}
</section>

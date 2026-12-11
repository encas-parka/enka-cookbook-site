<script lang="ts">
  /**
   * Rangée d'action découvrable : un geste, un titre, une raison.
   *
   * Deux sémantiques, un seul rendu visuel :
   * - `href` → `<a href>` réel : la convention de lien du routeur (clic SPA,
   *   ctrl/clic-milieu natifs), nom accessible = titre + description ;
   * - `onActivate` → bouton superposé (`absolute inset-0`) : un `<button>` ne
   *   peut pas contenir de bloc, le contenu vit au-dessus en
   *   `pointer-events-none` et le nom vient de `aria-labelledby` /
   *   `aria-describedby` (surface d'ouverture de l'invariant 9).
   *
   * La surface (N1, séparateurs) appartient à `ActionList`.
   */
  import { ArrowRight, type LucideProps } from "@lucide/svelte";
  import type { Component } from "svelte";

  type SharedProps = {
    icon: Component<LucideProps>;
    title: string;
    /** Raison de l'action, rendue sous le titre (deux lignes max). */
    description?: string;
    /** Classes de la rangée (largeur, marges) ; la surface reste celle de `ActionList`. */
    class?: string;
  };

  type Props = SharedProps &
    (
      | { href: string; onActivate?: never }
      | { onActivate: () => void; href?: never }
    );

  let {
    icon: Icon,
    title,
    description,
    href,
    onActivate,
    class: className = "",
  }: Props = $props();

  const uid = $props.id();
  const titleId = `${uid}-title`;
  const descriptionId = `${uid}-description`;

  const linkClass =
    "group focus-visible:ring-accent/60 flex w-full items-center gap-4 p-4 text-left transition-colors hover:bg-base-200/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:outline-none";
</script>

{#snippet content()}
  <span
    class="bg-base-200 text-primary rounded-field inline-flex size-10 shrink-0 items-center justify-center"
  >
    <Icon class="size-5" aria-hidden="true" />
  </span>
  <span class="min-w-0 flex-1">
    <span id={titleId} class="block font-semibold">{title}</span>
    {#if description}
      <span
        id={descriptionId}
        class="text-base-content/60 line-clamp-2 block text-sm"
      >
        {description}
      </span>
    {/if}
  </span>
  <ArrowRight
    class="text-base-content/50 group-hover:text-accent [@media(hover:none)]:text-accent size-5 shrink-0 transition-transform group-hover:translate-x-0.5"
    aria-hidden="true"
  />
{/snippet}

{#if href}
  <a {href} class="{linkClass} {className}">
    {@render content()}
  </a>
{:else}
  <div
    class="group hover:bg-base-200/60 relative flex w-full items-center text-left transition-colors {className}"
  >
    <button
      type="button"
      class="focus-visible:ring-accent/60 absolute inset-0 z-0 cursor-pointer border-0 bg-transparent p-0 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onclick={onActivate}
    ></button>
    <span
      class="pointer-events-none relative flex w-full items-center gap-4 p-4"
    >
      {@render content()}
    </span>
  </div>
{/if}

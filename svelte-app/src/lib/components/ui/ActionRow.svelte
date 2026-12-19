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
   *
   * `variant="primary"` marque la rangée comme action principale de la page :
   * chip d'icône inversé en primaire et flèche primaire persistante. La
   * bordure accordée vit sur `ActionList variant="primary"`.
   */
  import { ArrowRight, type LucideProps } from "@lucide/svelte";
  import type { Component } from "svelte";

  type Variant = "default" | "primary";

  type SharedProps = {
    icon: Component<LucideProps>;
    title: string;
    /** Raison de l'action, rendue sous le titre (deux lignes max). */
    description?: string;
    /** `primary` : action principale de la page. Défaut : rangée neutre. */
    variant?: Variant;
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
    variant = "default",
    class: className = "",
  }: Props = $props();

  const uid = $props.id();
  const titleId = `${uid}-title`;
  const descriptionId = `${uid}-description`;

  // Classes écrites en clair : Tailwind scanne le source.
  const SURFACE_CLASSES: Record<Variant, string> = {
    default: "hover:bg-base-200/60",
    primary: "hover:bg-primary/5",
  };
  const CHIP_CLASSES: Record<Variant, string> = {
    default: "bg-base-200 text-primary",
    primary: "bg-primary text-primary-content",
  };
  const ARROW_CLASSES: Record<Variant, string> = {
    default:
      "text-base-content/50 group-hover:text-accent [@media(hover:none)]:text-accent",
    primary: "text-primary",
  };

  const linkClass =
    "group focus-visible:ring-accent/60 flex w-full items-center gap-4 p-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:outline-none";
</script>

{#snippet content()}
  <span
    class="{CHIP_CLASSES[
      variant
    ]} rounded-field inline-flex size-10 shrink-0 items-center justify-center"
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
    class="{ARROW_CLASSES[
      variant
    ]} size-5 shrink-0 transition-transform group-hover:translate-x-0.5"
    aria-hidden="true"
  />
{/snippet}

{#if href}
  <a {href} class="{linkClass} {SURFACE_CLASSES[variant]} {className}">
    {@render content()}
  </a>
{:else}
  <div
    class="group {SURFACE_CLASSES[
      variant
    ]} relative flex w-full items-center text-left transition-colors {className}"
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

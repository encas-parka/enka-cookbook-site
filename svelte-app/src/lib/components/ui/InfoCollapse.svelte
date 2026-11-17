<script lang="ts">
  import { Info, ChevronDown, type LucideProps } from "@lucide/svelte";
  import type { Snippet, Component } from "svelte";

  interface Props {
    children?: Snippet;
    icon?: Component<LucideProps>;
    title?: string;
    summary?: string;
    /**
     * `page` : N1 sur le fond de page, ombre colorée au choix de l'appelant
     * (`shadow-info`). `inline` : N2 dans une carte ou une modale.
     */
    variant?: "page" | "inline";
    defaultOpen?: boolean;
    class?: string;
  }

  let {
    children,
    icon = Info,
    title,
    summary,
    variant = "page",
    defaultOpen = false,
    class: className = "",
  }: Props = $props();

  let Icon = $derived(icon);
  const uid = $props.id();
  const titleId = `${uid}-title`;
  const summaryId = `${uid}-summary`;
  const contentId = `${uid}-content`;

  // Une aide de page garde un titre stable ; une aide inline est nommée par
  // son contexte et n'affiche pas de titre.
  const visibleTitle = $derived(
    title ?? (variant === "page" ? "Aide" : undefined),
  );
  const hasChildren = $derived(!!children);
  const surfaceClass = $derived(
    variant === "page" ? "bg-base-100 shadow" : "bg-base-200",
  );

  // svelte-ignore state_referenced_locally
  let isOpen = $state(defaultOpen);

  function toggle() {
    isOpen = !isOpen;
  }
</script>

<div
  class="rounded-box border-info/50 min-w-0 overflow-hidden border-x-4 print:hidden {surfaceClass} {className}"
>
  {#snippet headerBody(interactive: boolean)}
    <span class=" flex min-w-0 flex-1 items-start gap-3">
      <Icon class="text-info mt-0.5 size-6 shrink-0" aria-hidden="true" />
      <span class="flex min-w-0 flex-1 flex-col gap-1">
        {#if visibleTitle}
          <span id={titleId} class="text-base font-semibold">
            {visibleTitle}
          </span>
        {/if}
        {#if summary}
          <span
            id={summaryId}
            class="text-base-content/80 block text-sm leading-relaxed"
          >
            {summary}
          </span>
        {/if}
      </span>
    </span>
    {#if interactive}
      <span
        class="text-base-content/70 flex shrink-0 items-center gap-1 pt-0.5 text-sm italic"
      >
        <span class="hidden sm:inline">
          {isOpen ? "masquer" : "en savoir plus"}
        </span>
        <ChevronDown
          class="size-4 transition-transform duration-200 motion-reduce:transition-none {isOpen
            ? 'rotate-180'
            : ''}"
          aria-hidden="true"
        />
      </span>
    {/if}
  {/snippet}

  {#if hasChildren}
    <button
      type="button"
      class="hover:bg-base-300/30 focus-visible:ring-primary flex w-full items-start gap-3 p-4 text-left transition-colors duration-200 hover:cursor-pointer focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
      onclick={toggle}
      aria-expanded={isOpen}
      aria-controls={contentId}
      aria-label={visibleTitle ? undefined : "Aide"}
      aria-labelledby={visibleTitle ? titleId : undefined}
      aria-describedby={summary ? summaryId : undefined}
    >
      {@render headerBody(true)}
    </button>

    <div
      id={contentId}
      role="region"
      aria-label={visibleTitle ? undefined : "Aide"}
      aria-labelledby={visibleTitle ? titleId : undefined}
      class="grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none {isOpen
        ? 'grid-rows-[1fr]'
        : 'grid-rows-[0fr]'}"
    >
      <div class="min-h-0 overflow-hidden" inert={!isOpen}>
        <div class="prose prose-sm text-base-content max-w-none px-4 pb-4">
          {@render children?.()}
        </div>
      </div>
    </div>
  {:else}
    <div class="flex w-full items-start gap-3 p-4 text-left">
      {@render headerBody(false)}
    </div>
  {/if}
</div>

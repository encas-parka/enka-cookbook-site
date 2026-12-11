<script lang="ts">
  import type { Snippet } from "svelte";
  import { X, ChevronLeft } from "@lucide/svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";

  interface Props {
    title: string;
    subtitle?: string;
    showBackButton?: boolean;
    /**
     * `false` = modale bloquante (session expirée) : ni croix desktop ni
     * retour mobile — l'utilisateur doit choisir une issue (réauth ou
     * « Continuer sans compte ») au lieu de fermer l'écran.
     */
    dismissible?: boolean;
    /**
     * Présentation de l'en-tête, selon le mode de la modale :
     * - `"page"` (défaut) : modale plein écran sur mobile — croix à droite
     *   sur desktop, chevron retour à gauche sur mobile si `showBackButton`.
     * - `"dialog"` : dialogue bref centré — croix à droite aussi sur mobile
     *   (`aria-label="Fermer"`, fermeture et non retour), et jamais de
     *   chevron retour, quel que soit `showBackButton`.
     */
    presentation?: "page" | "dialog";
    onClose: () => void;
    children?: Snippet;
  }

  let {
    title,
    subtitle,
    showBackButton = true,
    dismissible = true,
    presentation = "page",
    onClose,
    children,
  }: Props = $props();
</script>

<div class="border-base-300 min-w-0 flex-none border-b px-4 py-3">
  {#if dismissible}
    <div class="absolute top-2 right-2">
      {#if presentation === "dialog" || !globalState.isMobile}
        <button
          class="btn btn-circle btn-ghost btn-sm flex-none"
          onclick={onClose}
          aria-label={presentation === "dialog" ? "Fermer" : "Retour"}
        >
          <X class="h-5 w-5" />
        </button>
      {/if}
    </div>
  {/if}
  <div class="flex flex-wrap items-center gap-2">
    <!-- Left side: back button + title (3/4 space minimum) -->
    <div class="flex min-w-0 flex-1 items-center gap-2">
      {#if dismissible && presentation === "page" && showBackButton && globalState.isMobile}
        <button
          class="btn btn-circle btn-ghost btn-sm flex-none"
          onclick={onClose}
          aria-label="Retour"
        >
          <ChevronLeft class="h-5 w-5" />
        </button>
      {/if}

      <div class="min-w-0 flex-1 items-baseline sm:max-w-10/12">
        <h3 class="truncate text-lg font-bold">{title}</h3>
        {#if subtitle}
          <p class="text-base-content/70 truncate text-sm">{subtitle}</p>
        {/if}
      </div>
    </div>

    <!-- Right side: custom content -->
    {#if children}
      <div class="flex items-center gap-2 sm:me-10">
        {@render children()}
      </div>
    {/if}
  </div>
</div>

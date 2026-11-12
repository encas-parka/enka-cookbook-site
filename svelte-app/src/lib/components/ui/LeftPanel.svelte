<script lang="ts">
  import type { Component, Snippet } from "svelte";
  import { FunnelIcon, PanelLeftClose } from "@lucide/svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import {
    Drawer,
    DrawerOverlay,
    DrawerContent,
    DrawerHandle,
  } from "@abhivarde/svelte-drawer";

  let filtersDrawerOpen = $state(false);

  interface Props {
    children?: Snippet;
    bgClass?: string;
    sticky?: boolean;
    /** Icône du FAB mobile — filtres par défaut, réglages ailleurs. */
    icon?: Component;
    label?: string;
  }
  let {
    children,
    bgClass = "bg-base-200",
    sticky = false,
    icon: Icon = FunnelIcon,
    label = "Ouvrir les filtres",
  }: Props = $props();
</script>

{#if globalState.isDesktop}
  <!-- Conteneur fixe ou sticky à gauche avec overflow -->
  <div
    class="{bgClass} left-0 z-40 w-sm overflow-y-auto p-4 pb-28 print:hidden {sticky
      ? 'sticky top-12 h-[calc(100dvh-3rem)]'
      : 'fixed top-0 mt-12 h-dvh'}"
  >
    {@render children?.()}
  </div>
{:else}
  <!-- Implementation Mobile via svelte-drawer (Portal) -->
  <Drawer bind:open={filtersDrawerOpen} direction="left">
    <DrawerOverlay class="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" />
    <DrawerContent
      class="fixed top-0 bottom-0 left-0 z-50 flex w-[90vw] max-w-100 flex-row shadow-2xl {bgClass}"
    >
      <div
        class="min-h-0 flex-1 overflow-y-auto p-4 pt-12 pb-24"
        style="touch-action: pan-y;"
        role="presentation"
        onpointerdown={(e) => e.stopPropagation()}
        ontouchstart={(e) => e.stopPropagation()}
      >
        {@render children?.()}
      </div>
      <DrawerHandle class="mx-1 my-auto items-center bg-black/20 px-1 " />
    </DrawerContent>
  </Drawer>

  <!-- FAB flottant pour mobile -->
  <div class="fixed bottom-10 left-[2%] z-50 print:hidden">
    <button
      class="btn btn-circle btn-primary"
      onclick={() => (filtersDrawerOpen = !filtersDrawerOpen)}
      aria-label={label}
      title={label}
    >
      {#if filtersDrawerOpen}
        <PanelLeftClose class="h-6 w-6" />
      {:else}
        <Icon class="h-6 w-6" />
      {/if}
    </button>
  </div>
{/if}

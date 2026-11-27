<script lang="ts">
  import type { Component, Snippet } from "svelte";
  import { tick } from "svelte";
  import { FunnelIcon } from "@lucide/svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { panelTriggerStore } from "$lib/stores/PanelTriggerStore.svelte";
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
    /** Icône du déclencheur dans la barre — filtres par défaut, réglages ailleurs. */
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

  // Mobile : le déclencheur est rendu par la barre (`PageActionDock`), qui
  // ouvre ce drawer via `onOpen`. Le cleanup du démontage retire
  // l'enregistrement ; le jeton du store empêche un démontage tardif (page
  // sortante) d'effacer le déclencheur de la page d'arrivée.
  $effect(() => {
    if (globalState.isDesktop) return;
    return panelTriggerStore.register({
      icon: Icon,
      label,
      onOpen: () => (filtersDrawerOpen = true),
    });
  });

  // Retour de focus : `onOpenChange(false)` est l'unique signal de fermeture
  // émis par le `Drawer` (Échap, overlay, glissement). Le focus est rendu au
  // bouton de la barre après le tick, derrière la restauration interne du
  // drawer (qui vise l'élément focalisé à l'ouverture, pas forcément lui).
  async function handleOpenChange(open: boolean) {
    if (open) return;
    await tick();
    panelTriggerStore.element?.focus();
  }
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
  <!-- Implementation Mobile via svelte-drawer : le déclencheur est dans la barre -->
  <Drawer
    bind:open={filtersDrawerOpen}
    direction="left"
    onOpenChange={handleOpenChange}
  >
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
{/if}

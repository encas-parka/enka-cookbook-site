<script lang="ts">
  /**
   * Groupe de matériel par type : en-tête compact (pastille colorée,
   * libellé, compteur, actions à droite) au-dessus d'un contenu libre
   * (rangées de sélection, rangées de lecture, cards d'inventaire).
   *
   * En desktop l'en-tête est une structure de lecture non interactive,
   * sauf avec `desktopCollapsible` : repli propre à chaque groupe,
   * ouvert par défaut (listes catalogue) et indépendant des autres.
   * Avec `collapsible`, il devient un accordéon en mobile — un seul
   * groupe ouvert à la fois : l'état `openType` est possédé par le
   * parent et partagé entre les groupes ; `forcedOpen` l'emporte
   * (recherche active, filtres appliqués).
   *
   * Libellé : source unique `getMaterielTypeConfig().label`, avec
   * override tant que le flux emprunt conserve son vocabulaire.
   */
  import { ChevronDown } from "@lucide/svelte";
  import type { Snippet } from "svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import {
    getMaterielTypeBgClass,
    getMaterielTypeColorClass,
    getMaterielTypeConfig,
    getMaterielTypeIcon,
  } from "$lib/utils/materiel.utils";

  interface Props {
    /** Clé du type (icône, couleurs, libellé). */
    type: string;
    /** Compteur affiché à côté du libellé ; undefined = pas de badge. */
    count?: number;
    /** Classe du badge de compteur (ex. "badge-primary" côté sélection). */
    countBadgeClass?: string;
    /** Accordéon mobile ; l'état d'ouverture vit dans le parent. */
    collapsible?: boolean;
    /** Repli desktop propre au groupe, ouvert par défaut. */
    desktopCollapsible?: boolean;
    /** Force l'ouverture en mobile, quel que soit `openType`. */
    forcedOpen?: boolean;
    /** Type du groupe actuellement déplié (accordéon). */
    openType?: string | null;
    /** Contenu additionnel de l'en-tête (badges d'état, boutons). */
    headerRight?: Snippet;
    /** Override du libellé (vocabulaire du flux emprunt). */
    label?: string;
    children: Snippet;
  }

  let {
    type,
    count,
    countBadgeClass = "badge-ghost",
    collapsible = false,
    desktopCollapsible = false,
    forcedOpen = false,
    openType = $bindable(null),
    headerRight,
    label,
    children,
  }: Props = $props();

  /** État du repli desktop, propre à chaque groupe ; ouvert par défaut. */
  let desktopOpen = $state(true);

  const mobileInteractive = $derived(collapsible && !globalState.isDesktop);
  const desktopInteractive = $derived(
    desktopCollapsible && globalState.isDesktop,
  );
  const interactive = $derived(mobileInteractive || desktopInteractive);
  const open = $derived.by(
    () =>
      !interactive ||
      forcedOpen ||
      (desktopInteractive ? desktopOpen : openType === type),
  );
  const Icon = $derived(getMaterielTypeIcon(type));

  /**
   * Mobile : accordéon — déplier ce groupe replie l'éventuel autre.
   * Desktop : repli indépendant, les autres groupes restent dépliés.
   */
  function toggle() {
    if (desktopInteractive) {
      desktopOpen = !desktopOpen;
    } else {
      openType = openType === type ? null : type;
    }
  }
</script>

{#snippet headerInner()}
  <div class="flex items-center gap-2">
    <span class="{getMaterielTypeBgClass(type)} rounded-lg p-1.5">
      <Icon class="{getMaterielTypeColorClass(type)} size-4" />
    </span>
    <span>{label ?? getMaterielTypeConfig(type).label}</span>
    {#if count !== undefined}
      <span class="badge badge-sm tabular-nums {countBadgeClass}">{count}</span>
    {/if}
  </div>
  {@render headerRight?.()}
  {#if interactive}
    <ChevronDown
      class="ml-auto size-4 opacity-50 transition-transform {open
        ? ''
        : '-rotate-90'}"
    />
  {/if}
{/snippet}

<div class="border-line bg-base-200 rounded-box h-fit flex-1 border">
  {#if interactive}
    <button
      class="flex w-full items-center gap-2 p-3 text-left text-base font-semibold"
      onclick={toggle}
      aria-expanded={open}
    >
      {@render headerInner()}
    </button>
  {:else}
    <div
      class="flex w-full items-center gap-2 p-3 text-left text-base font-semibold"
    >
      {@render headerInner()}
    </div>
  {/if}
  {#if open}
    <div class="space-y-2 px-3 pb-3">
      {@render children()}
    </div>
  {/if}
</div>

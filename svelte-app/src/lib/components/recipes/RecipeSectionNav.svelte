<script lang="ts">
  /**
   * Rail d'ancres de la fiche recette — icônes seules, desktop uniquement.
   *
   * Les cibles sont les `id` posés par la page sur les sections (`recipe-top`,
   * `recipe-estimates`, `recipe-variants`, `recipe-reviews`, `recipe-sharing`) :
   * une entrée n'apparaît que si sa cible existe dans le rendu, et l'émetteur
   * des comptes décide de l'existence des sections conditionnelles (estimations,
   * variantes, gouvernance).
   *
   * L'état actif vient d'un IntersectionObserver réduit à une bande juste sous
   * la navbar sticky — même patron que `ProductsCards` pour ses headers de
   * groupe. Géométrie : le rail vit dans la gouttière `lg:pr-16` réservée par
   * la page, donc son `right` suit le bord du conteneur `max-w-7xl` centré ; le
   * plancher de 0,5 rem couvre les écrans où le conteneur occupe toute la
   * largeur.
   */
  import type { Component } from "svelte";
  import {
    ChefHat,
    GitFork,
    MessageSquare,
    Scale,
    Settings2,
  } from "@lucide/svelte";
  import { ANCHOR_SCROLL_MARGIN_PX } from "$lib/recipes/recipe-anchors";
  import { recipeStatsStore } from "$lib/stores/RecipeStatsStore.svelte";
  import { tooltip } from "$lib/attachments/tooltip.svelte";

  interface Props {
    /** Recette affichée : clé de l'agrégat d'avis lu par le badge. */
    recipeId: string;
    /** Variantes affichées (remontées par `RecipeVariants`) : 0 = pas d'entrée. */
    variantCount?: number;
    /** Bloc gouvernance rendu (authentifié) : seule condition de l'ancre Paramètres. */
    showSettings?: boolean;
    /** Section estimations rendue (données, chargement ou erreur) : ancre Nutrition et coût. */
    showEstimates?: boolean;
  }

  let {
    recipeId,
    variantCount = 0,
    showSettings = false,
    showEstimates = false,
  }: Props = $props();

  /** Identifiants d'ancre posés par la page sur les sections. */
  const ANCHOR_TOP = "recipe-top";
  const ANCHOR_ESTIMATES = "recipe-estimates";
  const ANCHOR_VARIANTS = "recipe-variants";
  const ANCHOR_REVIEWS = "recipe-reviews";
  const ANCHOR_SHARING = "recipe-sharing";

  interface RailEntry {
    anchor: string;
    label: string;
    icon: Component<{ size?: number; class?: string }>;
  }

  const entries = $derived.by(() => {
    const list: RailEntry[] = [
      { anchor: ANCHOR_TOP, label: "Recette", icon: ChefHat },
    ];
    if (showEstimates) {
      list.push({
        anchor: ANCHOR_ESTIMATES,
        label: "Nutrition et coût",
        icon: Scale,
      });
    }
    if (variantCount > 0) {
      list.push({ anchor: ANCHOR_VARIANTS, label: "Variantes", icon: GitFork });
    }
    list.push({ anchor: ANCHOR_REVIEWS, label: "Avis", icon: MessageSquare });
    if (showSettings) {
      list.push({
        anchor: ANCHOR_SHARING,
        label: "Paramètres",
        icon: Settings2,
      });
    }
    return list;
  });

  let activeAnchor = $state(ANCHOR_TOP);

  /**
   * Compte d'avis : l'agrégat du store stats, alimenté par la section des avis
   * elle-même. Inconnu = pas de badge (pas de skeleton dans le rail : le
   * décompte est un repère, pas une donnée qu'on attend).
   */
  const reviewCount = $derived(recipeStatsStore.get(recipeId)?.reviewCount);

  /** Badge d'une entrée : variantes (prop) et avis (store) seulement. */
  function badgeFor(anchor: string): string | null {
    if (anchor === ANCHOR_VARIANTS) return String(variantCount);
    if (anchor === ANCHOR_REVIEWS && reviewCount !== undefined) {
      return String(reviewCount);
    }
    return null;
  }

  // Les cibles sont rendues avec la page (la page monte le rail quand les
  // détails existent) : l'effet se rejoue quand la liste des entrées change
  // (variantes chargées, gouvernance montée) et ré-observe les ancres.
  $effect(() => {
    const anchors = entries.map((entry) => entry.anchor);
    const targets = anchors
      .map((anchor) => document.getElementById(anchor))
      .filter((target): target is HTMLElement => target !== null);
    if (targets.length === 0) return;

    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (records) => {
        for (const record of records) {
          if (record.isIntersecting) visible.add(record.target.id);
          else visible.delete(record.target.id);
        }
        // Le dernier repère visible dans l'ordre de lecture gagne.
        const next = [...anchors]
          .reverse()
          .find((anchor) => visible.has(anchor));
        if (next) activeAnchor = next;
      },
      // Bande sous la navbar, alignée sur le `scroll-mt` des ancres : la
      // section qui y entre est celle qu'on lit ; le bas de l'écran départage
      // les sections hautes.
      { rootMargin: `-${ANCHOR_SCROLL_MARGIN_PX}px 0px -60% 0px` },
    );
    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  });

  function goTo(anchor: string): void {
    const target = document.getElementById(anchor);
    if (!target) return;
    const reduceMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    target.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start",
    });
    activeAnchor = anchor;
  }
</script>

<nav
  class="bg-base-100/90 border-line rounded-box fixed top-1/2 right-[max(0.5rem,calc((100vw-80rem)/2+0.5rem))] z-40 hidden -translate-y-1/2 flex-col gap-2 border p-1 shadow-sm lg:flex print:hidden"
  aria-label="Sections de la recette"
  data-role="section-nav"
>
  {#each entries as entry (entry.anchor)}
    {const Icon = $derived(entry.icon)}
    {const active = $derived(activeAnchor === entry.anchor)}
    {const badge = $derived(badgeFor(entry.anchor))}
    <div class="indicator">
      {#if badge !== null}
        <span
          class="badge badge-xs badge-primary indicator-item"
          aria-hidden="true">{badge}</span
        >
      {/if}
      <button
        type="button"
        class="btn btn-square {active
          ? 'bg-primary/15 text-primary'
          : 'btn-ghost text-base-content/60'}"
        {@attach tooltip({ text: entry.label, placement: "left" })}
        aria-label={badge === null ? entry.label : `${entry.label} (${badge})`}
        aria-current={active ? "location" : undefined}
        data-role="section-nav-entry"
        data-anchor={entry.anchor}
        data-active={active ? "true" : "false"}
        onclick={() => goTo(entry.anchor)}
      >
        <Icon size={18} />
      </button>
    </div>
  {/each}
</nav>

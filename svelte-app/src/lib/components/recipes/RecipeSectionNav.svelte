<script lang="ts">
  /**
   * Rail d'ancres de la fiche recette — icônes seules, desktop uniquement.
   *
   * Les cibles sont les `id` posés par la page sur les sections (`recipe-top`,
   * `recipe-variants`, `recipe-reviews`, `recipe-sharing`) : une entrée
   * n'apparaît que si sa cible existe dans le rendu, et l'émetteur des comptes
   * décide de l'existence des sections conditionnelles (variantes, gouvernance).
   *
   * L'état actif vient d'un IntersectionObserver réduit à une bande juste sous
   * la navbar sticky — même patron que `ProductsCards` pour ses headers de
   * groupe. Le rail se place dans la gouttière `lg:pr-16` réservée par la page.
   */
  import type { Component } from "svelte";
  import { ChefHat, Copy, MessageSquare, Settings2 } from "@lucide/svelte";

  interface Props {
    /** Variantes affichées (remontées par `RecipeVariants`) : 0 = pas d'entrée. */
    variantCount?: number;
    /** Bloc gouvernance rendu (authentifié) : seule condition de l'ancre Paramètres. */
    showSettings?: boolean;
  }

  let { variantCount = 0, showSettings = false }: Props = $props();

  /** Identifiants d'ancre posés par la page sur les sections. */
  const ANCHOR_TOP = "recipe-top";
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
    if (variantCount > 0) {
      list.push({ anchor: ANCHOR_VARIANTS, label: "Variantes", icon: Copy });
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
      // Bande sous la navbar (48 px + bordure) : la section qui y entre est
      // celle qu'on lit ; le bas de l'écran départage les sections hautes.
      { rootMargin: "-96px 0px -60% 0px" },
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
  class="bg-base-100/90 border-line rounded-box fixed top-1/2 right-2 z-40 hidden -translate-y-1/2 flex-col gap-1 border p-1 shadow-sm lg:flex print:hidden"
  aria-label="Sections de la recette"
  data-role="section-nav"
>
  {#each entries as entry (entry.anchor)}
    {@const Icon = entry.icon}
    {@const active = activeAnchor === entry.anchor}
    <button
      type="button"
      class="btn btn-square btn-sm tooltip tooltip-left {active
        ? 'bg-primary/15 text-primary'
        : 'btn-ghost text-base-content/60'}"
      data-tip={entry.label}
      aria-label={entry.label}
      aria-current={active ? "location" : undefined}
      data-role="section-nav-entry"
      data-anchor={entry.anchor}
      data-active={active ? "true" : "false"}
      onclick={() => goTo(entry.anchor)}
    >
      <Icon size={18} />
    </button>
  {/each}
</nav>

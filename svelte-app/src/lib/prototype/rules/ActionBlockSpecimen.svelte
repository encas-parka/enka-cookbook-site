<!--
  SPÉCIMEN 6 — base-300 comme bloc d'action / matériau.

  Contre-exemple assumé de l'invariant « base-300 jamais en panneau » :
  dans `ProductCard`, `bg-base-300/80` sert à détacher un bloc CLIQUABLE
  sur une carte base-100. On compare ici les deux intensités, à contenu
  et affordances identiques, sur le même parent.
-->
<script lang="ts">
  import { ArrowRight, ShoppingCart } from "@lucide/svelte";
</script>

{#snippet actionBlock(bg: string, note: string)}
  <div>
    <p class="text-base-content/50 mb-2 text-xs uppercase tracking-wide">
      {note}
    </p>
    <div
      class="{bg} group flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-transparent p-3 transition hover:border-accent/60"
      role="button"
      tabindex="0"
    >
      <span class="flex items-center gap-2 text-sm font-medium">
        <ShoppingCart class="text-primary size-4" />
        Déclarer les achats effectués
      </span>
      <ArrowRight
        class="size-4 shrink-0 opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:opacity-70"
      />
    </div>
  </div>
{/snippet}

<div class="border-line bg-base-100 rounded-box border p-4 shadow-sm">
  <div class="grid gap-4 md:grid-cols-2">
    {@render actionBlock("bg-base-200", "base-200 — regroupement")}
    {@render actionBlock("bg-base-300/80", "base-300 / 80 — bloc d'action")}
  </div>
  <p class="text-base-content/60 mt-4 text-sm">
    Même contenu, même structure, même survol. Seule la teinte du bloc change.
    Observer le détachement par rapport à la carte, et ce que devient
    <code>base-300</code> si le thème sombre était activé (delta bien plus fort).
  </p>
</div>

<!--
  SPÉCIMEN 4 — Fieldset en panneau latéral (contrôle `RecipeFilters`).

  `LeftPanel` est en `bg-base-200` par défaut. Les fieldsets y prennent un
  fond `base-100` : c'est ce qui les sépare du panneau. Passer à
  `bg-inherit` les ferait disparaître. Conclusion attendue : le Fieldset
  n'a pas de défaut, il expose deux variantes (surface | séparateur).
-->
<script lang="ts">
  import { FunnelX } from "@lucide/svelte";
  import Fieldset from "$lib/components/ui/Fieldset.svelte";
</script>

{#snippet segment(active: string)}
  <div class="bg-base-100 flex gap-1 rounded-xl p-2 font-semibold">
    {#each ["Toutes", "Testées", "À tester"] as label (label)}
      <button
        class="btn btn-sm flex-1 {active === label
          ? 'btn-secondary'
          : ''}"
        type="button"
      >
        {label}
      </button>
    {/each}
  </div>
{/snippet}

<div class="bg-base-200 rounded-box space-y-4 p-4">
  <div class="flex items-center justify-between">
    <h3 class="text-lg font-bold">Filtres</h3>
    <button class="btn btn-warning btn-sm">
      <FunnelX class="h-4 w-4" />
      Effacer
    </button>
  </div>

  <Fieldset legend="Surface — bg-base-100" bgClass="bg-base-100">
    <div class="flex flex-wrap gap-3">
      <span class="badge badge-success">hiver</span>
      <span class="badge">automne</span>
      <span class="badge">printemps</span>
    </div>
    {@render segment("Testées")}
  </Fieldset>

  <Fieldset legend="Hérité — bg-inherit" bgClass="bg-inherit">
    <div class="flex flex-wrap gap-3">
      <span class="badge badge-success">hiver</span>
      <span class="badge">automne</span>
      <span class="badge">printemps</span>
    </div>
    {@render segment("Testées")}
  </Fieldset>

  <p class="text-base-content/60 text-sm">
    À gauche/dessus : le bloc se détache du panneau, la légende « perce » la
    bordure. En dessous : le bloc se fond dans le panneau — la régression
    constatée sur <code>RecipeFilters</code>.
  </p>
</div>

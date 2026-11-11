<!--
  SPÉCIMEN 5 — conteneur d'interaction (accordéon type `MaterielTypeGroup`).

  Question posée par le formulaire d'emprunt : si le creux passe en
  « aplati » sur mobile, le groupe garde-t-il assez de limite pour rester
  identifiable comme une zone de contrôle ?
    plein  — fond base-200/60 + bordure (rendu desktop actuel)
    aplati — bordure seule, sans fond
  Le survol reste porté par la bordure (accent), jamais par le fond.
-->
<script lang="ts">
  import { ChevronDown, Minus, Package, Plus, X } from "@lucide/svelte";
  import type { WellMode } from "../surfaces/ui";

  interface Props {
    well: WellMode;
  }

  let { well }: Props = $props();

  const shell = $derived(
    well === "aplati"
      ? "border-line rounded-box border"
      : "border-line bg-base-200/60 rounded-box border",
  );

  const rows = [
    { name: "Marmite 50 L", qty: 2, available: "2/2" },
    { name: "Marmite 20 L", qty: 1, available: "1/1" },
    { name: "Bain-marie", qty: 1, available: "0/1" },
  ];
</script>

<div class={shell}>
  <button
    class="flex w-full items-center gap-2 p-3 text-left text-base font-semibold transition hover:border-accent/60"
    aria-expanded="true"
  >
    <span class="bg-warning/20 rounded-lg p-1.5">
      <Package class="text-warning size-4" />
    </span>
    Marmites
    <span class="badge badge-sm badge-primary tabular-nums">3</span>
    <ChevronDown class="ml-auto size-4 opacity-50" />
  </button>

  <div class="space-y-2 px-3 pb-3">
    {#each rows as row (row.name)}
      <div
        class="border-line bg-base-100 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2"
      >
        <div class="flex min-w-0 items-center gap-2">
          <span class="truncate text-base">{row.name}</span>
          <span class="badge badge-ghost tabular-nums">
            {row.available}
            <span class="opacity-70">dispo.</span>
          </span>
        </div>
        <div class="flex flex-none items-center gap-1">
          <button class="btn btn-square btn-ghost btn-sm" aria-label="Retirer">
            <X class="size-4" />
          </button>
          <button class="btn btn-square btn-ghost btn-sm" aria-label="Diminuer">
            <Minus class="size-4" />
          </button>
          <input
            class="qty-input input input-sm w-16 text-center font-semibold tabular-nums"
            value={row.qty}
            readonly
          />
          <button class="btn btn-square btn-ghost btn-sm" aria-label="Augmenter">
            <Plus class="size-4" />
          </button>
          <button class="btn btn-ghost btn-sm">Tout</button>
        </div>
      </div>
    {/each}
  </div>
</div>

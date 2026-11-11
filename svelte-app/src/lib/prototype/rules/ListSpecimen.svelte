<!--
  SPÉCIMEN 2 — liste d'objets (N1 seulement, sans creux).

  Vérifie : la recette N1 tient sans étage N2 (cas `LoanCard`,
  `RecipeCard`), et le survol accentué se lit sur une carte entière.
  Toute carte cliquable porte une flèche persistante (mobile sans hover).
-->
<script lang="ts">
  import { ArrowRight, Calendar, Download, Pencil, User } from "@lucide/svelte";
  import { hoverClass, type HoverMode } from "../surfaces/ui";

  interface Props {
    hover: HoverMode;
  }

  let { hover }: Props = $props();

  const loans = [
    {
      id: "l1",
      who: "Aline",
      dates: "08/11 - 09/11",
      event: "Marché solidaire",
      status: "Confirmée",
      statusClass: "badge-success badge-outline",
      items: [
        { name: "Marmite 50 L", qty: 2 },
        { name: "Chariot", qty: 1 },
      ],
    },
    {
      id: "l2",
      who: "Bilal",
      dates: "21/11 - 22/11",
      event: "Repas de quartier",
      status: "En attente",
      statusClass: "badge-warning badge-outline",
      items: [
        { name: "Bain-marie", qty: 1 },
        { name: "Bacs gastro", qty: 4 },
      ],
    },
    {
      id: "l3",
      who: "Chloé",
      dates: "02/12 - 02/12",
      event: "Atelier pain",
      status: "Rendue",
      statusClass: "badge-ghost",
      items: [{ name: "Pétrin 25 kg", qty: 1 }],
    },
  ];
</script>

<div class="space-y-3">
  {#each loans as loan (loan.id)}
    <div
      class="border-line bg-base-100 group flex cursor-pointer items-start gap-3 rounded-box border p-4 shadow-sm transition {hoverClass(
        hover,
      )}"
      role="button"
      tabindex="0"
    >
      <div class="flex min-w-0 flex-1 flex-col gap-3">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
            <span class="flex items-center gap-1 text-base">
              <User class="h-4 w-4" />
              {loan.who}
            </span>
            <span class="flex items-center gap-1 font-semibold">
              <Calendar class="h-4 w-4" />
              {loan.dates}
            </span>
            <span class="badge badge-sm {loan.statusClass}">
              {loan.status}
            </span>
            <span class="badge badge-soft badge-primary gap-1">
              {loan.event}
            </span>
          </div>

          <div class="flex flex-wrap justify-end gap-2">
            <button class="btn btn-outline btn-primary btn-sm" title="Exporter">
              <Download class="h-4 w-4" />
            </button>
            <button class="btn btn-primary btn-sm" title="Modifier">
              <Pencil class="h-4 w-4" />
            </button>
          </div>
        </div>

        <div class="flex flex-wrap gap-2">
          {#each loan.items as item (item.name)}
            <span class="badge badge-soft h-auto">
              {item.name}
              <span class="badge badge-sm">× {item.qty}</span>
            </span>
          {/each}
        </div>
      </div>

      <ArrowRight
        class="mt-1 size-4 shrink-0 opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:opacity-70"
      />
    </div>
  {/each}
</div>

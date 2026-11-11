<!--
  SPÉCIMEN 1 — fiche équipe (N0 → N1 → N2 → N3).

  Vérifie : deux fiches empilées (marge inter-fiches), la distinction
  statique / interactif, et le repliement du creux en mobile.

  Règle testée ici : seuls les éléments CLIQUABLES portent le survol
  (border-accent) et une flèche persistante ; une rangée de lecture ne
  s'annonce pas comme cliquable.
-->
<script lang="ts">
  import {
    ArrowRight,
    Calendar,
    FileText,
    Package,
    Plus,
    Settings,
    Users,
  } from "@lucide/svelte";
  import { memberNames, teamBlocks } from "../surfaces/fixtures";
  import { hoverClass, type HoverMode, type WellMode } from "../surfaces/ui";

  interface Props {
    hover: HoverMode;
    well: WellMode;
  }

  let { hover, well }: Props = $props();

  const wellClass = $derived(
    well === "aplati"
      ? "border-line border-t pt-4"
      : "bg-base-200 rounded-box p-4",
  );

  /** Espacement des rangées : plus large quand le creux est aplati. */
  const stack = $derived(well === "aplati" ? "space-y-3" : "space-y-2");

  /** Rangée de lecture : ni survol, ni flèche. */
  const readRow = $derived(
    `border-line bg-base-100 flex items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-sm ${well === "aplati" ? "shadow-sm" : ""}`,
  );

  /** Rangée cliquable : flèche + survol accentué. */
  const linkRow = $derived(
    `border-line bg-base-100 group flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-sm transition ${well === "aplati" ? "shadow-sm" : ""} ${hoverClass(hover)}`,
  );
</script>

<div class="space-y-12">
  {#each teamBlocks as block (block.id)}
    <!-- N1 -->
    <div class="border-line bg-base-100 rounded-box border p-5 shadow-sm">
      <div class="space-y-4">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="flex items-center gap-2">
            <Users class="text-primary size-6 shrink-0 stroke-3" />
            <h2>{block.name}</h2>
            <span class="badge badge-soft badge-secondary gap-1">
              {block.location}
            </span>
          </div>
          <button class="btn btn-circle btn-ghost" title="Paramètres">
            <Settings />
          </button>
        </div>

        <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
          <!-- N2 membres -->
          <div class={wellClass}>
            <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div class="flex min-w-0 items-center gap-2">
                <span class="bg-primary/20 text-primary rounded-full p-2">
                  <Users class="size-5" />
                </span>
                <span class="text-base-content/70 truncate">
                  {block.members.length} · {memberNames(block)}
                </span>
              </div>
              <button class="btn btn-accent btn-sm ms-auto">
                <Plus class="h-4 w-4" />
                Inviter
              </button>
            </div>
            <p
              class="border-neutral/20 bg-base-100 mt-3 rounded-md border-x-4 p-3 text-sm"
            >
              {block.description}
            </p>
          </div>

          <!-- N2 matériel : rangées de LECTURE (pas de survol) -->
          <div class={wellClass}>
            <div class="mb-3 flex items-center justify-between">
              <h3 class="card-title text-sm">
                <Package class="text-primary size-4" />
                Matériel
              </h3>
              <button class="btn btn-link btn-sm">
                Inventaire
                <ArrowRight class="size-4" />
              </button>
            </div>
            <div class={stack}>
              {#each block.materiels as m (m.name)}
                <div class={readRow}>
                  <span class="truncate">{m.name}</span>
                  <span class="flex items-center gap-2">
                    {#if m.stateClass}
                      <span class="badge badge-sm {m.stateClass}">
                        {m.state}
                      </span>
                    {/if}
                    <span class="badge badge-ghost tabular-nums">×{m.qty}</span>
                  </span>
                </div>
              {/each}
            </div>
            <!-- Bloc d'action distinct : base-300/80 (voir spécimen 6) -->
            <button
              class="bg-base-300/80 group mt-3 flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-transparent p-3 text-left transition hover:border-accent/60"
            >
              <span class="flex items-center gap-2 text-sm font-medium">
                <Package class="text-primary size-4" />
                2 emprunts en cours
              </span>
              <ArrowRight
                class="size-4 shrink-0 opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:opacity-70"
              />
            </button>
            <div class="mt-3 flex flex-wrap gap-2">
              <button class="btn btn-primary btn-sm flex-1">Inventaire</button>
              <button class="btn btn-primary btn-sm flex-1">Réservations</button>
            </div>
          </div>
        </div>

        <!-- N2 événements : rangées CLIQUABLES -->
        <div class={wellClass}>
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 class="card-title items-center text-base">
              <Calendar class="text-primary inline size-5" />
              Événements
            </h3>
            <button class="btn btn-link btn-sm">
              Voir les événements passés
              <ArrowRight class="size-4" />
            </button>
          </div>
          <div class={stack}>
            {#each block.events as event (event.id)}
              <div
                class="border-line bg-base-100 group cursor-pointer rounded-lg border p-3 transition {well ===
                'aplati'
                  ? 'shadow-sm'
                  : ''} {hoverClass(hover)}"
                role="button"
                tabindex="0"
              >
                <div class="flex items-center gap-3">
                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span class="text-primary text-sm font-semibold">
                        {event.name}
                      </span>
                      <span class="badge badge-sm h-auto">{event.dates}</span>
                      <span class="badge badge-sm {event.statusClass}">
                        {event.status}
                      </span>
                      {#if event.invited}
                        <span class="badge badge-info">Vous êtes invité</span>
                      {/if}
                    </div>
                    <div
                      class="text-base-content/70 mt-2 flex flex-wrap gap-x-3 text-xs"
                    >
                      <span>
                        {event.participants} participants ({event.min} requis)
                      </span>
                      <span>{event.meals} repas</span>
                    </div>
                  </div>
                  <ArrowRight
                    class="size-4 shrink-0 opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:opacity-70"
                  />
                </div>
              </div>
            {/each}
          </div>
          <div class="mt-3 flex justify-end">
            <button class="btn btn-primary btn-sm">
              <Plus class="h-4 w-4" />
              Créer un événement
            </button>
          </div>
        </div>

        <!-- N2 documents : rangées CLIQUABLES -->
        <div class={wellClass}>
          <div class="mb-3 flex items-center justify-between">
            <h3 class="card-title text-base">
              <FileText class="text-primary size-5" />
              Documents
            </h3>
            <button class="btn btn-link btn-sm">Voir tout</button>
          </div>
          <div class={stack}>
            {#each block.docs as doc (doc.name)}
              <div class={linkRow} role="button" tabindex="0">
                <div class="min-w-0 flex-1">
                  <div class="truncate text-sm font-medium">{doc.name}</div>
                  <div class="text-base-content/60 text-xs">{doc.meta}</div>
                </div>
                <ArrowRight
                  class="size-4 shrink-0 opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:opacity-70"
                />
              </div>
            {/each}
          </div>
        </div>
      </div>
    </div>
  {/each}
</div>

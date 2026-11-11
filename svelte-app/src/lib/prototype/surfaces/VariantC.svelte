<!--
  VARIANTE C — « Rail + flux » (changement de structure, pas de couleur)

  Recette testée :
    N0 page      : bg-base-200 (hérité)
    N1 rail      : bg-base-100 + border-line (une seule carte, sticky)
    Flux         : directement sur le fond de page, une rangée = un bloc
                   bg-base-100 + border-line ; aucun conteneur intermédiaire
  Séparation des sections du flux : marge / filet / label (segment dédié).
  Survol : bordure renforcée + flèche qui glisse, jamais de changement de fond.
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
  import { memberNames, teamBlocks } from "./fixtures";
  import { btn, sepWrapper, type BtnMode, type SepMode } from "./ui";

  interface Props {
    btnMode: BtnMode;
    sep: SepMode;
  }

  let { btnMode, sep }: Props = $props();
</script>

{#snippet rule()}
  {#if sep === "label"}
    <span class="border-line h-px flex-1 border-t"></span>
  {/if}
{/snippet}

<div class="mx-auto max-w-7xl space-y-12 px-4 py-8">
  {#each teamBlocks as block (block.id)}
    <div class="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      <!-- ============ Rail ============ -->
      <aside
        class="border-line bg-base-100 border p-5 lg:sticky lg:top-16 lg:col-span-4"
      >
        <div class="flex items-start justify-between gap-2">
          <div class="flex min-w-0 items-center gap-2">
            <Users class="text-primary size-6 shrink-0 stroke-3" />
            <h2 class="truncate">{block.name}</h2>
          </div>
          <button class="btn btn-circle btn-ghost btn-sm" title="Paramètres">
            <Settings class="size-4" />
          </button>
        </div>
        <p class="text-base-content/60 mt-1 text-sm">{block.location}</p>

        <p class="mt-3 text-sm leading-relaxed">{block.description}</p>

        <div class="border-line mt-5 border-t pt-4">
          <div class="flex items-baseline justify-between">
            <h3
              class="text-base-content/70 text-sm font-semibold uppercase tracking-wide"
            >
              Membres
            </h3>
            <span class="text-sm font-semibold tabular-nums">
              {block.members.length}
            </span>
          </div>
          <p class="text-base-content/70 mt-2 text-sm leading-relaxed">
            {memberNames(block)}
          </p>
          <button class="btn btn-accent btn-sm mt-4 w-full">
            <Plus class="h-4 w-4" />
            Inviter
          </button>
        </div>

        <div class="border-line mt-5 border-t pt-4">
          <div class="flex items-baseline justify-between">
            <h3
              class="text-base-content/70 flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wide"
            >
              <Package class="size-4" />
              Matériel
            </h3>
            <span class="text-base-content/50 text-xs">
              {block.materiels.length} réf.
            </span>
          </div>
          <ul class="mt-2 space-y-2 text-sm">
            {#each block.materiels as m (m.name)}
              <li class="flex items-center justify-between gap-2">
                <span class="truncate">{m.name}</span>
                <span class="flex shrink-0 items-center gap-1.5">
                  {#if m.stateClass}
                    <span class="badge badge-sm {m.stateClass}">{m.state}</span>
                  {/if}
                  <span class="tabular-nums opacity-60">×{m.qty}</span>
                </span>
              </li>
            {/each}
          </ul>
          <div class="mt-4 grid grid-cols-2 gap-2">
            <button class={btn(btnMode)}>Inventaire</button>
            <button class={btn(btnMode)}>Réservations</button>
          </div>
        </div>
      </aside>

      <!-- ============ Flux ============ -->
      <div class="space-y-8 lg:col-span-8">
        <section class={sepWrapper(sep, true)}>
          <div class="flex items-center gap-3">
            <h3
              class="text-base-content/70 flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wide"
            >
              <Calendar class="size-4" />
              Prochains événements
            </h3>
            {@render rule()}
            <button class="btn btn-link btn-sm ml-auto">
              Passés
              <ArrowRight class="size-4" />
            </button>
          </div>
          <div class="mt-3 space-y-2">
            {#each block.events as event (event.id)}
              <div
                class="border-line bg-base-100 group cursor-pointer border p-4 transition-colors hover:border-base-content/25"
                role="button"
                tabindex="0"
              >
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span class="text-primary text-sm font-semibold">
                    {event.name}
                  </span>
                  <span class="badge badge-sm h-auto">{event.dates}</span>
                  <span class="badge badge-sm {event.statusClass}">
                    {event.status}
                  </span>
                  {#if event.invited}
                    <span class="badge badge-info ms-auto">
                      Vous êtes invité à participer
                    </span>
                  {/if}
                  <ArrowRight
                    class="ms-auto size-4 shrink-0 opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:opacity-70"
                  />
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
            {/each}

            {#each block.pastEvents as event (event.id)}
              <div
                class="border-line bg-base-100/70 border p-4 text-sm opacity-80"
              >
                <span class="font-medium">{event.name}</span>
                <span class="ms-2 text-xs">{event.dates}</span>
              </div>
            {/each}
          </div>
          <div class="mt-3 flex justify-end">
            <button class={btn(btnMode)}>
              <Plus class="h-4 w-4" />
              Créer un événement
            </button>
          </div>
        </section>

        <section class={sepWrapper(sep, false)}>
          <div class="flex items-center gap-3">
            <h3
              class="text-base-content/70 flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wide"
            >
              <FileText class="size-4" />
              Documents récents
            </h3>
            {@render rule()}
            <button class="btn btn-link btn-sm ml-auto">Voir tout</button>
          </div>
          <div class="mt-3 space-y-2">
            {#each block.docs as doc (doc.name)}
              <div
                class="border-line bg-base-100 group flex cursor-pointer items-center gap-3 border p-4 transition-colors hover:border-base-content/25"
                role="button"
                tabindex="0"
              >
                <FileText class="size-4 shrink-0 opacity-50" />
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
          <div class="mt-3 flex justify-end">
            <button class={btn(btnMode)}>
              <Plus class="h-4 w-4" />
              Créer un document
            </button>
          </div>
        </section>

        <section
          class="{sepWrapper(sep, false)} border-line bg-base-100 border border-l-4 border-l-warning/60 p-4"
        >
          <div class="flex items-center gap-3">
            <h3
              class="text-base-content/70 text-sm font-semibold uppercase tracking-wide"
            >
              Notes de retour
            </h3>
            {@render rule()}
          </div>
          <p class="mt-2 text-sm">{block.notes}</p>
        </section>
      </div>
    </div>
  {/each}
</div>

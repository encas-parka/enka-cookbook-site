<!--
  VARIANTE A — « Blocs alternés » (imbrication conservée, échelle recalibrée)

  Recette testée :
    N0 page      : bg-base-200 (hérité d'App.svelte)
    N1 carte     : bg-base-100 + border-line + shadow-sm
    N2 groupe    : bg-base-200, SANS bordure ni ombre
    N3 rangée    : bg-base-100 + border-line, SANS ombre
  Survol N3 : la bordure s'affirme (base-content/25) et la flèche glisse.
  Aucun changement de fond : la surface ne rejoint jamais celle du parent.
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
  import { btn, type BtnMode } from "./ui";

  interface Props {
    btnMode: BtnMode;
  }

  let { btnMode }: Props = $props();
</script>

<div class="mx-auto max-w-7xl space-y-8 px-4 py-8">
  {#each teamBlocks as block (block.id)}
    <!-- ============ N1 : carte d'équipe ============ -->
    <div class="card border-line bg-base-100 border shadow-sm">
      <div class="card-body gap-4 max-sm:px-2">
        <!-- En-tête -->
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="flex items-center gap-2">
            <Users class="text-primary size-6 shrink-0 stroke-3" />
            <h2>{block.name}</h2>
            <span class="badge badge-soft badge-secondary gap-1">
              <span aria-hidden="true">◦</span>
              {block.location}
            </span>
          </div>
          <button
            class="btn btn-circle btn-ghost"
            title="Paramètres de l'équipe"
          >
            <Settings />
          </button>
        </div>

        <!-- ============ N2 : deux groupes côte à côte ============ -->
        <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
          <!-- N2 membres -->
          <div class="bg-base-200 rounded-lg p-4">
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
            <blockquote
              class="border-neutral/20 bg-base-100 mt-3 rounded-md border-x-4 p-3 text-sm"
            >
              {block.description}
            </blockquote>
          </div>

          <!-- N2 matériel -->
          <div class="bg-base-200 flex flex-col gap-3 rounded-lg p-4">
            <div class="flex items-center justify-between">
              <h3 class="card-title text-sm">
                <Package class="text-primary size-4" />
                Matériel
              </h3>
              <button class="btn btn-link btn-sm">
                Inventaire
                <ArrowRight class="size-4" />
              </button>
            </div>
            <div class="space-y-2">
              {#each block.materiels as m (m.name)}
                <!-- N3 rangée -->
                <div
                  class="border-line bg-base-100 flex items-center justify-between gap-2 rounded-md border px-4 py-2.5 text-sm"
                >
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
            <!-- Actions posées DANS le creux base-200 : c'est là que btn-soft
                 perd sa forme (fond composé sur base-100). -->
            <div class="mt-auto flex flex-wrap gap-2">
              <button class={btn(btnMode, "flex-1")}>Inventaire</button>
              <button class={btn(btnMode, "flex-1")}>Réservations</button>
            </div>
          </div>
        </div>

        <!-- ============ N2 : événements + documents ============ -->
        <div class="grid grid-cols-1 gap-4 lg:grid-cols-6">
          <div class="bg-base-200 rounded-lg p-4 lg:col-span-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="card-title items-center text-base">
                <Calendar class="text-primary inline size-5" />
                Événements
              </h3>
              <button class="btn btn-link btn-sm">
                Voir les événements passés
                <ArrowRight class="size-4" />
              </button>
            </div>
            <div class="mt-3 space-y-2">
              {#each block.events as event (event.id)}
                <!-- N3 rangée -->
                <div
                  class="border-line bg-base-100 group cursor-pointer rounded-md border p-3 transition-colors hover:border-base-content/25"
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
            </div>

            {#if block.pastEvents.length > 0}
              <div
                class="text-base-content/70 mt-4 text-sm font-semibold uppercase tracking-wide"
              >
                Récents
              </div>
              {#each block.pastEvents as event (event.id)}
                <div
                  class="border-line bg-base-100/70 mt-2 rounded-md border p-3 text-sm"
                >
                  <span class="font-medium">{event.name}</span>
                  <span class="ms-2 text-xs opacity-70">{event.dates}</span>
                </div>
              {/each}
            {/if}

            <div class="mt-4 flex justify-end">
              <button class={btn(btnMode)}>
                <Plus class="h-4 w-4" />
                Créer un événement
              </button>
            </div>
          </div>

          <!-- N2 documents -->
          <div class="bg-base-200 rounded-lg p-4 lg:col-span-2">
            <div class="flex items-center justify-between">
              <h3 class="card-title text-base">
                <FileText class="text-primary size-5" />
                Documents
              </h3>
              <button class="btn btn-link btn-sm">Voir tout</button>
            </div>
            <div class="mt-3 space-y-2">
              {#each block.docs as doc (doc.name)}
                <!-- N3 rangée -->
                <div
                  class="border-line bg-base-100 group flex cursor-pointer items-center gap-2 rounded-md border px-4 py-3 transition-colors hover:border-base-content/25"
                  role="button"
                  tabindex="0"
                >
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
            <div class="mt-4 flex justify-end">
              <button class={btn(btnMode)}>
                <Plus class="h-4 w-4" />
                Créer un document
              </button>
            </div>
          </div>
        </div>

        <!-- Fieldset corrigé : fond hérité, la légende ne ment pas -->
        <fieldset class="border-line mt-2 rounded-lg border p-4">
          <legend class="bg-inherit px-2 text-sm font-medium">
            Notes de retour
          </legend>
          <p class="text-sm">{block.notes}</p>
        </fieldset>
      </div>
    </div>
  {/each}
</div>

<!--
  VARIANTE B — « Papier calme » (une seule surface, hiérarchie par les traits)

  Recette testée :
    N0 page      : bg-base-200 (hérité)
    N1 carte     : bg-base-100 + border-line, AUCUNE ombre
    N2 groupe    : même fond que la carte — séparé par le mode `sep`
    N3 rangée    : fond transparent + divide-y, état de survol en couche
  La séparation des sections est précisément ce que règle le segment
  « séparation » : marge (vide seul), filet (ligne pleine largeur) ou
  label (le filet part du titre).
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

<div class="mx-auto max-w-7xl space-y-10 px-4 py-8">
  {#each teamBlocks as block (block.id)}
    <article class="border-line bg-base-100 border">
      <header class="flex flex-wrap items-start justify-between gap-2 p-5 lg:p-6">
        <div class="flex items-center gap-2">
          <Users class="text-primary size-6 shrink-0 stroke-3" />
          <h2>{block.name}</h2>
          <span class="text-base-content/60 text-sm">{block.location}</span>
        </div>
        <button
          class="btn btn-circle btn-ghost"
          title="Paramètres de l'équipe"
        >
          <Settings />
        </button>
      </header>

      <div class="grid grid-cols-1 lg:grid-cols-3">
        <!-- Colonne gauche -->
        <div
          class="border-line border-t p-5 lg:col-span-1 lg:border-t-0 lg:border-r lg:p-6"
        >
          <section>
            <div class="flex items-center gap-3">
              <h3
                class="text-base-content/70 text-sm font-semibold uppercase tracking-wide"
              >
                Membres ({block.members.length})
              </h3>
              {@render rule()}
            </div>
            <p class="mt-3 text-sm leading-relaxed">{memberNames(block)}</p>
            <p class="text-base-content/60 mt-2 text-sm leading-relaxed">
              {block.description}
            </p>
            <button class="btn btn-accent btn-sm mt-4">
              <Plus class="h-4 w-4" />
              Inviter
            </button>
          </section>

          <section class={sepWrapper(sep, false) + " mt-8"}>
            <div class="flex items-center gap-3">
              <h3
                class="text-base-content/70 flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wide"
              >
                <Package class="size-4" />
                Matériel
              </h3>
              {@render rule()}
            </div>
            <ul class="divide-line mt-2 divide-y">
              {#each block.materiels as m (m.name)}
                <li class="flex items-center justify-between gap-2 py-3 text-sm">
                  <span class="truncate">{m.name}</span>
                  <span class="flex items-center gap-2">
                    {#if m.stateClass}
                      <span class="badge badge-sm {m.stateClass}">
                        {m.state}
                      </span>
                    {/if}
                    <span class="tabular-nums opacity-60">×{m.qty}</span>
                  </span>
                </li>
              {/each}
            </ul>
            <div class="mt-4 flex flex-wrap gap-2">
              <button class={btn(btnMode, "flex-1")}>Inventaire</button>
              <button class={btn(btnMode, "flex-1")}>Réservations</button>
            </div>
          </section>
        </div>

        <!-- Colonne droite -->
        <div class="border-line border-t p-5 lg:col-span-2 lg:border-t-0 lg:p-6">
          <section>
            <div class="flex items-center gap-3">
              <h3
                class="text-base-content/70 flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wide"
              >
                <Calendar class="size-4" />
                Événements à venir
              </h3>
              {@render rule()}
              <button class="btn btn-link btn-sm ml-auto">
                Passés
                <ArrowRight class="size-4" />
              </button>
            </div>
            <ul class="divide-line mt-2 divide-y">
              {#each block.events as event (event.id)}
                <li>
                  <div
                    class="-mx-2 cursor-pointer rounded-md px-2 py-4 transition-colors hover:bg-base-200/50"
                    role="button"
                    tabindex="0"
                  >
                    <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span class="text-primary text-sm font-semibold">
                        {event.name}
                      </span>
                      <span class="text-xs opacity-70">{event.dates}</span>
                      <span class="badge badge-sm {event.statusClass}">
                        {event.status}
                      </span>
                      {#if event.invited}
                        <span class="badge badge-info ms-auto">
                          Vous êtes invité
                        </span>
                      {/if}
                    </div>
                    <div class="text-base-content/60 mt-1.5 text-xs">
                      {event.participants} participants ({event.min} requis) ·
                      {event.meals} repas
                    </div>
                  </div>
                </li>
              {/each}
            </ul>

            {#if block.pastEvents.length > 0}
              <div
                class="text-base-content/50 mt-6 text-sm font-semibold uppercase tracking-wide"
              >
                Récents
              </div>
              <ul class="divide-line mt-2 divide-y">
                {#each block.pastEvents as event (event.id)}
                  <li class="flex items-baseline justify-between py-3 text-sm">
                    <span class="font-medium">{event.name}</span>
                    <span class="text-xs opacity-60">{event.dates}</span>
                  </li>
                {/each}
              </ul>
            {/if}

            <div class="mt-5 flex justify-end">
              <button class={btn(btnMode)}>
                <Plus class="h-4 w-4" />
                Créer un événement
              </button>
            </div>
          </section>

          <section class={sepWrapper(sep, false) + " mt-8"}>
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
            <ul class="divide-line mt-2 divide-y">
              {#each block.docs as doc (doc.name)}
                <li>
                  <div
                    class="-mx-2 cursor-pointer rounded-md px-2 py-3 transition-colors hover:bg-base-200/50"
                    role="button"
                    tabindex="0"
                  >
                    <div class="text-sm font-medium">{doc.name}</div>
                    <div class="text-base-content/60 text-xs">{doc.meta}</div>
                  </div>
                </li>
              {/each}
            </ul>
            <div class="mt-5 flex justify-end">
              <button class={btn(btnMode)}>
                <Plus class="h-4 w-4" />
                Créer un document
              </button>
            </div>
          </section>
        </div>
      </div>

      <!-- Notes : filet + micro-libellé, aucun encadré -->
      <section class="border-line border-t p-5 lg:p-6">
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
    </article>
  {/each}
</div>

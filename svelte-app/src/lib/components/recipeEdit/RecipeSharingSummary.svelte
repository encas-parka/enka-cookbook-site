<script lang="ts">
  /**
   * Gouvernance d'une recette — **lecture seule** sur la fiche de consultation.
   *
   * Auteur·ice : voit l'auteur, les collaborateurs, tous les événements liés et
   * le chip d'audience, et peut ouvrir l'éditeur pour changer les droits.
   * Non-auteur·ice : une ligne compacte auteur/collaborateurs, les événements
   * liés dont il ou elle fait partie, et l'action d'usage. Aucune alerte
   * explicative : l'état du droit se lit dans les actions disponibles.
   *
   * Seule écriture possible ici : l'ajout au menu d'un événement, immédiat et
   * sans droit (mode `menu` du modal). L'octroi d'édition passe par l'éditeur
   * (auteur) ou par une version alternative (non-auteur).
   */
  import {
    Users,
    Lock,
    CalendarDays,
    CalendarPlus,
    PencilIcon,
    Copy,
  } from "@lucide/svelte";
  import { fade } from "svelte/transition";
  import type { RecipeForDisplay } from "$lib/types/recipes.types";
  import AddRecipeToEventModal from "$lib/components/recipes/AddRecipeToEventModal.svelte";
  import { eventRecipesHref } from "$lib/recipes/recipe-links";
  import {
    eventIncludesUser,
    eventShare,
    linkedEvents,
    menuAddableEvents,
  } from "$lib/recipes/recipe-share-view";
  import { RecipeShareNames } from "$lib/recipes/recipe-share-names.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";

  interface Props {
    recipe: RecipeForDisplay;
    /** L'identité courante est l'auteur — seule à pouvoir changer les droits. */
    isAuthor: boolean;
    /** Éditeur positionné sur les droits (`recipeEditSharingHref`). */
    editHref: string;
    /** Flux de duplication contextualisé (`recipeDuplicateHref`). */
    duplicateHref: string;
  }

  let { recipe, isAuthor, editHref, duplicateHref }: Props = $props();

  let showAddEventModal = $state(false);

  const names = new RecipeShareNames();
  $effect(() => {
    names.track([recipe.createdBy, ...(recipe.permissionWrite ?? [])]);
  });

  const links = $derived(linkedEvents(recipe.eventIds));
  const share = $derived(eventShare(recipe.eventIds));
  const collaborators = $derived(
    (recipe.permissionWrite ?? []).filter((id) => id !== recipe.createdBy),
  );
  // Un événement lié mais absent du menu reste proposable : l'ajout répare
  // l'usage sans toucher au consentement.
  const addableEvents = $derived(menuAddableEvents(recipe.id));

  // Non-auteur : on ne montre que les événements dont il ou elle fait partie.
  // Un lien invisible n'apprend rien et produit une chip « non consultable ».
  const visibleLinks = $derived(
    isAuthor
      ? links
      : links.filter(
          (link) =>
            link.event != null &&
            eventIncludesUser(
              link.event,
              globalState.userId,
              globalState.userTeams,
            ),
        ),
  );

  const authorName = $derived(
    names.name(recipe.createdBy) || "Auteur non renseigné",
  );
  const collaboratorNames = $derived(
    collaborators.map((id) => names.name(id)).filter((name) => name.length > 0),
  );
</script>

<section
  class="rounded-box border-line bg-base-100/80 border p-4 shadow-sm print:hidden"
  data-section="recipe-sharing"
>
  <header class="mb-3 flex flex-wrap items-center justify-between gap-3">
    <h3 class="text-primary flex items-center gap-2 text-base font-semibold">
      <Users class="size-4 shrink-0" /> Droits d'édition
    </h3>
  </header>
  <div class="space-y-4">
    {#if isAuthor}
      <div class="grid gap-4 md:grid-cols-2">
        <div class="space-y-2" data-role="sharing-editors">
          <h4 class="text-sm font-medium">Auteur et collaborateurs</h4>
          <div class="flex flex-wrap gap-2" data-role="sharing-contributors">
            <!-- Auteur -->
            <div class="badge badge-soft badge-info h-min gap-2 p-4">
              <Lock class="shrink-0" size={16} />
              {#if recipe.createdBy}
                <span>{names.name(recipe.createdBy) || "Auteur"}</span>
                <div class="badge badge-info badge-xs">Auteur·e</div>
              {:else}
                <span>Sans auteur·e</span>
              {/if}
            </div>

            <!-- Collaborateurs : lecture seule, pas de retrait sur la fiche. -->
            {#each collaborators as contributorId (contributorId)}
              <div
                class="badge badge-soft badge-lg gap-2 p-4"
                transition:fade={{ duration: 200 }}
                data-role="sharing-collaborator"
              >
                <span>{names.name(contributorId)}</span>
              </div>
            {/each}
          </div>

          {#if links.length > 0}
            <span
              class="badge badge-soft badge-info badge-lg gap-1"
              data-role="event-share-chip"
              data-hidden={share.hiddenCount > 0 ? "true" : "false"}
              title={share.labels.length > 0
                ? `Événements comptés : ${share.labels.join(", ")}`
                : "Événements liés non consultables"}
            >
              <CalendarDays class="shrink-0" size={14} />
              {share.count}{share.hiddenCount > 0 ? "+" : ""} via événements
            </span>
          {/if}
        </div>

        <div class="space-y-2" data-role="sharing-events">
          <h4 class="text-sm font-medium">Événements liés</h4>

          {#if links.length === 0}
            <p class="text-base-content/60 text-sm">
              Aucun événement lié : seules les personnes ci-dessus peuvent
              modifier cette recette.
            </p>
          {:else}
            <div class="flex flex-wrap gap-2">
              {#each links as link (link.id)}
                {#if link.event}
                  <a
                    class="badge badge-soft h-min gap-2 p-4"
                    href={eventRecipesHref(link.id)}
                    data-event-id={link.id}
                  >
                    <CalendarDays class="shrink-0" size={14} />
                    <span>{link.event.name}</span>
                  </a>
                {:else}
                  <span
                    class="badge badge-soft h-min gap-2 p-4"
                    data-event-id={link.id}
                  >
                    <CalendarDays class="shrink-0" size={14} />
                    <span class="italic opacity-70">
                      Événement non consultable
                    </span>
                  </span>
                {/if}
              {/each}
            </div>
            <p class="text-base-content/60 text-xs">
              Les personnes invitées à ces événements et les membres de leurs
              équipes peuvent modifier la recette. Elles ne peuvent pas modifier
              cette liste.
            </p>
          {/if}
        </div>
      </div>
    {:else}
      <p class="text-sm" data-role="sharing-compact">
        <span class="font-medium">Auteur :</span>
        {authorName}
        {#if collaboratorNames.length > 0}
          <span class="text-base-content/60"> · </span>
          <span class="font-medium">Collaborateurs :</span>
          {collaboratorNames.join(", ")}
        {/if}
      </p>

      {#if visibleLinks.length > 0}
        <div class="flex flex-wrap gap-2" data-role="sharing-events">
          {#each visibleLinks as link (link.id)}
            {#if link.event}
              <a
                class="badge badge-soft h-min gap-2 p-4"
                href={eventRecipesHref(link.id)}
                data-event-id={link.id}
              >
                <CalendarDays class="shrink-0" size={14} />
                <span>{link.event.name}</span>
              </a>
            {/if}
          {/each}
        </div>
      {/if}
    {/if}

    <div class="border-line flex flex-wrap items-center gap-2 border-t pt-3">
      {#if addableEvents.length > 0}
        <button
          class="btn btn-outline btn-primary btn-sm w-fit"
          onclick={() => (showAddEventModal = true)}
          data-action="open-add-event"
        >
          <CalendarPlus class="shrink-0" size={16} />
          Ajouter au menu d'un événement
        </button>
      {/if}

      {#if isAuthor}
        <a
          class="btn btn-primary btn-sm w-fit"
          href={editHref}
          data-action="edit-sharing"
        >
          <PencilIcon class="shrink-0" size={16} />
          Modifier les droits d'édition
        </a>
      {/if}
    </div>

    {#if !isAuthor}
      <p class="text-base-content/60 text-xs" data-role="non-author-note">
        Pour accorder l'édition à votre événement, créez votre propre version :
        <a
          class="link link-primary"
          href={duplicateHref}
          data-action="create-alternative"
        >
          <Copy class="inline size-3" aria-hidden="true" />
          Créer une version alternative
        </a>.
      </p>
    {/if}
  </div>
</section>

<AddRecipeToEventModal
  isOpen={showAddEventModal}
  onClose={() => (showAddEventModal = false)}
  mode="menu"
  recipeId={recipe.id}
  recipeTitle={recipe.title}
  recipeTypeR={recipe.typeR ?? "autre"}
  events={addableEvents}
  {isAuthor}
  {editHref}
  {duplicateHref}
/>

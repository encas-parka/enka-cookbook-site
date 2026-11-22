<script lang="ts">
  /**
   * Gouvernance d'une recette — **lecture seule** sur la fiche de consultation.
   *
   * Affiche l'auteur, les collaborateurs (`permissionWrite`), les événements
   * liés (`eventIds`) avec le chip « N via événements », le message
   * « Vous pouvez / ne pouvez pas modifier », et l'historique fourni par la
   * page. Aucune invitation, aucun retrait d'événement : aucune orchestration
   * d'écriture de droits n'est appelée ici.
   *
   * Seules actions : l'ajout de la recette au menu d'un événement (immédiat,
   * sans droit, modal en mode `menu`), l'envoi de l'auteur vers l'éditeur pour
   * changer les droits, et l'orientation d'un non-auteur vers la version
   * alternative.
   */
  import {
    Users,
    Info,
    Lock,
    CalendarDays,
    CalendarPlus,
    PencilIcon,
    Copy,
  } from "@lucide/svelte";
  import { fade } from "svelte/transition";
  import type { Snippet } from "svelte";
  import type { RecipeForDisplay } from "$lib/types/recipes.types";
  import AddRecipeToEventModal from "$lib/components/recipes/AddRecipeToEventModal.svelte";
  import { eventRecipesHref } from "$lib/recipes/recipe-links";
  import {
    eventShare,
    linkedEvents,
    menuAddableEvents,
  } from "$lib/recipes/recipe-share-view";
  import { RecipeShareNames } from "$lib/recipes/recipe-share-names.svelte";

  interface Props {
    recipe: RecipeForDisplay;
    /** L'identité courante peut modifier le contenu (bail, hors ligne compris). */
    canEdit: boolean;
    /** L'identité courante est l'auteur — seule à pouvoir changer les droits. */
    isAuthor: boolean;
    /** Éditeur positionné sur les droits (`recipeEditSharingHref`). */
    editHref: string;
    /** Flux de duplication contextualisé (`recipeDuplicateHref`). */
    duplicateHref: string;
    /**
     * Historique monté par la page : rendu en pleine largeur sous filet, dans
     * la même section (la gouvernance se lit d'un bloc).
     */
    history?: Snippet;
  }

  let {
    recipe,
    canEdit,
    isAuthor,
    editHref,
    duplicateHref,
    history = undefined,
  }: Props = $props();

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
    <div class="alert alert-soft alert-info py-2 text-sm">
      <Info class="size-4 shrink-0" />
      <span>
        L'auteur·ice et les collaborateurs peuvent modifier cette recette ;
        l'audience des événements liés aussi. Seul·e l'auteur·ice modifie ces
        listes, depuis l'éditeur.
      </span>
    </div>

    <p class="text-sm font-medium" data-role="edit-right">
      {#if canEdit}
        Vous pouvez modifier cette recette.
      {:else}
        Vous ne pouvez pas modifier cette recette.
      {/if}
    </p>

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

    <div class="flex flex-wrap items-center gap-2">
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
      <div
        class="alert alert-soft alert-warning items-start py-2 text-sm"
        data-role="non-author-note"
      >
        <Info class="size-4 shrink-0" />
        <div class="space-y-2">
          <p>
            Pour accorder ce droit, créez votre propre version de la recette :
            vous en serez l'auteur et pourrez configurer ses droits d'édition.
          </p>
          <a
            class="btn btn-sm w-fit"
            href={duplicateHref}
            data-action="create-alternative"
          >
            <Copy class="shrink-0" size={16} />
            Créer une version alternative
          </a>
        </div>
      </div>
    {/if}

    {#if history}
      <div class="border-line border-t pt-4">
        {@render history()}
      </div>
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

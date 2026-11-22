<script lang="ts">
  /**
   * Choisir un événement pour une recette. Deux modes, deux contrats :
   * - `menu` (fiche de consultation) : `eventsStore.addRecipeToEvent` seulement,
   *   immédiat, aucun droit d'édition accordé. Les notes orientent l'auteur
   *   vers l'éditeur et les autres vers la version alternative.
   * - `share` (éditeur) : la sélection entre dans le brouillon `eventIds` via
   *   `onShareDraft` ; aucune écriture serveur, aucun toast. Le save de la page
   *   posera le lien et l'entrée de menu.
   *
   * Le modal ne réimplémente aucune orchestration : chaque mode délègue à son
   * canal (store pour le menu, callback de brouillon pour le partage).
   */
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import {
    CalendarPlus,
    Copy,
    Info,
    PencilIcon,
    UserPlus,
  } from "@lucide/svelte";
  import { formatDateDayMonthShort } from "$lib/utils/date-helpers";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { describeActionError } from "$lib/utils/sync-error-messages";
  import { ResourceLockedError } from "$lib/services/pb-locks";
  import type { EnrichedEvent } from "$lib/types/events.d";
  import type { RecettesTypeR } from "$lib/types/recipes.types";

  interface Props {
    isOpen: boolean;
    onClose: () => void;
    /**
     * `menu` : ajout au menu seul, aucun droit (fiche).
     * `share` : le choix entre dans `eventIds` du brouillon (éditeur).
     */
    mode: "menu" | "share";
    recipeId: string;
    recipeTitle?: string;
    recipeTypeR: RecettesTypeR;
    /** Événements vivants proposables — filtrés par l'appelant. */
    events: EnrichedEvent[];
    /** Mode `menu` : oriente la note et le CTA de la fiche. */
    isAuthor?: boolean;
    /** Mode `menu`, auteur : lien vers les droits de l'éditeur. */
    editHref?: string;
    /** Mode `menu`, non-auteur : lien vers le flux de duplication. */
    duplicateHref?: string;
    /** Mode `share` : l'event entre dans le brouillon, sans écriture. */
    onShareDraft?: (eventId: string) => void;
  }

  let {
    isOpen,
    onClose,
    mode,
    recipeId,
    recipeTitle = "",
    recipeTypeR,
    events,
    isAuthor = false,
    editHref = undefined,
    duplicateHref = undefined,
    onShareDraft = undefined,
  }: Props = $props();

  let selectedEventId = $state("");
  let isSubmitting = $state(false);

  // Réinitialisation à l'ouverture seulement : un rafraîchissement du store
  // pendant que le modal est ouvert ne doit pas changer la sélection.
  let wasOpen = false;

  $effect(() => {
    if (isOpen && !wasOpen) {
      selectedEventId = events[0]?.id ?? "";
    }
    wasOpen = isOpen;
  });

  async function handleConfirm(): Promise<void> {
    if (!selectedEventId) return;

    // Mode partage : le choix reste local au brouillon, le save persiste.
    if (mode === "share") {
      onShareDraft?.(selectedEventId);
      onClose();
      return;
    }

    if (!allowWrite()) return;

    const event = events.find((e) => e.id === selectedEventId);
    const eventName = event?.name ?? "l'événement";
    isSubmitting = true;

    try {
      await toastService.track(
        eventsStore.addRecipeToEvent(selectedEventId, recipeId, recipeTypeR),
        {
          loading: "Ajout en cours...",
          success: `Recette ajoutée à ${eventName}`,
          error: (err) =>
            err instanceof ResourceLockedError
              ? `Événement en cours d'édition par ${err.holderName} — réessayez dans un instant`
              : describeActionError(err),
        },
      );
      onClose();
    } finally {
      isSubmitting = false;
    }
  }
</script>

<ModalContainer {isOpen} {onClose} maxWidth="sm">
  <ModalHeader
    title={mode === "menu"
      ? "Ajouter au menu d'un événement"
      : "Accorder l'édition via un événement"}
    {onClose}
  />
  <ModalContent>
    {#if mode === "menu"}
      <p class="text-base-content/70 mb-4 text-sm">
        Ajouter <span class="font-semibold"
          >{recipeTitle || "cette recette"}</span
        >
        au menu de l'événement choisi. La recette sera mise de côté, sans date — vous
        pourrez lui attribuer un repas depuis la page de l'événement.
        <span class="font-semibold">Cela ne donne aucun droit d'édition.</span>
      </p>
    {:else}
      <p class="text-base-content/70 mb-4 text-sm">
        Les personnes invitées à cet événement pourront modifier
        <span class="font-semibold">{recipeTitle || "cette recette"}</span>. La
        recette sera aussi ajoutée à son menu. Les changements seront
        enregistrés avec la recette.
      </p>
    {/if}

    <fieldset class="fieldset">
      <legend class="fieldset-legend"
        >Choisir parmi vos événements programmés</legend
      >
      <div class="flex flex-col gap-2">
        {#each events as event (event.id)}
          {@const isSelected = selectedEventId === event.id}
          <label
            class="cursor-pointer rounded-lg px-3 py-2 transition-colors {isSelected
              ? 'bg-primary/20 ring-primary ring-1'
              : 'bg-base-200 hover:bg-base-300'}"
          >
            <div class="flex items-center gap-3">
              <input
                type="radio"
                name="event-select"
                class="radio radio-sm radio-primary"
                bind:group={selectedEventId}
                value={event.id}
              />
              <div class="flex-1">
                <div class="font-medium">{event.name}</div>
                {#if event.dateStart}
                  <div class="text-base-content/60 text-xs">
                    {formatDateDayMonthShort(event.dateStart)}
                    {#if event.dateEnd && event.dateEnd !== event.dateStart}
                      — {formatDateDayMonthShort(event.dateEnd)}
                    {/if}
                  </div>
                {/if}
              </div>
            </div>
          </label>
        {/each}
      </div>
    </fieldset>

    {#if mode === "menu"}
      <div
        class="alert alert-soft alert-info mt-4 items-start py-2 text-sm"
        data-role="menu-note"
        data-author={isAuthor ? "true" : "false"}
      >
        <Info class="size-4 shrink-0" />
        <div class="space-y-2">
          {#if isAuthor}
            <p>
              Pour permettre aux personnes invitées de modifier cette recette,
              modifiez ses droits d'édition.
            </p>
            {#if editHref}
              <a
                class="btn btn-sm w-fit"
                href={editHref}
                data-action="edit-sharing"
                onclick={onClose}
              >
                <PencilIcon size={16} />
                Modifier les droits d'édition
              </a>
            {/if}
          {:else}
            <p>
              Pour accorder ce droit, créez votre propre version de la recette :
              vous en serez l'auteur et pourrez configurer ses droits d'édition.
            </p>
            {#if duplicateHref}
              <a
                class="btn btn-sm w-fit"
                href={duplicateHref}
                data-action="create-alternative"
                onclick={onClose}
              >
                <Copy size={16} />
                Créer une version alternative
              </a>
            {/if}
          {/if}
        </div>
      </div>
    {/if}
  </ModalContent>
  <ModalFooter>
    <button class="btn btn-ghost" onclick={onClose} disabled={isSubmitting}>
      Annuler
    </button>
    <button
      class="btn btn-primary"
      onclick={handleConfirm}
      disabled={!selectedEventId || isSubmitting}
      data-action="confirm-add-event"
    >
      {#if isSubmitting}
        <span class="loading loading-xs loading-spinner"></span>
      {:else if mode === "menu"}
        <CalendarPlus class="h-4 w-4" />
      {:else}
        <UserPlus class="h-4 w-4" />
      {/if}
      {mode === "menu" ? "Ajouter" : "Accorder l'édition"}
    </button>
  </ModalFooter>
</ModalContainer>

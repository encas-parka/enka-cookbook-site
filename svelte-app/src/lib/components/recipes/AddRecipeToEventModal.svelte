<script lang="ts">
  /**
   * Geste unique « Ajouter à un événement » : la recette entre au menu de
   * l'événement choisi (« mise de côté », sans date) et, pour l'auteur éditeur,
   * une carte à choix permet d'accorder en plus le droit d'édition aux
   * participants (consentement `eventIds`).
   *
   * Les deux capacités sont distinctes et gardent leur orchestration propre :
   * `eventsStore.addRecipeToEvent` (menu seul, aucun droit) et
   * `linkRecipeToEvent` (consentement + menu, verrous des deux faces,
   * idempotent). Le modal ne réimplémente aucune des deux.
   */
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import ChoiceCard from "$lib/components/ui/ChoiceCard.svelte";
  import { CalendarPlus } from "@lucide/svelte";
  import { formatDateDayMonthShort } from "$lib/utils/date-helpers";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { describeActionError } from "$lib/utils/sync-error-messages";
  import { RecordWriteDeniedError } from "$lib/db-sync/pb-sync";
  import { ResourceLockedError } from "$lib/services/pb-locks";
  import { linkRecipeToEvent } from "$lib/recipes/recipe-event-sharing";
  import type { EnrichedEvent } from "$lib/types/events.d";
  import type { Recettes } from "$lib/types/pb";
  import type { RecettesTypeR } from "$lib/types/recipes.types";

  interface Props {
    isOpen: boolean;
    onClose: () => void;
    recipeId: string;
    recipeTitle?: string;
    recipeTypeR: RecettesTypeR;
    /** Événements vivants non déjà liés — filtrés par l'appelant. */
    events: EnrichedEvent[];
    /** Auteur éditeur : seul lui peut accorder le droit aux participants. */
    canLinkEvent?: boolean;
    /** Lien posé : consentement `eventIds` + entrée de menu. */
    onLinked?: (recipe: Recettes) => void;
  }

  let {
    isOpen,
    onClose,
    recipeId,
    recipeTitle = "",
    recipeTypeR,
    events,
    canLinkEvent = false,
    onLinked = undefined,
  }: Props = $props();

  let selectedEventId = $state("");
  let shareWithEvent = $state(false);
  let isSubmitting = $state(false);

  // Réinitialisation à l'ouverture seulement : un rafraîchissement du store
  // pendant que le modal est ouvert ne doit ni changer la sélection ni
  // décocher le consentement.
  let wasOpen = false;

  $effect(() => {
    if (isOpen && !wasOpen) {
      selectedEventId = events[0]?.id ?? "";
      shareWithEvent = false;
    }
    wasOpen = isOpen;
  });

  async function handleConfirm() {
    if (!allowWrite()) return;
    if (!selectedEventId) return;

    const event = events.find((e) => e.id === selectedEventId);
    const eventName = event?.name ?? "l'événement";
    const granting = shareWithEvent && canLinkEvent;
    isSubmitting = true;

    try {
      if (granting) {
        // Le lien sort de `track` : celui-ci toaste toute erreur avant que le
        // catch local ne la voie, ce qui casse le silence d'ADR 0009 sur un
        // refus de droits. L'orchestration est appelée directement.
        try {
          const result = await linkRecipeToEvent({
            recipeId,
            eventId: selectedEventId,
            typeR: recipeTypeR,
          });
          toastService.success(
            "Événement lié : ses participants peuvent désormais modifier cette recette.",
          );
          onLinked?.(result.recipe);
          onClose();
        } catch (error) {
          // Perte d'accès en écriture : silencieux (ADR 0009, copie locale
          // conservée, modal laissé ouvert).
          if (error instanceof RecordWriteDeniedError) {
            console.warn(
              "[AddRecipeToEventModal] Lien refusé (droits):",
              error,
            );
            return;
          }
          toastService.error(
            error instanceof ResourceLockedError
              ? `Événement en cours d'édition par ${error.holderName} — réessayez dans un instant`
              : describeActionError(error),
          );
          return;
        }
      } else {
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
      }
    } finally {
      isSubmitting = false;
    }
  }
</script>

<ModalContainer {isOpen} {onClose} maxWidth="sm">
  <ModalHeader title="Ajouter à un événement" {onClose} />
  <ModalContent>
    <p class="text-base-content/70 mb-4 text-sm">
      Ajouter <span class="font-semibold">{recipeTitle || "cette recette"}</span
      > à un événement à venir. La recette sera mise de côté sans date — vous pourrez
      lui attribuer un repas depuis la page de l'événement.
    </p>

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

    {#if canLinkEvent}
      <div class="mt-4" data-role="share-option">
        <ChoiceCard
          tone="primary"
          checked={shareWithEvent}
          onchange={(checked) => (shareWithEvent = checked)}
          title="Permettre aux participants de cet événement de modifier la recette"
          hint="Les participants pourront modifier cette recette ; elle sera aussi ajoutée au menu de l'événement, sans date. Décochée, la recette est seulement mise de côté : aucun droit n'est accordé."
        />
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
      {:else}
        <CalendarPlus class="h-4 w-4" />
      {/if}
      Ajouter
    </button>
  </ModalFooter>
</ModalContainer>

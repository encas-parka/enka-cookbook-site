<script lang="ts">
  /**
   * Modale de suppression d'une recette — avertissement avant l'appel.
   *
   * La liste des événements vivants qui référencent la recette vient du scan
   * local (`findEventsReferencingRecipe`) : elle dissuade avant le refus
   * serveur, qui reste la garantie autoritaire (il voit aussi les événements
   * invisibles à l'utilisateur et refuse fail-closed). Le message de refus est
   * décidé par l'application, jamais le texte du serveur.
   */
  import { AlertCircle, Trash2, TriangleAlert } from "@lucide/svelte";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import { formatDateRange } from "$lib/utils/date-helpers";
  import type { EnrichedEvent } from "$lib/types/events.d";

  interface Props {
    isOpen: boolean;
    recipeTitle: string;
    /** Événements `proposition`/`confirmed` dont le menu référence la recette. */
    referencingEvents: readonly EnrichedEvent[];
    deleting?: boolean;
    /** Refus (serveur ou action) affiché dans la modale, sans la fermer. */
    errorMessage?: string | null;
    onConfirm: () => void;
    onCancel: () => void;
  }

  let {
    isOpen,
    recipeTitle,
    referencingEvents,
    deleting = false,
    errorMessage = null,
    onConfirm,
    onCancel,
  }: Props = $props();

  const blocked = $derived(referencingEvents.length > 0);
</script>

<ModalContainer {isOpen} onClose={onCancel} maxWidth="sm">
  <ModalHeader title="Supprimer cette recette ?" onClose={onCancel} />

  <ModalContent>
    <div class="space-y-4">
      {#if blocked}
        <div
          class="alert alert-soft alert-warning max-md:alert-vertical text-sm"
        >
          <TriangleAlert class="h-5 w-5 shrink-0" />
          <span>
            La recette « {recipeTitle} » est utilisée dans le menu
            {referencingEvents.length === 1
              ? "d'un événement en cours ou à venir"
              : `de ${referencingEvents.length} événements en cours ou à venir`}.
            La suppression sera refusée tant qu'elle y figure : retirez-la
            d'abord des menus concernés.
          </span>
        </div>

        <ul class="space-y-2" data-role="referencing-events">
          {#each referencingEvents as event (event.id)}
            <li
              class="bg-base-200 flex flex-wrap items-baseline justify-between gap-2 rounded-lg px-3 py-2"
              data-event-id={event.id}
            >
              <span class="font-medium">{event.name}</span>
              {#if formatDateRange(event.dateStart, event.dateEnd)}
                <span class="text-base-content/60 text-xs">
                  {formatDateRange(event.dateStart, event.dateEnd)}
                </span>
              {/if}
            </li>
          {/each}
        </ul>
      {:else}
        <div class="alert alert-soft alert-error max-md:alert-vertical text-sm">
          <AlertCircle class="h-5 w-5 shrink-0" />
          <span>
            La suppression est définitive. Les versions alternatives créées à
            partir de cette recette ne seront pas supprimées.
          </span>
        </div>
      {/if}

      {#if errorMessage}
        <div class="alert alert-error text-sm" data-role="delete-error">
          <AlertCircle class="h-5 w-5 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      {/if}
    </div>
  </ModalContent>

  <ModalFooter>
    <button class="btn btn-ghost" onclick={onCancel} disabled={deleting}>
      Annuler
    </button>
    <button
      class="btn btn-error"
      onclick={onConfirm}
      disabled={deleting}
      data-action="confirm-delete"
    >
      {#if deleting}
        <span class="loading loading-xs loading-spinner"></span>
      {:else}
        <Trash2 class="size-4" aria-hidden="true" />
      {/if}
      Supprimer la recette
    </button>
  </ModalFooter>
</ModalContainer>

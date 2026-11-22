<script lang="ts">
  /**
   * Encart de contexte event de l'éditeur : dit ce que le Save fera du lien
   * entre la recette et l'event d'origine (`?event=`).
   *
   * Affiché uniquement pour un événement vivant (`isEventLiveOrUpcoming`) et
   * une recette liée, dans le brouillon ou en persisté. Cinq états, dont
   * l'avertissement « lié sans menu » — un retrait de menu ne révoque pas le
   * droit, la révocation reste explicite dans le formulaire.
   */
  import { Info, TriangleAlert } from "@lucide/svelte";
  import type { EnrichedEvent } from "$lib/types/events.d";
  import { eventMenuReferencesRecipe } from "$lib/recipes/recipe-event-sharing";
  import { isEventLiveOrUpcoming } from "$lib/utils/events.utils";

  interface Props {
    /** Event d'origine (`?event=`), résolu ou null. */
    eventContext: EnrichedEvent | null;
    recipeId: string;
    /** `eventIds` du record chargé : la référence du bail et du retrait. */
    persistedEventIds: readonly string[] | null;
    /** `eventIds` du brouillon en cours. */
    draftEventIds: readonly string[] | null;
    /** Seul l'auteur gère les droits ; les autres consultent. */
    isAuthor: boolean;
  }

  let {
    eventContext,
    recipeId,
    persistedEventIds,
    draftEventIds,
    isAuthor,
  }: Props = $props();

  const linkedPersisted = $derived(
    !!eventContext && (persistedEventIds ?? []).includes(eventContext.id),
  );
  const linkedDraft = $derived(
    !!eventContext && (draftEventIds ?? []).includes(eventContext.id),
  );
  const inMenu = $derived(
    !!eventContext && eventMenuReferencesRecipe(eventContext, recipeId),
  );

  const state = $derived.by(() => {
    if (!eventContext || !isEventLiveOrUpcoming(eventContext)) return null;
    if (!linkedPersisted && !linkedDraft) return null;
    if (linkedPersisted && linkedDraft) {
      return inMenu ? "in-menu" : "linked-without-menu";
    }
    if (!linkedPersisted && linkedDraft) return "draft-add";
    return "draft-remove";
  });

  const message = $derived.by(() => {
    const name = eventContext?.name ?? "cet événement";
    if (state === "in-menu") {
      return `Au menu de ${name}. Les personnes invitées à ${name} peuvent modifier cette recette.`;
    }
    if (state === "linked-without-menu") {
      return `La recette n'est plus au menu de ${name}. Le droit d'édition reste actif ; retirez le lien si ce n'est plus voulu.`;
    }
    if (state === "draft-add") {
      return `Le partage avec ${name} sera appliqué à l'enregistrement. La recette sera aussi ajoutée au menu.`;
    }
    return `Le retrait du partage avec ${name} sera appliqué à l'enregistrement. L'entrée de menu reste.`;
  });

  const warning = $derived(state === "linked-without-menu");

  function goToSharing(event: MouseEvent): void {
    const target = document.getElementById("recipe-sharing");
    if (!target) return;
    event.preventDefault();
    const reduceMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    target.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start",
    });
  }
</script>

{#if state}
  <section
    class="rounded-box border-line bg-base-100/80 border p-4 shadow-sm print:hidden"
    data-role="event-context-band"
    data-state={state}
  >
    <div class="flex items-start gap-3">
      {#if warning}
        <TriangleAlert class="text-warning mt-0.5 size-4 shrink-0" />
      {:else}
        <Info class="text-info mt-0.5 size-4 shrink-0" />
      {/if}
      <div class="flex-1 space-y-2">
        <p class="text-sm" data-role="event-context-message">{message}</p>
        <a
          class="btn btn-ghost btn-primary btn-sm w-fit"
          href="#recipe-sharing"
          onclick={goToSharing}
          data-action="sharing-anchor"
        >
          {isAuthor ? "Gérer les droits" : "Voir les droits"}
        </a>
      </div>
    </div>
  </section>
{/if}

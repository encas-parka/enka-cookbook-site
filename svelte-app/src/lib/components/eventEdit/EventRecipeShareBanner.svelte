<script lang="ts">
  /**
   * Bannière de création contextualisée (P1) : rappelle l'événement d'origine
   * et porte l'option de partage, pré-cochée et désactivable. L'appelant décide
   * de la conséquence (lien de la recette et entrée de menu).
   */
  import { CalendarDays } from "@lucide/svelte";

  interface Props {
    /** Événement qui portera la recette et son droit d'édition. */
    eventId: string;
    eventName: string;
    /** Option de partage — pré-cochée par défaut. */
    checked?: boolean;
  }

  let { eventId, eventName, checked = $bindable(true) }: Props = $props();
</script>

<div
  class="card border-primary/30 bg-primary/5 border shadow-sm print:hidden"
  data-role="event-share-banner"
  data-event={eventId}
>
  <div class="card-body gap-3 p-4">
    <div class="flex items-center gap-2">
      <CalendarDays class="text-primary size-5 shrink-0" aria-hidden="true" />
      <p class="font-medium">
        Recette pour <span class="text-primary">{eventName}</span>
      </p>
    </div>

    <label class="flex cursor-pointer items-start gap-3">
      <input
        type="checkbox"
        class="checkbox checkbox-primary checkbox-sm mt-0.5"
        bind:checked
        data-action="share-with-event"
      />
      <span class="text-sm">
        Les participants de cet événement pourront modifier cette recette.
        <span class="text-base-content/60 block text-xs">
          La recette sera aussi ajoutée à l'événement, sans date. Décochez pour
          créer une recette séparée.
        </span>
      </span>
    </label>
  </div>
</div>

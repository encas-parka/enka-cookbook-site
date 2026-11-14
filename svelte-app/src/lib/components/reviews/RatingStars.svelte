<script lang="ts">
  import { Star } from "@lucide/svelte";

  interface Props {
    /** Note affichée (0 à 5) ; une moyenne en lecture seule peut être décimale. */
    value: number;
    /** Affichage seul : aucune interaction, étoiles arrondies. */
    readonly?: boolean;
    /** Verrouille les boutons pendant une écriture. */
    disabled?: boolean;
    /** Taille des icônes en pixels. */
    size?: number;
    /** Libellé accessible de l'affichage lecture seule (défaut dérivé). */
    label?: string;
    /** Appelé avec la note choisie ; re-cliquer la note courante remet 0. */
    onchange?: (value: number) => void;
  }

  let {
    value,
    readonly = false,
    disabled = false,
    size = 20,
    label,
    onchange,
  }: Props = $props();

  const interactive = $derived(!readonly && onchange !== undefined);
  const filledStars = $derived(readonly ? Math.round(value) : value);

  /** Une décimale pour une moyenne, entier pour une note d'avis. */
  function formatRating(rating: number): string {
    return Number.isInteger(rating)
      ? String(rating)
      : rating.toFixed(1).replace(".", ",");
  }

  const displayLabel = $derived(label ?? `Note : ${formatRating(value)} sur 5`);

  function select(rating: number): void {
    onchange?.(rating === value ? 0 : rating);
  }
</script>

{#if interactive}
  <div
    class="flex flex-wrap items-center gap-1"
    role="group"
    aria-label="Votre note"
  >
    {#each [1, 2, 3, 4, 5] as rating (rating)}
      <button
        type="button"
        class="btn btn-ghost btn-square btn-sm"
        data-rating={rating}
        aria-label={`${rating} étoile${rating > 1 ? "s" : ""}`}
        aria-pressed={value === rating}
        {disabled}
        onclick={() => select(rating)}
      >
        <Star
          {size}
          class={rating <= value
            ? "text-warning fill-current"
            : "text-base-content/30"}
        />
      </button>
    {/each}
    {#if value > 0}
      <button
        type="button"
        class="btn btn-ghost btn-xs ms-1"
        data-action="clear-rating"
        {disabled}
        onclick={() => onchange?.(0)}
      >
        Sans note
      </button>
    {/if}
  </div>
{:else}
  <span
    class="inline-flex items-center gap-0.5"
    role="img"
    aria-label={displayLabel}
  >
    {#each [1, 2, 3, 4, 5] as rating (rating)}
      <Star
        {size}
        class={rating <= filledStars
          ? "text-warning fill-current"
          : "text-base-content/20"}
      />
    {/each}
  </span>
{/if}

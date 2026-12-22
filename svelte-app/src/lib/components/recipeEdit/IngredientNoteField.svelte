<script lang="ts">
  import { NOTE_MAX_LENGTH } from "./ingredient-fields";

  interface Props {
    comment: string;
    /** Nom de l'ingrédient, porté par le libellé accessible du champ. */
    name: string;
    disabled?: boolean;
    /** Focus du champ au montage (éditeur de note déplié dans la carte). */
    autofocus?: boolean;
    /** Échap dans la saisie : la carte referme l'éditeur (Échap reste à la modale sinon). */
    onEscape?: () => void;
    /** Entrée dans la saisie (modale d'ajout : valider). */
    onEnter?: () => void;
  }

  let {
    comment = $bindable(),
    name,
    disabled = false,
    autofocus = false,
    onEscape,
    onEnter,
  }: Props = $props();

  const hintId = $props.id();
  const noteTooLong = $derived(comment.length >= NOTE_MAX_LENGTH);

  function focusInput(node: HTMLInputElement) {
    if (autofocus) node.focus();
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === "Escape" && onEscape) {
      event.stopPropagation();
      onEscape();
      return;
    }
    if (
      event.key !== "Enter" ||
      event.defaultPrevented ||
      event.isComposing ||
      !onEnter
    ) {
      return;
    }
    event.preventDefault();
    onEnter();
  }
</script>

<div class="space-y-1">
  <label class={["input input-sm w-full", { "input-warning": noteTooLong }]}>
    <span class="label">Note</span>
    <input
      type="text"
      {@attach focusInput}
      bind:value={comment}
      placeholder="Ex: pour la sauce..."
      maxlength={NOTE_MAX_LENGTH}
      aria-label={`Note pour ${name}`}
      aria-describedby={noteTooLong ? hintId : undefined}
      onkeydown={handleKeydown}
      {disabled}
    />
  </label>
  {#if noteTooLong}
    <p id={hintId} class="text-warning text-xs" role="status">
      C'est trop long, indique-le en prépa.
    </p>
  {/if}
</div>

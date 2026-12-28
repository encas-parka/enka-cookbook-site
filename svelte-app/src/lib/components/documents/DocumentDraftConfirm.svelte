<script lang="ts">
  /**
   * Confirmation inline d'abandon d'un brouillon, partagée par l'éditeur et
   * le créateur du panneau : rester sur le formulaire ou quitter sans
   * sauvegarder.
   */
  interface Props {
    message: string;
    stayLabel: string;
    onStay: () => void;
    onLeave: () => void;
  }

  let { message, stayLabel, onStay, onLeave }: Props = $props();
</script>

<div
  class="alert alert-warning alert-soft max-md:alert-vertical m-3 mb-0 flex-col items-start gap-2"
  role="alertdialog"
  aria-label="Quitter sans enregistrer"
>
  <span class="text-sm">{message}</span>
  <div class="flex flex-wrap gap-2">
    <button class="btn btn-sm btn-outline max-md:btn-block" onclick={onStay}>
      {stayLabel}
    </button>
    <button class="btn btn-warning btn-sm max-md:btn-block" onclick={onLeave}>
      Quitter sans sauvegarder
    </button>
  </div>
</div>

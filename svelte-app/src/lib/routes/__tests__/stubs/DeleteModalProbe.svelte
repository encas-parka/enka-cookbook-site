<script lang="ts">
  /**
   * Sonde de modale de suppression pour les tests de cycle de vie du verrou.
   * Expose le seul chemin de confirmation dont le contrat (end() avant delete)
   * est testé ; la presentation reelle de la modale est hors perimetre.
   */
  interface Props {
    isOpen?: boolean;
    onConfirm?: () => void | Promise<void>;
  }

  let { isOpen = false, onConfirm }: Props = $props();
</script>

{#if isOpen}
  <button data-testid="delete-confirm" onclick={() => onConfirm?.()}>
    Confirmer la suppression
  </button>
{/if}

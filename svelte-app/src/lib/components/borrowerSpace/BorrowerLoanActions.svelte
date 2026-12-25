<script lang="ts">
  /**
   * Actions d'un prêt dans l'Espace emprunteur : « Modifier » et « Annuler »
   * visibles selon la politique emprunteur (fenêtres et statut d'accès) et
   * « Déclarer le retour » quand le réglage `allowBorrowerReturn` de l'équipe
   * est actif et le prêt `accepted` non retourné, avec édition en place
   * (`BorrowerLoanEditForm`), formulaire de retour (`BorrowerLoanReturnForm`)
   * et confirmation d'annulation.
   *
   * Chaque geste appelle `allowWrite()` avant tout appel réseau ; l'annulation
   * porte un `entryId` stable pour la même tentative (rejeu idempotent) ; les
   * refus serveur sont affichés inline. Un succès recharge l'espace via
   * `onChanged`.
   */
  import { AlertCircle } from "@lucide/svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import BorrowerLoanEditForm from "$lib/components/borrowerSpace/BorrowerLoanEditForm.svelte";
  import BorrowerLoanReturnForm from "$lib/components/borrowerSpace/BorrowerLoanReturnForm.svelte";
  import {
    cancelBorrowerLoan,
    type BorrowerSpaceCatalogueItem,
    type BorrowerSpaceLoan,
  } from "$lib/services/pb-borrowers-space";
  import {
    describeActionError,
    responseMessageOf,
  } from "$lib/utils/sync-error-messages";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { newPbId } from "$lib/utils/pb-id";
  import {
    canReturnBorrowerLoan,
    getBorrowerLoanPolicy,
    type BorrowerAccessStatus,
  } from "$lib/utils/borrower-loan-policy";

  interface Props {
    loan: BorrowerSpaceLoan;
    borrowerStatus: BorrowerAccessStatus;
    catalogue?: BorrowerSpaceCatalogueItem[] | null;
    allowBorrowerReturn?: boolean;
    now?: Date;
    onChanged?: (loan: BorrowerSpaceLoan) => void | Promise<void>;
  }

  let {
    loan,
    borrowerStatus,
    catalogue = null,
    allowBorrowerReturn = false,
    now,
    onChanged,
  }: Props = $props();

  let editing = $state(false);
  let returning = $state(false);
  let confirmCancelOpen = $state(false);
  let canceling = $state(false);
  let cancelError = $state("");
  let cancelEntryId = "";

  const policy = $derived(
    getBorrowerLoanPolicy(loan, borrowerStatus, now ?? new Date()),
  );
  const canReturn = $derived(canReturnBorrowerLoan(loan, allowBorrowerReturn));

  async function handleSaved(updated: BorrowerSpaceLoan): Promise<void> {
    editing = false;
    await onChanged?.(updated);
  }

  async function handleReturnSaved(updated: BorrowerSpaceLoan): Promise<void> {
    returning = false;
    await onChanged?.(updated);
  }

  async function handleConfirmCancel(): Promise<void> {
    if (canceling) return;
    if (!allowWrite()) return;
    canceling = true;
    cancelError = "";
    if (!cancelEntryId) cancelEntryId = newPbId();
    const wasAsked = loan.status === "asked";
    try {
      const updated = await cancelBorrowerLoan(loan.id, {
        entryId: cancelEntryId,
      });
      confirmCancelOpen = false;
      toastService.success(wasAsked ? "Demande annulée" : "Emprunt annulé");
      await onChanged?.(updated);
    } catch (err) {
      cancelError = responseMessageOf(err) ?? describeActionError(err);
      confirmCancelOpen = false;
    } finally {
      canceling = false;
    }
  }
</script>

<div class="mt-2 space-y-2" data-role="borrower-loan-actions">
  {#if policy.canEditAny || policy.canCancel || canReturn}
    <div class="flex flex-wrap gap-2">
      {#if policy.canEditAny}
        <button
          type="button"
          class="btn btn-ghost btn-xs"
          data-action="borrower-loan-edit"
          disabled={canceling}
          onclick={() => (editing = !editing)}
        >
          {editing ? "Fermer" : "Modifier"}
        </button>
      {/if}
      {#if policy.canCancel}
        <button
          type="button"
          class="btn btn-error btn-outline btn-xs"
          data-action="borrower-loan-cancel"
          disabled={canceling}
          onclick={() => {
            cancelError = "";
            confirmCancelOpen = true;
          }}
        >
          Annuler
        </button>
      {/if}
      {#if canReturn}
        <button
          type="button"
          class="btn btn-primary btn-outline btn-xs"
          data-action="borrower-loan-return"
          disabled={canceling}
          onclick={() => (returning = !returning)}
        >
          {returning ? "Fermer" : "Déclarer le retour"}
        </button>
      {/if}
    </div>
  {/if}

  {#if editing && policy.canEditAny}
    <BorrowerLoanEditForm
      {loan}
      {policy}
      {catalogue}
      onClose={() => (editing = false)}
      onSaved={handleSaved}
    />
  {/if}

  {#if returning && canReturn}
    <BorrowerLoanReturnForm
      {loan}
      onClose={() => (returning = false)}
      onSaved={handleReturnSaved}
    />
  {/if}

  {#if cancelError}
    <p
      class="alert alert-error alert-soft text-sm"
      role="alert"
      data-role="borrower-cancel-error"
    >
      <AlertCircle class="shrink-0" size={16} />
      <span>{cancelError}</span>
    </p>
  {/if}
</div>

<ConfirmModal
  isOpen={confirmCancelOpen}
  title="Annuler l'emprunt"
  message={loan.status === "asked"
    ? "Confirmer l'annulation de cette demande d'emprunt ?"
    : "Confirmer l'annulation de cet emprunt ?"}
  variant="danger"
  confirmLabel="Annuler l'emprunt"
  cancelLabel="Retour"
  onConfirm={() => void handleConfirmCancel()}
  onCancel={() => (confirmCancelOpen = false)}
/>

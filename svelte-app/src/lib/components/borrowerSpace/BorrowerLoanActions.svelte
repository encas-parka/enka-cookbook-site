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
   * porte un `entryId` stable pour la même tentative (rejeu idempotent). Les
   * échecs d'action passent par `reportActionError` (message métier du serveur
   * via `responseMessageOf`, sinon classification d'action) : toast + message
   * rendu inline. Fermer une édition au brouillon sale demande confirmation
   * (`ConfirmModal` warning) ; un brouillon propre replie directement. Un
   * succès replie sans confirmation et recharge l'espace via `onChanged`.
   */
  import { AlertCircle } from "@lucide/svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import BorrowerLoanEditForm from "$lib/components/borrowerSpace/BorrowerLoanEditForm.svelte";
  import BorrowerLoanReturnForm from "$lib/components/borrowerSpace/BorrowerLoanReturnForm.svelte";
  import {
    cancelBorrowerLoan,
    type BorrowerSpaceCatalogueItem,
    type BorrowerSpaceEvent,
    type BorrowerSpaceLoan,
  } from "$lib/services/pb-borrowers-space";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { responseMessageOf } from "$lib/utils/sync-error-messages";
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
    /** Événements liables de l'espace (`space.events`), transmis à l'édition. */
    events?: BorrowerSpaceEvent[];
    catalogue?: BorrowerSpaceCatalogueItem[] | null;
    allowBorrowerReturn?: boolean;
    now?: Date;
    onChanged?: (loan: BorrowerSpaceLoan) => void | Promise<void>;
  }

  let {
    loan,
    borrowerStatus,
    events = [],
    catalogue = null,
    allowBorrowerReturn = false,
    now,
    onChanged,
  }: Props = $props();

  let editing = $state(false);
  let returning = $state(false);
  let editDirty = $state(false);
  let returnDirty = $state(false);
  let confirmCloseEdit = $state(false);
  let confirmCloseReturn = $state(false);
  let confirmCancelOpen = $state(false);
  let canceling = $state(false);
  let cancelError = $state("");
  let cancelEntryId = "";

  const policy = $derived(
    getBorrowerLoanPolicy(loan, borrowerStatus, now ?? new Date()),
  );
  const canReturn = $derived(canReturnBorrowerLoan(loan, allowBorrowerReturn));

  // Repli subi (canon EventEditPage) : droits perdus ou retour désactivé —
  // l'état d'édition se vide sans écriture.
  $effect(() => {
    if (editing && !policy.canEditAny) {
      editing = false;
      editDirty = false;
      confirmCloseEdit = false;
    }
  });
  $effect(() => {
    if (returning && !canReturn) {
      returning = false;
      returnDirty = false;
      confirmCloseReturn = false;
    }
  });

  function requestEditClose(): void {
    if (editDirty) {
      confirmCloseEdit = true;
      return;
    }
    editing = false;
    editDirty = false;
  }

  function handleEditToggle(): void {
    if (!editing) {
      editing = true;
      return;
    }
    requestEditClose();
  }

  function confirmEditClose(): void {
    confirmCloseEdit = false;
    editing = false;
    editDirty = false;
  }

  function requestReturnClose(): void {
    if (returnDirty) {
      confirmCloseReturn = true;
      return;
    }
    returning = false;
    returnDirty = false;
  }

  function handleReturnToggle(): void {
    if (!returning) {
      returning = true;
      return;
    }
    requestReturnClose();
  }

  function confirmReturnClose(): void {
    confirmCloseReturn = false;
    returning = false;
    returnDirty = false;
  }

  async function handleSaved(updated: BorrowerSpaceLoan): Promise<void> {
    editing = false;
    editDirty = false;
    await onChanged?.(updated);
  }

  async function handleReturnSaved(updated: BorrowerSpaceLoan): Promise<void> {
    returning = false;
    returnDirty = false;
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
      cancelError = reportActionError(err, {
        resolveDomainMessage: (e) => responseMessageOf(e),
        context: "BorrowerLoanActions.cancel",
      });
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
          onclick={handleEditToggle}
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
          onclick={handleReturnToggle}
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
      {events}
      {catalogue}
      bind:dirty={editDirty}
      onClose={requestEditClose}
      onSaved={handleSaved}
    />
  {/if}

  {#if returning && canReturn}
    <BorrowerLoanReturnForm
      {loan}
      bind:dirty={returnDirty}
      onClose={requestReturnClose}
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

<ConfirmModal
  isOpen={confirmCloseEdit}
  title="Modifications non enregistrées"
  message="Vos modifications non enregistrées seront perdues. Voulez-vous vraiment fermer ?"
  variant="warning"
  confirmLabel="Fermer sans enregistrer"
  cancelLabel="Continuer l'édition"
  onConfirm={confirmEditClose}
  onCancel={() => (confirmCloseEdit = false)}
/>

<ConfirmModal
  isOpen={confirmCloseReturn}
  title="Déclaration de retour non enregistrée"
  message="Votre déclaration de retour non enregistrée sera perdue. Voulez-vous vraiment fermer ?"
  variant="warning"
  confirmLabel="Fermer sans enregistrer"
  cancelLabel="Continuer l'édition"
  onConfirm={confirmReturnClose}
  onCancel={() => (confirmCloseReturn = false)}
/>

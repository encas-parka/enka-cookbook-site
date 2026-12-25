<script lang="ts">
  /**
   * Formulaire de déclaration de retour d'un prêt de l'Espace emprunteur :
   * quantités manquantes (`lost`) et à réparer (`broken`) bornées par item
   * (somme ≤ quantité prêtée) et note de retour ≤ 500 caractères.
   *
   * Le geste appelle `allowWrite()` avant toute validation ou appel réseau,
   * porte un `entryId` stable tant que le payload soumis ne change pas
   * (rejeu idempotent). Les échecs d'action passent par `reportActionError`
   * (message métier du serveur via `responseMessageOf`, sinon classification
   * d'action) : toast + message rendu inline. Les refus de validation locale
   * gardent leurs messages propres, sans toast. Le brouillon (`dirty`) est
   * remonté au parent, qui porte la garde de fermeture.
   */
  import { untrack } from "svelte";
  import { AlertCircle, LoaderCircle } from "@lucide/svelte";
  import { selectOnFocus } from "$lib/attachments/selectOnFocus.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import {
    returnBorrowerLoan,
    type BorrowerLoanReturnItemInput,
    type BorrowerSpaceLoan,
  } from "$lib/services/pb-borrowers-space";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { responseMessageOf } from "$lib/utils/sync-error-messages";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { newPbId } from "$lib/utils/pb-id";

  interface Props {
    loan: BorrowerSpaceLoan;
    onSaved?: (loan: BorrowerSpaceLoan) => void | Promise<void>;
    onClose?: () => void;
    /** Brouillon modifié — remonté au parent, qui porte la garde de fermeture. */
    dirty?: boolean;
  }

  interface Declaration {
    lostQuantity: number;
    brokenQuantity: number;
  }

  let { loan, onSaved, onClose, dirty = $bindable(false) }: Props = $props();

  const RETURN_NOTES_MAX_LENGTH = 500;

  let declarations = $state<Record<string, Declaration>>(
    untrack(() =>
      Object.fromEntries(
        loan.materiels.map((item) => [
          item.materielId,
          { lostQuantity: 0, brokenQuantity: 0 },
        ]),
      ),
    ),
  );
  let returnNotes = $state("");
  let errorMsg = $state("");
  let submitting = $state(false);
  let entryId = newPbId();
  let lastPayloadKey = "";

  // État initial zéro/vide = brouillon propre.
  const isDirty = $derived(
    returnNotes.trim() !== "" ||
      loan.materiels.some((item) => {
        const decl = declarationOf(item.materielId);
        return decl.lostQuantity > 0 || decl.brokenQuantity > 0;
      }),
  );

  $effect(() => {
    dirty = isDirty;
  });

  function declarationOf(materielId: string): Declaration {
    return declarations[materielId] ?? { lostQuantity: 0, brokenQuantity: 0 };
  }

  function resetDraft(): void {
    for (const item of loan.materiels) {
      declarations[item.materielId] = { lostQuantity: 0, brokenQuantity: 0 };
    }
    returnNotes = "";
  }

  function maxFor(
    item: { materielId: string; quantity: number },
    kind: "lost" | "broken",
  ): number {
    const decl = declarationOf(item.materielId);
    const other = kind === "lost" ? decl.brokenQuantity : decl.lostQuantity;
    return Math.max(0, item.quantity - other);
  }

  function setQuantity(
    materielId: string,
    kind: "lost" | "broken",
    raw: string,
  ): void {
    errorMsg = "";
    const parsed = Number(raw);
    const base = Number.isFinite(parsed) ? Math.trunc(parsed) : 0;
    const current = declarationOf(materielId);
    const other =
      kind === "lost" ? current.brokenQuantity : current.lostQuantity;
    const item = loan.materiels.find(
      (entry) => entry.materielId === materielId,
    );
    const quantity = item ? item.quantity : 0;
    const capped = Math.min(Math.max(0, base), Math.max(0, quantity - other));
    if (kind === "lost") {
      declarations[materielId] = { ...current, lostQuantity: capped };
    } else {
      declarations[materielId] = { ...current, brokenQuantity: capped };
    }
  }

  function buildItems(): BorrowerLoanReturnItemInput[] {
    const out: BorrowerLoanReturnItemInput[] = [];
    for (const item of loan.materiels) {
      const decl = declarationOf(item.materielId);
      if (
        !Number.isInteger(decl.lostQuantity) ||
        decl.lostQuantity < 0 ||
        !Number.isInteger(decl.brokenQuantity) ||
        decl.brokenQuantity < 0
      ) {
        throw new Error(
          `Quantité déclarée invalide pour ${item.materielName}.`,
        );
      }
      if (decl.lostQuantity + decl.brokenQuantity > item.quantity) {
        throw new Error(
          `Quantité déclarée supérieure à la quantité prêtée pour ${item.materielName}.`,
        );
      }
      out.push({
        materielId: item.materielId,
        lostQuantity: decl.lostQuantity,
        brokenQuantity: decl.brokenQuantity,
      });
    }
    return out;
  }

  async function handleSubmit(): Promise<void> {
    if (submitting) return;
    if (!allowWrite()) return;
    errorMsg = "";

    let items: BorrowerLoanReturnItemInput[];
    try {
      if (Array.from(returnNotes).length > RETURN_NOTES_MAX_LENGTH) {
        throw new Error("Note de retour trop longue (500 caractères maximum).");
      }
      items = buildItems();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
      return;
    }

    const trimmedNotes = returnNotes.trim();
    const payload = { items, returnNotes: trimmedNotes };
    const payloadKey = JSON.stringify(payload);
    if (payloadKey !== lastPayloadKey) {
      entryId = newPbId();
      lastPayloadKey = payloadKey;
    }

    submitting = true;
    try {
      const updated = await returnBorrowerLoan(loan.id, {
        entryId,
        items,
        returnNotes: trimmedNotes,
      });
      toastService.success("Retour déclaré");
      resetDraft();
      await onSaved?.(updated);
    } catch (err) {
      errorMsg = reportActionError(err, {
        resolveDomainMessage: (e) => responseMessageOf(e),
        context: "BorrowerLoanReturnForm.submit",
      });
    } finally {
      submitting = false;
    }
  }
</script>

<form
  class="border-line rounded-box mt-2 space-y-2 border p-2"
  data-role="borrower-return-form"
  onsubmit={(event) => {
    event.preventDefault();
    void handleSubmit();
  }}
>
  <ul class="space-y-1">
    {#each loan.materiels as item (item.materielId)}
      <li
        class="flex flex-wrap items-center gap-2 text-sm"
        data-role="borrower-return-item"
        data-materiel-id={item.materielId}
      >
        <span class="min-w-0 flex-1 truncate">
          {item.materielName}
          <span class="text-base-content/60">×{item.quantity}</span>
        </span>
        <label class="input input-sm w-24">
          <span class="label">Manquants</span>
          <input
            type="number"
            class="grow"
            aria-label={`Manquants pour ${item.materielName}`}
            data-role="borrower-return-lost"
            min="0"
            max={maxFor(item, "lost")}
            step="1"
            value={declarationOf(item.materielId).lostQuantity}
            disabled={submitting}
            {@attach selectOnFocus}
            oninput={(event) => {
              const el = event.currentTarget as HTMLInputElement;
              setQuantity(item.materielId, "lost", el.value);
              el.value = String(declarationOf(item.materielId).lostQuantity);
            }}
          />
        </label>
        <label class="input input-sm w-24">
          <span class="label">À réparer</span>
          <input
            type="number"
            class="grow"
            aria-label={`À réparer pour ${item.materielName}`}
            data-role="borrower-return-broken"
            min="0"
            max={maxFor(item, "broken")}
            step="1"
            value={declarationOf(item.materielId).brokenQuantity}
            disabled={submitting}
            {@attach selectOnFocus}
            oninput={(event) => {
              const el = event.currentTarget as HTMLInputElement;
              setQuantity(item.materielId, "broken", el.value);
              el.value = String(declarationOf(item.materielId).brokenQuantity);
            }}
          />
        </label>
      </li>
    {/each}
  </ul>

  <label class="block">
    <span class="text-sm">Note de retour (optionnel)</span>
    <textarea
      class="textarea textarea-sm mt-1 w-full"
      rows="2"
      aria-label="Note de retour"
      data-role="borrower-return-notes"
      maxlength={RETURN_NOTES_MAX_LENGTH}
      value={returnNotes}
      disabled={submitting}
      oninput={(event) => {
        returnNotes = (event.currentTarget as HTMLTextAreaElement).value;
        errorMsg = "";
      }}></textarea>
  </label>

  {#if errorMsg}
    <p
      class="alert alert-error alert-soft text-sm"
      role="alert"
      data-role="borrower-return-error"
    >
      <AlertCircle class="shrink-0" size={16} />
      <span>{errorMsg}</span>
    </p>
  {/if}

  <div class="flex gap-2">
    <button
      type="submit"
      class="btn btn-primary btn-sm flex-1"
      data-action="borrower-return-submit"
      disabled={submitting}
    >
      {#if submitting}
        <LoaderCircle class="animate-spin" size={16} />
        Enregistrement…
      {:else}
        Déclarer le retour
      {/if}
    </button>
    <button
      type="button"
      class="btn btn-ghost btn-sm"
      data-action="borrower-return-close"
      disabled={submitting}
      onclick={() => onClose?.()}
    >
      Fermer
    </button>
  </div>
</form>

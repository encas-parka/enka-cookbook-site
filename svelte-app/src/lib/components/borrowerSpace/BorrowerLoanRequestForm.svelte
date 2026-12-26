<script lang="ts">
  /**
   * Formulaire de Demande d'emprunt de l'Espace emprunteur : période
   * (`startDate < endDate`, jours calendaires valides), événement lié
   * facultatif (sélecteur alimenté par les événements liables de l'espace,
   * défaut « aucun événement »), matériels du catalogue avec leur
   * disponibilité sur la période, quantités bornées par `available` côté UI
   * seulement, note ≤ 500.
   *
   * Le dépôt passe par le service direct `createBorrowerLoanRequest`
   * (endpoint collection `materiel_loan`, hors store de sync) ; la garde
   * d'écriture hors ligne `allowWrite()` est appelée en tête du geste, avant
   * toute validation ou appel réseau. Les échecs d'action passent par
   * `reportActionError` (message métier du serveur via `responseMessageOf`,
   * sinon classification d'action) : toast + message rendu inline. Les refus
   * de validation locale gardent leurs messages propres, sans toast.
   */
  import { AlertCircle, Calendar, LoaderCircle, Package } from "@lucide/svelte";
  import { selectOnFocus } from "$lib/attachments/selectOnFocus.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import {
    createBorrowerLoanRequest,
    NOTES_MAX_LENGTH,
    type BorrowerSpaceCatalogueItem,
    type BorrowerSpaceEvent,
    type BorrowerSpaceLoan,
  } from "$lib/services/pb-borrowers-space";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { responseMessageOf } from "$lib/utils/sync-error-messages";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { isValidInputDay } from "$lib/utils/date-helpers";

  interface Props {
    teamId: string;
    /** Événements liables de l'espace (`space.events`, statut `active`). */
    events?: BorrowerSpaceEvent[];
    /** Catalogue disponible sur la période choisie ; `null` si période absente/invalide. */
    catalogue: BorrowerSpaceCatalogueItem[] | null;
    catalogueLoading?: boolean;
    /** Prévenu à chaque changement de date (même partiel) pour recharger la disponibilité. */
    onPeriodChange?: (startDate: string, endDate: string) => void;
    /** Appelé après création réussie de la demande. */
    onCreated?: (loan: BorrowerSpaceLoan) => void | Promise<void>;
  }

  let {
    teamId,
    events = [],
    catalogue,
    catalogueLoading = false,
    onPeriodChange,
    onCreated,
  }: Props = $props();

  let startDate = $state("");
  let endDate = $state("");
  let eventId = $state("");
  let notes = $state("");
  let quantities = $state<Record<string, number>>({});
  let errorMsg = $state("");
  let submitting = $state(false);

  const periodValid = $derived(
    isValidInputDay(startDate) &&
      isValidInputDay(endDate) &&
      startDate < endDate,
  );

  /** Disponibilité affichable : seulement pour une période valide. */
  const visibleCatalogue = $derived(
    periodValid && catalogue !== null ? catalogue : null,
  );

  const selectedQuantities = $derived.by(() => {
    if (visibleCatalogue === null) return [];
    return visibleCatalogue
      .map((item) => ({ item, quantity: quantities[item.id] ?? 0 }))
      .filter(({ quantity }) => Number.isFinite(quantity) && quantity > 0);
  });

  const quantitiesValid = $derived(
    selectedQuantities.every(
      ({ item, quantity }) =>
        Number.isInteger(quantity) && quantity <= item.available,
    ),
  );

  const formValid = $derived(
    periodValid &&
      visibleCatalogue !== null &&
      selectedQuantities.length > 0 &&
      quantitiesValid &&
      Array.from(notes).length <= NOTES_MAX_LENGTH,
  );

  function handleDateChange(): void {
    errorMsg = "";
    onPeriodChange?.(startDate, endDate);
  }

  function handleQuantityInput(materielId: string, raw: string): void {
    errorMsg = "";
    const value = Number(raw);
    quantities[materielId] = Number.isFinite(value) ? value : 0;
  }

  async function handleSubmit(): Promise<void> {
    if (submitting) return;
    if (!allowWrite()) return;
    errorMsg = "";

    if (!periodValid) {
      errorMsg = "Choisissez une période valide (début avant fin).";
      return;
    }
    if (visibleCatalogue === null || visibleCatalogue.length === 0) {
      errorMsg = "Aucun matériel disponible pour cette période.";
      return;
    }

    const items: Array<{ materielId: string; quantity: number }> = [];
    for (const item of visibleCatalogue) {
      const quantity = quantities[item.id] ?? 0;
      if (!Number.isFinite(quantity) || quantity <= 0) continue;
      if (!Number.isInteger(quantity)) {
        errorMsg = `Quantité invalide pour ${item.name}.`;
        return;
      }
      if (quantity > item.available) {
        errorMsg = `Quantité demandée supérieure à la disponibilité pour ${item.name}.`;
        return;
      }
      items.push({ materielId: item.id, quantity });
    }
    if (items.length === 0) {
      errorMsg = "Sélectionnez au moins un matériel.";
      return;
    }
    if (Array.from(notes).length > NOTES_MAX_LENGTH) {
      errorMsg = "Note trop longue (500 caractères maximum).";
      return;
    }

    submitting = true;
    try {
      const created = await createBorrowerLoanRequest(teamId, {
        startDate,
        endDate,
        materiels: items,
        notes: notes.trim(),
        ...(eventId ? { eventId } : {}),
      });
      toastService.success("Demande d'emprunt envoyée");
      quantities = {};
      notes = "";
      await onCreated?.(created);
    } catch (err) {
      errorMsg = reportActionError(err, {
        resolveDomainMessage: (e) => responseMessageOf(e),
        context: "BorrowerLoanRequestForm.submit",
      });
    } finally {
      submitting = false;
    }
  }
</script>

<form
  class="space-y-3"
  data-role="borrower-request-form"
  onsubmit={(event) => {
    event.preventDefault();
    void handleSubmit();
  }}
>
  <label class="select w-full">
    <span class="label"><Calendar size={16} /> Événement lié</span>
    <select
      aria-label="Événement lié"
      data-role="borrower-request-event"
      value={eventId}
      disabled={submitting}
      onchange={(event) => {
        eventId = (event.currentTarget as HTMLSelectElement).value;
        errorMsg = "";
      }}
    >
      <option value="">Aucun événement</option>
      {#each events as item (item.id)}
        <option value={item.id}>{item.name}</option>
      {/each}
    </select>
  </label>

  <div class="flex flex-wrap gap-3">
    <label class="input min-w-44 flex-1">
      <span class="label"><Calendar size={16} /> Date de début *</span>
      <input
        type="date"
        class="grow"
        aria-label="Date de début"
        data-role="borrower-request-start"
        value={startDate}
        disabled={submitting}
        oninput={(event) => {
          startDate = (event.currentTarget as HTMLInputElement).value;
          handleDateChange();
        }}
      />
    </label>

    <label class="input min-w-44 flex-1">
      <span class="label"><Calendar size={16} /> Date de fin *</span>
      <input
        type="date"
        class="grow"
        aria-label="Date de fin"
        data-role="borrower-request-end"
        value={endDate}
        min={startDate}
        disabled={submitting}
        oninput={(event) => {
          endDate = (event.currentTarget as HTMLInputElement).value;
          handleDateChange();
        }}
      />
    </label>
  </div>

  {#if catalogueLoading}
    <div
      class="flex items-center gap-2 text-sm"
      data-role="borrower-catalogue-loading"
    >
      <LoaderCircle class="text-primary animate-spin" size={16} />
      <span>Chargement de la disponibilité…</span>
    </div>
  {:else if !periodValid || visibleCatalogue === null}
    <p
      class="text-base-content/60 flex items-start gap-2 text-sm"
      data-role="borrower-catalogue-hint"
    >
      <Calendar class="mt-0.5 shrink-0" size={16} />
      <span>
        Choisissez une période (date de début avant la date de fin) pour voir le
        matériel disponible sur cette période.
      </span>
    </p>
  {:else if visibleCatalogue.length === 0}
    <p
      class="text-base-content/60 text-sm"
      data-role="borrower-catalogue-empty"
    >
      Aucun matériel disponible sur cette période.
    </p>
  {:else}
    <ul class="space-y-2" data-role="borrower-catalogue">
      {#each visibleCatalogue as item (item.id)}
        <li
          class="border-line rounded-box flex flex-wrap items-center gap-2 border p-2"
          data-role="borrower-catalogue-item"
          data-materiel-id={item.id}
          data-available={item.available}
        >
          <span class="flex min-w-0 flex-1 items-center gap-2">
            <Package class="text-base-content/50 shrink-0" size={16} />
            <span class="truncate font-medium">{item.name}</span>
          </span>
          <span class="text-base-content/60 text-sm">
            Disponible : {item.available}
          </span>
          <input
            type="number"
            class="input input-sm w-20"
            aria-label={`Quantité pour ${item.name}`}
            data-role="borrower-catalogue-quantity"
            min="0"
            max={item.available}
            step="1"
            value={quantities[item.id] ?? 0}
            disabled={submitting}
            {@attach selectOnFocus}
            oninput={(event) =>
              handleQuantityInput(
                item.id,
                (event.currentTarget as HTMLInputElement).value,
              )}
          />
        </li>
      {/each}
    </ul>
  {/if}

  <fieldset class="fieldset bg-base-100">
    <legend class="fieldset-legend">Note (optionnel)</legend>
    <textarea
      class="textarea w-full"
      rows="2"
      aria-label="Note"
      data-role="borrower-request-notes"
      maxlength={NOTES_MAX_LENGTH}
      placeholder="Informations utiles au responsable pour traiter votre demande…"
      value={notes}
      disabled={submitting}
      oninput={(event) => {
        notes = (event.currentTarget as HTMLTextAreaElement).value;
        errorMsg = "";
      }}></textarea>
  </fieldset>

  {#if errorMsg}
    <p
      class="alert alert-error alert-soft text-sm"
      role="alert"
      data-role="borrower-request-error"
    >
      <AlertCircle class="shrink-0" size={16} />
      <span>{errorMsg}</span>
    </p>
  {/if}

  <button
    type="submit"
    class="btn btn-primary w-full"
    data-action="borrower-request-submit"
    disabled={submitting || catalogueLoading || !formValid}
  >
    {#if submitting}
      <LoaderCircle class="animate-spin" size={16} />
      Envoi de la demande…
    {:else}
      <Package size={16} />
      Envoyer la demande d'emprunt
    {/if}
  </button>
</form>

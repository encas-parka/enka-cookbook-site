<script lang="ts">
  /**
   * Édition en place d'un prêt de l'Espace emprunteur (dates, matériels,
   * note, événement lié) selon la politique emprunteur : seuls les champs
   * autorisés sont affichés, seuls les champs modifiés sont soumis. Le
   * sélecteur « Événement lié » est alimenté par `events` (événements liables
   * de l'espace) et désactivé hors `policy.canEditEvent` ; un lien courant
   * absent de `events` (événement passé, annulé, archivé ou sans participation
   * de l'appelant) garde une option dans le sélecteur pour ne jamais perdre le
   * lien faute de choix — seule l'option « aucun événement » détache.
   *
   * Disponibilité sur période (garde UI indicative, jamais un contrôle
   * serveur) : la disponibilité du catalogue de l'équipe est chargée pour la
   * période effective du formulaire (dates éditables saisies, sinon dates du
   * prêt) avec le prêt édité exclu (`excludeLoanId`), à l'ouverture et à
   * chaque changement de date. Tous les items (existants et ajoutés depuis le
   * catalogue) sont bornés par cette disponibilité, et un update qui touche
   * `materiels` ou les dates est revalidé sur une lecture fraîche avant
   * envoi : un item au-dessus de la disponibilité (ou absent du catalogue de
   * la période, disponibilité 0) est refusé localement et doit être réduit ou
   * retiré ; un update de `notes` ou `eventId` seuls ne dépend jamais de la
   * disponibilité. Un échec de lecture du catalogue quand la validation est
   * requise bloque la sauvegarde (aucun repli permissif).
   *
   * Le geste appelle `allowWrite()` avant toute validation ou appel réseau,
   * porte un `entryId` stable tant que le payload soumis ne change pas (rejeu
   * idempotent). Les échecs d'action passent par `reportActionError` (message
   * métier du serveur via `responseMessageOf`, sinon classification d'action) :
   * toast + message rendu inline. Les refus de validation locale gardent leurs
   * messages propres, sans toast. Le brouillon (`dirty`) est remonté au parent,
   * qui porte la garde de fermeture.
   */
  import { untrack } from "svelte";
  import { AlertCircle, LoaderCircle } from "@lucide/svelte";
  import { selectOnFocus } from "$lib/attachments/selectOnFocus.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import {
    getBorrowerSpace,
    updateBorrowerLoan,
    NOTES_MAX_LENGTH,
    type BorrowerSpaceCatalogueItem,
    type BorrowerSpaceEvent,
    type BorrowerSpaceLoan,
  } from "$lib/services/pb-borrowers-space";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { responseMessageOf } from "$lib/utils/sync-error-messages";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { isValidInputDay, toInputDate } from "$lib/utils/date-helpers";
  import { newPbId } from "$lib/utils/pb-id";
  import type { BorrowerLoanPolicy } from "$lib/utils/borrower-loan-policy";

  interface Props {
    loan: BorrowerSpaceLoan;
    policy: BorrowerLoanPolicy;
    /** Équipe de l'espace (catalogue et disponibilité). */
    teamId: string;
    /** Événements liables de l'espace (`space.events`, statut `active`). */
    events?: BorrowerSpaceEvent[];
    onSaved?: (loan: BorrowerSpaceLoan) => void | Promise<void>;
    onClose?: () => void;
    /** Brouillon modifié — remonté au parent, qui porte la garde de fermeture. */
    dirty?: boolean;
  }

  let {
    loan,
    policy,
    teamId,
    events = [],
    onSaved,
    onClose,
    dirty = $bindable(false),
  }: Props = $props();

  const AVAILABILITY_LOAD_ERROR =
    "Impossible de vérifier la disponibilité pour cette période. Réessayez.";

  const initial = untrack(() => ({
    start: toInputDate(loan.startDate),
    end: toInputDate(loan.endDate),
    eventId: loan.eventId,
    notes: loan.notes,
    items: loan.materiels.map((item) => ({
      materielId: item.materielId,
      quantity: item.quantity,
    })),
    itemIds: new Set(loan.materiels.map((item) => item.materielId)),
    quantities: (() => {
      const out: Record<string, number> = {};
      for (const item of loan.materiels) out[item.materielId] = item.quantity;
      return out;
    })(),
  }));
  const initialStart = initial.start;
  const initialEnd = initial.end;
  const initialEventId = initial.eventId;
  const initialNotes = initial.notes;
  const initialItems = initial.items;
  const loanItemIds = initial.itemIds;

  function initialQuantities(): Record<string, number> {
    return { ...initial.quantities };
  }

  let startDate = $state(initialStart);
  let endDate = $state(initialEnd);
  let eventId = $state(initialEventId);
  let notes = $state(initialNotes);
  let quantities = $state<Record<string, number>>(initialQuantities());
  let extraQuantities = $state<Record<string, number>>({});
  let errorMsg = $state("");
  let submitting = $state(false);
  let entryId = newPbId();
  let lastPayloadKey = "";

  let availability = $state<Record<string, number>>({});
  let catalogueItems = $state<BorrowerSpaceCatalogueItem[]>([]);
  let availabilityLoading = $state(false);
  let availabilityError = $state(false);
  let availabilitySeq = 0;

  const effectiveStart = $derived(
    policy.canEditStartDate ? startDate : initialStart,
  );
  const effectiveEnd = $derived(policy.canEditEndDate ? endDate : initialEnd);

  function catalogueMap(
    list: BorrowerSpaceCatalogueItem[],
  ): Record<string, number> {
    const out: Record<string, number> = {};
    for (const item of list) out[item.id] = item.available;
    return out;
  }

  function availableFor(materielId: string): number {
    return availability[materielId] ?? 0;
  }

  async function loadAvailability(
    startDay: string,
    endDay: string,
  ): Promise<void> {
    const seq = ++availabilitySeq;
    if (
      !isValidInputDay(startDay) ||
      !isValidInputDay(endDay) ||
      !(startDay < endDay)
    ) {
      availability = {};
      catalogueItems = [];
      availabilityLoading = false;
      availabilityError = false;
      return;
    }
    availabilityLoading = true;
    availabilityError = false;
    try {
      const response = await getBorrowerSpace(teamId, {
        startDate: startDay,
        endDate: endDay,
        excludeLoanId: loan.id,
      });
      if (seq !== availabilitySeq) return;
      if (response.status === "active" && Array.isArray(response.catalogue)) {
        catalogueItems = response.catalogue;
        availability = catalogueMap(response.catalogue);
        availabilityError = false;
      } else {
        catalogueItems = [];
        availability = {};
        availabilityError = true;
      }
    } catch {
      if (seq !== availabilitySeq) return;
      catalogueItems = [];
      availability = {};
      availabilityError = true;
    } finally {
      if (seq === availabilitySeq) availabilityLoading = false;
    }
  }

  $effect(() => {
    const startDay = effectiveStart;
    const endDay = effectiveEnd;
    void loadAvailability(startDay, endDay);
  });

  const extraCatalogue = $derived(
    policy.canEditItems
      ? catalogueItems.filter((item) => !loanItemIds.has(item.id))
      : [],
  );

  const currentLinkOutsideEvents = $derived(
    !!loan.eventId && !events.some((item) => item.id === loan.eventId),
  );
  const currentLinkLabel = $derived(loan.eventName || "Événement lié");

  function editSignature(
    start: string,
    end: string,
    event: string,
    noteText: string,
    quantitiesMap: Record<string, number>,
    extrasMap: Record<string, number>,
  ): string {
    const loanQuantities: Record<string, number> = {};
    for (const item of loan.materiels) {
      loanQuantities[item.materielId] = quantitiesMap[item.materielId] ?? 0;
    }
    const extras: Record<string, number> = {};
    for (const item of extraCatalogue) {
      const quantity = extrasMap[item.id] ?? 0;
      if (quantity !== 0) extras[item.id] = quantity;
    }
    return JSON.stringify({
      startDate: start,
      endDate: end,
      eventId: event,
      notes: noteText,
      quantities: loanQuantities,
      extras,
    });
  }

  const initialSignature = untrack(() =>
    editSignature(
      initialStart,
      initialEnd,
      initialEventId,
      initialNotes,
      initialQuantities(),
      {},
    ),
  );

  // La baseline se recapture après un save réussi : le brouillon redevient
  // propre avant que le parent ne replie le formulaire.
  let baseline = $state(initialSignature);

  const isDirty = $derived(
    editSignature(
      startDate,
      endDate,
      eventId,
      notes,
      quantities,
      extraQuantities,
    ) !== baseline,
  );

  $effect(() => {
    dirty = isDirty;
  });

  function setQuantity(
    materielId: string,
    raw: string,
    isExtra: boolean,
  ): void {
    errorMsg = "";
    const value = Number(raw);
    const next = Number.isFinite(value) ? value : 0;
    if (isExtra) {
      extraQuantities[materielId] = next;
    } else {
      quantities[materielId] = next;
    }
  }

  function buildItems(): Array<{ materielId: string; quantity: number }> {
    const out: Array<{ materielId: string; quantity: number }> = [];
    for (const item of loan.materiels) {
      const quantity = quantities[item.materielId] ?? 0;
      if (!Number.isFinite(quantity) || quantity < 0) {
        throw new Error(`Quantité invalide pour ${item.materielName}.`);
      }
      if (!Number.isInteger(quantity)) {
        throw new Error(`Quantité invalide pour ${item.materielName}.`);
      }
      if (quantity > 0) out.push({ materielId: item.materielId, quantity });
    }
    for (const item of extraCatalogue) {
      const quantity = extraQuantities[item.id] ?? 0;
      if (!Number.isFinite(quantity) || quantity < 0) {
        throw new Error(`Quantité invalide pour ${item.name}.`);
      }
      if (!Number.isInteger(quantity)) {
        throw new Error(`Quantité invalide pour ${item.name}.`);
      }
      if (quantity > 0) out.push({ materielId: item.id, quantity });
    }
    if (out.length === 0) {
      throw new Error("Sélectionnez au moins un matériel.");
    }
    return out;
  }

  async function freshAvailability(
    startDay: string,
    endDay: string,
  ): Promise<
    | {
        ok: true;
        available: Record<string, number>;
        names: Record<string, string>;
      }
    | { ok: false }
  > {
    try {
      const response = await getBorrowerSpace(teamId, {
        startDate: startDay,
        endDate: endDay,
        excludeLoanId: loan.id,
      });
      if (response.status !== "active" || !Array.isArray(response.catalogue)) {
        return { ok: false };
      }
      const available: Record<string, number> = {};
      const names: Record<string, string> = {};
      for (const item of response.catalogue) {
        available[item.id] = item.available;
        names[item.id] = item.name;
      }
      return { ok: true, available, names };
    } catch {
      return { ok: false };
    }
  }

  async function availabilityViolation(payload: {
    startDate?: string;
    endDate?: string;
    materiels?: Array<{ materielId: string; quantity: number }>;
  }): Promise<string | null> {
    const submitStart = payload.startDate ?? initialStart;
    const submitEnd = payload.endDate ?? initialEnd;
    if (
      !isValidInputDay(submitStart) ||
      !isValidInputDay(submitEnd) ||
      !(submitStart < submitEnd)
    ) {
      return "Date de début ou de fin invalide.";
    }
    const fresh = await freshAvailability(submitStart, submitEnd);
    if (!fresh.ok) return AVAILABILITY_LOAD_ERROR;
    const items = payload.materiels ?? initialItems;
    for (const item of items) {
      const available = fresh.available[item.materielId] ?? 0;
      if (item.quantity > available) {
        const label =
          fresh.names[item.materielId] ||
          loan.materiels.find((entry) => entry.materielId === item.materielId)
            ?.materielName ||
          item.materielId;
        return `Quantité demandée supérieure à la disponibilité pour ${label}.`;
      }
    }
    return null;
  }

  async function handleSubmit(): Promise<void> {
    if (submitting) return;
    if (!allowWrite()) return;
    errorMsg = "";

    const payload: {
      startDate?: string;
      endDate?: string;
      materiels?: Array<{ materielId: string; quantity: number }>;
      notes?: string;
      eventId?: string;
    } = {};

    try {
      if (policy.canEditStartDate && startDate !== initialStart) {
        if (!isValidInputDay(startDate))
          throw new Error("Date de début invalide.");
        payload.startDate = startDate;
      }
      if (policy.canEditEndDate && endDate !== initialEnd) {
        if (!isValidInputDay(endDate)) throw new Error("Date de fin invalide.");
        payload.endDate = endDate;
      }
      if (payload.startDate !== undefined || payload.endDate !== undefined) {
        const effectiveStart = payload.startDate ?? initialStart;
        const effectiveEnd = payload.endDate ?? initialEnd;
        if (
          !isValidInputDay(effectiveStart) ||
          !isValidInputDay(effectiveEnd)
        ) {
          throw new Error("Date de début ou de fin invalide.");
        }
        if (!(effectiveStart < effectiveEnd)) {
          throw new Error(
            "La date de fin doit être postérieure à la date de début.",
          );
        }
      }
      if (policy.canEditItems) {
        const items = buildItems();
        if (JSON.stringify(items) !== JSON.stringify(initialItems)) {
          payload.materiels = items;
        }
      }
      if (policy.canEditNotes && notes !== initialNotes) {
        if (Array.from(notes).length > NOTES_MAX_LENGTH) {
          throw new Error("Note trop longue (500 caractères maximum).");
        }
        payload.notes = notes.trim();
      }
      if (policy.canEditEvent && eventId !== initialEventId) {
        payload.eventId = eventId;
      }
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
      return;
    }

    if (Object.keys(payload).length === 0) {
      errorMsg = "Aucune modification à enregistrer.";
      return;
    }

    submitting = true;
    try {
      const needsAvailability =
        payload.materiels !== undefined ||
        payload.startDate !== undefined ||
        payload.endDate !== undefined;
      if (needsAvailability) {
        const violation = await availabilityViolation(payload);
        if (violation) {
          errorMsg = violation;
          return;
        }
      }
      const payloadKey = JSON.stringify(payload);
      if (payloadKey !== lastPayloadKey) {
        entryId = newPbId();
        lastPayloadKey = payloadKey;
      }
      const updated = await updateBorrowerLoan(loan.id, {
        entryId,
        ...payload,
      });
      toastService.success("Demande modifiée");
      baseline = editSignature(
        startDate,
        endDate,
        eventId,
        notes,
        quantities,
        extraQuantities,
      );
      await onSaved?.(updated);
    } catch (err) {
      errorMsg = reportActionError(err, {
        resolveDomainMessage: (e) => responseMessageOf(e),
        context: "BorrowerLoanEditForm.submit",
      });
    } finally {
      submitting = false;
    }
  }
</script>

<form
  class="border-line rounded-box mt-2 space-y-2 border p-2"
  data-role="borrower-edit-form"
  onsubmit={(event) => {
    event.preventDefault();
    void handleSubmit();
  }}
>
  <label class="select select-sm w-full">
    <span class="label">Événement lié</span>
    <select
      aria-label="Événement lié"
      data-role="borrower-edit-event"
      value={eventId}
      disabled={submitting || !policy.canEditEvent}
      onchange={(event) => {
        eventId = (event.currentTarget as HTMLSelectElement).value;
        errorMsg = "";
      }}
    >
      <option value="">Aucun événement</option>
      {#each events as item (item.id)}
        <option value={item.id}>{item.name}</option>
      {/each}
      {#if currentLinkOutsideEvents}
        <option value={loan.eventId}>{currentLinkLabel}</option>
      {/if}
    </select>
  </label>

  <div class="flex flex-wrap gap-2">
    {#if policy.canEditStartDate}
      <label class="input input-sm min-w-36 flex-1">
        <span class="label">Début</span>
        <input
          type="date"
          class="grow"
          aria-label="Date de début"
          data-role="borrower-edit-start"
          value={startDate}
          disabled={submitting}
          oninput={(event) => {
            startDate = (event.currentTarget as HTMLInputElement).value;
            errorMsg = "";
          }}
        />
      </label>
    {:else}
      <span class="text-base-content/60 text-xs">
        Début : {toInputDate(loan.startDate)}
      </span>
    {/if}
    {#if policy.canEditEndDate}
      <label class="input input-sm min-w-36 flex-1">
        <span class="label">Fin</span>
        <input
          type="date"
          class="grow"
          aria-label="Date de fin"
          data-role="borrower-edit-end"
          value={endDate}
          min={startDate}
          disabled={submitting}
          oninput={(event) => {
            endDate = (event.currentTarget as HTMLInputElement).value;
            errorMsg = "";
          }}
        />
      </label>
    {/if}
  </div>

  {#if policy.canEditItems}
    {#if availabilityLoading}
      <p
        class="text-base-content/60 flex items-center gap-2 text-sm"
        data-role="borrower-edit-availability-loading"
      >
        <LoaderCircle class="text-primary animate-spin" size={16} />
        <span>Chargement de la disponibilité…</span>
      </p>
    {:else if availabilityError}
      <p
        class="text-warning text-sm"
        data-role="borrower-edit-availability-error"
      >
        Disponibilité indisponible pour cette période.
      </p>
    {/if}
    <ul class="space-y-1">
      {#each loan.materiels as item (item.materielId)}
        <li
          class="flex items-center gap-2 text-sm"
          data-role="borrower-edit-item"
          data-materiel-id={item.materielId}
        >
          <span class="min-w-0 flex-1 truncate">{item.materielName}</span>
          <span
            class="text-base-content/60 text-sm"
            data-role="borrower-edit-available"
          >
            Disponible : {availableFor(item.materielId)}
          </span>
          <input
            type="number"
            class="input input-sm w-20"
            aria-label={`Quantité pour ${item.materielName}`}
            data-role="borrower-edit-quantity"
            min="0"
            max={availableFor(item.materielId)}
            step="1"
            value={quantities[item.materielId] ?? 0}
            {@attach selectOnFocus}
            disabled={submitting}
            oninput={(event) =>
              setQuantity(
                item.materielId,
                (event.currentTarget as HTMLInputElement).value,
                false,
              )}
          />
        </li>
      {/each}
      {#each extraCatalogue as item (item.id)}
        <li
          class="text-base-content/70 flex items-center gap-2 text-sm"
          data-role="borrower-edit-extra-item"
          data-materiel-id={item.id}
        >
          <span class="min-w-0 flex-1 truncate">{item.name}</span>
          <span
            class="text-base-content/60 text-sm"
            data-role="borrower-edit-available"
          >
            Disponible : {item.available}
          </span>
          <input
            type="number"
            class="input input-sm w-20"
            aria-label={`Quantité pour ${item.name}`}
            data-role="borrower-edit-quantity"
            min="0"
            max={item.available}
            step="1"
            value={extraQuantities[item.id] ?? 0}
            {@attach selectOnFocus}
            disabled={submitting}
            oninput={(event) =>
              setQuantity(
                item.id,
                (event.currentTarget as HTMLInputElement).value,
                true,
              )}
          />
        </li>
      {/each}
    </ul>
  {/if}

  {#if policy.canEditNotes}
    <label class="block">
      <span class="text-sm">Note</span>
      <textarea
        class="textarea textarea-sm mt-1 w-full"
        rows="2"
        aria-label="Note"
        data-role="borrower-edit-notes"
        maxlength={NOTES_MAX_LENGTH}
        value={notes}
        disabled={submitting}
        oninput={(event) => {
          notes = (event.currentTarget as HTMLTextAreaElement).value;
          errorMsg = "";
        }}></textarea>
    </label>
  {/if}

  {#if errorMsg}
    <p
      class="alert alert-error alert-soft text-sm"
      role="alert"
      data-role="borrower-edit-error"
    >
      <AlertCircle class="shrink-0" size={16} />
      <span>{errorMsg}</span>
    </p>
  {/if}

  <div class="flex gap-2">
    <button
      type="submit"
      class="btn btn-primary btn-sm flex-1"
      data-action="borrower-edit-submit"
      disabled={submitting || !isDirty}
    >
      {#if submitting}
        <LoaderCircle class="animate-spin" size={16} />
        Enregistrement…
      {:else}
        Enregistrer
      {/if}
    </button>
    <button
      type="button"
      class="btn btn-ghost btn-sm"
      data-action="borrower-edit-close"
      disabled={submitting}
      onclick={() => onClose?.()}
    >
      Fermer
    </button>
  </div>
</form>

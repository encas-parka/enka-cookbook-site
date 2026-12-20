<script lang="ts">
  import type { EventMateriel } from "$lib/types/pb";
  import type {
    CreateEventMaterielData,
    EventMaterielType,
    EventMaterielStatus,
  } from "$lib/types/event-materiel.types";
  import {
    Hash,
    MapPin,
    Package,
    Shapes,
    User,
    CircleDot,
    ExternalLink,
  } from "@lucide/svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { MATERIEL_GENERIC_NEEDS } from "$lib/constants/materiel-generic-needs";
  import MaterielNameSuggest from "$lib/components/eventMateriel/MaterielNameSuggest.svelte";
  import { selectOnFocus } from "$lib/attachments/selectOnFocus.svelte";

  import {
    getEventMaterielStatusConfig,
    getMaterielTypeConfig,
  } from "$lib/utils/materiel.utils";

  export type FormMode = "header" | "item" | "allocation";

  /**
   * Compteurs du besoin édité, dérivés par l'appelant (store) : le formulaire
   * ne recalcule jamais les apports. Null = donnée indisponible, l'intro
   * historique reste affichée.
   */
  export interface EventMaterielCoverageBadges {
    /** Besoin non couvert (quantité du header − apports enregistrés). */
    missingQty: number;
    toCheckQty: number;
    confirmedQty: number;
  }

  /** Disponibilité de la source team de l'allocation, dérivée par l'appelant. */
  export interface EventMaterielAvailabilityBadge {
    teamName: string;
    availableQty: number;
    totalQty: number;
  }

  interface Props {
    eventId: string;
    initialData?: EventMateriel | null;
    onSubmit: (data: CreateEventMaterielData) => Promise<void>;
    onCancel: () => void;
    onDelete?: (() => void) | null;
    canEditWhere?: boolean;
    mode?: FormMode;
    submitting?: boolean;
    errors?: string[];
    dirty?: boolean;
    onExistingSelected?: ((itemId: string) => void) | null;
    onEditLoan?: ((loanId: string) => void) | null;
    /** Badges de couverture du besoin, en tête en mode édition (null = intro historique). */
    coverageBadges?: EventMaterielCoverageBadges | null;
    /** Badge de disponibilité de la source team de l'allocation éditée. */
    availabilityBadge?: EventMaterielAvailabilityBadge | null;
    /** Plafond de quantité selon le mode (null = aucun plafond). */
    quantityMax?: number | null;
    /** Plancher de quantité (mode header : réservations déjà figées). */
    quantityMin?: number;
  }

  let {
    eventId,
    initialData = null,
    onSubmit,
    onCancel,
    onDelete = null,
    canEditWhere = true,
    mode = "item",
    submitting = $bindable(false),
    errors = $bindable([]),
    dirty = $bindable(false),
    onExistingSelected = null,
    onEditLoan = null,
    coverageBadges = null,
    availabilityBadge = null,
    quantityMax = null,
    quantityMin = 1,
  }: Props = $props();

  // svelte-ignore state_referenced_locally
  let name = $state(initialData?.name || "");
  // svelte-ignore state_referenced_locally
  let quantity = $state(initialData?.quantity || 1);
  // svelte-ignore state_referenced_locally
  let type = $state<EventMaterielType | "">(
    (initialData?.type as EventMaterielType) || "",
  );
  // svelte-ignore state_referenced_locally
  let status = $state<EventMaterielStatus>(
    (initialData?.status as EventMaterielStatus) || "to_find",
  );
  // svelte-ignore state_referenced_locally
  let who = $state(initialData?.who || "");
  // svelte-ignore state_referenced_locally
  let where = $state(initialData?.where || "");
  // svelte-ignore state_referenced_locally
  let notes = $state(initialData?.notes || "");
  // svelte-ignore state_referenced_locally
  let catalogRef = $state<string | null>(initialData?.catalogRef || null);

  let attempted = $state(false);

  const isEdit = $derived(!!initialData);
  const isLoanLinked = $derived(!!initialData?.loanId);

  // svelte-ignore state_referenced_locally
  const origName = initialData?.name || "";
  // svelte-ignore state_referenced_locally
  const origQuantity = initialData?.quantity || 1;
  // svelte-ignore state_referenced_locally
  const origType = (initialData?.type as EventMaterielType) || "";
  // svelte-ignore state_referenced_locally
  const origStatus = (initialData?.status as EventMaterielStatus) || "to_find";
  // svelte-ignore state_referenced_locally
  const origWho = initialData?.who || "";
  // svelte-ignore state_referenced_locally
  const origWhere = initialData?.where || "";
  // svelte-ignore state_referenced_locally
  const origNotes = initialData?.notes || "";
  // svelte-ignore state_referenced_locally
  const origCatalogRef = initialData?.catalogRef || null;

  $effect(() => {
    dirty =
      name !== origName ||
      quantity !== origQuantity ||
      type !== origType ||
      status !== origStatus ||
      who !== origWho ||
      where !== origWhere ||
      notes !== origNotes ||
      catalogRef !== origCatalogRef;
  });

  const showStatus = $derived(mode !== "header");
  const needsSource = $derived(mode !== "header" && status !== "to_find");
  const showWho = $derived(mode !== "header");
  const showWhere = $derived(mode !== "header");

  const whoOrWhereError = $derived(
    attempted && needsSource && !who.trim() && !where.trim(),
  );
  const whoError = $derived(whoOrWhereError && !who.trim());
  const whereError = $derived(whoOrWhereError && !where.trim());

  const nameError = $derived(attempted && !name.trim());
  const typeError = $derived(attempted && !type);
  const quantityError = $derived(
    attempted &&
      (quantity < quantityMin ||
        (quantityMax !== null && quantity > quantityMax)),
  );

  const statusClass = $derived(
    getEventMaterielStatusConfig(status).selectClass,
  );

  const types: { value: EventMaterielType; label: string }[] = [
    "other",
    "electronic",
    "manual",
    "tools",
    "dish",
    "cooking",
    "gaz",
    "hygiene",
  ].map((t) => ({
    value: t as EventMaterielType,
    label: getMaterielTypeConfig(t).label,
  }));

  const statuses = $derived.by(() => {
    const all: EventMaterielStatus[] = ["to_find", "to_check", "confirmed"];
    // En édition allocation, exclure "to_find" (une allocation est toujours to_check ou confirmed)
    const filtered =
      isEdit && mode === "allocation"
        ? all.filter((s) => s !== "to_find")
        : all;
    return filtered.map((s) => ({
      value: s as EventMaterielStatus,
      label: getEventMaterielStatusConfig(s).label,
    }));
  });

  const validationErrors = $derived.by(() => {
    const errs: string[] = [];
    if (!name.trim()) errs.push("Le nom est requis.");
    if (!type) errs.push("Le type est requis.");
    if (quantity < quantityMin) {
      errs.push(
        quantityMin > 1
          ? `Quantité minimale : ${quantityMin}.`
          : "La quantité doit être ≥ 1.",
      );
    }
    if (quantityMax !== null && quantity > quantityMax) {
      errs.push(`Quantité maximale : ${quantityMax}.`);
    }
    if (needsSource && !who.trim() && !where.trim()) {
      errs.push("Indiquez qui apporte le matériel ou d'où il vient.");
    }
    return errs;
  });

  const isValid = $derived(validationErrors.length === 0);

  function handleNameInput(val: string) {
    name = val;
    catalogRef = null;
  }

  /** Un besoin générique est toujours porté en type `other` en données. */
  const isGenericCatalogRef = $derived(
    catalogRef !== null &&
      MATERIEL_GENERIC_NEEDS.some((need) => need.slug === catalogRef),
  );

  function handleNameSelect(suggestion: {
    name: string;
    type: EventMaterielType;
    source?: string;
    itemId?: string;
    catalogRef?: string | null;
  }) {
    // Si c'est un header existant et qu'on a un callback → basculer en édition
    if (
      suggestion.source === "header" &&
      suggestion.itemId &&
      onExistingSelected
    ) {
      onExistingSelected(suggestion.itemId);
      return;
    }
    name = suggestion.name;
    type = suggestion.type;
    catalogRef = suggestion.catalogRef ?? null;
  }

  async function handleSubmit(e: Event) {
    e.preventDefault();
    attempted = true;
    errors = validationErrors;
    if (!isValid) {
      validationErrors.forEach((err) => toastService.error(err));
      return;
    }

    if (!type) return;
    await onSubmit({
      eventId,
      name: name.trim(),
      quantity,
      type: isGenericCatalogRef ? "other" : type,
      status,
      who: who.trim() || null,
      where: where.trim() || null,
      notes: notes.trim() || null,
      ...(catalogRef ? { catalogRef } : {}),
    });
  }

  export function getFormData(): CreateEventMaterielData | null {
    if (!type) return null;
    return {
      eventId,
      name: name.trim(),
      quantity,
      type: isGenericCatalogRef ? "other" : type,
      status,
      who: who.trim() || null,
      where: where.trim() || null,
      notes: notes.trim() || null,
      ...(catalogRef ? { catalogRef } : {}),
    };
  }

  export function getIsEdit(): boolean {
    return isEdit;
  }
</script>

<form onsubmit={handleSubmit} class="space-y-4">
  <div class="text-base-content/70 py-2 text-sm">
    {#if isEdit && (coverageBadges || availabilityBadge)}
      <!-- Même sémantique que la ligne de la modale unifiée : le nom est déjà
           dans le header de la modale conteneuse, les compteurs portent le contexte. -->
      <div class="flex flex-wrap items-center gap-1">
        {#if coverageBadges && coverageBadges.missingQty > 0}
          <span class="badge badge-soft badge-error badge-sm tabular-nums">
            Manque ×{coverageBadges.missingQty}
          </span>
        {/if}
        {#if coverageBadges && coverageBadges.toCheckQty > 0}
          <span class="badge badge-soft badge-warning badge-sm tabular-nums">
            À vérifier ×{coverageBadges.toCheckQty}
          </span>
        {/if}
        {#if coverageBadges && coverageBadges.confirmedQty > 0}
          <span class="badge badge-soft badge-success badge-sm tabular-nums">
            Ok ×{coverageBadges.confirmedQty}
          </span>
        {/if}
        {#if availabilityBadge}
          <span
            class="badge badge-soft badge-sm flex-none tabular-nums {availabilityBadge.availableQty >
            0
              ? 'badge-info'
              : 'badge-neutral'}"
            title={availabilityBadge.teamName}
          >
            {availabilityBadge.teamName.slice(0, 8)} : {availabilityBadge.availableQty}/{availabilityBadge.totalQty}
          </span>
        {/if}
      </div>
    {:else if isEdit}
      <div class="mb-2">
        <strong>{initialData?.name}</strong>
        {#if mode === "allocation"}
          <span class="badge badge-xs badge-info ml-1">allocation</span>
        {:else}
          <span class="badge badge-xs badge-warning ml-1">besoin</span>
        {/if}
      </div>
      <p>
        Modifier les détails {#if mode === "allocation"}
          de l'apport
        {:else}
          concernant le besoin de ce matériel{/if}.
      </p>
    {:else}
      <p>Ajouter à la liste du matériel requis</p>
    {/if}
  </div>

  {#if isLoanLinked}
    <div class="bg-base-200/80 rounded-lg p-3">
      <div class="flex items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <ExternalLink class="text-secondary size-4 shrink-0" />
          <span class="text-base-content/70">Réservation de</span>
          <span class="font-medium"
            >{initialData?.fromTeamName || "une équipe"}</span
          >
        </div>
        {#if onEditLoan && initialData?.loanId}
          <button
            type="button"
            class="btn btn-ghost text-secondary btn-xs gap-1"
            onclick={() => onEditLoan(initialData!.loanId!)}
          >
            <ExternalLink class="size-3" />
            Voir la réservation
          </button>
        {/if}
      </div>
      <p class="text-base-content/50 mt-1 text-xs">
        Nom, quantité, type et statut sont gérés par la réservation.
      </p>
    </div>
  {/if}

  {#if isEdit}
    <fieldset class="fieldset">
      <legend class="fieldset-legend"
        ><Package class="inline size-4" /> Nom</legend
      >
      <label class="input w-full {nameError ? 'input-error' : ''}">
        <Package class="h-4 w-4 opacity-50" />
        <input
          type="text"
          bind:value={name}
          placeholder="Nom * (ex: Table pliante)"
          class="grow"
          required
          disabled={isLoanLinked}
        />
      </label>
    </fieldset>
  {:else}
    <MaterielNameSuggest
      value={name}
      onSelect={handleNameSelect}
      onInput={handleNameInput}
      hasError={nameError}
    />
  {/if}

  <div class="grid grid-cols-1 gap-4">
    <fieldset class="fieldset">
      <legend class="fieldset-legend"
        ><Hash class="inline size-4" /> Quantité {#if mode !== "allocation"}
          requise{/if}</legend
      >
      <label class="input w-full {quantityError ? 'input-error' : ''}">
        <input
          type="number"
          {@attach selectOnFocus}
          min={quantityMin}
          max={quantityMax ?? undefined}
          bind:value={quantity}
          placeholder="Quantité"
          class="grow"
          required
          disabled={isLoanLinked}
        />
      </label>
    </fieldset>

    <fieldset class="fieldset">
      <legend class="fieldset-legend"
        ><Shapes class="inline size-4" /> Type</legend
      >
      <select
        bind:value={type}
        class="select w-full {typeError ? 'select-error' : ''}"
        disabled={isLoanLinked}
      >
        <option value="" disabled selected>Sélectionner</option>
        {#each types as t (t.value)}
          <option value={t.value}>{t.label}</option>
        {/each}
      </select>
    </fieldset>

    {#if showStatus}
      <fieldset class="fieldset">
        <legend class="fieldset-legend"
          ><CircleDot class="inline size-4" /> Statut</legend
        >
        <select
          bind:value={status}
          class="select w-full {statusClass}"
          disabled={isLoanLinked}
        >
          {#each statuses as s (s.value)}
            <option value={s.value}>{s.label}</option>
          {/each}
        </select>
      </fieldset>
    {/if}

    {#if showWho}
      <fieldset class="fieldset">
        <legend class="fieldset-legend"
          ><User class="inline size-4" /> Qui ?</legend
        >
        <label class="input w-full {whoError ? 'input-error' : ''}">
          <User class="h-4 w-4 opacity-50" />
          <input
            type="text"
            bind:value={who}
            placeholder="Personne responsable"
            class="grow"
          />
        </label>
      </fieldset>
    {/if}

    {#if showWhere}
      <fieldset class="fieldset">
        <legend class="fieldset-legend"
          ><MapPin class="inline size-4" /> Où ?</legend
        >
        <label class="input w-full {whereError ? 'input-error' : ''}">
          <MapPin class="h-4 w-4 opacity-50" />
          <input
            type="text"
            bind:value={where}
            placeholder="Lieu de stockage"
            class="grow"
            disabled={!canEditWhere}
          />
        </label>
      </fieldset>
    {/if}

    <fieldset class="fieldset">
      <legend class="fieldset-legend">Notes</legend>
      <textarea
        rows="2"
        bind:value={notes}
        placeholder="Notes supplémentaires..."
        class="textarea w-full"
        maxlength="255"></textarea>
    </fieldset>
  </div>
</form>

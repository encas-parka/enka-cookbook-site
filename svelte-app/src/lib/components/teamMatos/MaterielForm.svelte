<script lang="ts">
  import {
    Package,
    MapPin,
    Hash,
    X,
    Check,
    Trash2,
    Wrench,
  } from "@lucide/svelte";
  import RadioBadgeGroup from "$lib/components/ui/RadioBadgeGroup.svelte";
  import { materielStore } from "$lib/stores/MaterielStore.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import Suggestions from "$lib/components/ui/Suggestions.svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import { selectOnFocus } from "$lib/attachments/selectOnFocus.svelte";
  import { MATERIEL_CATALOG } from "$lib/constants/materiel-catalog";

  // Types littéraux pour éviter les erreurs TypeScript avec les enums
  type MaterielTypeLiteral =
    | "electronic"
    | "manual"
    | "other"
    | "tools"
    | "dish"
    | "cooking"
    | "gaz"
    | "hygiene"
    | "";

  interface MaterielInitialValues {
    id: string;
    name: string;
    description: string | null;
    type: MaterielTypeLiteral | null;
    quantity: number;
    repairQuantity: number;
    location: string | null;
    shareableWith: string[] | null;
    /** Slug catalogue du rattachement, vide si détaché (ADR 0022). */
    catalogRef: string | null;
  }

  interface Props {
    buttonAction?: boolean;
    ownerId?: string;
    ownerName?: string;
    initialValues: MaterielInitialValues;
    teamId?: string;
    availableLocations?: string[];
    onSubmit?: (data: {
      name: string;
      description: string | null;
      type: MaterielTypeLiteral | null;
      quantity: number;
      location: string | null;
      shareableWith: string[] | null;
      teamId: string | null;
    }) => void | Promise<void>;
    onCancel?: () => void;
    onDelete?: (() => void) | null;
  }

  let {
    onSubmit,
    onCancel,
    buttonAction = true,
    ownerId,
    ownerName,
    initialValues,
    teamId,
    availableLocations = [],
    onDelete = null,
  }: Props = $props();

  // État du formulaire — snapshot d'ouverture, resynchronisé après un geste.
  // svelte-ignore state_referenced_locally
  let name = $state(initialValues.name || "");
  // svelte-ignore state_referenced_locally
  let description = $state(initialValues.description || "");
  // svelte-ignore state_referenced_locally
  let type = $state<MaterielTypeLiteral>(initialValues.type || "");
  // svelte-ignore state_referenced_locally
  let quantity = $state(initialValues.quantity ?? 1);
  // Exemplaires en réparation — snapshot décrémenté après chaque geste
  // réussi ; la vérité vit dans le store.
  // svelte-ignore state_referenced_locally
  let repairStock = $state(initialValues.repairQuantity ?? 0);
  let gestureQuantity = $state(1);
  let gestureBusy = $state(false);
  // svelte-ignore state_referenced_locally
  let location = $state(initialValues.location || "");
  // svelte-ignore state_referenced_locally
  let shareableWithTeamNames = $state<string[]>(
    initialValues.shareableWith || [],
  );
  // svelte-ignore state_referenced_locally
  let catalogRef = $state<string | null>(initialValues.catalogRef ?? null);

  let loading = $state(false);
  let showDeleteConfirm = $state(false);
  let showDetachConfirm = $state(false);
  let detachBusy = $state(false);

  const isOwnerLocked = $derived(ownerId);

  // Options pour le groupe de types
  const typeOptions = $derived([
    { id: "electronic", label: "Électronique" },
    { id: "manual", label: "Ustensile" },
    { id: "tools", label: "Outils" },
    { id: "dish", label: "Vaisselle" },
    { id: "cooking", label: "Matériel de Cuisine" },
    { id: "gaz", label: "Gaz" },
    { id: "hygiene", label: "Hygiène" },
    { id: "other", label: "Autre" },
  ]);

  /** Nom lisible du rattachement ; repli = slug si le catalogue a changé. */
  const catalogEntryName = $derived(
    catalogRef
      ? (MATERIEL_CATALOG.find((item) => item.slug === catalogRef)?.name ??
          catalogRef)
      : "",
  );

  // En édition, 0 est valide (rebut re-sauvable : l'item reste visible mais
  // n'est plus empruntable).
  const isValid = $derived(
    name.trim().length > 0 &&
      quantity >= 0 &&
      !loading &&
      !gestureBusy &&
      !detachBusy,
  );

  /**
   * L'envoi peut être async (le parent écrit via le store) : `loading`
   * verrouille le formulaire, y compris la fenêtre avant le re-rendu
   * désactivé — un second clic ne re-soumet pas.
   */
  async function handleSubmit() {
    if (!isValid || loading) return;

    const data = {
      name: name.trim(),
      description: description.trim() || null,
      type: type || "other", // "other" par défaut si non renseigné
      quantity,
      location: location.trim() || null,
      shareableWith:
        shareableWithTeamNames.length > 0 ? shareableWithTeamNames : null,
      teamId: ownerId || null,
    };

    loading = true;
    try {
      await onSubmit?.(data);
    } finally {
      loading = false;
    }
  }

  function handleCancel() {
    onCancel?.();
  }

  /** Quantité du geste valide : entière, entre 1 et le stock en réparation. */
  const isGestureQuantityValid = $derived(
    Number.isInteger(gestureQuantity) &&
      gestureQuantity >= 1 &&
      gestureQuantity <= repairStock,
  );

  /**
   * Remise en service / réforme des exemplaires en réparation (ADR 0003) :
   * la garde fine (1 ≤ n ≤ repairQuantity) vit dans le store et lève sans
   * écriture ; après un succès constaté, le snapshot du formulaire est relu
   * du store (quantity ET repairQuantity) — nouvelle baseline : « Enregistrer »
   * soumet l'état post-geste, jamais celui d'ouverture.
   */
  async function handleRepairGesture(scrap: boolean) {
    if (!allowWrite()) return;
    if (!isGestureQuantityValid || gestureBusy) return;
    const n = gestureQuantity;
    gestureBusy = true;
    try {
      await toastService.track(
        scrap
          ? materielStore.scrapUnits(initialValues.id, n)
          : materielStore.returnToService(initialValues.id, n),
        {
          loading: "Opération en cours...",
          success: scrap
            ? `${n} exemplaire${n > 1 ? "s" : ""} réformé${n > 1 ? "s" : ""} — retiré${n > 1 ? "s" : ""} du stock`
            : `${n} exemplaire${n > 1 ? "s" : ""} remis${n > 1 ? "s" : ""} en service`,
        },
      );
      // Resync sur la vérité du store : le geste a réécrit quantity et
      // repairQuantity sous le formulaire — soumettre l'état d'ouverture
      // restaurerait silencieusement ce que le geste a retiré (le décrément
      // de réforme est définitif). La relecture suit un tour de macrotâche :
      // l'update est optimiste (Dexie déjà écrit) et la liveQuery propage en
      // microtâches. Item absent du cache : miroir local du geste, même
      // arithmétique que le store.
      await new Promise((resolve) => setTimeout(resolve, 0));
      const fresh = materielStore.getMaterielById(initialValues.id);
      if (fresh) {
        repairStock = fresh.repairQuantity ?? 0;
        if (fresh.quantity !== null) quantity = fresh.quantity;
      } else {
        repairStock = Math.max(0, repairStock - n);
        if (scrap) quantity = Math.max(0, quantity - n);
      }
      gestureQuantity = 1;
    } catch {
      // Erreur déjà toastée par track ; le formulaire reste ouvert.
    } finally {
      gestureBusy = false;
    }
  }

  /**
   * Détachement depuis la fiche (ADR 0022) : "" explicite empêche toute
   * ré-inférence côté store, y compris au renommage. Le badge suit le snapshot
   * local après succès ; aucun réattachement n'est proposé ici.
   */
  async function handleDetachConfirm() {
    showDetachConfirm = false;
    if (!allowWrite() || detachBusy) return;
    detachBusy = true;
    try {
      await toastService.track(
        materielStore.updateMateriel(initialValues.id, { catalogRef: "" }),
        {
          loading: "Retrait du rattachement...",
          success: "Rattachement au catalogue retiré",
        },
      );
      catalogRef = null;
    } catch {
      // Erreur déjà toastée par track ; le badge reste pour réessayer.
    } finally {
      detachBusy = false;
    }
  }

  const locationSuggestionItems = $derived(
    availableLocations
      .filter((l) => l !== location)
      .map((l) => ({ id: l, label: l })),
  );
</script>

<div class="space-y-6">
  <div class="text-lg font-medium">
    Modifier le matériel de l'inventaire de <span class="font-bold italic"
      >{ownerName}</span
    >
  </div>
  <!-- Section 1: Nom + Description -->
  <div class="space-y-3">
    <div class="flex flex-wrap gap-x-6 gap-y-4">
      <!-- Nom : la création passe par la modale catalogue, la fiche édite. -->
      <label class="input min-w-1/2">
        <span class="required label">
          <Package class="h-4 w-4" />
          Nom
        </span>
        <input
          type="text"
          class="grow"
          bind:value={name}
          placeholder="Ex: Mixeur professionnel"
          maxlength="100"
          disabled={loading}
          required
          aria-required="true"
        />
      </label>
    </div>

    {#if catalogRef}
      <div class="flex items-center gap-1">
        <span class="badge badge-ghost badge-sm gap-1">
          Catalogue : {catalogEntryName}
          <button
            type="button"
            class="btn btn-ghost btn-xs"
            aria-label="Retirer le rattachement"
            title="Retirer le rattachement"
            onclick={() => (showDetachConfirm = true)}
          >
            <X class="size-3" />
          </button>
        </span>
      </div>
    {/if}

    <!-- Description -->
    <fieldset class="fieldset bg-base-100">
      <legend class="fieldset-legend">Description</legend>
      <label class="input w-full">
        <input
          type="text"
          class="grow"
          bind:value={description}
          placeholder="Décrivez le matériel..."
          maxlength="100"
          disabled={loading}
        />
      </label>
    </fieldset>
  </div>

  <!-- Section 3: Type + Quantité + Localisation -->
  <div class="flex flex-wrap items-center gap-x-4 gap-y-3">
    <!-- Type -->
    <div class="flex min-w-[200px] flex-1 flex-col gap-1">
      <span class="label-text-alt text-base-content/70">Type</span>
      <RadioBadgeGroup
        items={typeOptions}
        bind:selected={type}
        size="sm"
        disabled={loading}
      />
    </div>
  </div>

  <div class="flex flex-1 flex-wrap gap-x-6 gap-y-4">
    <!-- Quantité -->
    <div>
      <label class="input w-58">
        <span class="required label"> <Hash class="size-4" />Quantité</span>
        <input
          type="number"
          {@attach selectOnFocus}
          class=""
          min="0"
          bind:value={quantity}
          disabled={loading}
          required
          aria-required="true"
        />
      </label>
      <p class="text-base-content/60 mt-1 text-xs">
        0 = au rebut : l'item reste visible mais n'est plus empruntable
      </p>
    </div>

    <!-- Localisation -->
    <div class="flex flex-1 flex-col gap-1">
      <label class="input w-full">
        <MapPin class="h-4 w-4 opacity-50" />
        <input
          type="text"
          bind:value={location}
          placeholder="Où c'est stocké"
          maxlength="50"
          disabled={loading}
        />
      </label>
      {#if locationSuggestionItems.length > 0}
        <Suggestions
          suggestions={locationSuggestionItems}
          onSuggestionClick={(s) => (location = s.label)}
          buttonSize="btn-xs"
        />
      {/if}
    </div>
  </div>

  <!-- Réparation : fermeture de cycle des exemplaires abîmés -->
  {#if repairStock > 0}
    <fieldset class="fieldset bg-base-100">
      <legend class="fieldset-legend">En réparation</legend>
      <p class="mb-2 text-sm opacity-70">
        {repairStock}
        exemplaire(s) en réparation. Remettez-les en service une fois réparés, ou
        réformez-les s'ils sont irréparables (ils quittent alors définitivement le
        stock).
      </p>
      <div class="flex flex-wrap items-center gap-2">
        <label class="input w-28">
          <span class="label"><Hash class="size-4" />Quantité</span>
          <input
            type="number"
            {@attach selectOnFocus}
            min="1"
            max={repairStock}
            bind:value={gestureQuantity}
            disabled={loading || gestureBusy}
            aria-label="Quantité concernée par le geste"
          />
        </label>
        <button
          class="btn btn-outline btn-success btn-sm"
          onclick={() => handleRepairGesture(false)}
          disabled={loading || gestureBusy || !isGestureQuantityValid}
        >
          <Wrench class="size-4" />
          Remettre en service
        </button>
        <button
          class="btn btn-outline btn-error btn-sm"
          onclick={() => handleRepairGesture(true)}
          disabled={loading || gestureBusy || !isGestureQuantityValid}
        >
          <Trash2 class="size-4" />
          Réformer
        </button>
      </div>
    </fieldset>
  {/if}
</div>
<div>
  <!-- Boutons -->
  {#if buttonAction}
    <div class="mt-8 flex items-center gap-2">
      {#if onDelete}
        <button
          class="btn btn-ghost text-error"
          onclick={() => (showDeleteConfirm = true)}
          disabled={loading}
          title="Supprimer"
        >
          <Trash2 class="h-5 w-5" />
          <span class="hidden md:inline">Supprimer</span>
        </button>
      {/if}
      <div class="ms-auto flex gap-2">
        <button class="btn btn-ghost" onclick={handleCancel} disabled={loading}>
          <X class="h-5 w-5" />
          Annuler
        </button>
        <button
          class="btn btn-primary"
          onclick={handleSubmit}
          disabled={!isValid}
        >
          {#if loading}
            <span class="loading loading-sm loading-spinner"></span>
          {:else}
            <Check class="h-5 w-5" />
          {/if}
          Enregistrer
        </button>
      </div>
    </div>
  {/if}
</div>

{#if onDelete}
  <ConfirmModal
    isOpen={showDeleteConfirm}
    title="Supprimer le matériel"
    message="Supprimer « {name} » de l'inventaire ?"
    variant="danger"
    confirmLabel="Supprimer"
    onConfirm={() => {
      showDeleteConfirm = false;
      onDelete?.();
    }}
    onCancel={() => (showDeleteConfirm = false)}
  />
{/if}

{#if showDetachConfirm}
  <ConfirmModal
    isOpen={showDetachConfirm}
    title="Retirer le rattachement au catalogue ?"
    message={"Ce rattachement fait proposer « " +
      name +
      " » quand un événement déclare un besoin de la famille « " +
      catalogEntryName +
      " » (et inversement). Ne le retirez que si ce matériel n'a rien à voir avec cette famille."}
    confirmLabel="Retirer le rattachement"
    onConfirm={handleDetachConfirm}
    onCancel={() => (showDetachConfirm = false)}
  />
{/if}

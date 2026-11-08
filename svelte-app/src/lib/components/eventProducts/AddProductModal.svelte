<script lang="ts">
  import { onDestroy } from "svelte";
  import {
    Plus,
    X,
    PackagePlus,
    TriangleAlert,
    Thermometer,
    Snowflake,
    History,
    Info,
  } from "@lucide/svelte";
  import {
    productsStore,
    resolveProductWriteError,
  } from "$lib/stores/ProductsStore.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { IntentKey } from "$lib/db-sync/intent-key";
  import type { StoreInfo } from "$lib/types/store.types";
  import {
    getProductTypeInfo,
    getProductTypeRawKey,
  } from "$lib/utils/products-display";
  import Suggestions from "../ui/Suggestions.svelte";
  import QuantityInput from "../ui/QuantityInput.svelte";
  import StoreInput from "../ui/StoreInput.svelte";
  import WhoInput from "../ui/WhoInput.svelte";
  import ModalContainer from "../ui/modal/ModalContainer.svelte";
  import ModalHeader from "../ui/modal/ModalHeader.svelte";
  import ModalContent from "../ui/modal/ModalContent.svelte";

  interface Props {
    open: boolean;
  }

  let { open = $bindable(false) }: Props = $props();

  let loading = $state(false);
  let error = $state<string | null>(null);
  let success = $state(false);
  let showErrors = $state(false);
  // Focus différé du mode « garder ouvert » : annulé au démontage, sinon il
  // tire après la disparition du composant (et, en test, de `document`).
  let refocusTimer: ReturnType<typeof setTimeout> | undefined;
  let productNameInput: HTMLInputElement | undefined;
  onDestroy(() => clearTimeout(refocusTimer));
  let validationErrors = $state<{
    productName?: string;
    productType?: string;
  }>({});

  let formData = $state<{
    productName: string;
    productType: string;
    store: string;
    who: string;
    pF: boolean;
    pS: boolean;
    quantity: number | null;
    unit: string;
  }>({
    productName: "",
    productType: "",
    store: "",
    who: "",
    pF: false,
    pS: false,
    quantity: null,
    unit: "",
  });

  // Validation
  function validateForm() {
    const errors: { productName?: string; productType?: string } = {};

    if (!formData.productName.trim()) {
      errors.productName = "Le nom du produit est requis";
    } else if (formData.productName.trim().length > 60) {
      errors.productName = "60 caractères maximum";
    }
    if (!formData.productType.trim()) {
      errors.productType = "Le type/catégorie est requis";
    }

    return errors;
  }

  const isFormValid = $derived(
    formData.productName.trim().length > 0 &&
      formData.productType.trim().length > 0,
  );

  // Suggestions
  const typeSuggestions = $derived(
    productsStore.uniqueProductTypes.map((t) => {
      const info = getProductTypeInfo(t);
      return { id: t, label: info.displayName, icon: info.icon };
    }),
  );
  let isArchiveMode = $derived(productsStore.isEventPassed);

  async function handleSubmit(keepOpen: boolean = false) {
    if (!allowWrite()) return;
    if (loading) return;

    showErrors = true;
    validationErrors = validateForm();

    if (Object.keys(validationErrors).length > 0) {
      toastService.error("Veuillez remplir les champs obligatoires");
      return;
    }

    loading = true;
    error = null;
    success = false;

    try {
      if (!productsStore.currentMainId) {
        throw new Error("Aucun événement principal sélectionné");
      }

      const productName = formData.productName.trim();
      const storeValue: StoreInfo | undefined = formData.store.trim()
        ? { storeName: formData.store.trim() }
        : undefined;

      // Création de produit : clé persistée, effacée au succès (le mode
      // « ajouter et créer un nouveau » repart d'une nouvelle intention).
      const intent = new IntentKey(
        `add-product:${productsStore.currentMainId ?? "none"}`,
        { persist: true },
      );

      await productsStore.createProduct(
        {
          productName,
          productType: getProductTypeRawKey(formData.productType.trim()),
          store: storeValue,
          who: formData.who.trim() ? [formData.who.trim()] : undefined,
          pF: formData.pF,
          pS: formData.pS,
          // Besoin déclaré (hors recettes) : normalisé et stocké en specs par le store
          quantity: formData.quantity ?? undefined,
          unit: formData.unit,
        },
        intent,
      );
      intent.clear();

      success = true;
      toastService.success(`Produit "${productName}" ajouté`);

      // Reset form after short delay and close
      // Reset form but keep some values
      if (keepOpen) {
        formData.productName = "";
        formData.quantity = null;
        formData.unit = "";
        formData.pF = false;
        formData.pS = false;
        showErrors = false;
        validationErrors = {};

        // Focus on product name input
        clearTimeout(refocusTimer);
        refocusTimer = setTimeout(() => {
          productNameInput?.focus();
        }, 100);
      } else {
        open = false;
        handleClose();
      }
    } catch (err) {
      // Le produit en conflit (même nom dans l'événement) garde son message
      // métier ; le reste passe la classification d'action.
      error = reportActionError(err, {
        resolveDomainMessage: resolveProductWriteError,
        context: "AddProductModal.create",
      });
    } finally {
      loading = false;
    }
  }

  function handleClose() {
    open = false;
    formData = {
      productName: "",
      productType: "",
      store: "",
      who: "",
      pF: false,
      pS: false,
      quantity: null,
      unit: "",
    };
    error = null;
    showErrors = false;
    validationErrors = {};
  }

  // Focus à l'attachement du champ : le modal est rendu conditionnellement
  // (`{#if isOpen}`), donc l'attache se rejoue à chaque ouverture.
  function focusOnAttach(node: HTMLInputElement) {
    node.focus();
  }

  function handleSuggestionClick(
    field: "productType" | "store" | "who",
    value: string,
  ) {
    formData[field] = value;
  }
</script>

<ModalContainer isOpen={open} onClose={handleClose}>
  <ModalHeader title="Ajouter un produit" onClose={handleClose} />

  <ModalContent>
    <form
      onsubmit={(e) => {
        e.preventDefault();
        handleSubmit(false);
      }}
      class="flex h-full flex-col space-y-4"
    >
      {#if error}
        <div class="alert alert-error text-sm">
          <TriangleAlert size={18} />
          <span>{error}</span>
        </div>
      {/if}

      {#if isArchiveMode}
        <div
          class="alert border-warning/20 alert-warning border-b px-4 py-2 text-xs"
        >
          <History class="h-4 w-4" />
          <span class="font-medium">Mode consultation</span>
          <span class="opacity-75">Événement terminé</span>
        </div>
      {/if}

      <div class="alert alert-info px-4 py-2 text-xs">
        <Info class="h-4 w-4 shrink-0" />
        <span>
          Produit <strong>hors recettes</strong>&nbsp;: déclarez votre besoin
          (quantité), le magasin et la personne qui s'en charge.
        </span>
      </div>

      <fieldset disabled={loading} class="space-y-4">
        <div class="flex flex-wrap gap-4">
          <!-- Nom du produit -->
          <fieldset class="fieldset">
            <label
              class="required input w-72 {showErrors &&
              validationErrors.productName
                ? 'input-error'
                : ''}"
            >
              <PackagePlus class="text-base-content/50 h-5 w-5" />
              <input
                id="product-name"
                bind:this={productNameInput}
                type="text"
                placeholder="Nom du produit"
                maxlength="60"
                bind:value={formData.productName}
                disabled={loading}
                {@attach focusOnAttach}
              />
            </label>
            {#if showErrors && validationErrors.productName}
              <p class="text-error text-xs">{validationErrors.productName}</p>
            {/if}
          </fieldset>
          <!-- Quantité et Unité -->
          <QuantityInput
            bind:quantity={formData.quantity}
            bind:unit={formData.unit}
            disabled={loading}
            required={false}
          />
        </div>

        <!-- Type de produit -->
        <fieldset class="fieldset">
          <div class="flex flex-wrap items-baseline gap-2">
            <label
              class="required input w-72 {showErrors &&
              validationErrors.productType
                ? 'input-error'
                : ''}"
            >
              <input
                id="product-type"
                type="text"
                placeholder="type / catégorie"
                bind:value={formData.productType}
                disabled={loading}
              />
            </label>
            <Suggestions
              suggestions={typeSuggestions}
              onSuggestionClick={(s) => (formData.productType = s.label)}
              maxSuggestions={Infinity}
              disabled={loading}
            />
          </div>
          {#if showErrors && validationErrors.productType}
            <p class="text-error text-xs">{validationErrors.productType}</p>
          {/if}
        </fieldset>

        <!-- Magasin -->
        <StoreInput
          bind:value={formData.store}
          suggestions={productsStore.uniqueStores}
          disabled={loading}
        />

        <!-- Qui -->
        <WhoInput
          bind:value={formData.who}
          suggestions={productsStore.uniqueWho}
          disabled={loading}
        />

        <div class="flex flex-wrap gap-x-6">
          <!-- Checkboxes Frais / Surgelé -->
          <fieldset class="fieldset">
            <label class="label cursor-pointer justify-start gap-2">
              <input
                type="checkbox"
                class="checkbox checkbox-success"
                bind:checked={formData.pF}
                disabled={loading}
              />
              <span class="label-text flex items-center gap-2">
                Produit frais
              </span>
            </label>
          </fieldset>

          <fieldset class="fieldset">
            <label class="label cursor-pointer justify-start gap-2">
              <input
                type="checkbox"
                class="checkbox checkbox-info"
                bind:checked={formData.pS}
                disabled={loading}
              />
              <span class="label-text flex items-center gap-2">
                Produit surgelé
              </span>
            </label>
          </fieldset>
        </div>

        <!-- Actions avec mt-auto pour rester en bas -->
        <div
          class="border-base-300 mt-auto flex flex-wrap items-center justify-end gap-2 border-t pt-4"
        >
          <button
            type="button"
            class="btn btn-ghost"
            onclick={handleClose}
            disabled={loading}
          >
            Annuler
          </button>
          <button
            type="button"
            class="btn btn-secondary"
            onclick={() => handleSubmit(true)}
            disabled={loading || isArchiveMode}
          >
            {#if loading}
              <span class="loading loading-spinner"></span>
            {:else}
              <Plus size={18} />
            {/if}
            Ajouter et créer un nouveau
          </button>
          <button
            type="submit"
            class="btn btn-primary"
            disabled={loading || isArchiveMode}
          >
            {#if loading}
              <span class="loading loading-spinner"></span>
            {/if}
            Ajouter et fermer
          </button>
        </div>
      </fieldset>
    </form>
  </ModalContent>
</ModalContainer>

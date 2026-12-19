<script lang="ts">
  import {
    X,
    CookingPot,
    ShoppingCart,
    Archive,
    Users,
    Store,
    History,
    Check,
    type LucideProps,
  } from "@lucide/svelte";
  import { type Component } from "svelte";

  // Stores and Global States
  import { ProductModalState } from "$lib/stores/ProductModalState.svelte";

  // Components
  import PurchaseManager from "./PurchaseManager.svelte";
  import StockManager from "./StockManager.svelte";
  import VolunteerManager from "./VolunteerManager.svelte";
  import StoreManager from "./StoreManager.svelte";
  import RecipesManager from "./RecipesManager.svelte";
  import { productsStore } from "$lib/stores/ProductsStore.svelte";
  import { getProductTypeInfo } from "@/lib/utils/products-display";
  import { allowWrite } from "$lib/utils/write-guard.svelte";

  // Modal Components
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";

  interface Props {
    productId: string;
    initialTab?: string;
    onClose: () => void;
  }

  let { productId, initialTab = "recettes", onClose }: Props = $props();

  // État du modal
  let modalState = $state<ProductModalState | null>(null);

  $effect(() => {
    modalState = new ProductModalState(productId, initialTab);
  });

  let isArchiveMode = $derived(productsStore.isEventPassed);
  let isLoading = $derived(modalState === null || modalState.product === null);

  function handleTabClick(tab: string) {
    modalState?.setCurrentTab(tab);
  }

  function saveAllAndClose() {
    if (!allowWrite()) return;
    modalState?.saveAllChanges().then(() => {
      modalState?.resetForms();
      onClose();
    });
  }

  function handleModalClose() {
    modalState?.resetForms();
    onClose();
  }

  // Indicateur de modifications non sauvegardées
  let hasUnsavedChanges = $derived(modalState?.hasAnyChanges ?? false);

  type ProductTab = {
    key: string;
    label: string;
    icon: Component<LucideProps>;
    changed: boolean;
    count: number;
  };

  const tabs = $derived.by<ProductTab[]>(() => [
    {
      key: "recettes",
      label: "Recettes",
      icon: CookingPot,
      changed: false,
      count: modalState?.product?.nbRecipes ?? 0,
    },
    {
      key: "magasins",
      label: "Magasin",
      icon: Store,
      changed: !!modalState?.hasChanges?.store,
      count: 0,
    },
    {
      key: "volontaires",
      label: "Volontaires",
      icon: Users,
      changed: !!modalState?.hasChanges?.who,
      count: modalState?.product?.who?.length ?? 0,
    },
    {
      key: "stock",
      label: "Stock",
      icon: Archive,
      changed: !!modalState?.hasChanges?.stock,
      count: modalState?.stockParsed ? 1 : 0,
    },
    {
      key: "achats",
      label: "Achats",
      icon: ShoppingCart,
      changed: false,
      count: modalState?.purchasesList?.length ?? 0,
    },
  ]);

  // Type info pour les badges
  const productTypeInfo = $derived(() => {
    if (!modalState?.product) return null;
    return getProductTypeInfo(modalState.product.productType);
  });
</script>

{#snippet tabButton(tab: ProductTab)}
  {@const Icon = tab.icon}
  <button
    role="tab"
    class="tab {modalState?.currentTab === tab.key ? 'tab-active' : ''}"
    onclick={() => handleTabClick(tab.key)}
  >
    <span class="indicator items-center gap-1">
      {#if tab.changed}
        <span
          class="indicator-item bg-warning size-2 rounded-full sm:static sm:order-last sm:translate-none"
          aria-hidden="true"
        ></span>
      {:else if tab.count > 0}
        <span
          class="indicator-item badge badge-xs badge-soft badge-secondary sm:badge-sm font-semibold sm:static sm:order-last sm:translate-none sm:font-normal"
        >
          {tab.count}
        </span>
      {/if}
      <Icon class="size-6 shrink-0" />
      <span class="hidden sm:inline">{tab.label}</span>
    </span>
  </button>
{/snippet}

<ModalContainer
  isOpen={!!productId}
  onClose={handleModalClose}
  {hasUnsavedChanges}
  fullscreenOnMobile={true}
  maxWidth="lg"
  heightClass="h-10/12"
>
  {#if isLoading}
    <!-- Header de chargement -->
    <ModalHeader
      title="Chargement..."
      showBackButton={true}
      onClose={handleModalClose}
    />
  {:else}
    <!-- Header principal -->
    <ModalHeader
      title={modalState?.product?.productName || "Produit"}
      showBackButton={true}
      onClose={handleModalClose}
    ></ModalHeader>

    <!-- Contenu -->
    <ModalContent>
      <!-- Header avec indicateur d'archive -->
      {#if isArchiveMode}
        <div
          class="alert border-warning/20 alert-warning m-4 border-b px-4 py-2 text-xs"
        >
          <History class="size-4" />
          <span class="font-medium">Mode consultation</span>
          <span class="opacity-75">Événement terminé</span>
        </div>
      {/if}

      {#if modalState?.error}
        <div class="alert alert-error max-md:alert-vertical mb-4">
          <X class="size-4" />
          <span>Erreur : {modalState.error}</span>
        </div>
      {/if}

      <!-- Onglets -->
      <div class="flex-none">
        <div
          class="tabs tabs-border border-base-300 mb-4 flex-1 border-b md:px-4"
          role="tablist"
        >
          {#each tabs as tab (tab.key)}
            {@render tabButton(tab)}
          {/each}
        </div>
      </div>

      <div>
        {#key modalState?.currentTab}
          {#if modalState?.currentTab === "recettes"}
            <RecipesManager
              {modalState}
              {isArchiveMode}
              onClose={handleModalClose}
            />
          {:else if modalState?.currentTab === "achats"}
            <PurchaseManager {modalState} {isArchiveMode} />
          {:else if modalState?.currentTab === "stock"}
            <StockManager {modalState} {isArchiveMode} />
          {:else if modalState?.currentTab === "volontaires"}
            <VolunteerManager {modalState} {isArchiveMode} />
          {:else if modalState?.currentTab === "magasins"}
            <StoreManager {modalState} {isArchiveMode} />
          {/if}
        {/key}
      </div>
    </ModalContent>

    <!-- Footer -->
    <ModalFooter>
      <button class="btn btn-ghost" onclick={handleModalClose}>
        {modalState?.hasAnyChanges ? "Annuler" : "Fermer"}
      </button>
      {#if modalState?.hasAnyChanges}
        <button
          class="btn btn-primary"
          onclick={saveAllAndClose}
          disabled={modalState.loading}
        >
          {#if modalState.loading}
            <span class="loading loading-sm loading-spinner"></span>
          {:else}
            <Check class="size-4" />
            Tout enregistrer
          {/if}
        </button>
      {/if}
    </ModalFooter>
  {/if}
</ModalContainer>

<script lang="ts">
  import {
    CircleAlert,
    CircleCheck,
    CircleX,
    ClipboardCheck,
    Clock,
    Download,
    Funnel,
    Info,
    MessageCircleQuestionMark,
    Package,
    PackageCheck,
    Plus,
    Printer,
    ShoppingCart,
    Store,
    Users,
    X,
  } from "@lucide/svelte";
  // Store and global state
  import { productsStore } from "$lib/stores/ProductsStore.svelte";

  // Components
  import ActiveFiltersIndicator from "$lib/components/eventProducts/ActiveFiltersIndicator.svelte";
  import AddProductModal from "$lib/components/eventProducts/AddProductModal.svelte";
  import GlobalPurchasesModal from "$lib/components/eventProducts/GlobalPurchasesModal.svelte";
  import GroupPurchaseModal from "$lib/components/eventProducts/GroupPurchaseModal.svelte";
  import GroupedInvoicesBar from "$lib/components/eventProducts/GroupedInvoicesBar.svelte";
  import InvoiceDetailModal from "$lib/components/eventProducts/InvoiceDetailModal.svelte";
  import ProductModal from "$lib/components/eventProducts/ProductModal.svelte";
  import RecipeDetailDrawer from "$lib/components/recipes/RecipeDetailDrawer.svelte";
  import ProductsCards from "$lib/components/eventProducts/ProductsCards.svelte";
  import ProductsDockActions from "$lib/components/eventProducts/ProductsDockActions.svelte";
  import ProductsFilters from "$lib/components/eventProducts/ProductsFilters.svelte";
  import SummaryBar from "$lib/components/eventProducts/SummaryBar.svelte";
  import StoreBatchEditModal from "$lib/components/eventProducts/StoreBatchEditModal.svelte";
  import WhoBatchEditModal from "$lib/components/eventProducts/WhoBatchEditModal.svelte";
  import EventStats from "$lib/components/EventStats.svelte";
  import EventDocumentsBloc from "$lib/components/documents/EventDocumentsBloc.svelte";
  import DocumentsPanel from "$lib/components/documents/DocumentsPanel.svelte";
  import ResizableSidePanel from "$lib/components/ui/ResizableSidePanel.svelte";
  import { documentsAccess } from "$lib/documents/documents-access.svelte";
  import ExportMenu from "$lib/components/ui/ExportMenu.svelte";
  import PrintButton from "$lib/components/ui/PrintButton.svelte";
  import type { ExportEntry } from "$lib/components/ui/export-entry";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { hoverHelp } from "$lib/stores/hover-help.svelte";
  // Services
  import { reportActionError } from "$lib/utils/report-action-error";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { IntentKey } from "$lib/db-sync/intent-key";
  import { UnitConverter } from "$lib/utils/UnitConverter";

  import LeftPanel from "$lib/components/ui/LeftPanel.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";

  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { fade } from "svelte/transition";

  import { route } from "$lib/router";

  import { navBarStore } from "../stores/NavBarStore.svelte";
  import { formatDateRange } from "$lib/utils/date-helpers";
  import { formatDateShort } from "../utils/products-display";

  import BadgeEventStatus from "../components/ui/BadgeEventStatus.svelte";
  import HelpAction from "../components/ui/HelpAction.svelte";
  import InfoCollapse from "../components/ui/InfoCollapse.svelte";
  import { online } from "svelte/reactivity/window";
  import {
    shareOrDownload,
    downloadFile,
    toSlug,
  } from "$lib/utils/share-utils";
  import { createScopedInit } from "$lib/utils/scoped-init.svelte";

  // Mapping des icônes pour les statuts d'achat
  const statusIcons = {
    Package,
    MessageCircleQuestionMark,
    ShoppingCart,
    Clock,
    CircleCheck,
    CircleX,
    ClipboardCheck,
    PackageCheck,
  };

  // État local : quel produit a son modal ouvert, et sur quel onglet
  let openModalProductId = $state<string | null>(null);
  let openModalTab = $state<string>("recettes");

  // État local pour les modaux groupés
  let whoEditModalOpen = $state(false);
  let storeEditModalOpen = $state(false);
  let groupEditProductIds = $state<string[]>([]);
  let groupEditProducts = $state<any[]>([]);

  // État local pour le modal d'achat groupé
  let groupPurchaseModalOpen = $state(false);

  // État pour le modal d'impression
  let printModalOpen = $state(false);
  let groupPurchaseProducts = $state<any[]>([]);

  // =========================================================================
  // EXPORT MARKDOWN & CSV
  // =========================================================================

  function getSlug(): string {
    return toSlug(eventName) || "produits";
  }

  function getExportDateSuffix(): string {
    const { start, end } = productsStore.dateStore.current ?? {};
    const fmt = (d: string) =>
      new Date(d)
        .toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })
        .replace(/\//g, "-");
    if (start && end) {
      return `_${fmt(start)}--${fmt(end)}`;
    }
    if (start) {
      return `_${fmt(start)}`;
    }
    return "";
  }

  function handleExportMarkdown() {
    const markdown = productsStore.exportToMarkdown(eventName);
    shareOrDownload(
      markdown,
      `${getSlug()}-courses${getExportDateSuffix()}.md`,
    );
  }

  function handleExportCsv() {
    const csv = productsStore.exportToCsv();
    downloadFile(
      csv,
      `${getSlug()}-courses${getExportDateSuffix()}.csv`,
      "text/csv;charset=utf-8",
    );
  }

  // Menu d'export du header : libellés courts, l'accent reste au bouton.
  const headerExportEntries: ExportEntry[] = [
    {
      id: "markdown",
      label: "Texte (Markdown)",
      icon: Download,
      onSelect: handleExportMarkdown,
    },
    {
      id: "csv",
      label: "CSV (Excel)",
      icon: Download,
      onSelect: handleExportCsv,
    },
  ];

  // Bascule carte / compact : état de page, partagé par la liste et la barre
  // mobile (la bascule du contenu reste en place au-dessus de 1024 px).
  let viewMode = $state<"card" | "compact">("card");
  let showRecipeDetails = $state(false);

  // État local pour le modal d'ajout de produit
  let isAddProductModalOpen = $state(false);

  // État de chargement
  let isLoading = $state(true);

  // =========================================================================
  // INITIALISATION
  // =========================================================================

  // Récupérer l'eventId depuis les paramètres de route
  let eventId = $derived(route.params.id);

  const currentEvent = $derived(
    eventId ? eventsStore.getEventById(eventId) : null,
  );

  // Calculer les informations de l'événement
  const eventName = $derived(currentEvent?.name ?? "");
  const startDate = $derived(currentEvent?.dateStart ?? null);
  const endDate = $derived(currentEvent?.dateEnd ?? null);

  const eventIsPassed = $derived(endDate && new Date() > new Date(endDate));

  const hasUndatedRecipes = $derived(
    currentEvent?.meals?.some(
      (meal) => meal.date === "" && meal.recipes?.length > 0,
    ) ?? false,
  );

  // ProductsStore se matérialise à l'ARRIVÉE de l'event : le guard
  // (`ensureEvent`) garantit la cible au montage, cet effet couvre le reste
  // (cache froid, changement d'event sans remontage du composant).
  // Le verdict décide du marquage : ready/stale seulement ; failed ouvre
  // « Réessayer » sans marquer (ADR 0009 — init d'une page event).
  const eventInit = createScopedInit({
    key: () => (eventId && currentEvent ? eventId : null),
    init: (id) => {
      isLoading = true;
      return productsStore.initialize(id).finally(() => {
        isLoading = false;
      });
    },
    retry: (id) => productsStore.retry(id),
    onError: (error) =>
      console.error(
        "[EventProductsPage] Erreur lors de l'initialisation:",
        error,
      ),
  });

  // Fonctions pour contrôler l'ouverture/fermeture
  function openModal(productId: string, tab: string = "recettes") {
    openModalTab = tab;
    openModalProductId = productId;
  }

  function closeModal() {
    openModalProductId = null;
  }

  // Fonctions pour les modaux groupés
  function openGroupEditModal(
    type: "store" | "who",
    productIds: string[],
    products: any[],
  ) {
    groupEditProductIds = productIds;
    groupEditProducts = products;

    if (type === "who") {
      whoEditModalOpen = true;
    } else {
      storeEditModalOpen = true;
    }
  }

  function closeGroupEditModal(type?: "store" | "who") {
    if (!type || type === "who") {
      whoEditModalOpen = false;
    }
    if (!type || type === "store") {
      storeEditModalOpen = false;
    }
    groupEditProductIds = [];
    groupEditProducts = [];
  }

  function handleGroupEditSuccess(result: any) {
    // Le ProductsStore va automatiquement se mettre à jour via le realtime
    console.log(
      `[ProductsTable] Modification groupée réussie: ${result.updatedCount} produits`,
    );
  }

  // Fonctions pour le modal d'achat groupé
  function openGroupPurchaseModal(products: any[]) {
    // 🚨 FILTRER SEULEMENT LES PRODUITS AVEC QUANTITÉS MANQUANTES
    const productsWithMissingQuantities = products.filter((product) => {
      const productModel = productsStore.getProductModelById(product.id);
      return productModel?.stats.hasMissing;
    });

    console.log(
      `[ProductsTable] openGroupPurchaseModal: ${products.length} produits reçus → ${productsWithMissingQuantities.length} produits avec quantités manquantes`,
    );

    groupPurchaseProducts = productsWithMissingQuantities;
    groupPurchaseModalOpen = true;
  }

  function closeGroupPurchaseModal() {
    groupPurchaseModalOpen = false;
    groupPurchaseProducts = [];
  }

  function handleGroupPurchaseSuccess() {
    // Le ProductsStore va automatiquement se mettre à jour via le realtime
    console.log("[ProductsTable] Achat groupé créé avec succès");
    closeGroupPurchaseModal();
  }

  function handleOpenAddProductModal() {
    isAddProductModalOpen = true;
  }

  // Validation rapide individuelle
  async function handleQuickValidation(product: any, productInDateRange: any) {
    if (!allowWrite()) return;
    try {
      const missingQuantities = productInDateRange.missingQuantities || [];
      if (missingQuantities.length === 0) {
        console.log(
          "Aucune quantité manquante à valider pour ce produit dans cette période",
        );
        return;
      }

      // CONVERSIONS : Les missingQuantities sont négatives, les convertir en positif pour les achats
      // et normaliser les unités (kg→gr., l.→ml) pour le stockage
      const normalizedQuantities = missingQuantities
        .filter((qty) => qty.q < 0)
        .map((qty) => ({ ...qty, q: Math.abs(qty.q) }))
        .map((qty) => {
          const normalized = UnitConverter.normalize(qty.q, qty.u);
          return { q: normalized.quantity, u: normalized.unit };
        });

      // Utiliser ProductsStore qui a déjà le guard intégré. L'intention est
      // propre au couple (event, produit) : un rejeu après rechargement
      // retrouve le même achat, une autre validation repart d'une clé neuve.
      const intent = new IntentKey(
        `quick-purchase:${eventId ?? "none"}:${product.id}`,
        { persist: true },
      );
      await productsStore.createPurchase(
        product.id,
        normalizedQuantities,
        {
          store: product.storeInfo?.storeName ?? null,
          notes: "",
          invoiceId: `VALID_${intent.key("invoice")}`,
        },
        intent,
      );
      intent.clear();

      console.log(
        `[ProductsTable] Validation rapide créée pour ${product.productName}`,
      );
    } catch (error) {
      reportActionError(error, {
        context: "EventProductsPage.quickValidation",
      });
    }
  }

  let GlobalPurchasesModalisOpen = $state(false);

  // Facture groupée ouverte dans la modale de détail (FACTURE_*)
  let openInvoiceId = $state<string | null>(null);

  // =========================================================================
  // PERMISSIONS & INVITATION
  // =========================================================================

  /**
   * Vérifie si l'utilisateur peut éditer les produits de l'événement
   * Même logique que EventEditPage
   */
  const canEdit = $derived(
    online.current &&
      eventsStore.canUserEditEvent(eventId || "", globalState.userId || "") &&
      currentEvent?.status !== "canceled",
  );

  // =========================================================================
  // NAVBAR CONFIGURATION
  // =========================================================================

  $effect(() => {
    navBarStore.setConfig({
      actions: navActions,
      // Barre mobile : la page compose ses actions (bascule et overflow) ; la
      // barre fournit le déclencheur de panneau et la recherche intégrée.
      dockActions,
      // La recherche mobile vit dans la barre et lit le même store que
      // l'input du drawer de filtres : une seule source, aucune divergence
      // entre les deux inputs.
      dockSearch: {
        placeholder: "Rechercher un produit, une recette...",
        value: () => productsStore.filters.searchQuery,
        onInput: (value) => productsStore.setSearchQuery(value),
      },
    });
  });

  //
</script>

{#snippet navActions()}
  <div class="flex items-center gap-2">
    <ExportMenu iconOnly menuClass="w-48" entries={headerExportEntries} />
    <PrintButton
      label="Imprimer la liste"
      onclick={() => (printModalOpen = true)}
    />
  </div>
{/snippet}

{#snippet dockActions()}
  <ProductsDockActions
    bind:viewMode
    onExportText={handleExportMarkdown}
    onExportExcel={handleExportCsv}
    onPrint={() => (printModalOpen = true)}
  />
{/snippet}
<ActiveFiltersIndicator />

<ResizableSidePanel
  open={documentsAccess.isOpen &&
    documentsAccess.active &&
    !globalState.isMobile}
  persistKey="event-docs-panel-width"
  sideLabel="Documents"
  resizerLabel="Redimensionner les documents"
  sideHeight="fill"
>
  {#snippet main()}
    <div class="flex">
      <div class="shrink-0 print:hidden">
        <LeftPanel sticky={true}>
          <ProductsFilters />
        </LeftPanel>
      </div>

      <div class="min-w-0 flex-1 overflow-x-clip" transition:fade>
        <PageContent class="space-y-6">
          {#if isLoading && !(eventId && productsStore.hasDataFor(eventId))}
            <!-- Skeletons pendant le chargement — levés dès que le cache du périmètre
         est rendu (cache-first), sans attendre la fin de la passe réseau. -->
            <div class="space-y-6">
              <!-- Skeleton header N0 -->
              <div class="space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-3">
                  <div class="skeleton h-8 w-64"></div>
                  <div class="skeleton h-6 w-40"></div>
                </div>
                <div class="flex flex-wrap gap-2">
                  <div class="skeleton h-6 w-24"></div>
                  <div class="skeleton h-6 w-24"></div>
                  <div class="skeleton h-6 w-24"></div>
                </div>
              </div>

              <!-- Skeleton carte de synthèse -->
              <div
                class="rounded-box border-line bg-base-100 border p-4 shadow-sm"
              >
                <div class="skeleton h-14 w-72"></div>
                <div class="skeleton mt-3 h-6 w-48"></div>
              </div>

              <!-- Skeleton aide collapse -->
              <div
                class="rounded-box border-line bg-base-100 border p-4 shadow-sm"
              >
                <div class="skeleton mb-2 h-6 w-32"></div>
                <div class="space-y-2">
                  <div class="skeleton h-4 w-full"></div>
                  <div class="skeleton h-4 w-5/6"></div>
                  <div class="skeleton h-4 w-4/6"></div>
                </div>
              </div>

              <!-- Skeleton produits list -->
              <div class="space-y-4">
                {#each Array(3) as _, i (i)}
                  <div
                    class="rounded-box border-line bg-base-100 border p-4 shadow-sm"
                  >
                    <div class="mb-3 flex items-center justify-between">
                      <div class="skeleton h-6 w-48"></div>
                      <div class="flex gap-2">
                        <div class="skeleton h-8 w-8 rounded-full"></div>
                        <div class="skeleton h-8 w-8 rounded-full"></div>
                      </div>
                    </div>
                    <div
                      class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3"
                    >
                      {#each Array(3) as __, j (j)}
                        <div class="card-compact card bg-base-200">
                          <div class="card-body">
                            <div class="skeleton mb-2 h-5 w-32"></div>
                            <div class="skeleton h-4 w-full"></div>
                            <div class="skeleton mt-1 h-4 w-3/4"></div>
                          </div>
                        </div>
                      {/each}
                    </div>
                  </div>
                {/each}
              </div>
            </div>
          {:else}
            <!-- Contenu une fois chargé -->
            {#if eventInit.failedFor === eventId && !(eventId && productsStore.hasDataFor(eventId))}
              <div class="mb-4">
                <RetryNotice
                  message="Impossible de charger les produits et aucune copie locale n'est disponible."
                  retrying={eventInit.retrying}
                  onRetry={() => eventInit.retry()}
                />
              </div>
            {/if}
            <PageHeader
              class="print:hidden"
              title={eventName || "Produits"}
              dateRange={formatDateRange(startDate, endDate)}
            >
              {#snippet badge()}
                {#if currentEvent}
                  <BadgeEventStatus status={currentEvent.status} />
                {/if}
              {/snippet}

              {#snippet meta()}
                {#if currentEvent}
                  <EventStats {currentEvent} />
                {/if}
              {/snippet}
            </PageHeader>

            <InfoCollapse
              variant="page"
              summary="Gérer les produits nécessaires à l'événement, les achats et les dépenses. La liste se met à jour dès que les menus changent."
            >
              <h3>Ajouter et filtrer</h3>
              <ul>
                <li>
                  <strong>Ajouter un produit hors recettes</strong> avec
                  <HelpAction icon={Plus} label="Ajouter" /> dans la barre de résumé.
                </li>
                <li>
                  <strong>Filtrer</strong> par type, température, date, manquant
                  ou magasin — le bouton filtres
                  <HelpAction icon={Funnel} shape="circle" /> en bas à gauche sur
                  mobile, panneau de gauche sur desktop.
                </li>
              </ul>

              <h3>Achats, magasins et responsables</h3>
              <ul>
                <li>
                  <strong>Déclarer un achat</strong> en cliquant dans la zone
                  d'achat d'un produit, ou via
                  <HelpAction label="manque : …" /> pour la quantité manquante ; pour
                  tout un groupe, utilisez
                  <HelpAction icon={ShoppingCart} label="Achat groupé" />. Un
                  achat peut être une commande avec une date de réception.
                </li>
                <li>
                  <strong>Affecter un magasin ou un responsable</strong> avec
                  les boutons magasin <HelpAction icon={Store} /> et responsable
                  <HelpAction icon={Users} />, produit par produit ou pour tout
                  un groupe depuis l'en-tête.
                </li>
              </ul>

              <h3>Quantités, dépenses et exports</h3>
              <ul>
                <li>
                  <strong>Ajuster la quantité réclamée</strong> d'un produit, et éventuellement
                  le remplacer ; la carte des besoins signale si les quantités calculées
                  ont changé depuis cet ajustement.
                </li>
                <li>
                  <strong>Consulter ou ajouter une dépense</strong> via
                  <HelpAction label="Voir, ajouter" /> dans la barre de résumé. Les
                  dépenses sont indépendantes des achats et restent possibles après
                  l'événement.
                </li>
                <li>
                  <strong>Exporter</strong> la liste via le bouton export
                  <HelpAction icon={Download} shape="circle" /> — Texte (Markdown),
                  CSV (Excel) — et <strong>l'imprimer</strong> via le bouton
                  impression
                  <HelpAction icon={Printer} shape="circle" />. Les exports
                  reprennent la liste filtrée telle qu'affichée.
                </li>
              </ul>

              <h3>Bon à savoir</h3>
              <ul>
                <li>
                  Tous les participants invités peuvent modifier les produits,
                  les achats et les dépenses.
                </li>
              </ul>
            </InfoCollapse>

            <!-- Synthèse interactive : carte N1, SummaryBar en N2. -->
            <div
              class="rounded-box border-line bg-base-100 border p-4 shadow-sm print:hidden"
            >
              <div class="space-y-4">
                {#if hasUndatedRecipes}
                  <div
                    class="alert alert-soft alert-warning max-sm:alert-vertical"
                  >
                    <CircleAlert class="size-5 shrink-0" />
                    <div>
                      <span class="font-bold">Recettes non planifiées</span>
                      <p class="text-sm">
                        Cet événement contient des recettes « mise de côté »
                        sans date attribuée. Leurs ingrédients ne sont pas
                        comptabilisés dans les besoins affichés ci-dessous.
                      </p>
                    </div>
                  </div>
                {/if}

                {#if eventIsPassed}
                  <div
                    class="alert alert-soft alert-warning max-sm:alert-vertical"
                    id="info-past-event"
                  >
                    <CircleAlert class="size-5 shrink-0" />
                    Toutes les dates de cet événement sont passées. Il n'est plus
                    possible de modifier les produits.
                  </div>
                {/if}

                <!-- Barre résumé produits/dépenses (segment produits masqué si event passé) -->
                <div
                  class="flex w-full flex-wrap justify-center gap-10 md:justify-end"
                >
                  <SummaryBar
                    completed={productsStore.completionStats.completed}
                    missing={productsStore.completionStats.missing}
                    total={productsStore.completionStats.total}
                    totalGlobal={productsStore.financialStats.totalGlobal}
                    canEdit={!!canEdit}
                    showProducts={!eventIsPassed}
                    onAddProduct={handleOpenAddProductModal}
                    onOpenPurchases={() => (GlobalPurchasesModalisOpen = true)}
                  />
                </div>

                <!-- Achats groupés -->
                <GroupedInvoicesBar
                  canEdit={!!canEdit}
                  onInvoiceClick={(id) => (openInvoiceId = id)}
                />
              </div>
            </div>

            <!-- Bloc Documents attachés -->
            <EventDocumentsBloc
              eventId={eventId ?? ""}
              tag="produit"
              tagLabel="Produits"
              canEdit={!!canEdit}
            />

            <!-- header print -->
            <div class="print-only">
              <h2 class="text-lg font-bold">
                Produits pour {eventName}, du {formatDateShort(
                  productsStore.dateStore.start ?? startDate ?? "",
                )} au {formatDateShort(
                  productsStore.dateStore.end ?? endDate ?? "",
                )}
              </h2>
            </div>

            <ProductsCards
              bind:viewMode
              bind:showRecipeDetails
              {currentEvent}
              loaded={eventInit.doneFor === eventId}
              onOpenModal={openModal}
              onOpenGroupEditModal={openGroupEditModal}
              onOpenGroupPurchaseModal={openGroupPurchaseModal}
              onQuickValidation={handleQuickValidation}
              disabled={!canEdit}
            />
          {/if}

          <!-- Vue Mobile Cards -->

          <ProductModal
            productId={openModalProductId || ""}
            initialTab={openModalTab}
            onClose={closeModal}
          />
          <RecipeDetailDrawer />
          <InvoiceDetailModal
            invoiceId={openInvoiceId}
            onClose={() => (openInvoiceId = null)}
          />

          {#if whoEditModalOpen}
            <WhoBatchEditModal
              productIds={groupEditProductIds}
              products={groupEditProducts}
              onClose={() => closeGroupEditModal("who")}
              onSuccess={handleGroupEditSuccess}
            />
          {/if}

          {#if storeEditModalOpen}
            <StoreBatchEditModal
              productIds={groupEditProductIds}
              products={groupEditProducts}
              onClose={() => closeGroupEditModal("store")}
              onSuccess={handleGroupEditSuccess}
            />
          {/if}

          {#if groupPurchaseModalOpen}
            <GroupPurchaseModal
              products={groupPurchaseProducts}
              onClose={closeGroupPurchaseModal}
              onSuccess={handleGroupPurchaseSuccess}
            />
          {/if}

          <AddProductModal bind:open={isAddProductModalOpen} />

          <GlobalPurchasesModal bind:isOpen={GlobalPurchasesModalisOpen} />

          {#if globalState.isDesktop}
            <div class="fixed bottom-0 left-0 z-50 transition-all print:hidden">
              <div
                class="rounded-tr-box bg-blue-100 text-blue-800 {hoverHelp.isExpanded
                  ? ' w-fit px-4 py-2'
                  : '  cursor-pointer px-3 py-2'}"
              >
                {#if hoverHelp.isExpanded}
                  <div class="flex items-center justify-center">
                    <Info class="me-2 size-5" />
                    {hoverHelp.msg}

                    <button
                      class="btn btn-circle btn-ghost btn-xs ms-3"
                      onclick={() => hoverHelp.collapse()}
                    >
                      <X class="h-4 w-4" />
                    </button>
                  </div>
                {:else}
                  <div
                    class="flex items-center justify-center"
                    role="button"
                    tabindex="0"
                    onclick={() => hoverHelp.expand()}
                    onkeydown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        hoverHelp.expand();
                      }
                    }}
                    aria-label="Aide"
                  >
                    <Info class="size-6" />
                  </div>
                {/if}
              </div>
            </div>
          {/if}
        </PageContent>
      </div>
    </div>
  {/snippet}
  {#snippet side()}
    <DocumentsPanel />
  {/snippet}
</ResizableSidePanel>

<ConfirmModal
  isOpen={printModalOpen}
  title="Imprimer la liste de courses"
  message="Vous pouvez affiner les produits à imprimer en utilisant les filtres (dates, type, magasin, responsable…). Lors de l'impression, ajustez les options « Marges » et « Échelle » du navigateur pour un rendu optimal."
  variant="info"
  confirmLabel="Imprimer"
  cancelLabel="Annuler"
  onConfirm={() => {
    printModalOpen = false;
    setTimeout(() => {
      window.print();
    }, 300);
  }}
  onCancel={() => (printModalOpen = false)}
/>

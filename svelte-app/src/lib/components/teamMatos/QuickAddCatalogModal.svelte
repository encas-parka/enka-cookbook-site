<script lang="ts">
  import { X, Check, Minus, Plus, MapPin, ChevronDown } from "@lucide/svelte";
  import { onMount, tick } from "svelte";
  import { selectOnFocus } from "$lib/attachments/selectOnFocus.svelte";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import Suggestions from "$lib/components/ui/Suggestions.svelte";
  import ListSearchInput from "$lib/components/ui/ListSearchInput.svelte";
  import CheckboxBadge from "$lib/components/ui/CheckboxBadge.svelte";
  import CatalogItemRow from "$lib/components/teamMatos/CatalogItemRow.svelte";
  import MaterielTypeGroup from "$lib/components/teamMatos/MaterielTypeGroup.svelte";
  import {
    MATERIEL_CATALOG,
    CATALOG_TYPE_GROUPS,
  } from "$lib/constants/materiel-catalog";
  import {
    MATERIEL_TYPE_ORDER,
    getMaterielTypeConfig,
  } from "$lib/utils/materiel.utils";
  import { materielStore } from "$lib/stores/MaterielStore.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { IntentKey } from "$lib/db-sync/intent-key";
  import type {
    CatalogItem,
    CatalogType,
  } from "$lib/constants/materiel-catalog";
  import {
    searchMaterielCatalog,
    normalizeMaterielName,
  } from "$lib/utils/materiel-search";
  import { inferCatalogRefForCustomName } from "$lib/utils/materiel-catalog-graph";
  import { fetchAndCacheMaterielCatalog } from "$lib/services/pb-materiel-catalog";

  interface Props {
    isOpen: boolean;
    onClose: () => void;
    teamId: string;
    teamName: string;
  }

  let { isOpen, onClose, teamId, teamName }: Props = $props();

  /**
   * Ligne hors catalogue créée dans la modale. Le rattachement est inféré du
   * nom, modifiable par détachement confirmé ; un nom retouché le recalcule
   * (ADR 0022). Le type vit dans `detailsByKey` avec celui des créations
   * catalogue ; `typeTouched` empêche une ré-inférence de l'écraser.
   */
  interface CustomLine {
    id: string;
    name: string;
    quantity: number;
    ref: { slug: string; entryName: string } | null;
    detached: boolean;
    typeTouched: boolean;
  }

  interface LineDetails {
    description: string;
    location: string;
    type: string;
  }

  let searchQuery = $state("");
  let quantities = $state<Record<string, number>>({});
  let customLines = $state<CustomLine[]>([]);
  let detailsByKey = $state<Record<string, LineDetails>>({});
  /** Ouverture mobile du bloc description/lieu d'une création catalogue, par `detailKey` ; sans effet ≥ sm. */
  let detailsExpandedByKey = $state<Record<string, boolean>>({});
  /** Filtre « Inventorié » : ne garder que les items déjà possédés. */
  let inventoriedOnly = $state(false);
  /** Accordéon mobile des groupes catalogue ; ignoré en desktop. */
  let openType = $state<string | null>(null);
  let loading = $state(false);
  /** Miroir PocketBase rafraîchi au montage (handler, jamais en $effect) ; repli = source versionnée. */
  let catalogOverride = $state<CatalogItem[] | null>(null);
  let detachConfirmId = $state<string | null>(null);
  let listElement: HTMLElement | undefined;

  const catalog = $derived(catalogOverride ?? MATERIEL_CATALOG);

  onMount(() => {
    void fetchAndCacheMaterielCatalog()
      .then((fresh) => {
        if (fresh.length === 0) return;
        catalogOverride = fresh;
        const added: Record<string, LineDetails> = {};
        for (const item of fresh) {
          const key = `catalog:${item.slug}`;
          if (!(key in detailsByKey)) {
            added[key] = { description: "", location: "", type: item.type };
          }
        }
        if (Object.keys(added).length > 0) {
          detailsByKey = { ...detailsByKey, ...added };
        }
      })
      .catch(() => {});
  });

  /** Slots par nom catalogue : un rejeu dans la session garde les ids. */
  const createIntent = $derived(new IntentKey(`materiel:quick-add:${teamId}`));

  const existingByCatalogName = $derived.by(() => {
    const result: Record<string, { id: string; quantity: number }> = {};
    for (const m of materielStore.getMaterielsByOwner(teamId)) {
      result[m.name] = { id: m.id, quantity: m.quantity ?? 0 };
    }
    return result;
  });

  /** Noms normalisés de tout l'inventaire de l'équipe (source du filtre Inventorié). */
  const inventoriedKeys = $derived(
    new Set(
      materielStore
        .getMaterielsByOwner(teamId)
        .map((m) => normalizeMaterielName(m.name)),
    ),
  );

  const availableLocations = $derived.by(() => {
    const locations = new Set<string>();
    for (const m of materielStore.getMaterielsByOwner(teamId)) {
      if (m.location) locations.add(m.location);
    }
    return Array.from(locations).sort();
  });

  // Création d'inventaire : moteur catalogue, contexte "inventory"
  // (variantes avant leur main dans chaque famille — ADR 0022).
  const catalogByType = $derived.by(() => {
    const map = new Map<CatalogType, CatalogItem[]>();
    const q = searchQuery.trim();
    const searched =
      q.length > 0
        ? searchMaterielCatalog(q, catalog, {
            context: "inventory",
            limit: 0,
          }).map((hit) => hit.item)
        : catalog;
    const items = inventoriedOnly
      ? searched.filter((item) =>
          inventoriedKeys.has(normalizeMaterielName(item.name)),
        )
      : searched;
    for (const item of items) {
      const list = map.get(item.type) || [];
      list.push(item);
      map.set(item.type, list);
    }
    return map;
  });

  /** Recherche ou filtre Inventorié : tous les groupes catalogue sont dépliés. */
  const catalogForcedOpen = $derived(
    searchQuery.trim().length > 0 || inventoriedOnly,
  );

  /**
   * Une ligne custom est inventoriée si son nom — ou le nom catalogue de
   * son rattachement non détaché — désigne un item déjà possédé : créée
   * sous un nom libre, un renommage peut donc la rendre inventoriée.
   */
  function isInventoriedCustomLine(line: CustomLine): boolean {
    if (inventoriedKeys.has(normalizeMaterielName(line.name))) return true;
    return (
      !line.detached &&
      line.ref !== null &&
      inventoriedKeys.has(normalizeMaterielName(line.ref.entryName))
    );
  }

  const visibleCustomLines = $derived(
    inventoriedOnly
      ? customLines.filter((line) => isInventoriedCustomLine(line))
      : customLines,
  );

  const summary = $derived.by(() => {
    let itemCount = 0;
    let totalQty = 0;
    for (const [, qty] of Object.entries(quantities)) {
      if (qty > 0) {
        itemCount++;
        totalQty += qty;
      }
    }
    for (const line of customLines) {
      if (line.quantity > 0) {
        itemCount++;
        totalQty += line.quantity;
      }
    }
    return { itemCount, totalQty };
  });

  const hasChanges = $derived.by(() => {
    for (const [name, qty] of Object.entries(quantities)) {
      const existing = existingByCatalogName[name];
      const oldQty = existing?.quantity ?? 0;
      if (qty !== oldQty) return true;
    }
    for (const line of customLines) {
      if (line.quantity > 0 && line.name.trim().length >= 2) return true;
    }
    return false;
  });

  const hasSelection = $derived(summary.itemCount > 0);

  const detachConfirmLine = $derived(
    customLines.find((line) => line.id === detachConfirmId) ?? null,
  );

  function setQuantity(itemName: string, qty: number) {
    quantities[itemName] = qty;
  }

  function setDetail(key: string, field: keyof LineDetails, value: string) {
    const current = detailsByKey[key] ?? {
      description: "",
      location: "",
      type: "other",
    };
    detailsByKey[key] = { ...current, [field]: value };
  }

  function locationSuggestions(current: string) {
    const value = current.trim();
    return availableLocations
      .filter((location) => location !== value)
      .map((location) => ({ id: location, label: location }));
  }

  /** Un alias exact n'est PAS un nom exact : il offre toujours la création. */
  function hasExactName(rawName: string): boolean {
    const key = normalizeMaterielName(rawName);
    return (
      catalog.some((item) => normalizeMaterielName(item.name) === key) ||
      materielStore
        .getMaterielsByOwner(teamId)
        .some((m) => normalizeMaterielName(m.name) === key) ||
      customLines.some((line) => normalizeMaterielName(line.name) === key)
    );
  }

  const canCreateCustom = $derived.by(() => {
    const query = searchQuery.trim();
    return query.length >= 2 && !hasExactName(query);
  });

  function createCustomLine(rawName: string) {
    const name = rawName.trim();
    if (name.length < 2 || hasExactName(name)) return;
    const id = `custom:${normalizeMaterielName(name)}`;
    if (customLines.some((line) => line.id === id)) return;
    const inferred = inferCatalogRefForCustomName(name, catalog);
    const line: CustomLine = {
      id,
      name,
      quantity: 1,
      ref: inferred
        ? { slug: inferred.slug, entryName: inferred.entryName }
        : null,
      detached: false,
      typeTouched: false,
    };
    detailsByKey[id] = {
      description: "",
      location: "",
      type: inferred?.entry.type ?? "other",
    };
    customLines = [line, ...customLines];
    searchQuery = "";
  }

  function renameCustom(line: CustomLine, value: string) {
    line.name = value;
    const name = value.trim();
    if (name.length < 2) return;
    // Un changement de nom réinitialise le détachement et recalcule le slug ;
    // un type choisi à la main n'est jamais écrasé par la ré-inférence.
    const inferred = inferCatalogRefForCustomName(name, catalog);
    line.detached = false;
    line.ref = inferred
      ? { slug: inferred.slug, entryName: inferred.entryName }
      : null;
    if (!line.typeTouched) {
      detailsByKey[line.id] = {
        ...(detailsByKey[line.id] ?? {
          description: "",
          location: "",
          type: "other",
        }),
        type: inferred?.entry.type ?? "other",
      };
    }
  }

  function setCustomQuantity(line: CustomLine, qty: number) {
    if (!Number.isFinite(qty)) return;
    line.quantity = Math.max(0, Math.floor(qty));
  }

  /** Resynchronise le DOM : la valeur bornée peut égaler l'état précédent. */
  function syncCustomInput(
    line: CustomLine,
    e: Event & { currentTarget: HTMLInputElement },
  ) {
    const parsed = parseInt(e.currentTarget.value);
    setCustomQuantity(line, parsed);
    e.currentTarget.value = String(
      Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : line.quantity,
    );
  }

  function setCustomType(line: CustomLine, type: string) {
    line.typeTouched = true;
    setDetail(line.id, "type", type);
  }

  function removeCustomLine(line: CustomLine) {
    customLines = customLines.filter((item) => item.id !== line.id);
    delete detailsByKey[line.id];
    if (detachConfirmId === line.id) detachConfirmId = null;
  }

  function requestDetach(line: CustomLine) {
    detachConfirmId = line.id;
  }

  function confirmDetach() {
    const line = detachConfirmLine;
    if (line) line.detached = true;
    detachConfirmId = null;
  }

  /** Focus de la recherche à l'ouverture, sans attribut `autofocus` (a11y). */
  function focusSearchInput(node: HTMLElement) {
    node.querySelector<HTMLInputElement>("input")?.focus();
  }

  function focusNeedInput(lineId: string) {
    const row = Array.from(
      listElement?.querySelectorAll<HTMLElement>("[data-line-id]") ?? [],
    ).find((el) => el.dataset.lineId === lineId);
    const input = row?.querySelector<HTMLInputElement>(
      'input[aria-label="Quantité"]',
    );
    input?.focus();
    input?.select();
  }

  /** Une seule voie de création pour le clic et le raccourci Entrée. */
  async function createCustomFromQuery() {
    const name = searchQuery.trim();
    if (!canCreateCustom) return;
    createCustomLine(name);
    await tick();
    focusNeedInput(`custom:${normalizeMaterielName(name)}`);
  }

  function handleSearchKeydown(event: KeyboardEvent) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    void createCustomFromQuery();
  }

  let wasOpen = false;
  $effect(() => {
    if (!isOpen) {
      wasOpen = false;
      return;
    }
    if (wasOpen) return;
    wasOpen = true;
    const init: Record<string, number> = {};
    const details: Record<string, LineDetails> = {};
    for (const item of catalog) {
      const existing = existingByCatalogName[item.name];
      if (existing) init[item.name] = existing.quantity;
      details[`catalog:${item.slug}`] = {
        description: "",
        location: "",
        type: item.type,
      };
    }
    quantities = init;
    detailsByKey = details;
    customLines = [];
    searchQuery = "";
    detachConfirmId = null;
    inventoriedOnly = false;
    openType = CATALOG_TYPE_GROUPS.find((g) => g.defaultOpen)?.type ?? null;
  });

  /**
   * Tant que la confirmation de détachement est ouverte, Échap ne ferme
   * qu'elle : la saisie de la modale survit (patron des modales à confirmation).
   */
  function handleContainerClose() {
    if (detachConfirmId) return;
    handleClose();
  }

  $effect(() => {
    if (!detachConfirmId) return;
    const onEscapeCapture = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      detachConfirmId = null;
    };
    window.addEventListener("keydown", onEscapeCapture, true);
    return () => window.removeEventListener("keydown", onEscapeCapture, true);
  });

  async function handleSubmit() {
    if (!allowWrite()) return;
    if (!hasChanges || loading) return;

    loading = true;

    try {
      let created = 0;
      let updated = 0;
      let skipped = 0;

      for (const item of catalog) {
        const newQty = quantities[item.name] ?? 0;
        const existing = existingByCatalogName[item.name];

        if (!existing && newQty > 0) {
          const details = detailsByKey[`catalog:${item.slug}`];
          await materielStore.createMateriel(
            {
              name: item.name,
              type: details?.type || item.type,
              quantity: newQty,
              description: details?.description.trim() || undefined,
              location: details?.location.trim() || undefined,
              catalogRef: item.slug,
              teamId,
            },
            createIntent,
            `catalog:${item.slug}`,
          );
          created++;
        } else if (existing && newQty !== existing.quantity) {
          // Un item déjà possédé reste en quantité seule : aucun lieu, type ou
          // description n'est écrasé depuis cette modale ; 0 ne supprime rien.
          if (newQty > 0) {
            await materielStore.updateMateriel(existing.id, {
              quantity: newQty,
            });
            updated++;
          }
        }
      }

      for (const line of customLines) {
        if (line.quantity <= 0) continue;
        const name = line.name.trim();
        if (name.length < 2) {
          skipped++;
          continue;
        }
        const details = detailsByKey[line.id];
        await materielStore.createMateriel(
          {
            name,
            type: details?.type || "other",
            quantity: line.quantity,
            description: details?.description.trim() || undefined,
            location: details?.location.trim() || undefined,
            // "" explicite : sans lui le store dériverait un slug du nom exact.
            catalogRef: line.detached || !line.ref ? "" : line.ref.slug,
            teamId,
          },
          createIntent,
          `custom:${normalizeMaterielName(name)}`,
        );
        created++;
      }

      const parts: string[] = [];
      if (created > 0) parts.push(`${created} ajouté${created > 1 ? "s" : ""}`);
      if (updated > 0) parts.push(`${updated} mis à jour`);
      if (skipped > 0) parts.push(`${skipped} ignoré${skipped > 1 ? "s" : ""}`);
      if (parts.length > 0) {
        toastService.success(`Matériel : ${parts.join(", ")}`);
      }
      createIntent.clear();
      handleClose();
    } catch (err) {
      reportActionError(err, { context: "QuickAddCatalogModal" });
    } finally {
      loading = false;
    }
  }

  function handleClose() {
    searchQuery = "";
    quantities = {};
    customLines = [];
    detailsByKey = {};
    detachConfirmId = null;
    detailsExpandedByKey = {};
    inventoriedOnly = false;
    openType = null;
    onClose();
  }
</script>

<ModalContainer {isOpen} onClose={handleContainerClose} maxWidth="lg">
  <ModalHeader
    title="Ajouter du matériel"
    subtitle="Catalogue et créations hors catalogue"
    onClose={handleContainerClose}
  />

  <ModalContent>
    <div class="mb-4">
      <div {@attach focusSearchInput}>
        <ListSearchInput
          value={searchQuery}
          onInput={(value) => (searchQuery = value)}
          placeholder="Rechercher dans le catalogue..."
          ariaLabel="Rechercher dans le catalogue"
          onKeydown={handleSearchKeydown}
        />
      </div>
      {#if canCreateCustom}
        <button
          type="button"
          class="btn btn-primary btn-soft border-primary/60 mt-2 w-full"
          data-action="create-custom"
          onclick={() => void createCustomFromQuery()}
        >
          Créer « {searchQuery.trim()} »
        </button>
      {/if}
      <div class="mt-2 flex flex-wrap items-center gap-2">
        <CheckboxBadge
          checked={inventoriedOnly}
          label="Inventorié"
          color="secondary"
          onchange={() => (inventoriedOnly = !inventoriedOnly)}
        />
      </div>
    </div>

    <div class="space-y-3" bind:this={listElement}>
      {#each visibleCustomLines as line (line.id)}
        <div
          class="border-line bg-base-100 flex flex-col gap-2 rounded-lg border px-3 py-2 {line.quantity >
          0
            ? 'ring-neutral/30 ring-2 ring-inset'
            : ''}"
          data-line-id={line.id}
        >
          <div
            class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
          >
            <div class="flex min-w-0 flex-wrap items-center gap-2">
              <input
                type="text"
                class="input min-w-40 flex-1 font-medium sm:w-auto"
                value={line.name}
                aria-label="Nom du matériel"
                oninput={(e) => renameCustom(line, e.currentTarget.value)}
              />
              <label class="select flex max-w-52 items-center gap-1">
                <span class="label">Type</span>
                <select
                  class=" select-sm"
                  value={detailsByKey[line.id]?.type ?? "other"}
                  aria-label="Type"
                  onchange={(e) => setCustomType(line, e.currentTarget.value)}
                >
                  {#each MATERIEL_TYPE_ORDER as typeOption (typeOption)}
                    <option value={typeOption}
                      >{getMaterielTypeConfig(typeOption).label}</option
                    >
                  {/each}
                </select>
              </label>
              {#if line.ref && !line.detached}
                <span class="badge badge-ghost badge-sm gap-1">
                  Catalogue : {line.ref.entryName}
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs"
                    aria-label="Retirer le rattachement"
                    title="Retirer le rattachement"
                    onclick={() => requestDetach(line)}
                  >
                    <X class="size-3" />
                  </button>
                </span>
              {/if}
            </div>

            <div
              class="flex flex-none flex-wrap items-center justify-end gap-1"
            >
              <button
                class="btn btn-square btn-ghost btn-md scroll-mt-40"
                aria-label="Retirer la ligne"
                onclick={() => removeCustomLine(line)}
              >
                <X class="size-5" />
              </button>
              <button
                class="btn btn-square btn-ghost btn-md scroll-mt-40"
                aria-label="Diminuer"
                disabled={line.quantity <= 0}
                onclick={() => setCustomQuantity(line, line.quantity - 1)}
              >
                <Minus class="size-5" />
              </button>
              <input
                type="number"
                min="0"
                step="1"
                value={line.quantity}
                autocomplete="off"
                class="qty-input input input-md w-16 scroll-mt-40 text-center font-semibold tabular-nums"
                aria-label="Quantité"
                {@attach selectOnFocus}
                oninput={(e) => syncCustomInput(line, e)}
              />
              <button
                class="btn btn-square btn-ghost btn-md scroll-mt-40"
                aria-label="Augmenter"
                onclick={() => setCustomQuantity(line, line.quantity + 1)}
              >
                <Plus class="size-5" />
              </button>
            </div>
          </div>

          <div class="flex flex-col gap-2 border-t pt-2 sm:flex-row sm:gap-4">
            <label class="flex flex-1 flex-col gap-1">
              <span class="label text-xs">Description (optionnel)</span>
              <input
                type="text"
                class="input w-full"
                maxlength="100"
                placeholder="Décrivez le matériel..."
                value={detailsByKey[line.id]?.description ?? ""}
                oninput={(e) =>
                  setDetail(line.id, "description", e.currentTarget.value)}
              />
            </label>
            <div class="flex flex-1 flex-col gap-1">
              <span class="label text-xs"> Lieux </span>
              <label class="input w-full">
                <MapPin class="size-4 opacity-50" />
                <input
                  type="text"
                  placeholder="Où c'est stocké"
                  maxlength="50"
                  value={detailsByKey[line.id]?.location ?? ""}
                  oninput={(e) =>
                    setDetail(line.id, "location", e.currentTarget.value)}
                />
              </label>
              <Suggestions
                suggestions={locationSuggestions(
                  detailsByKey[line.id]?.location ?? "",
                )}
                onSuggestionClick={(s) =>
                  setDetail(line.id, "location", s.label)}
                buttonSize="btn-xs"
              />
            </div>
          </div>
        </div>
      {/each}

      {#each CATALOG_TYPE_GROUPS as group (group.type)}
        {const items = $derived(catalogByType.get(group.type) || [])}
        {#if items.length > 0}
          <MaterielTypeGroup
            type={group.type}
            label={group.label}
            count={items.length}
            collapsible
            desktopCollapsible
            forcedOpen={catalogForcedOpen}
            bind:openType
          >
            {#each items as item (item.name)}
              {const isCreation = $derived(
                !existingByCatalogName[item.name] &&
                  (quantities[item.name] ?? 0) > 0,
              )}
              {const detailKey = $derived(`catalog:${item.slug}`)}
              {#if isCreation}
                <CatalogItemRow
                  name={item.name}
                  quantity={quantities[item.name] || 0}
                  existingQuantity={existingByCatalogName[item.name]
                    ?.quantity || 0}
                  existingLabel="déjà possédé"
                  onchange={(qty) => setQuantity(item.name, qty)}
                >
                  {#snippet details()}
                    <div class="flex flex-col gap-2">
                      <button
                        type="button"
                        class="btn btn-ghost btn-xs gap-1 self-start sm:hidden"
                        aria-expanded={detailsExpandedByKey[detailKey] ?? false}
                        aria-controls={`catalog-details-${item.slug}`}
                        onclick={() =>
                          (detailsExpandedByKey[detailKey] = !(
                            detailsExpandedByKey[detailKey] ?? false
                          ))}
                      >
                        Plus d’options
                        <ChevronDown
                          class="size-3 transition-transform {detailsExpandedByKey[
                            detailKey
                          ]
                            ? 'rotate-180'
                            : ''}"
                        />
                      </button>
                      <div
                        id={`catalog-details-${item.slug}`}
                        class="flex flex-col gap-2 sm:flex-row sm:gap-4 {detailsExpandedByKey[
                          detailKey
                        ]
                          ? ''
                          : 'max-sm:hidden'}"
                      >
                        <label class="flex flex-1 flex-col gap-1">
                          <span class="label text-xs"
                            >Description (optionnel)</span
                          >
                          <input
                            type="text"
                            class="input w-full"
                            maxlength="100"
                            placeholder="Décrivez le matériel..."
                            value={detailsByKey[detailKey]?.description ?? ""}
                            oninput={(e) =>
                              setDetail(
                                detailKey,
                                "description",
                                e.currentTarget.value,
                              )}
                          />
                        </label>
                        <div class="flex flex-1 flex-col gap-1">
                          <span class="label text-xs">Lieux</span>
                          <label class="input w-full">
                            <MapPin class="size-4 opacity-50" />
                            <input
                              type="text"
                              placeholder="Où c'est stocké"
                              maxlength="50"
                              value={detailsByKey[detailKey]?.location ?? ""}
                              oninput={(e) =>
                                setDetail(
                                  detailKey,
                                  "location",
                                  e.currentTarget.value,
                                )}
                            />
                          </label>
                          <Suggestions
                            suggestions={locationSuggestions(
                              detailsByKey[detailKey]?.location ?? "",
                            )}
                            onSuggestionClick={(s) =>
                              setDetail(detailKey, "location", s.label)}
                            buttonSize="btn-xs"
                          />
                        </div>
                      </div>
                    </div>
                  {/snippet}
                </CatalogItemRow>
              {:else}
                <CatalogItemRow
                  name={item.name}
                  quantity={quantities[item.name] || 0}
                  existingQuantity={existingByCatalogName[item.name]
                    ?.quantity || 0}
                  existingLabel="déjà possédé"
                  onchange={(qty) => setQuantity(item.name, qty)}
                />
              {/if}
            {/each}
          </MaterielTypeGroup>
        {/if}
      {/each}

      {#if catalogByType.size === 0 && visibleCustomLines.length === 0}
        <div class="text-base-content/60 py-8 text-center">
          {searchQuery.trim().length > 0
            ? `Aucun résultat pour "${searchQuery}"`
            : inventoriedOnly
              ? "Aucun matériel inventorié"
              : "Aucun résultat"}
        </div>
      {/if}
    </div>
  </ModalContent>

  <ModalFooter>
    <div class="flex w-full items-center justify-between">
      <span class="text-base-content/70 text-sm">
        {#if hasSelection}
          {summary.itemCount} item{summary.itemCount > 1 ? "s" : ""} — quantité totale
          : {summary.totalQty}
        {:else}
          Sélectionnez des items
        {/if}
      </span>

      <div class="flex gap-2">
        <button class="btn btn-ghost btn-sm" onclick={handleContainerClose}>
          <X class="size-4" />
          Annuler
        </button>
        <button
          class="btn btn-primary btn-sm"
          onclick={handleSubmit}
          disabled={!hasChanges || loading}
        >
          {#if loading}
            <span class="loading loading-xs loading-spinner"></span>
          {:else}
            <Check class="size-4" />
          {/if}
          Enregistrer
        </button>
      </div>
    </div>
  </ModalFooter>
</ModalContainer>

<ConfirmModal
  isOpen={detachConfirmId !== null}
  title="Retirer le rattachement au catalogue ?"
  message={"Ce rattachement aide à catégoriser le matériel. Ne le retirez que s'il n'a pas de rapport avec votre matériel."}
  confirmLabel="Retirer le rattachement"
  onConfirm={confirmDetach}
  onCancel={() => (detachConfirmId = null)}
/>

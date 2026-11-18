<script lang="ts">
  /**
   * Modale de raison d'une nouvelle version de recette — généraliste, commune
   * au fork d'event et à la duplication classique.
   *
   * Elle porte le formulaire (deux raisons, chacune avec son panneau
   * d'options) et émet l'intention ; la surface d'action orchestre la création
   * et décide du message d'erreur. Une version déjà existante pour l'événement
   * remplace le formulaire par une proposition de réutilisation.
   *
   * Aucune raison n'est pré-sélectionnée : le panneau de chaque raison est
   * visible mais désactivé tant qu'elle n'est pas choisie.
   */
  import { GitBranch, Info, TriangleAlert } from "@lucide/svelte";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import type { RecipesForkSubReasonsOptions } from "$lib/types/pb";
  import type { RecettesForkReason } from "$lib/types/recipes.types";
  import {
    ADAPTATION_REGIME_OPTIONS,
    ADAPTATION_SAISON_OPTIONS,
    CORRECTION_MOTIF_OPTIONS,
    DISABLED_PANEL_HINT,
    MANAGED_REGIME_VALUES,
    MANAGED_SAISON_VALUES,
    ORIENTATION_OPTIONS,
    REASON_OPTIONS,
    sameValueSet,
    type ExistingForkSummary,
    type ExistingVariantSummary,
    type ForkReasonIntent,
  } from "./fork-reason";

  interface Props {
    isOpen: boolean;
    onClose: () => void;
    /** Recette d'origine, rappelée dans l'introduction. */
    recipeTitle?: string;
    /** Événement cible ; absent pour une duplication hors événement. */
    eventName?: string;
    /** Régime/saison de la source, pré-cochés dans les options d'adaptation. */
    initialRegime?: string[] | null;
    initialSaison?: string[] | null;
    /** Version existante pour cet événement — proposée à la place du formulaire. */
    existingFork?: ExistingForkSummary | null;
    /** Lien vers la fiche de la version existante. */
    existingForkHref?: string;
    /** Autres versions du groupe de la source, proposées à la réutilisation. */
    existingVariants?: ExistingVariantSummary[];
    /** L'utilisateur courant est l'auteur de la source (alerte propriétaire). */
    sourceOwnedByCurrentUser?: boolean;
    /** Éditeur de la source, ouvert depuis l'alerte propriétaire. */
    editSourceHref?: string;
    /** Détection d'une version existante en cours. */
    checkingExisting?: boolean;
    /** Soumission en cours : les actions sont désactivées. */
    submitting?: boolean;
    /** Erreur inline renvoyée par la surface d'action. */
    errorMessage?: string | null;
    /** Libellé du bouton primaire (défaut selon le mode). */
    confirmLabel?: string;
    onConfirm: (intent: ForkReasonIntent) => void;
  }

  let {
    isOpen,
    onClose,
    recipeTitle = "",
    eventName = "",
    initialRegime = null,
    initialSaison = null,
    existingFork = null,
    existingForkHref = "",
    existingVariants = [],
    sourceOwnedByCurrentUser = false,
    editSourceHref = "",
    checkingExisting = false,
    submitting = false,
    errorMessage = null,
    confirmLabel = "",
    onConfirm,
  }: Props = $props();

  // L'état initial est lu au montage : l'appelant remonte la modale à chaque
  // ouverture (une ouverture = un formulaire neuf).
  // svelte-ignore state_referenced_locally
  let reason = $state<RecettesForkReason | null>(null);
  // svelte-ignore state_referenced_locally
  let selectedRegime = $state<string[]>(
    (initialRegime ?? []).filter((value) => MANAGED_REGIME_VALUES.has(value)),
  );
  // svelte-ignore state_referenced_locally
  let selectedSaison = $state<string[]>(
    (initialSaison ?? []).filter((value) => MANAGED_SAISON_VALUES.has(value)),
  );
  /** Sous-raisons cochées — une seule famille à la fois (reset au changement de raison). */
  let selectedSubReasons = $state<RecipesForkSubReasonsOptions[]>([]);

  const isAdapter = $derived(reason === "adapter");
  const isCorrection = $derived(reason === "corriger");

  // Les valeurs non pilotées par les cases restent attachées à la version.
  const keptRegime = $derived(
    (initialRegime ?? []).filter((value) => !MANAGED_REGIME_VALUES.has(value)),
  );
  const keptSaison = $derived(
    (initialSaison ?? []).filter((value) => !MANAGED_SAISON_VALUES.has(value)),
  );

  const payloadRegime = $derived([
    ...keptRegime,
    ...ADAPTATION_REGIME_OPTIONS.map((option) => option.value).filter((value) =>
      selectedRegime.includes(value),
    ),
  ]);
  const payloadSaison = $derived([
    ...keptSaison,
    ...ADAPTATION_SAISON_OPTIONS.map((option) => option.value).filter((value) =>
      selectedSaison.includes(value),
    ),
  ]);

  const dirty = $derived(
    reason !== null ||
      selectedSubReasons.length > 0 ||
      !sameValueSet(
        selectedRegime,
        (initialRegime ?? []).filter((value) =>
          MANAGED_REGIME_VALUES.has(value),
        ),
      ) ||
      !sameValueSet(
        selectedSaison,
        (initialSaison ?? []).filter((value) =>
          MANAGED_SAISON_VALUES.has(value),
        ),
      ),
  );

  const modalTitle = $derived(
    existingFork
      ? "Une version existe déjà"
      : `Nouvelle version de « ${recipeTitle} »`,
  );

  const primaryLabel = $derived(
    confirmLabel ||
      (existingFork
        ? "Utiliser cette version"
        : eventName
          ? "Créer la version pour l'événement"
          : "Créer la version"),
  );

  /** Trois fiches au plus, le reste en compteur. */
  const shownVariants = $derived(existingVariants.slice(0, 3));
  const hiddenVariantCount = $derived(
    Math.max(0, existingVariants.length - shownVariants.length),
  );

  const showOwnerWarning = $derived(sourceOwnedByCurrentUser && isCorrection);

  function toggleValue(list: string[], value: string, checked: boolean) {
    return checked ? [...list, value] : list.filter((item) => item !== value);
  }

  function toggleSubReason(
    value: RecipesForkSubReasonsOptions,
    checked: boolean,
  ) {
    selectedSubReasons = checked
      ? [...selectedSubReasons, value]
      : selectedSubReasons.filter((item) => item !== value);
  }

  /** Les deux familles de sous-raisons ne coexistent jamais. */
  function handleReasonChange() {
    selectedSubReasons = [];
  }

  /** Panneau de la raison `value` : actif seulement si elle est choisie. */
  function panelClass(active: boolean): string {
    return active ? "" : "pointer-events-none opacity-50";
  }

  function handleConfirm() {
    if (submitting || checkingExisting) return;

    if (existingFork) {
      onConfirm({ mode: "reuse", forkId: existingFork.id });
      return;
    }

    if (!reason) return;

    onConfirm({
      mode: "create",
      selection: {
        reason,
        subReasons: selectedSubReasons,
        regime: isAdapter ? payloadRegime : null,
        saison: isAdapter ? payloadSaison : null,
      },
    });
  }
</script>

<ModalContainer
  {isOpen}
  {onClose}
  maxWidth="md"
  hasUnsavedChanges={dirty}
  confirmCloseMessage="Vous avez commencé à configurer cette version. Voulez-vous vraiment fermer ?"
>
  <ModalHeader title={modalTitle} {onClose} />
  <ModalContent>
    {#if existingFork}
      <div class="space-y-3" data-role="existing-fork">
        <p class="text-base-content/80 text-sm">
          Une version de <span class="font-semibold">{recipeTitle}</span> existe
          déjà pour {eventName || "cet événement"}. Utilisez-la pour éviter un
          doublon : c'est elle qui sera référencée dans le menu.
        </p>
        <div class="bg-base-200 rounded-box flex items-center gap-3 px-3 py-2">
          <GitBranch class="text-primary size-4 shrink-0" aria-hidden="true" />
          <div class="min-w-0 flex-1">
            <div class="truncate font-medium">{existingFork.title}</div>
            {#if existingFork.versionLabel}
              <div class="text-base-content/60 text-xs">
                {existingFork.versionLabel}
              </div>
            {/if}
          </div>
          {#if existingForkHref}
            <a
              class="link link-primary shrink-0 text-sm"
              href={existingForkHref}
            >
              Ouvrir
            </a>
          {/if}
        </div>
      </div>
    {:else}
      <div class="space-y-4">
        <p class="text-base-content/80 text-sm" data-role="intro">
          {#if eventName}
            <span class="font-semibold">{recipeTitle}</span> est dans le menu de
            {eventName}. Créer une version la remplacera dans ce menu ;
            l'originale reste intacte.
          {:else}
            Vous créez une nouvelle version de <span class="font-semibold"
              >{recipeTitle}</span
            >. L'originale reste inchangée, et les différentes variantes seront
            liées entre elles.
          {/if}
        </p>

        {#if existingVariants.length > 0}
          <div
            class="alert alert-soft alert-info items-start text-sm"
            data-role="existing-variants"
          >
            <GitBranch class="size-4 shrink-0" aria-hidden="true" />
            <div class="space-y-1">
              <p>
                D'autres versions de cette recette existent déjà. Réutilisez-les
                avant d'en créer une nouvelle :
              </p>
              <ul class="space-y-0.5">
                {#each shownVariants as variant (variant.id)}
                  <li>
                    <a class="link link-primary" href={variant.href}>
                      {variant.title}{#if variant.versionLabel}
                        — {variant.versionLabel}{/if}
                    </a>
                  </li>
                {/each}
              </ul>
              {#if hiddenVariantCount > 0}
                <p class="text-base-content/60 text-xs">
                  +{hiddenVariantCount} autres
                </p>
              {/if}
            </div>
          </div>
        {/if}

        <div class="flex flex-col gap-3">
          {#each REASON_OPTIONS as option (option.value)}
            {@const panelActive = reason === option.value}
            <div
              class="rounded-box border-base-300 border"
              data-reason={option.value}
              data-active={panelActive}
            >
              <label
                class="hover:bg-base-200 rounded-box flex cursor-pointer items-start gap-3 px-3 py-2"
              >
                <input
                  type="radio"
                  name="fork-reason"
                  class="radio radio-primary mt-1"
                  value={option.value}
                  bind:group={reason}
                  onchange={handleReasonChange}
                />
                <span class="flex flex-col">
                  <span class="text-base font-medium">{option.label}</span>
                  <span class="text-base-content/60 text-sm">{option.hint}</span
                  >
                </span>
              </label>

              <fieldset
                class="fieldset px-3 pb-3 {panelClass(panelActive)}"
                disabled={!panelActive}
                data-section={option.value === "adapter"
                  ? "variant-options"
                  : "correction-options"}
              >
                {#if !panelActive}
                  <p class="text-base-content/60 mb-2 text-xs">
                    {DISABLED_PANEL_HINT}
                  </p>
                {/if}

                {#if option.value === "adapter"}
                  <p class="mb-1 text-sm font-medium">Régime</p>
                  <div class="flex flex-wrap gap-x-4 gap-y-2">
                    {#each ADAPTATION_REGIME_OPTIONS as regimeOption (regimeOption.value)}
                      <label class="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          class="checkbox checkbox-sm"
                          value={regimeOption.value}
                          checked={selectedRegime.includes(regimeOption.value)}
                          onchange={(event) =>
                            (selectedRegime = toggleValue(
                              selectedRegime,
                              regimeOption.value,
                              event.currentTarget.checked,
                            ))}
                        />
                        <span class="text-sm">{regimeOption.label}</span>
                      </label>
                    {/each}
                  </div>

                  <p class="mt-3 mb-1 text-sm font-medium">Saison</p>
                  <div class="flex flex-wrap gap-x-4 gap-y-2">
                    {#each ADAPTATION_SAISON_OPTIONS as saisonOption (saisonOption.value)}
                      <label class="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          class="checkbox checkbox-sm"
                          value={saisonOption.value}
                          checked={selectedSaison.includes(saisonOption.value)}
                          onchange={(event) =>
                            (selectedSaison = toggleValue(
                              selectedSaison,
                              saisonOption.value,
                              event.currentTarget.checked,
                            ))}
                        />
                        <span class="text-sm">{saisonOption.label}</span>
                      </label>
                    {/each}
                  </div>

                  <p class="mt-3 mb-1 text-sm font-medium">Objectif</p>
                  <div class="flex flex-wrap gap-x-4 gap-y-2">
                    {#each ORIENTATION_OPTIONS as orientation (orientation.value)}
                      <label class="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          class="checkbox checkbox-sm"
                          value={orientation.value}
                          checked={selectedSubReasons.includes(
                            orientation.value,
                          )}
                          onchange={(event) =>
                            toggleSubReason(
                              orientation.value,
                              event.currentTarget.checked,
                            )}
                        />
                        <span class="text-sm">{orientation.label}</span>
                      </label>
                    {/each}
                  </div>
                {:else}
                  <p class="mb-1 text-sm font-medium">Motif</p>
                  <div class="flex flex-wrap gap-x-4 gap-y-2">
                    {#each CORRECTION_MOTIF_OPTIONS as motif (motif.value)}
                      <label class="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          class="checkbox checkbox-sm"
                          value={motif.value}
                          checked={selectedSubReasons.includes(motif.value)}
                          onchange={(event) =>
                            toggleSubReason(
                              motif.value,
                              event.currentTarget.checked,
                            )}
                        />
                        <span class="text-sm">{motif.label}</span>
                      </label>
                    {/each}
                  </div>
                {/if}
              </fieldset>
            </div>
          {/each}
        </div>

        {#if showOwnerWarning}
          <div
            class="alert alert-soft alert-warning items-start text-sm"
            data-role="owner-warning"
          >
            <TriangleAlert class="size-4 shrink-0" aria-hidden="true" />
            <span>
              C'est votre recette. Corrigez-la plutôt directement : votre
              correction profitera à tous les menus qui l'utilisent.
              {#if editSourceHref}
                <a class="link link-primary" href={editSourceHref}>
                  Éditer l'originale
                </a>
              {/if}
            </span>
          </div>
        {/if}
      </div>
    {/if}

    {#if checkingExisting}
      <p class="text-base-content/60 mt-4 flex items-center gap-2 text-xs">
        <span class="loading loading-xs loading-spinner"></span>
        Recherche d'une version existante…
      </p>
    {/if}

    {#if errorMessage}
      <div class="alert alert-error mt-4" data-role="fork-error">
        <Info class="size-4 shrink-0" aria-hidden="true" />
        <span>{errorMessage}</span>
      </div>
    {/if}
  </ModalContent>
  <ModalFooter>
    <button class="btn btn-ghost" onclick={onClose} disabled={submitting}>
      Annuler
    </button>
    <button
      class="btn btn-primary"
      onclick={handleConfirm}
      disabled={(!existingFork && !reason) || submitting || checkingExisting}
      data-action="confirm-version"
    >
      {#if submitting}
        <span class="loading loading-xs loading-spinner"></span>
      {:else}
        <GitBranch class="size-4" aria-hidden="true" />
      {/if}
      {primaryLabel}
    </button>
  </ModalFooter>
</ModalContainer>

<script lang="ts">
  /**
   * Modale de raison d'une nouvelle version de recette.
   *
   * Elle porte le formulaire (raison, description, cases d'adaptation) et
   * émet l'intention ; la surface d'action orchestre la création et décide du
   * message d'erreur. Une version déjà existante pour l'événement remplace le
   * formulaire par une proposition de réutilisation.
   */
  import { GitBranch, Info } from "@lucide/svelte";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import type { RecettesForkReason } from "$lib/types/recipes.types";
  import {
    ADAPTATION_REGIME_OPTIONS,
    ADAPTATION_SAISON_OPTIONS,
    MANAGED_REGIME_VALUES,
    MANAGED_SAISON_VALUES,
    REASON_OPTIONS,
    sameValueSet,
    type ExistingForkSummary,
    type ForkReasonIntent,
  } from "./fork-reason";

  interface Props {
    isOpen: boolean;
    onClose: () => void;
    /** Recette d'origine, rappelée dans l'introduction. */
    recipeTitle?: string;
    /** Événement cible ; absent pour une duplication hors événement. */
    eventName?: string;
    /** Raison pré-sélectionnée (défaut : corriger). */
    initialReason?: RecettesForkReason;
    initialNote?: string;
    /** Régime/saison de la source, pré-cochés dans les options d'adaptation. */
    initialRegime?: string[] | null;
    initialSaison?: string[] | null;
    /** Affiche les cases d'adaptation quand la raison est « adapter ». */
    showAdaptation?: boolean;
    /** Version existante pour cet événement — proposée à la place du formulaire. */
    existingFork?: ExistingForkSummary | null;
    /** Lien vers la fiche de la version existante. */
    existingForkHref?: string;
    /** Détection d'une version existante en cours. */
    checkingExisting?: boolean;
    /** Soumission en cours : les actions sont désactivées. */
    submitting?: boolean;
    /** Erreur inline renvoyée par la surface d'action. */
    errorMessage?: string | null;
    /** Titre personnalisé (défaut selon le contexte). */
    title?: string;
    /** Libellé du bouton primaire (défaut selon le mode). */
    confirmLabel?: string;
    onConfirm: (intent: ForkReasonIntent) => void;
  }

  let {
    isOpen,
    onClose,
    recipeTitle = "",
    eventName = "",
    initialReason = "corriger",
    initialNote = "",
    initialRegime = null,
    initialSaison = null,
    showAdaptation = true,
    existingFork = null,
    existingForkHref = "",
    checkingExisting = false,
    submitting = false,
    errorMessage = null,
    title = "",
    confirmLabel = "",
    onConfirm,
  }: Props = $props();

  // L'état initial est lu au montage : l'appelant remonte la modale à chaque
  // ouverture (une ouverture = un formulaire neuf).
  // svelte-ignore state_referenced_locally
  let reason = $state<RecettesForkReason>(initialReason);
  // svelte-ignore state_referenced_locally
  let note = $state(initialNote);
  // svelte-ignore state_referenced_locally
  let selectedRegime = $state<string[]>(
    (initialRegime ?? []).filter((value) => MANAGED_REGIME_VALUES.has(value)),
  );
  // svelte-ignore state_referenced_locally
  let selectedSaison = $state<string[]>(
    (initialSaison ?? []).filter((value) => MANAGED_SAISON_VALUES.has(value)),
  );

  const isAdapter = $derived(reason === "adapter");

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
    reason !== initialReason ||
      note.trim() !== initialNote.trim() ||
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
    title ||
      (existingFork
        ? "Une version existe déjà"
        : eventName
          ? "Créer une version pour l'événement"
          : "Créer une version"),
  );

  const primaryLabel = $derived(
    confirmLabel ||
      (existingFork
        ? "Utiliser cette version"
        : eventName
          ? "Créer la version pour l'événement"
          : "Créer la version"),
  );

  function toggleValue(list: string[], value: string, checked: boolean) {
    return checked ? [...list, value] : list.filter((item) => item !== value);
  }

  function handleConfirm() {
    if (submitting || checkingExisting) return;

    if (existingFork) {
      onConfirm({ mode: "reuse", forkId: existingFork.id });
      return;
    }

    onConfirm({
      mode: "create",
      selection: {
        reason,
        note: note.trim() ? note.trim() : null,
        regime: isAdapter ? payloadRegime : null,
        saison: isAdapter ? payloadSaison : null,
      },
    });
  }
</script>

<ModalContainer
  {isOpen}
  {onClose}
  maxWidth="sm"
  hasUnsavedChanges={dirty}
  confirmCloseMessage="Vous avez commencé à décrire cette version. Voulez-vous vraiment fermer ?"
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
        <p class="text-base-content/80 text-sm">
          {#if eventName}
            <span class="font-semibold">{recipeTitle}</span> ne peut pas être
            modifiée ici. Créez une version pour {eventName} : elle remplacera l'originale
            dans le menu de l'événement, et l'originale restera intacte.
          {:else}
            Créez une version de <span class="font-semibold">{recipeTitle}</span
            >. Précisez la raison de cette nouvelle version.
          {/if}
        </p>

        <fieldset class="fieldset" data-section="reason">
          <legend class="fieldset-legend">Raison de la nouvelle version</legend>
          <div class="flex flex-col gap-2">
            {#each REASON_OPTIONS as option (option.value)}
              <label
                class="hover:bg-base-200 rounded-box border-primary/30 flex cursor-pointer items-start gap-3 border px-2 py-2"
              >
                <input
                  type="radio"
                  name="fork-reason"
                  class="radio radio-primary mt-1"
                  value={option.value}
                  bind:group={reason}
                />
                <span class="flex flex-col">
                  <span class="text-base font-medium">{option.label}</span>
                  <span class="text-base-content/60 text-sm">{option.hint}</span
                  >
                </span>
              </label>
            {/each}
          </div>
        </fieldset>

        <fieldset class="fieldset" data-section="note">
          <legend class="fieldset-legend">Ce qui change (facultatif)</legend>
          <textarea
            class="textarea w-full"
            rows="3"
            bind:value={note}
            placeholder="Ex. : moins de sel, cuisson plus longue, ingrédients remplacés…"
          ></textarea>
        </fieldset>

        {#if isAdapter && showAdaptation}
          <fieldset class="fieldset" data-section="adaptation">
            <legend class="fieldset-legend">Adapter la version</legend>
            <p class="text-base-content/60 mb-2 text-xs">
              Ces choix pré-remplissent la nouvelle version. La recette
              d'origine ne change pas.
            </p>

            <p class="mb-1 text-sm font-medium">Régime</p>
            <div class="flex flex-wrap gap-x-4 gap-y-2">
              {#each ADAPTATION_REGIME_OPTIONS as option (option.value)}
                <label class="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    class="checkbox checkbox-sm"
                    value={option.value}
                    checked={selectedRegime.includes(option.value)}
                    onchange={(event) =>
                      (selectedRegime = toggleValue(
                        selectedRegime,
                        option.value,
                        event.currentTarget.checked,
                      ))}
                  />
                  <span class="text-sm">{option.label}</span>
                </label>
              {/each}
            </div>

            <p class="mt-3 mb-1 text-sm font-medium">Saison</p>
            <div class="flex flex-wrap gap-x-4 gap-y-2">
              {#each ADAPTATION_SAISON_OPTIONS as option (option.value)}
                <label class="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    class="checkbox checkbox-sm"
                    value={option.value}
                    checked={selectedSaison.includes(option.value)}
                    onchange={(event) =>
                      (selectedSaison = toggleValue(
                        selectedSaison,
                        option.value,
                        event.currentTarget.checked,
                      ))}
                  />
                  <span class="text-sm">{option.label}</span>
                </label>
              {/each}
            </div>
          </fieldset>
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
      disabled={submitting || checkingExisting}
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

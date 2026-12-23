<script lang="ts">
  /**
   * Modale de suggestions de matériel détecté dans la préparation.
   *
   * Dialogue bref centré (invariant 13) : cases décochées par défaut pour
   * permettre des propositions élargies sans présumer du choix. `Valider`
   * résout toujours un tableau (`[]` si rien n'est coché → sauvegarde sans
   * ajout) ; `Retour au formulaire`, croix, Échap ou démontage résolvent `null`
   * (enregistrement abandonné). Résolution unique et idempotente.
   */
  import { onDestroy } from "svelte";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import CheckboxBadge from "$lib/components/ui/CheckboxBadge.svelte";
  import { recipeMaterielIdentityKey } from "$lib/utils/recipe-materiel";
  import type { RecipeMaterielRef } from "$lib/types/recipe-materiel.types";

  interface Props {
    suggestions: RecipeMaterielRef[];
    onResolve: (selection: RecipeMaterielRef[] | null) => void;
  }

  let { suggestions, onResolve }: Props = $props();

  let checkedKeys = $state<Record<string, boolean>>({});
  let settled = false;

  const selectedCount = $derived(
    suggestions.filter(
      (item) => checkedKeys[recipeMaterielIdentityKey(item)] === true,
    ).length,
  );

  function toggle(item: RecipeMaterielRef): void {
    const key = recipeMaterielIdentityKey(item);
    checkedKeys[key] = !checkedKeys[key];
  }

  function resolve(selection: RecipeMaterielRef[] | null): void {
    if (settled) return;
    settled = true;
    onResolve(selection);
  }

  function confirm(): void {
    resolve(
      suggestions.filter(
        (item) => checkedKeys[recipeMaterielIdentityKey(item)] === true,
      ),
    );
  }

  function cancel(): void {
    resolve(null);
  }

  onDestroy(() => {
    if (!settled) {
      settled = true;
      onResolve(null);
    }
  });
</script>

<ModalContainer
  isOpen={true}
  onClose={cancel}
  fullscreenOnMobile={false}
  maxWidth="sm"
>
  <ModalHeader
    title="Matériel nécessaire ?"
    presentation="dialog"
    onClose={cancel}
  />

  <ModalContent>
    <p class="text-sm">
      Ces préparations semblent utiliser du matériel non renseigné. Cochez ce
      que la recette nécessite, ou validez sans rien cocher pour sauvegarder
      sans ajout.
    </p>
    <p class="mt-2 text-sm font-semibold">
      Fermer cette fenêtre annule l'enregistrement.
    </p>

    <div class="mt-4 flex flex-wrap gap-2" data-role="materiel-hint-options">
      {#each suggestions as item (item.ref)}
        <CheckboxBadge
          checked={checkedKeys[recipeMaterielIdentityKey(item)] === true}
          label={item.name}
          color="primary"
          value={item.ref}
          onchange={() => toggle(item)}
        />
      {/each}
    </div>

    {#if selectedCount === 0}
      <p class="mt-3 text-xs opacity-70" data-role="empty-selection-note">
        Aucune case cochée : la recette sera sauvegardée sans ajout.
      </p>
    {/if}
  </ModalContent>

  <ModalFooter>
    <button type="button" class="btn btn-ghost" onclick={cancel}>
      Retour au formulaire
    </button>
    <button type="button" class="btn btn-primary" onclick={confirm}>
      Valider
    </button>
  </ModalFooter>
</ModalContainer>

<script lang="ts">
  import { Users } from "@lucide/svelte";
  import {
    materielStore,
    resolveMaterielDeleteError,
    resolveMaterielWriteError,
  } from "$lib/stores/MaterielStore.svelte";
  import { describeSyncError } from "$lib/utils/sync-error-messages";
  import { nativeTeamsStore } from "$lib/stores/NativeTeamsStore.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { IntentKey } from "$lib/db-sync/intent-key";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import MaterielForm from "$lib/components/teamMatos/MaterielForm.svelte";

  interface Props {
    isOpen: boolean;
    onClose: () => void;
    teamId: string;
    teamName: string;
    availableLocations: string[];
    materielId?: string | null;
  }

  let {
    isOpen,
    onClose,
    teamId,
    teamName,
    availableLocations,
    materielId = null,
  }: Props = $props();

  let activeMaterielId = $state<string | null>(null);
  let loading = $state(false);
  let error = $state<string | null>(null);

  /** Vie de la modale : une création resoumise garde son id. */
  const createIntent = $derived(new IntentKey(`materiel:modal:${teamId}`));

  // Sync internal state with prop on open
  $effect(() => {
    if (isOpen) {
      activeMaterielId = materielId ?? null;
      error = null;
    }
  });

  const currentMateriel = $derived(
    activeMaterielId ? materielStore.getMaterielById(activeMaterielId) : null,
  );

  const isEdit = $derived(activeMaterielId !== null);

  const title = $derived(
    isEdit ? "Modifier le matériel" : "Ajouter du matériel",
  );

  // Sélection d'un item existant dans les suggestions → bascule en mode édition
  function handleExistingSelected(id: string) {
    activeMaterielId = id;
  }

  async function handleSubmit(data: any) {
    if (!allowWrite()) return;
    loading = true;
    error = null;
    try {
      if (activeMaterielId) {
        await materielStore.updateMateriel(activeMaterielId, {
          name: data.name,
          description: data.description || undefined,
          type: data.type || "other",
          quantity: data.quantity,
          location: data.location || undefined,
        });
        toastService.success("Matériel mis à jour");
      } else {
        await materielStore.createMateriel(data, createIntent);
        createIntent.clear();
        toastService.success("Matériel ajouté avec succès");
      }
      handleClose();
    } catch (err) {
      error = resolveMaterielWriteError(err) ?? describeSyncError(err);
    } finally {
      loading = false;
    }
  }

  function handleClose() {
    error = null;
    activeMaterielId = null;
    onClose();
  }

  async function handleDelete() {
    if (!allowWrite()) return;
    if (!activeMaterielId) return;
    loading = true;
    try {
      await toastService.track(materielStore.deleteMateriel(activeMaterielId), {
        loading: "Suppression en cours...",
        success: "Matériel supprimé avec succès",
        error: (err) =>
          resolveMaterielDeleteError(err) ??
          "Erreur lors de la suppression du matériel",
      });
      handleClose();
    } catch {
      // Le toast porte le message métier ; la modale reste ouverte pour que
      // l'utilisateur corrige (terminer le prêt) sans re-ouvrir l'écran.
    } finally {
      loading = false;
    }
  }
</script>

<ModalContainer {isOpen} onClose={handleClose}>
  <ModalHeader {title} onClose={handleClose} />

  <ModalContent>
    {#if isEdit && currentMateriel}
      <div class="alert alert-soft mb-4">
        <div class="flex items-center gap-2 text-sm">
          <Users class="h-4 w-4" />
          <div>
            {#if currentMateriel.teamId}
              <div>
                <span class="font-semibold">Équipe propriétaire :</span>
                {nativeTeamsStore.getTeamById(currentMateriel.teamId)?.name ??
                  "Inconnue"}
              </div>
            {/if}
          </div>
        </div>
      </div>
    {/if}

    {#if isEdit && !currentMateriel && !loading}
      <div class="alert alert-warning">
        <span>Matériel introuvable</span>
      </div>
    {:else}
      {#key activeMaterielId}
        <MaterielForm
          initialValues={currentMateriel
            ? {
                id: currentMateriel.id,
                name: currentMateriel.name,
                description: currentMateriel.description,
                type: currentMateriel.type,
                quantity: currentMateriel.quantity ?? 0,
                repairQuantity: currentMateriel.repairQuantity ?? 0,
                location: currentMateriel.location,
                shareableWith: currentMateriel.shareableWith,
              }
            : null}
          onSubmit={handleSubmit}
          onCancel={handleClose}
          onDelete={isEdit ? handleDelete : null}
          ownerId={teamId}
          ownerName={teamName}
          {teamId}
          {availableLocations}
          onExistingSelected={handleExistingSelected}
        />
      {/key}
    {/if}

    {#if error}
      <div class="alert alert-error mt-4">
        <span class="text-sm">{error}</span>
      </div>
    {/if}
  </ModalContent>
</ModalContainer>

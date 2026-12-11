<script lang="ts">
  import { Users } from "@lucide/svelte";
  import {
    materielStore,
    resolveMaterielDeleteError,
    resolveMaterielWriteError,
  } from "$lib/stores/MaterielStore.svelte";
  import { describeActionError } from "$lib/utils/sync-error-messages";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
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
    /** Édition seule : la voie de création est la modale catalogue. */
    materielId: string | null;
  }

  let {
    isOpen,
    onClose,
    teamId,
    teamName,
    availableLocations,
    materielId,
  }: Props = $props();

  let activeMaterielId = $state<string | null>(null);
  let loading = $state(false);
  let error = $state<string | null>(null);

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

  async function handleSubmit(data: {
    name: string;
    description: string | null;
    type: string | null;
    quantity: number;
    location: string | null;
  }) {
    if (!allowWrite() || !activeMaterielId) return;
    loading = true;
    error = null;
    try {
      await materielStore.updateMateriel(activeMaterielId, {
        name: data.name,
        description: data.description || undefined,
        type: data.type || "other",
        quantity: data.quantity,
        location: data.location || undefined,
      });
      toastService.success("Matériel mis à jour");
      handleClose();
    } catch (err) {
      error = resolveMaterielWriteError(err) ?? describeActionError(err);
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
        error: (err) => resolveMaterielDeleteError(err),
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
  <ModalHeader title="Modifier le matériel" onClose={handleClose} />

  <ModalContent>
    {#if currentMateriel}
      <div class="alert alert-soft mb-4">
        <div class="flex items-center gap-2 text-sm">
          <Users class="h-4 w-4" />
          <div>
            {#if currentMateriel.teamId}
              <div>
                <span class="font-semibold">Équipe propriétaire :</span>
                {teamsStore.getTeamById(currentMateriel.teamId)?.name ??
                  "Inconnue"}
              </div>
            {/if}
          </div>
        </div>
      </div>
      {#key activeMaterielId}
        <MaterielForm
          initialValues={{
            id: currentMateriel.id,
            name: currentMateriel.name,
            description: currentMateriel.description,
            type: currentMateriel.type,
            quantity: currentMateriel.quantity ?? 0,
            repairQuantity: currentMateriel.repairQuantity ?? 0,
            location: currentMateriel.location,
            shareableWith: currentMateriel.shareableWith,
            catalogRef: currentMateriel.catalogRef ?? null,
          }}
          onSubmit={handleSubmit}
          onCancel={handleClose}
          onDelete={handleDelete}
          ownerId={teamId}
          ownerName={teamName}
          {teamId}
          {availableLocations}
        />
      {/key}
    {:else if !loading}
      <div class="alert alert-warning">
        <span>Matériel introuvable</span>
      </div>
    {/if}

    {#if error}
      <div class="alert alert-error mt-4">
        <span class="text-sm">{error}</span>
      </div>
    {/if}
  </ModalContent>
</ModalContainer>

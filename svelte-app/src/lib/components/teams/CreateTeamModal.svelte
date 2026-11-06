<script lang="ts">
  import { Plus } from "@lucide/svelte";
  import { nativeTeamsStore as teamsStore } from "$lib/stores/NativeTeamsStore.svelte";
  import InviteMembersForm from "./InviteMembersForm.svelte";
  import TeamFormFields from "./TeamFormFields.svelte";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import { toastService } from "@/lib/services/toast.service.svelte";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { describeActionError } from "$lib/utils/sync-error-messages";
  import { IntentKey } from "$lib/db-sync/intent-key";

  /** Vie de la modale : une création resoumise garde son id. */
  const createIntent = new IntentKey("team:create");

  interface Props {
    isOpen: boolean;
    onClose: () => void;
    onSuccess?: (teamId: string) => void;
  }

  let { isOpen, onClose, onSuccess }: Props = $props();

  // État du formulaire
  let teamName = $state("");
  let teamDescription = $state("");
  let teamLocation = $state("");
  let teamCity = $state("");
  let loading = $state(false);
  let error = $state<string | null>(null);
  let step = $state<"create" | "invite">("create");
  let createdTeamId = $state<string | null>(null);

  // État pour le formulaire d'invitation
  let invitedEmails = $state<string[]>([]);
  let inviteCustomMessage = $state("");
  let inviteRole = $state<"owner" | "member">("member");
  let inviteLoading = $state(false);

  // Réinitialiser le formulaire
  function resetForm() {
    teamName = "";
    teamDescription = "";
    teamLocation = "";
    teamCity = "";
    error = null;
    step = "create";
    createdTeamId = null;
    invitedEmails = [];
    inviteCustomMessage = "";
    inviteRole = "member";
    inviteLoading = false;
  }

  // Créer l'équipe
  async function createTeam() {
    if (!allowWrite()) return;
    if (!teamName.trim()) {
      error = "Le nom de l'équipe est requis";
      return;
    }

    loading = true;
    error = null;

    try {
      const prefs = {
        description: teamDescription.trim() || undefined,
        location: teamLocation.trim() || undefined,
        city: teamCity.trim() || undefined,
      };

      const team = await teamsStore.createTeam(
        teamName.trim(),
        prefs,
        createIntent,
      );
      createIntent.clear();

      createdTeamId = team.id;

      // Basculer vers le formulaire d'invitation
      step = "invite";
    } catch (err) {
      error = describeActionError(err);
      console.error("[CreateTeamModal] Erreur:", err);
    } finally {
      loading = false;
    }
  }

  // Envoyer les invitations
  async function sendInvitations() {
    if (!allowWrite()) return;
    if (!createdTeamId || invitedEmails.length === 0) return;

    // ⚡️ Capturer l'ID et les données AVANT de fermer le modal
    const teamId = createdTeamId;
    const emails = [...invitedEmails]; // Copie du tableau
    const role = inviteRole;
    const message = inviteCustomMessage || undefined;

    // Fermer le modal IMMÉDIATEMENT
    finalize();

    // Lancer les invitations en arrière-plan avec toast
    try {
      await toastService.track(
        teamsStore.inviteTeamMember(teamId, { emails, role }, message),
        {
          loading: "Envoi des invitations en cours...",
        },
      );

      // Rafraîchir la liste en arrière-plan
      await teamsStore.fetchTeam(teamId);
    } catch (err: any) {
      console.error("[CreateTeamModal] Erreur envoi invitations:", err);
    }
  }

  // Finaliser (après invitations ou skip)
  function finalize() {
    const teamId = createdTeamId; // Capturer l'ID AVANT le reset
    if (teamId) {
      onSuccess?.(teamId);
    }
    resetForm();
    onClose();
  }

  // Fermer et réinitialiser
  function handleClose() {
    resetForm();
    onClose();
  }

  // Gestion de la touche Entrée
  function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Enter" && step === "create") {
      e.preventDefault();
      createTeam();
    }
  }
</script>

<ModalContainer {isOpen} onClose={handleClose}>
  {#if step === "create"}
    <ModalHeader title="Créer une équipe" onClose={handleClose} />

    <ModalContent>
      <form onsubmit={(e) => e.preventDefault()} class="space-y-4">
        <!-- Formulaire d'équipe -->
        <TeamFormFields
          bind:name={teamName}
          bind:description={teamDescription}
          bind:location={teamLocation}
          bind:city={teamCity}
          showLocation={true}
          disabled={loading}
          onNameKeydown={handleKeydown}
        />

        <!-- Message d'erreur -->
        {#if error}
          <div class="alert alert-error">
            <span class="text-sm">{error}</span>
          </div>
        {/if}
      </form>
    </ModalContent>

    <ModalFooter>
      <button class="btn btn-ghost" onclick={handleClose} disabled={loading}>
        Annuler
      </button>
      <button
        class="btn btn-primary"
        onclick={createTeam}
        disabled={loading || !teamName.trim()}
      >
        {#if loading}
          <span class="loading loading-sm loading-spinner"></span>
        {:else}
          <Plus class="h-5 w-5" />
        {/if}
        Créer l'équipe
      </button>
    </ModalFooter>
  {:else if step === "invite" && createdTeamId}
    <!-- Étape 2: Invitation de membres -->
    {@const team = teamsStore.getTeamById(createdTeamId)}
    {#if team}
      <ModalHeader title="Inviter des membres" onClose={handleClose} />

      <ModalContent>
        <div class="mb-4">
          <div class="alert alert-soft alert-success flex flex-col">
            <p>Équipe "{team.name}" créée avec succès !</p>
            <p>Ajoutez les email des personnes que vous souhaitez inviter</p>
          </div>
        </div>

        <InviteMembersForm
          {team}
          bind:invitedEmails
          bind:customMessage={inviteCustomMessage}
          bind:role={inviteRole}
          loading={inviteLoading}
        />
      </ModalContent>

      <ModalFooter>
        <button class="btn btn-ghost" onclick={finalize}>
          Passer cette étape
        </button>

        <button
          class="btn btn-primary"
          onclick={sendInvitations}
          disabled={inviteLoading || invitedEmails.length === 0}
        >
          {#if inviteLoading}
            <span class="loading loading-sm loading-spinner"></span>
          {:else}
            Envoyer {invitedEmails.length} invitation{invitedEmails.length > 1
              ? "s"
              : ""}
          {/if}
        </button>
      </ModalFooter>
    {/if}
  {/if}
</ModalContainer>

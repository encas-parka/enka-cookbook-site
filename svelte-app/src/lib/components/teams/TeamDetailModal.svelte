<script lang="ts">
  import { untrack } from "svelte";
  import { Users, Mail, Settings, Globe, UserPlus } from "@lucide/svelte";
  import { navigate } from "$lib/router";
  import type { EnrichedNativeTeam as EnrichedTeam } from "$lib/types/aw_native_team.d";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import TeamMembersList from "./TeamMembersList.svelte";
  import TeamFormFields from "./TeamFormFields.svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import InviteMembersForm from "./InviteMembersForm.svelte";
  import TeamBorrowersPanel from "./TeamBorrowersPanel.svelte";

  type TeamModalTab = "members" | "invitations" | "borrowers" | "settings";

  interface Props {
    teamId: string | null;
    onClose: () => void;
    initialTab?: string;
  }

  let { teamId, onClose, initialTab = "members" }: Props = $props();

  function normalizeTab(tab: string): TeamModalTab {
    return tab === "invitations" || tab === "borrowers" || tab === "settings"
      ? tab
      : "members";
  }

  // État du modal
  // svelte-ignore state_referenced_locally
  let currentTab = $state<TeamModalTab>(normalizeTab(initialTab));
  let confirmDeleteTeam = $state(false);
  let confirmDiscardChanges = $state(false);
  let loading = $state(false);

  // État pour le formulaire d'invitation
  let invitedEmails = $state<string[]>([]);
  let inviteCustomMessage = $state("");
  let inviteRole = $state<"owner" | "member">("member");
  let inviteLoading = $state(false);

  // Équipe actuelle
  const team = $derived(teamId ? teamsStore.getTeamById(teamId) : null);

  // Rôle de l'utilisateur
  const userRole = $derived.by(() => {
    if (!team || !globalState.userId) return null;
    const member = team.members.find((m) => m.userId === globalState.userId);
    return member?.roles?.[0] || null;
  });

  const isOwner = $derived(userRole === "owner");
  // Un non-owner ne peut pas atteindre les onglets owner-only (masqués) ni
  // les éditer, même quand `initialTab` les vise.
  const activeTab = $derived(
    !isOwner && (currentTab === "invitations" || currentTab === "borrowers")
      ? "members"
      : currentTab,
  );

  // État du formulaire de paramètres
  let editName = $state("");
  let editDescription = $state("");
  // Baseline d'ouverture : signature des champs au remplissage puis après
  // save. Le dirty est dérivé, jamais recalculé par un effet (canon
  // LoanReturnForm, docs/ui-conventions.md § Formulaires d'édition).
  let baseline = $state("");
  let initializedFor = $state<string | null>(null);

  const settingsDirty = $derived(
    baseline !== "" && currentSignature() !== baseline,
  );
  const hasChanges = $derived(settingsDirty);

  // Remplissage une fois par ouverture (teamId). Une mise à jour de la team
  // en cours d'édition (SSE, fetchTeam) ne doit pas écraser la saisie.
  $effect(() => {
    if (teamId === null) {
      initializedFor = null;
      baseline = "";
      return;
    }
    if (!team || initializedFor === teamId) return;
    initializedFor = teamId;
    fillFormFrom(team);
    baseline = untrack(currentSignature);
  });

  function currentSignature(): string {
    return JSON.stringify([editName, editDescription]);
  }

  function fillFormFrom(source: EnrichedTeam): void {
    editName = source.name;
    editDescription = source.description || "";
  }

  /**
   * Fermeture unique : conteneur, header et footer passent tous par ici.
   * Le garde intégré de `ModalContainer` ne couvre qu'Échap ; une seule
   * confirmation vaut mieux que deux dialogues selon le chemin.
   */
  function requestClose() {
    if (hasChanges) {
      confirmDiscardChanges = true;
      return;
    }
    onClose();
  }

  function discardAndClose() {
    confirmDiscardChanges = false;
    onClose();
  }

  function goToPublicPage() {
    if (!team || settingsDirty) return;
    onClose();
    navigate(`/dashboard/teams/${team.id}/page-publique`);
  }

  // Sauvegarder les modifications
  async function saveSettings() {
    if (!allowWrite()) return;
    if (!team || !settingsDirty) return;

    // Baseline = valeurs d'ouverture. N'envoyer que les champs modifiés :
    // un champ intact ne doit pas réécrire une mise à jour distante arrivée
    // pendant l'édition (le formulaire ne se réinitialise plus sur SSE).
    const opening = JSON.parse(baseline) as [string, string];
    const name = editName.trim();
    const description = editDescription.trim();

    loading = true;
    try {
      await teamsStore.updateTeam(
        team.id,
        name !== opening[0] ? name || undefined : undefined,
        {
          ...(description !== opening[1] ? { description } : {}),
        },
      );
      // Relit l'état persisté : un nom vide n'est pas un renommage. La
      // baseline recapturée rend le bouton Enregistrer inactif de façon
      // fiable, même si la team a changé pendant l'await.
      const saved = teamsStore.getTeamById(team.id) ?? team;
      fillFormFrom(saved);
      baseline = currentSignature();
    } catch (err) {
      reportActionError(err, { context: "TeamDetailModal.saveSettings" });
    } finally {
      loading = false;
    }
  }

  // Supprimer l'équipe
  async function deleteTeam() {
    if (!allowWrite()) return;
    if (!team) return;

    loading = true;
    try {
      await teamsStore.deleteTeam(team.id);
      confirmDeleteTeam = false;
      onClose();
    } catch (err) {
      reportActionError(err, { context: "TeamDetailModal.deleteTeam" });
    } finally {
      loading = false;
    }
  }

  // Rafraîchir après modification
  async function handleMemberChange() {
    if (teamId) {
      await teamsStore.fetchTeam(teamId);
    }
  }

  // Envoyer les invitations
  async function sendInvitations() {
    if (!allowWrite()) return;
    if (!team || !isOwner || invitedEmails.length === 0) return;

    inviteLoading = true;

    try {
      await toastService.track(
        teamsStore.inviteTeamMember(
          team.id,
          { emails: invitedEmails, role: inviteRole },
          inviteCustomMessage || undefined,
        ),
        {
          loading: "Envoi des invitations en cours...",
        },
      );

      // Réinitialiser le formulaire
      invitedEmails = [];
      inviteCustomMessage = "";

      // Rafraîchir la liste
      if (teamId) {
        await teamsStore.fetchTeam(teamId);
      }
    } catch (err: any) {
      console.error("[TeamDetailModal] Erreur envoi invitations:", err);
    } finally {
      inviteLoading = false;
    }
  }
</script>

<ModalContainer isOpen={teamId !== null} onClose={requestClose}>
  {#if team}
    <ModalHeader
      title={team.name}
      subtitle={team.description}
      onClose={requestClose}
    />

    <ModalContent>
      <!-- Onglets -->
      <div class="tabs tabs-border mb-6 flex-none" role="tablist">
        <button
          role="tab"
          aria-selected={activeTab === "members"}
          class="tab {activeTab === 'members' ? 'tab-active' : ''}"
          onclick={() => (currentTab = "members")}
        >
          <Users class="mr-1 h-5 w-5 shrink-0" />
          Membres
          <span class="badge badge-sm badge-secondary ml-1">
            {team.members.length}
          </span>
        </button>

        {#if isOwner}
          <button
            role="tab"
            aria-selected={activeTab === "invitations"}
            class="tab {activeTab === 'invitations' ? 'tab-active' : ''}"
            onclick={() => (currentTab = "invitations")}
          >
            <Mail class="mr-1 h-5 w-5 shrink-0" />
            Invitations
          </button>

          <button
            role="tab"
            aria-selected={activeTab === "borrowers"}
            class="tab {activeTab === 'borrowers' ? 'tab-active' : ''}"
            onclick={() => (currentTab = "borrowers")}
          >
            <UserPlus class="mr-1 h-5 w-5 shrink-0" />
            Emprunteurs
          </button>
        {/if}

        <button
          role="tab"
          aria-selected={activeTab === "settings"}
          class="tab {activeTab === 'settings' ? 'tab-active' : ''}"
          onclick={() => (currentTab = "settings")}
        >
          <Settings class="mr-1 h-5 w-5 shrink-0" />
          Paramètres
          {#if settingsDirty}
            <div class="bg-warning ml-1 h-2 w-2 rounded-full"></div>
          {/if}
        </button>
      </div>

      <!-- Contenu -->
      {#key activeTab}
        {#if activeTab === "members"}
          <TeamMembersList {team} onMemberRemoved={handleMemberChange} />
        {:else if activeTab === "invitations" && isOwner}
          <!-- Formulaire d'invitation -->
          <div>
            <h4 class=" text-sm font-medium opacity-70">
              Inviter de nouveaux membres
            </h4>
            <InviteMembersForm
              {team}
              bind:invitedEmails
              bind:customMessage={inviteCustomMessage}
              bind:role={inviteRole}
              loading={inviteLoading}
            />
          </div>
        {:else if activeTab === "borrowers" && isOwner}
          <TeamBorrowersPanel {team} />
        {:else if activeTab === "settings"}
          <!-- Paramètres (nom + description internes) -->
          <TeamFormFields
            bind:name={editName}
            bind:description={editDescription}
            nameLegend="Nom (interne)"
            descriptionLegend="Description (interne)"
            descriptionHelp="Visible uniquement par les membres de l'équipe — jamais publiée."
            disabled={loading || !isOwner}
          />
          {#if isOwner}
            <div class="border-line mt-4 space-y-1 border-t pt-4">
              <button
                type="button"
                class="btn btn-link text-accent btn-sm h-auto px-0"
                data-action="configure-public-page"
                onclick={goToPublicPage}
                disabled={settingsDirty}
              >
                <Globe size={16} class="shrink-0" />
                Configurer la page publique
              </button>
              {#if settingsDirty}
                <p
                  class="text-base-content/70 text-xs"
                  data-role="configure-public-page-hint"
                >
                  Enregistrez ou annulez vos modifications avant de configurer
                  la page publique.
                </p>
              {/if}
            </div>
          {/if}
        {/if}
      {/key}
    </ModalContent>

    <ModalFooter>
      {#if activeTab === "settings" && isOwner}
        <button class="btn btn-ghost" onclick={requestClose}>Annuler</button>
        <button
          class="btn btn-primary"
          onclick={saveSettings}
          disabled={loading || !settingsDirty}
        >
          {#if loading}
            <span class="loading loading-sm loading-spinner"></span>
          {:else}
            Enregistrer
          {/if}
        </button>
      {:else if activeTab === "invitations" && isOwner}
        <button class="btn btn-ghost" onclick={requestClose}>Fermer</button>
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
      {:else}
        <button class="btn btn-ghost" onclick={requestClose}>Fermer</button>
      {/if}
    </ModalFooter>
  {/if}
</ModalContainer>

<!-- Modal de confirmation - Suppression équipe -->
<ConfirmModal
  isOpen={confirmDeleteTeam}
  title="Supprimer l'équipe"
  message="Êtes-vous sûr de vouloir supprimer définitivement cette équipe ? Tous les membres seront retirés et cette action est irréversible."
  variant="danger"
  confirmLabel="Supprimer définitivement"
  cancelLabel="Annuler"
  onConfirm={deleteTeam}
  onCancel={() => (confirmDeleteTeam = false)}
/>

<!-- Garde de fermeture : saisie des paramètres non enregistrée -->
<ConfirmModal
  isOpen={confirmDiscardChanges}
  title="Modifications non enregistrées"
  message="Vous avez des modifications non enregistrées. Voulez-vous vraiment fermer ?"
  confirmLabel="Fermer sans enregistrer"
  cancelLabel="Continuer l'édition"
  onConfirm={discardAndClose}
  onCancel={() => (confirmDiscardChanges = false)}
/>

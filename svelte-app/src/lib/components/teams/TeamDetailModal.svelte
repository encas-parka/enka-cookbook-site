<script lang="ts">
  import {
    X,
    Users,
    Mail,
    Settings,
    Trash2,
    Globe,
    Copy,
    ExternalLink,
    Eye,
  } from "@lucide/svelte";
  import { untrack } from "svelte";
  import type { EnrichedNativeTeam as EnrichedTeam } from "$lib/types/aw_native_team.d";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { teamPageStore } from "$lib/stores/TeamPageStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import {
    isTeamPageRegion,
    isValidTeamPageContactEmail,
    type TeamPage,
    type TeamPageInput,
  } from "$lib/services/pb-team-pages";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { copyLink } from "$lib/utils/share-utils";
  import TeamMembersList from "./TeamMembersList.svelte";
  import TeamFormFields from "./TeamFormFields.svelte";
  import TeamPublicPageFields from "./TeamPublicPageFields.svelte";
  import TeamPagePreviewModal from "./TeamPagePreviewModal.svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import InviteMembersForm from "./InviteMembersForm.svelte";

  interface Props {
    teamId: string | null;
    onClose: () => void;
    initialTab?: string;
  }

  let { teamId, onClose, initialTab = "members" }: Props = $props();

  // État du modal
  // svelte-ignore state_referenced_locally
  let currentTab = $state<string>(initialTab);
  let confirmDeleteTeam = $state(false);
  let confirmDiscardChanges = $state(false);
  let confirmPublishToggle = $state(false);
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
  // Un non-owner ne peut pas atteindre les onglets owner-only (masqués) ni les
  // éditer, même quand `initialTab` les vise.
  const activeTab = $derived(
    !isOwner && (currentTab === "invitations" || currentTab === "public-page")
      ? "members"
      : currentTab,
  );

  // État du formulaire de paramètres
  let editName = $state("");
  let editDescription = $state("");
  let editCity = $state("");
  // Baseline d'ouverture : signature des champs au remplissage puis après
  // save. Le dirty est dérivé, jamais recalculé par un effet (canon
  // LoanReturnForm, docs/ui-conventions.md § Formulaires d'édition).
  let baseline = $state("");
  let initializedFor = $state<string | null>(null);

  const settingsDirty = $derived(
    baseline !== "" && currentSignature() !== baseline,
  );

  // --- Onglet « Page publique » (owners seuls) -----------------------------
  let pageSummary = $state("");
  let pageBody = $state("");
  let pageRegion = $state<string>("");
  let pageContactFormEnabled = $state(true);
  let pageContactEmail = $state("");
  let pageBaseline = $state("");
  let pageInitializedFor = $state<string | null>(null);
  let pageSaving = $state(false);
  let publishBusy = $state(false);
  let previewOpen = $state(false);
  let previewSlug = $state<string | null>(null);

  const publicPage = $derived(teamId ? teamPageStore.page(teamId) : null);
  const publicPageLoaded = $derived(
    teamId ? teamPageStore.isLoaded(teamId) : false,
  );
  const publicPageReadError = $derived(
    teamId ? teamPageStore.readError(teamId) : null,
  );
  const publicPageLoading = $derived(
    teamId ? teamPageStore.isLoading(teamId) : false,
  );

  const pageDirty = $derived(
    pageInitializedFor !== null && pageSignature() !== pageBaseline,
  );
  const hasChanges = $derived(settingsDirty || pageDirty);

  const pageRegionValid = $derived(isTeamPageRegion(pageRegion));
  const pageContactEmailValid = $derived(
    !pageContactFormEnabled || isValidTeamPageContactEmail(pageContactEmail),
  );
  const pageValid = $derived(pageRegionValid && pageContactEmailValid);
  const publishBlockReason = $derived.by(() => {
    if (pageDirty) return "Enregistrez vos modifications avant de publier";
    if (!pageRegionValid) return "Choisissez une région pour publier la page.";
    if (!pageContactEmailValid)
      return "Renseignez une adresse email valide pour publier avec le formulaire de contact.";
    return "";
  });
  const publishBlocked = $derived(
    pageDirty || !pageValid || pageSaving || publishBusy,
  );
  const publicPageUrl = $derived(
    publicPage ? `${window.location.origin}/cantines/${publicPage.slug}` : "",
  );

  // L'identité est notifiée au store (patron RecipeReviewsSection) : le store
  // ne lit ni globalState ni pb.authStore. Un changement vide son cache.
  $effect(() => {
    const userId = globalState.userId;
    untrack(() => teamPageStore.setIdentity(userId ?? null));
  });

  // Charge la page à l'activation de l'onglet owner (TTL géré par le store).
  $effect(() => {
    const id = teamId;
    const tab = activeTab;
    if (!id || !isOwner || tab !== "public-page") return;
    untrack(() => {
      void teamPageStore.load(id);
    });
  });

  // Remplit le formulaire une fois par équipe quand la lecture est résolue
  // (page présente ou absente). Une mutation ultérieure du store (publication)
  // ne réécrit pas la saisie en cours.
  $effect(() => {
    const id = teamId;
    const loaded = publicPageLoaded;
    const page = publicPage;
    if (!id || !loaded || pageInitializedFor === id) return;
    untrack(() => {
      pageInitializedFor = id;
      fillPageFormFrom(page);
      pageBaseline = pageSignature();
    });
  });

  // Remplissage une fois par ouverture (teamId). Une mise à jour de la team
  // en cours d'édition (SSE, fetchTeam) ne doit pas écraser la saisie.
  $effect(() => {
    if (teamId === null) {
      initializedFor = null;
      baseline = "";
      pageInitializedFor = null;
      pageBaseline = "";
      return;
    }
    if (!team || initializedFor === teamId) return;
    initializedFor = teamId;
    fillFormFrom(team);
    baseline = untrack(currentSignature);
  });

  function currentSignature(): string {
    return JSON.stringify([editName, editDescription, editCity]);
  }

  function pageSignature(): string {
    return JSON.stringify([
      pageSummary,
      pageBody,
      pageRegion,
      pageContactFormEnabled,
      pageContactEmail,
    ]);
  }

  function fillFormFrom(source: EnrichedTeam): void {
    editName = source.name;
    editDescription = source.description || "";
    editCity = source.city || "";
  }

  function fillPageFormFrom(page: TeamPage | null): void {
    pageSummary = page?.summary ?? "";
    pageBody = page?.body ?? "";
    pageRegion = page?.region ?? "";
    pageContactFormEnabled = page?.contactFormEnabled ?? true;
    pageContactEmail = page?.contactEmail ?? "";
  }

  function currentPageInput(): TeamPageInput {
    return {
      summary: pageSummary.trim(),
      body: pageBody.trim(),
      region: isTeamPageRegion(pageRegion) ? pageRegion : "",
      contactEmail: pageContactEmail.trim(),
      contactFormEnabled: pageContactFormEnabled,
    };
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

  // Sauvegarder les modifications
  async function saveSettings() {
    if (!allowWrite()) return;
    if (!team || !settingsDirty) return;

    // Baseline = valeurs d'ouverture. N'envoyer que les champs modifiés :
    // un champ intact ne doit pas réécrire une mise à jour distante arrivée
    // pendant l'édition (le formulaire ne se réinitialise plus sur SSE).
    const opening = JSON.parse(baseline) as [string, string, string];
    const name = editName.trim();
    const description = editDescription.trim();
    const city = editCity.trim();

    loading = true;
    try {
      await teamsStore.updateTeam(
        team.id,
        name !== opening[0] ? name || undefined : undefined,
        {
          ...(description !== opening[1] ? { description } : {}),
          ...(city !== opening[2] ? { city } : {}),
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

  // Enregistrer la page publique (crée le brouillon au premier save)
  async function savePublicPage() {
    if (!allowWrite()) return;
    if (!teamId || !pageDirty || !pageValid) return;

    pageSaving = true;
    try {
      const input = currentPageInput();
      const saved = publicPage
        ? await teamPageStore.update(teamId, publicPage.id, input)
        : await teamPageStore.create(teamId, input);
      // Relit l'état persisté (le serveur a généré le slug et forcé le
      // brouillon) : la baseline recapturée rend Enregistrer inactif.
      fillPageFormFrom(saved);
      pageBaseline = pageSignature();
      pageInitializedFor = teamId;
    } catch (err) {
      reportActionError(err, { context: "TeamDetailModal.savePublicPage" });
    } finally {
      pageSaving = false;
    }
  }

  // Bascule Publier/Masquer : n'agit que sur l'état enregistré
  function requestPublishToggle() {
    if (!publicPage || pageDirty || !pageValid) return;
    confirmPublishToggle = true;
  }

  async function togglePublished() {
    if (!allowWrite()) return;
    if (!teamId || !publicPage || pageDirty || !pageValid) return;

    publishBusy = true;
    try {
      await teamPageStore.setPublished(
        teamId,
        publicPage.id,
        !publicPage.published,
      );
      confirmPublishToggle = false;
    } catch (err) {
      reportActionError(err, { context: "TeamDetailModal.togglePublished" });
    } finally {
      publishBusy = false;
    }
  }

  function openPreview() {
    if (!publicPage) return;
    previewSlug = publicPage.slug;
    previewOpen = true;
  }

  function closePreview() {
    previewOpen = false;
  }

  function retryPublicPageLoad() {
    if (!teamId) return;
    void teamPageStore.load(teamId, { force: true });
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
    >
      <!-- {#if isOwner}
        <button
          class="btn btn-error btn-sm"
          onclick={() => (confirmDeleteTeam = true)}
          disabled={loading}
          title="Supprimer l'équipe"
        >
          <Trash2 class="h-4 w-4" />
        </button>
      {/if} -->
    </ModalHeader>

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
            aria-selected={activeTab === "public-page"}
            class="tab {activeTab === 'public-page' ? 'tab-active' : ''}"
            onclick={() => (currentTab = "public-page")}
            data-tab="public-page"
          >
            <Globe size={20} class="mr-1 shrink-0" />
            Page publique
            {#if pageDirty}
              <div class="bg-warning ml-1 h-2 w-2 rounded-full"></div>
            {/if}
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
        {:else if activeTab === "public-page" && isOwner}
          <!-- Page publique -->
          <div class="space-y-4">
            {#if !publicPageLoaded}
              <div
                class="flex items-center justify-center gap-2 p-6 text-sm opacity-70"
                role="status"
              >
                <span class="loading loading-sm loading-spinner"></span>
                Chargement de la page publique...
              </div>
            {:else if publicPageReadError && !publicPage}
              <div class="alert alert-soft alert-error" role="alert">
                <span>{publicPageReadError}</span>
                <button
                  class="btn btn-ghost btn-sm"
                  onclick={retryPublicPageLoad}
                  disabled={publicPageLoading}
                >
                  Réessayer
                </button>
              </div>
            {:else}
              {#if !publicPage}
                <h4 class="text-sm font-medium opacity-70">
                  Pas encore de page publique
                </h4>
              {/if}

              <TeamPublicPageFields
                bind:summary={pageSummary}
                bind:body={pageBody}
                bind:region={pageRegion}
                bind:contactFormEnabled={pageContactFormEnabled}
                bind:contactEmail={pageContactEmail}
                slug={publicPage?.slug ?? ""}
                disabled={pageSaving || publishBusy}
              />

              {#if publicPage}
                <div class="border-line space-y-3 border-t pt-4">
                  <div class="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      class="btn btn-sm {publicPage.published
                        ? 'btn-warning'
                        : 'btn-primary'}"
                      data-action="toggle-publish"
                      onclick={requestPublishToggle}
                      disabled={publishBlocked}
                      aria-busy={publishBusy}
                    >
                      {#if publishBusy}
                        <span class="loading loading-xs loading-spinner"></span>
                      {/if}
                      {publicPage.published
                        ? "Masquer la page"
                        : "Publier la page"}
                    </button>
                    <span
                      class="badge badge-soft {publicPage.published
                        ? 'badge-success'
                        : ''}"
                    >
                      {publicPage.published ? "Publiée" : "Brouillon"}
                    </span>
                  </div>
                  {#if pageDirty || !pageValid}
                    <p
                      class="text-xs opacity-70"
                      data-role="publish-block-reason"
                    >
                      {publishBlockReason}
                    </p>
                  {/if}
                </div>

                <div
                  class="border-line space-y-3 border-t pt-4"
                  data-section="public-page-link"
                >
                  <h4 class="text-sm font-medium opacity-70">Lien public</h4>
                  <code
                    class="bg-base-200 rounded-box block overflow-x-auto px-3 py-2 font-mono text-xs"
                    data-role="public-page-url">{publicPageUrl}</code
                  >
                  <div class="flex flex-wrap gap-2">
                    <button
                      type="button"
                      class="btn btn-sm btn-outline"
                      data-action="copy-public-link"
                      onclick={() => void copyLink(publicPageUrl)}
                    >
                      <Copy size={16} />
                      Copier le lien public
                    </button>
                    {#if publicPage.published}
                      <a
                        class="btn btn-sm btn-outline"
                        href={publicPageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-action="open-public-page"
                      >
                        <ExternalLink size={16} />
                        Ouvrir la page
                      </a>
                    {/if}
                    <button
                      type="button"
                      class="btn btn-sm btn-outline"
                      data-action="public-page-preview"
                      onclick={openPreview}
                    >
                      <Eye size={16} />
                      Aperçu
                    </button>
                  </div>
                </div>
              {/if}
            {/if}
          </div>
        {:else if activeTab === "settings"}
          <!-- Paramètres -->
          <TeamFormFields
            bind:name={editName}
            bind:description={editDescription}
            bind:city={editCity}
            disabled={loading || !isOwner}
          />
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
      {:else if activeTab === "public-page" && isOwner}
        <button class="btn btn-ghost" onclick={requestClose}>Annuler</button>
        <button
          class="btn btn-primary"
          data-action="public-page-save"
          onclick={savePublicPage}
          disabled={!pageValid || !pageDirty || pageSaving || !publicPageLoaded}
        >
          {#if pageSaving}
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

<!-- Garde de fermeture : saisie des paramètres ou de la page publique non enregistrée -->
<ConfirmModal
  isOpen={confirmDiscardChanges}
  title="Modifications non enregistrées"
  message="Vous avez des modifications non enregistrées. Voulez-vous vraiment fermer ?"
  confirmLabel="Fermer sans enregistrer"
  cancelLabel="Continuer l'édition"
  onConfirm={discardAndClose}
  onCancel={() => (confirmDiscardChanges = false)}
/>

<!-- Bascule Publier / Masquer la page publique -->
<ConfirmModal
  isOpen={confirmPublishToggle}
  title={publicPage?.published
    ? "Masquer la page publique"
    : "Publier la page publique"}
  message={publicPage?.published
    ? "La page publique ne sera plus accessible (404) tant qu'elle n'est pas republiée."
    : "La page publique sera accessible publiquement à tous à l'adresse du lien public."}
  variant="warning"
  confirmLabel={publicPage?.published ? "Masquer" : "Publier"}
  cancelLabel="Annuler"
  onConfirm={togglePublished}
  onCancel={() => (confirmPublishToggle = false)}
/>

<!-- Aperçu de la page publique (HTML serveur en iframe srcdoc sandboxée) -->
<TeamPagePreviewModal
  isOpen={previewOpen}
  slug={previewSlug}
  onClose={closePreview}
/>

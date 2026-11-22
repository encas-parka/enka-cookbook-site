<script lang="ts">
  /**
   * Gouvernance d'une recette — **brouillon** dans l'éditeur et à la création.
   *
   * Collaborateurs (`permissionWrite`) et événements liés (`eventIds`) sont des
   * champs du formulaire : aucune écriture serveur, aucun toast de succès. Le
   * save de la page persiste l'ensemble ; pour chaque nouveau lien, il pose
   * d'abord l'entrée de menu (`ensureRecipeInEventMenu`).
   *
   * Auteur seul : ajout/retrait de collaborateur, retrait d'un lien. Les
   * autres bénéficiaires du droit voient les listes en lecture — le serveur
   * refuserait leurs modifications de droits (`:changed`).
   */
  import {
    Users,
    Info,
    Lock,
    CalendarDays,
    CalendarPlus,
    UserPlus,
    X,
    Mail,
    ShieldAlert,
  } from "@lucide/svelte";
  import { fade } from "svelte/transition";
  import AddRecipeToEventModal from "$lib/components/recipes/AddRecipeToEventModal.svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import BtnGroupCheck from "$lib/components/ui/BtnGroupCheck.svelte";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import { eventRecipesHref } from "$lib/recipes/recipe-links";
  import {
    eventShare,
    linkedEvents,
    shareableEvents,
  } from "$lib/recipes/recipe-share-view";
  import { RecipeShareNames } from "$lib/recipes/recipe-share-names.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { lookupUserByEmail } from "$lib/services/pb-users";
  import type { RecettesTypeR } from "$lib/types/recipes.types";

  interface Props {
    permissionWrite: string[] | null;
    createdBy: string | undefined;
    /** Events liés — consentement d'édition porté par la recette. */
    eventIds: string[] | null;
    /** Édition du formulaire ouverte (verrou, hors ligne) — pas le droit. */
    canEdit: boolean;
    /** L'auteur seul gère les listes : le serveur refuse les autres. */
    isAuthor: boolean;
    /** Affiche le bloc « Événements liés » (masqué en création). */
    showEvents?: boolean;
    /** Recette éditée — nécessaire au modal de partage. */
    recipeId?: string;
    /** Titre affiché par le modal (sans lui : « cette recette »). */
    recipeTitle?: string;
    /** Type de repas de l'entrée de menu posée au save. */
    recipeTypeR?: RecettesTypeR;
  }

  let {
    permissionWrite = $bindable(null),
    createdBy,
    eventIds = $bindable(null),
    canEdit,
    isAuthor,
    showEvents = true,
    recipeId = undefined,
    recipeTitle = "",
    recipeTypeR = undefined,
  }: Props = $props();

  let showInviteModal = $state(false);
  let emailInput = $state("");
  let isChecking = $state(false);
  let inviteError = $state<string | null>(null);
  let unlinkTarget = $state<{ id: string; name: string } | null>(null);
  let showAddEventModal = $state(false);

  const names = new RecipeShareNames();
  $effect(() => {
    names.track([createdBy, ...(permissionWrite ?? [])]);
  });

  const links = $derived(linkedEvents(eventIds));
  const share = $derived(eventShare(eventIds));
  const collaborators = $derived(
    (permissionWrite ?? []).filter((id) => id !== createdBy),
  );
  // Événements proposables au partage : vivants et pas encore liés.
  const addableEvents = $derived(showEvents ? shareableEvents(eventIds) : []);

  // Le serveur refuse toute modification de droits par un non-auteur ; l'UI
  // ne montre donc les contrôles qu'à l'auteur, sous bail.
  const canManageSharing = $derived(isAuthor && canEdit);

  // Membres des équipes de l'utilisateur : cochés s'ils sont déjà
  // collaborateurs, décochés sinon. L'ajout/retrait reste local. Le droit
  // porte l'id utilisateur (`userId`), jamais l'id de la ligne d'adhésion.
  const invitableMembers = $derived.by(() => {
    const list: Array<{ id: string; label: string; selected: boolean }> = [];
    const selected = new Set(permissionWrite ?? []);

    for (const team of teamsStore.teams) {
      for (const member of team.members ?? []) {
        if (member.userId === createdBy) continue;
        if (list.some((m) => m.id === member.userId)) continue;
        list.push({
          id: member.userId,
          label: member.name,
          selected: selected.has(member.userId),
        });
      }
    }
    return list;
  });

  async function handleAddEmail(): Promise<void> {
    if (!emailInput) return;
    const email = emailInput.trim();
    if (!email) return;

    isChecking = true;
    inviteError = null;

    try {
      const user = await lookupUserByEmail(email);
      if (!user) {
        inviteError =
          "Utilisateur introuvable. Seuls les utilisateur·ices inscrit·es sur enka-cookbook peuvent être ajouté·es. Vous pouvez inviter des personnes depuis votre dashboard.";
        return;
      }
      if ((permissionWrite ?? []).includes(user.id)) {
        inviteError = "Cet utilisateur a déjà les droits d'écriture.";
        return;
      }
      permissionWrite = [...(permissionWrite ?? []), user.id];
      emailInput = "";
    } catch (error) {
      console.error("[RecipeSharingForm] Erreur de vérification email:", error);
      inviteError = "Erreur lors de la vérification de l'email.";
    } finally {
      isChecking = false;
    }
  }

  function toggleMember(userId: string): void {
    if ((permissionWrite ?? []).includes(userId)) {
      permissionWrite = (permissionWrite ?? []).filter((id) => id !== userId);
    } else {
      permissionWrite = [...(permissionWrite ?? []), userId];
    }
  }

  function removeContributor(id: string): void {
    if (id === createdBy) return;
    permissionWrite = (permissionWrite ?? []).filter((p) => p !== id);
  }

  function handleCloseInviteModal(): void {
    showInviteModal = false;
    emailInput = "";
    inviteError = null;
  }

  function requestUnlink(eventId: string): void {
    if (!canManageSharing) return;
    const linked = links.find((link) => link.id === eventId);
    unlinkTarget = {
      id: eventId,
      name: linked?.event?.name ?? "Événement non consultable",
    };
  }

  // Retrait local : le lien sort du brouillon, l'entrée de menu reste. Le save
  // persiste `eventIds`.
  function confirmUnlink(): void {
    const target = unlinkTarget;
    unlinkTarget = null;
    if (!target) return;
    eventIds = (eventIds ?? []).filter((id) => id !== target.id);
  }

  // Mode `share` du modal : l'event entre dans le brouillon, rien d'autre.
  function handleShareDraft(eventId: string): void {
    if ((eventIds ?? []).includes(eventId)) return;
    eventIds = [...(eventIds ?? []), eventId];
  }
</script>

<section
  id="recipe-sharing"
  class="rounded-box border-line bg-base-100/80 scroll-mt-20 border p-4 shadow-sm print:hidden"
  data-section="recipe-sharing"
>
  <header class="mb-3 flex flex-wrap items-center justify-between gap-3">
    <h3 class="text-primary flex items-center gap-2 text-base font-semibold">
      <Users class="size-4 shrink-0" /> Droits d'édition
    </h3>
  </header>
  <div class="space-y-4">
    <div class="alert alert-soft alert-info py-2 text-sm">
      <Info class="size-4 shrink-0" />
      <span>
        Les changements sont enregistrés avec la recette. Un événement lié
        ajoute aussi la recette à son menu.
      </span>
    </div>

    <div class="grid gap-4 {showEvents ? 'md:grid-cols-2' : ''}">
      <div class="space-y-2" data-role="sharing-editors">
        <h4 class="text-sm font-medium">Auteur et collaborateurs</h4>
        <div class="flex flex-wrap gap-2" data-role="sharing-contributors">
          <!-- Auteur -->
          <div class="badge badge-soft badge-info h-min gap-2 p-4">
            <Lock class="shrink-0" size={16} />
            {#if createdBy}
              <span>{names.name(createdBy) || "Auteur"}</span>
              <div class="badge badge-info badge-xs">Auteur·e</div>
            {:else}
              <span>Sans auteur·e</span>
            {/if}
          </div>

          <!-- Collaborateurs : ajout/retrait local, sans toast. -->
          {#each collaborators as contributorId (contributorId)}
            <div
              class="badge badge-soft badge-lg gap-2 p-4"
              transition:fade={{ duration: 200 }}
              data-role="sharing-collaborator"
            >
              <span>{names.name(contributorId)}</span>
              {#if canManageSharing}
                <button
                  class="btn btn-circle btn-ghost btn-error btn-xs ms-2 shrink-0"
                  onclick={() => removeContributor(contributorId)}
                  aria-label="Retirer les droits d'édition de {names.name(
                    contributorId,
                  )}"
                  data-action="remove-contributor"
                >
                  <X class="size-4" />
                </button>
              {/if}
            </div>
          {/each}

          {#if canManageSharing}
            <button
              class="btn btn-outline btn-primary btn-sm ms-4"
              onclick={() => (showInviteModal = true)}
              title="Gérer les collaborateurs"
              data-action="open-invite"
            >
              <UserPlus class="shrink-0" size={18} />
              Ajouter des collaborateurs
            </button>
          {/if}
        </div>

        {#if showEvents && links.length > 0}
          <span
            class="badge badge-soft badge-info badge-lg gap-1"
            data-role="event-share-chip"
            data-hidden={share.hiddenCount > 0 ? "true" : "false"}
            title={share.labels.length > 0
              ? `Événements comptés : ${share.labels.join(", ")}`
              : "Événements liés non consultables"}
          >
            <CalendarDays class="shrink-0" size={14} />
            {share.count}{share.hiddenCount > 0 ? "+" : ""} via événements
          </span>
        {/if}
      </div>

      {#if showEvents}
        <div class="space-y-2" data-role="sharing-events">
          <h4 class="text-sm font-medium">Événements liés</h4>

          {#if links.length === 0}
            <p class="text-base-content/60 text-sm">
              Aucun événement lié : seules les personnes ci-dessus peuvent
              modifier cette recette.
            </p>
          {:else}
            <div class="flex flex-wrap gap-2">
              {#each links as link (link.id)}
                <div class="flex items-center gap-1">
                  {#if link.event}
                    <a
                      class="badge badge-soft h-min gap-2 p-4"
                      href={eventRecipesHref(link.id)}
                      data-event-id={link.id}
                    >
                      <CalendarDays class="shrink-0" size={14} />
                      <span>{link.event.name}</span>
                    </a>
                  {:else}
                    <span
                      class="badge badge-soft h-min gap-2 p-4"
                      data-event-id={link.id}
                    >
                      <CalendarDays class="shrink-0" size={14} />
                      <span class="italic opacity-70">
                        Événement non consultable
                      </span>
                    </span>
                  {/if}
                  {#if canManageSharing}
                    <button
                      class="btn btn-circle btn-ghost btn-error btn-xs shrink-0"
                      onclick={() => requestUnlink(link.id)}
                      aria-label="Retirer l'événement {link.event?.name ??
                        'non consultable'}"
                      data-action="unlink-event"
                    >
                      <X class="size-4" />
                    </button>
                  {/if}
                </div>
              {/each}
            </div>
            <p class="text-base-content/60 text-xs">
              Les personnes invitées à ces événements et les membres de leurs
              équipes peuvent modifier la recette. Retirer un lien ne retire pas
              l'entrée de menu.
            </p>
          {/if}

          {#if canManageSharing && addableEvents.length > 0}
            <button
              class="btn btn-outline btn-primary btn-sm w-fit"
              onclick={() => (showAddEventModal = true)}
              data-action="open-share-event"
            >
              <CalendarPlus class="shrink-0" size={16} />
              Accorder l'édition via un événement
            </button>
          {/if}
        </div>
      {/if}
    </div>
  </div>
</section>

<!-- Gestion des collaborateurs : brouillon local, aucun toast. -->
<ModalContainer isOpen={showInviteModal} onClose={handleCloseInviteModal}>
  <ModalHeader title="Gérer les collaborateurs" onClose={handleCloseInviteModal}
  ></ModalHeader>

  <ModalContent>
    <div class="space-y-6" data-role="invite-modal">
      <fieldset class="fieldset">
        <legend class="fieldset-legend">Ajouter par email</legend>
        <div class="flex gap-2">
          <label class="input flex grow items-center gap-2">
            <Mail class="shrink-0 opacity-40" size={18} />
            <input
              type="email"
              class="grow"
              placeholder="utilisateur@email.com"
              bind:value={emailInput}
              onkeydown={(e) => e.key === "Enter" && handleAddEmail()}
            />
          </label>
          <button
            class="btn btn-primary"
            onclick={handleAddEmail}
            disabled={isChecking || !emailInput}
          >
            {#if isChecking}
              <span class="loading loading-xs loading-spinner"></span>
            {:else}
              Ajouter
            {/if}
          </button>
        </div>
        {#if inviteError}
          <p class="text-error mt-2 flex items-center gap-1 text-xs">
            <ShieldAlert class="shrink-0" size={14} />
            {inviteError}
          </p>
        {/if}
      </fieldset>

      <div
        class="divider text-xs font-bold tracking-widest uppercase opacity-50"
      >
        Ou via vos équipes
      </div>

      <div class="space-y-4">
        {#if invitableMembers.length > 0}
          <p class="text-xs opacity-60">
            Sélectionnez des membres de vos équipes pour les ajouter :
          </p>
          <div class="max-h-48 overflow-y-auto pr-2">
            <BtnGroupCheck
              items={invitableMembers}
              onToggleItem={toggleMember}
              size="sm"
            />
          </div>
        {:else if teamsStore.teams.length === 0}
          <p class="py-4 text-center text-sm italic opacity-40">
            Vous n'avez pas encore d'équipe créée.
          </p>
        {:else}
          <p class="py-4 text-center text-sm italic opacity-40">
            Tous les membres de vos équipes sont déjà ajoutés.
          </p>
        {/if}
      </div>
    </div>
  </ModalContent>

  <ModalFooter>
    <button class="btn btn-block btn-primary" onclick={handleCloseInviteModal}>
      Terminer
    </button>
  </ModalFooter>
</ModalContainer>

{#if showEvents && recipeId}
  <AddRecipeToEventModal
    isOpen={showAddEventModal}
    onClose={() => (showAddEventModal = false)}
    mode="share"
    {recipeId}
    {recipeTitle}
    recipeTypeR={recipeTypeR ?? "autre"}
    events={addableEvents}
    onShareDraft={handleShareDraft}
  />
{/if}

<ConfirmModal
  isOpen={unlinkTarget !== null}
  title="Retirer ce lien ?"
  message={`Les personnes invitées à ${unlinkTarget?.name ?? "cet événement"} ne pourront plus modifier cette recette. L'entrée de menu reste en place.`}
  variant="warning"
  confirmLabel="Retirer"
  cancelLabel="Annuler"
  onConfirm={confirmUnlink}
  onCancel={() => (unlinkTarget = null)}
/>

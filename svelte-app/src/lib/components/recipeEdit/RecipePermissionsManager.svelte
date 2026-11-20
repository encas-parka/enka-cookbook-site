<script lang="ts">
  /**
   * Section « Partage et modifications » — éditeurs et événements liés.
   *
   * Le droit d'édition est porté par trois sources (miroir de l'`updateRule`) :
   * l'auteur, `permissionWrite`, et les participants des événements liés
   * (`eventIds`, consentement écrit par l'auteur). L'UI lit ces champs,
   * elle ne recopie aucune liste de participants ; seul l'auteur gère le
   * partage et l'octroi de droits par événement (la révocation est immédiate
   * côté serveur), les autres éditeurs voient la section en lecture seule.
   *
   * Le geste d'ajout à un événement est unique : un bouton ouvre le modal, qui
   * propose le menu seul (offer à tout utilisateur authentifié, aucun droit)
   * et, pour l'auteur seul, la carte de partage (`eventIds`).
   *
   * En lecture (`readOnly`, fiche de consultation), l'invitation et le
   * retrait de collaborateur disparaissent ; le retrait d'événement reste
   * offert à l'auteur.
   */
  import {
    Users,
    UserPlus,
    X,
    Mail,
    ShieldAlert,
    Info,
    Lock,
    CalendarDays,
    CalendarPlus,
  } from "@lucide/svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import BtnGroupCheck from "../ui/BtnGroupCheck.svelte";
  import ConfirmModal from "../ui/ConfirmModal.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { lookupUserByEmail, resolveUserNames } from "$lib/services/pb-users";
  import { eventRecipesHref } from "$lib/recipes/recipe-links";
  import { fade } from "svelte/transition";
  import type { Snippet } from "svelte";
  import type { Recettes } from "$lib/types/pb";
  import type { RecettesTypeR } from "$lib/types/recipes.types";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import AddRecipeToEventModal from "$lib/components/recipes/AddRecipeToEventModal.svelte";

  interface Props {
    permissionWrite: string[] | null;
    createdBy: string | undefined;
    /** Recette éditée — nécessaire au geste d'ajout recette ↔ event. */
    recipeId?: string;
    /** Titre affiché par le modal d'ajout (sans lui : « cette recette »). */
    recipeTitle?: string;
    /** Type de repas de l'entrée de menu posée par le modal d'ajout. */
    recipeTypeR?: RecettesTypeR;
    /** Édition du formulaire ouverte (verrou, hors ligne) — pas le droit. */
    canEdit: boolean;
    /** Fiche de consultation : pas d'invitation ni de retrait de collaborateur. */
    readOnly?: boolean;
    /** Events liés — consentement d'édition porté par la recette. */
    eventIds?: string[] | null;
    /** Affiche le bloc « Événements liés » (masqué en création). */
    showEvents?: boolean;
    /** L'utilisateur courant est l'auteur : seul lui gère les events liés. */
    isAuthor?: boolean;
    /** Droit d'édition de l'identité courante (`canEditRecipe`) ; null = masqué. */
    currentUserCanEdit?: boolean | null;
    /** Retrait orchestré par la page (refus/message décidés par elle). */
    onUnlinkEvent?: (eventId: string) => void | Promise<void>;
    /**
     * Historique monté par la page : rendu en pleine largeur sous filet, dans
     * la même section (la gouvernance se lit d'un bloc).
     */
    history?: Snippet;
  }

  let {
    permissionWrite = $bindable(),
    createdBy,
    recipeId = undefined,
    recipeTitle = undefined,
    recipeTypeR = undefined,
    canEdit,
    readOnly = false,
    eventIds = $bindable(null),
    showEvents = true,
    isAuthor = false,
    currentUserCanEdit = null,
    onUnlinkEvent = undefined,
    history = undefined,
  }: Props = $props();

  // État local
  let showInviteModal = $state(false);
  let emailInput = $state("");
  let isChecking = $state(false);
  let inviteError = $state<string | null>(null);
  let unlinkTarget = $state<{ id: string; name: string } | null>(null);
  let unlinking = $state(false);
  let showAddEventModal = $state(false);

  // Carte pour faire le lien entre ID et Nom/Email pour l'affichage
  // On pourrait l'enrichir au fur et à mesure
  let memberNames = $state<Record<string, string>>({});

  // Événements liés : un event invisible (règle participant) reste affiché
  // comme une entrée neutre — l'auteur peut toujours révoquer par id.
  const linkedEvents = $derived(
    (eventIds ?? []).map((id) => ({
      id,
      event: eventsStore.getEventById(id),
    })),
  );

  // La gestion des collaborateurs est réservée à l'auteur : le serveur
  // refusera toute autre identité. Les autres éditeurs voient la section en
  // lecture seule (les chips restent visibles).
  const canManageSharing = $derived(isAuthor && canEdit && !readOnly);
  // Accorder le droit aux participants (consentement `eventIds`) est une
  // écriture immédiate (comme le retrait), ouverte à l'auteur seul — depuis la
  // fiche comme depuis l'éditeur. L'ajout au menu seul reste offert à tout
  // utilisateur authentifié (le modal garde les deux capacités).
  const canLinkEvent = $derived(isAuthor && canEdit && !!recipeId);

  // Événements proposables au modal d'ajout : événements vivants auxquels
  // l'utilisateur participe, non déjà liés (source unique de la liste).
  const linkableEvents = $derived(
    eventsStore
      .getUpcomingEventsForUser()
      .filter(
        (event) =>
          (event.status === "proposition" || event.status === "confirmed") &&
          !(eventIds ?? []).includes(event.id),
      ),
  );

  /**
   * Étendue du partage par événements : union des `guestUsers` et des membres
   * des équipes des événements liés — les deux seuls canaux de grant
   * (l'`updateRule` filtre sur eux ; `contributors` n'est que le RSVP UI).
   * Un événement invisible rend le compte incertain : il est rendu « N+ ».
   */
  const eventShare = $derived.by(() => {
    const userIds = new Set<string>();
    const counted: string[] = [];
    let hiddenCount = 0;

    for (const link of linkedEvents) {
      const event = link.event;
      if (!event) {
        hiddenCount++;
        continue;
      }
      counted.push(event.name);
      for (const userId of event.guestUsers ?? []) userIds.add(userId);
      for (const teamId of event.teams ?? []) {
        const team = teamsStore.getTeamById(teamId);
        // Équipe liée non résolue : l'étendue du grant est inconnue, le chip
        // doit le dire (« N+ ») plutôt qu'afficher un compte rassurant.
        if (!team) {
          hiddenCount++;
          continue;
        }
        for (const member of team.members ?? []) {
          userIds.add(member.userId || member.id);
        }
      }
    }

    return { count: userIds.size, hiddenCount, labels: counted };
  });

  // Initialisation des noms connus (le créateur) et synchronisation avec les équipes
  $effect(() => {
    if (createdBy === globalState.userId) {
      memberNames[createdBy] = globalState.userName || "Propriétaire";
    }

    // Synchroniser les noms depuis TeamsStore
    for (const team of teamsStore.teams) {
      if (team.members) {
        for (const member of team.members) {
          if (member.name && !memberNames[member.id]) {
            memberNames[member.id] = member.name;
          }
        }
      }
    }

    // Contributeurs posés par d'autres sessions (ni moi, ni mes équipes) :
    // résolution serveur par getOne (viewRule users : tout authentifié).
    // Converge : réécriture seulement quand un id inconnu a été résolu.
    const unknownIds = [...(permissionWrite || []), createdBy].filter(
      (id): id is string => !!id && !memberNames[id],
    );
    if (unknownIds.length > 0) {
      resolveUserNames(unknownIds).then((names) => {
        for (const [id, name] of names) {
          if (!memberNames[id]) memberNames[id] = name;
        }
      });
    }
  });

  // Liste des membres des équipes de l'utilisateur (invitables)
  let invitableMembers = $derived.by(() => {
    const list: Array<{ id: string; label: string; selected: boolean }> = [];

    // Parcourir les équipes du store
    for (const team of teamsStore.teams) {
      if (team.members) {
        for (const member of team.members) {
          // Exclure le créateur et ceux déjà dans permissionWrite
          if (member.id !== createdBy) {
            // Éviter les doublons si un membre est dans plusieurs équipes
            if (!list.some((m) => m.id === member.id)) {
              list.push({
                id: member.id,
                label: member.name,
                selected: false,
              });
            }
          }
        }
      }
    }
    return list;
  });

  async function handleAddEmail() {
    if (!emailInput) return;
    const email = emailInput.trim();

    // Vérifier si déjà présent (conceptuellement par email, mais permissionWrite stocke des IDs)
    // Pour simplifier, on vérifie si l'ID correspondant est déjà là (si on le connaît)

    isChecking = true;
    inviteError = null;

    try {
      const user = await lookupUserByEmail(email);

      if (user) {
        const userName = user.name || email;

        if (permissionWrite?.includes(user.id)) {
          inviteError = "Cet utilisateur a déjà les droits d'écriture.";
        } else {
          permissionWrite = [...(permissionWrite || []), user.id];
          memberNames[user.id] = userName;
          emailInput = "";
          toastService.success(`Permission d'édition ajouté pour ${userName}`);
        }
      } else {
        inviteError =
          "Utilisateur introuvable. Seuls les utilisateur·ices inscrit sur enka-cookbook peuvent être ajouté·es. Vous pouvez invitez des personnes depuis votre dashboard";
      }
    } catch (error) {
      console.error("Erreur check email:", error);
      inviteError = "Erreur lors de la vérification de l'email.";
    } finally {
      isChecking = false;
    }
  }

  function toggleMember(memberId: string) {
    if (permissionWrite?.includes(memberId)) {
      permissionWrite = (permissionWrite || []).filter((id) => id !== memberId);
    } else {
      permissionWrite = [...(permissionWrite || []), memberId];
    }
  }

  function removeContributor(id: string) {
    if (id === createdBy) return; // Impossible de supprimer le propriétaire
    permissionWrite = (permissionWrite || []).filter((p) => p !== id);
  }

  function handleCloseInviteModal() {
    showInviteModal = false;
    emailInput = "";
    inviteError = null;
  }

  function eventLabel(eventId: string): string {
    return (
      eventsStore.getEventById(eventId)?.name ?? "Événement non consultable"
    );
  }

  function requestUnlink(eventId: string) {
    if (!isAuthor || !onUnlinkEvent) return;
    unlinkTarget = { id: eventId, name: eventLabel(eventId) };
  }

  async function confirmUnlink() {
    const target = unlinkTarget;
    unlinkTarget = null;
    if (!target || !onUnlinkEvent) return;

    unlinking = true;
    try {
      await onUnlinkEvent(target.id);
    } finally {
      unlinking = false;
    }
  }

  /**
   * Lien posé par le modal : la recette revient avec son `eventIds` à jour —
   * les chips et le chip de partage suivent sans relecture.
   */
  function handleLinked(recipe: Recettes): void {
    eventIds = recipe.eventIds ?? eventIds;
  }
</script>

<section
  class="rounded-box border-line bg-base-100/80 border p-4 shadow-sm print:hidden"
  data-section="recipe-sharing"
>
  <header class="mb-3 flex flex-wrap items-center justify-between gap-3">
    <h3 class="text-primary flex items-center gap-2 text-base font-semibold">
      <Users class="size-4 shrink-0" /> Partage et modifications
    </h3>
  </header>
  <div class="space-y-4">
    <div class="alert alert-soft alert-info py-2 text-sm">
      <Info class="size-4 shrink-0" />
      <span>
        L'auteur·ice et les personnes listées dans « Éditeurs » peuvent modifier
        cette recette ; les participants des événements liés aussi.
        {#if createdBy}
          Seul l'auteur·ice gère ces listes.
        {:else}
          Sans auteur, ces listes ne peuvent plus être modifiées.
        {/if}
      </span>
    </div>

    {#if currentUserCanEdit !== null}
      <p class="text-sm font-medium" data-role="edit-right">
        {#if currentUserCanEdit}
          Vous pouvez modifier cette recette.
        {:else}
          Vous ne pouvez pas modifier cette recette : créez une version pour
          proposer vos changements.
        {/if}
      </p>
    {/if}

    <div class="grid gap-4 {showEvents ? 'md:grid-cols-2' : ''}">
      <div class="space-y-2" data-role="sharing-editors">
        <h4 class="text-sm font-medium">Éditeurs</h4>
        <div class="flex flex-wrap gap-2" data-role="sharing-contributors">
          <!-- Propriétaire -->
          <div class="badge badge-soft badge-info h-min gap-2 p-4">
            <Lock class="shrink-0" size={16} />
            {#if createdBy}
              <span>{memberNames[createdBy] || "Auteur"}</span>
              <div class="badge badge-info badge-xs">Auteur·e</div>
            {:else}
              <span>Sans auteur·e</span>
            {/if}
          </div>

          <!-- Autres collaborateurs -->
          {#each (permissionWrite || []).filter((id) => createdBy !== undefined && id !== createdBy) as contributorId}
            <div
              class="badge badge-soft badge-lg gap-2 p-4"
              transition:fade={{ duration: 200 }}
            >
              <span>{memberNames[contributorId] || contributorId}</span>
              {#if canManageSharing}
                <button
                  class="btn btn-circle btn-ghost btn-error btn-xs ms-2 shrink-0"
                  onclick={() => removeContributor(contributorId)}
                  aria-label="Retirer les droits d'édition de {memberNames[
                    contributorId
                  ] || contributorId}"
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
            >
              <UserPlus class="shrink-0" size={18} />
              Ajouter des contributeur·ices
            </button>
          {/if}
        </div>

        {#if linkedEvents.length > 0}
          <span
            class="badge badge-soft badge-info badge-lg gap-1"
            data-role="event-share-chip"
            data-hidden={eventShare.hiddenCount > 0 ? "true" : "false"}
            title={eventShare.labels.length > 0
              ? `Événements comptés : ${eventShare.labels.join(", ")}`
              : "Événements liés non consultables"}
          >
            <CalendarDays class="shrink-0" size={14} />
            {eventShare.count}{eventShare.hiddenCount > 0 ? "+" : ""} via événements
          </span>
        {/if}
      </div>

      {#if showEvents}
        <div class="space-y-2" data-role="sharing-events">
          <h4 class="text-sm font-medium">Événements liés</h4>

          {#if linkedEvents.length === 0}
            <p class="text-base-content/60 text-sm">
              Aucun événement lié : seules les personnes ci-dessus peuvent
              modifier cette recette.
            </p>
          {:else}
            <div class="flex flex-wrap gap-2">
              {#each linkedEvents as link (link.id)}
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
                  {#if isAuthor && onUnlinkEvent}
                    <button
                      class="btn btn-circle btn-ghost btn-error btn-xs shrink-0"
                      onclick={() => requestUnlink(link.id)}
                      disabled={unlinking}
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
              Les participants de ces événements peuvent modifier la recette.
              Ils ne peuvent pas modifier cette liste.
            </p>
          {/if}

          {#if linkableEvents.length > 0}
            <button
              class="btn btn-outline btn-primary btn-sm w-fit"
              onclick={() => (showAddEventModal = true)}
              data-action="open-add-event"
            >
              <CalendarPlus class="shrink-0" size={16} />
              Ajouter à un événement
            </button>
          {/if}
        </div>
      {/if}
    </div>

    {#if history}
      <div class="border-line border-t pt-4">
        {@render history()}
      </div>
    {/if}
  </div>
</section>

<!-- Modal de gestion -->
<ModalContainer isOpen={showInviteModal} onClose={handleCloseInviteModal}>
  <ModalHeader title="Gérer les collaborateurs" onClose={handleCloseInviteModal}
  ></ModalHeader>

  <ModalContent>
    <div class="space-y-6">
      <!-- Par email -->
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

      <!-- Par équipe -->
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

{#if recipeId}
  <AddRecipeToEventModal
    isOpen={showAddEventModal}
    onClose={() => (showAddEventModal = false)}
    {recipeId}
    recipeTitle={recipeTitle ?? ""}
    recipeTypeR={recipeTypeR ?? "autre"}
    events={linkableEvents}
    {canLinkEvent}
    onLinked={handleLinked}
  />
{/if}

<ConfirmModal
  isOpen={unlinkTarget !== null}
  title="Retirer cet événement ?"
  message={`Les participants de ${unlinkTarget?.name ?? "cet événement"} ne pourront plus modifier cette recette. Elle restera dans le menu de l'événement.`}
  variant="warning"
  confirmLabel="Retirer"
  cancelLabel="Annuler"
  onConfirm={confirmUnlink}
  onCancel={() => (unlinkTarget = null)}
/>

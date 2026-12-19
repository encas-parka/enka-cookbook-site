<script lang="ts">
  import { Users, Crown, Shield, LogOut, Info, Pencil } from "@lucide/svelte";
  import type { EnrichedNativeTeam as EnrichedTeam } from "$lib/types/aw_native_team.d";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import ManageMemberModal from "./ManageMemberModal.svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { tooltip } from "$lib/attachments/tooltip.svelte";

  interface Props {
    team: EnrichedTeam;
    onMemberRemoved?: () => void;
  }

  let { team, onMemberRemoved }: Props = $props();

  // État du modal de gestion de membre
  let manageMemberModal = $state<{
    isOpen: boolean;
    member: (typeof team.members)[number] | null;
  }>({ isOpen: false, member: null });

  let confirmLeaveTeam = $state(false);
  let loading = $state(false);

  // Utilisateur actuel
  const currentUserId = $derived(globalState.userId);

  // Rôle de l'utilisateur actuel
  const currentUserRole = $derived(() => {
    if (!currentUserId) return null;
    const member = team.members.find((m) => m.userId === currentUserId);
    return (member?.roles?.[0] as "owner" | "member") || null;
  });

  // Peut gérer les membres (owner)
  const canManageMembers = $derived(currentUserRole() === "owner");

  // Ouvrir le modal de gestion d'un membre
  function openManageModal(member: (typeof team.members)[number]) {
    manageMemberModal = { isOpen: true, member };
  }

  // Callback après mise à jour d'un membre
  async function handleMemberUpdated() {
    // Recharger les données de la team pour refléter les modifications
    await teamsStore.fetchTeam(team.id);
    onMemberRemoved?.();
    manageMemberModal = { isOpen: false, member: null };
  }

  // Quitter l'équipe
  async function leaveTeam() {
    if (!allowWrite()) return;
    if (!currentUserId) return;

    const myMembership = team.members.find((m) => m.userId === currentUserId);
    if (!myMembership) return;

    // Validation : vérifier si c'est le dernier owner
    if (myMembership.roles[0] === "owner") {
      const otherOwners = team.members.filter(
        (m) => m.roles[0] === "owner" && m.userId !== currentUserId,
      );

      if (otherOwners.length === 0) {
        toastService.error(
          "Vous ne pouvez pas quitter l'équipe car vous êtes le dernier administrateur. Désignez un autre administrateur avant de quitter.",
        );
        confirmLeaveTeam = false;
        return;
      }
    }

    loading = true;
    try {
      await teamsStore.leaveTeam(team.id);
      confirmLeaveTeam = false;
      onMemberRemoved?.();
    } catch (err) {
      reportActionError(err, { context: "TeamMembersList.leaveTeam" });
    } finally {
      loading = false;
    }
  }

  // Icône et couleur selon le rôle
  function getRoleIcon(role: string) {
    return role === "owner" ? Crown : Users;
  }

  function getRoleBadgeClass(role: string) {
    return role === "owner" ? "badge-primary badge-soft" : "badge-ghost";
  }

  function getRoleLabel(role: string) {
    return role === "owner" ? "Admin" : "Membre";
  }
</script>

<div class="space-y-4">
  <!-- Liste des membres -->
  {#if team.members.length === 0}
    <div class="py-8 text-center opacity-50">
      <Users class="mx-auto mb-2 h-8 w-8" />
      <p class="text-sm">Aucun membre</p>
    </div>
  {:else}
    <div class="alert">
      <Info class="size-4 shrink-0" /> Seul les admins peuvent modifier les parametre
      de l'équipe
    </div>
    <div class="space-y-2">
      {#each team.members as member (member.id)}
        {const role = $derived(member.roles[0])}
        {const RoleIcon = $derived(getRoleIcon(role))}
        {const isCurrentUser = $derived(member.userId === currentUserId)}

        <div class="border-line bg-base-100 rounded-lg border p-4">
          <div class="flex items-center justify-between gap-4">
            <!-- Avatar et infos -->
            <div class="flex flex-1 items-center gap-3">
              <!-- Avatar avec initiales -->
              <div class="avatar avatar-placeholder">
                <div
                  class="{isCurrentUser
                    ? 'bg-accent'
                    : 'bg-neutral'} text-neutral-content w-12 rounded-full"
                >
                  <span class="text-lg">
                    {member.name
                      .split(" ")
                      .map((n) => n[0])
                      .join("")
                      .toUpperCase()
                      .slice(0, 2)}
                  </span>
                </div>
              </div>

              <!-- Nom et rôle -->
              <div class="flex-1">
                <div class="font-medium">
                  {member.name}
                  {#if isCurrentUser}
                    <span class="text-xs opacity-50">(vous)</span>
                  {/if}
                </div>
              </div>
            </div>

            <!-- Badge de rôle + bouton d'édition -->
            <div class="flex items-center gap-2">
              <div class="badge {getRoleBadgeClass(role)} gap-1">
                <RoleIcon class="h-3 w-3 shrink-0" />
                {getRoleLabel(role)}
              </div>

              {#if canManageMembers && !isCurrentUser}
                <!-- Bouton de gestion du membre (uniquement pour les owners sur les autres membres) -->
                <button
                  class="btn btn-circle btn-ghost btn-sm"
                  onclick={() => openManageModal(member)}
                  disabled={loading}
                  aria-label="Gérer ce membre"
                  {@attach tooltip({
                    text: "Gérer ce membre",
                    placement: "left",
                  })}
                >
                  <Pencil class="h-4 w-4 shrink-0" />
                </button>
              {/if}
            </div>

            <!-- Actions (quitter l'équipe pour soi-même ; la garde dernier owner porte le message) -->
            <div class="flex gap-2">
              {#if isCurrentUser}
                <!-- Bouton de désinscription -->
                <button
                  class="btn btn-error btn-sm"
                  onclick={() => (confirmLeaveTeam = true)}
                  disabled={loading}
                  aria-label="Quitter l'équipe"
                  {@attach tooltip({
                    text: "Quitter l'équipe",
                    placement: "left",
                  })}
                >
                  <LogOut class="h-4 w-4 shrink-0" />
                </button>
              {/if}
            </div>
          </div>
        </div>
      {/each}
    </div>
  {/if}
</div>

<!-- Modal de gestion de membre -->
{#if manageMemberModal.isOpen && manageMemberModal.member}
  <ManageMemberModal
    isOpen={manageMemberModal.isOpen}
    {team}
    member={manageMemberModal.member}
    onClose={() => (manageMemberModal = { isOpen: false, member: null })}
    onMemberUpdated={handleMemberUpdated}
  />
{/if}

<!-- Modal de confirmation - Quitter l'équipe -->
<ConfirmModal
  isOpen={confirmLeaveTeam}
  title="Quitter l'équipe"
  message="Êtes-vous sûr de vouloir quitter cette équipe ? Vous devrez être réinvité pour y revenir."
  variant="warning"
  confirmLabel="Quitter"
  cancelLabel="Annuler"
  onConfirm={leaveTeam}
  onCancel={() => (confirmLeaveTeam = false)}
/>

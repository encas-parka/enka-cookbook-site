<script lang="ts">
  /**
   * Onglet « Emprunteurs » d'une équipe — visible du responsable seulement
   * (gating owner assuré par `TeamDetailModal`).
   *
   * Contrats :
   *  - à l'ouverture, `ensure` des réglages (crée la ligne par défaut si
   *    absente) et chargement de la liste `team_borrowers` ;
   *  - liste des emprunteurs actifs et révoqués (nom, source, dates), avec
   *    révocation confirmée (`ConfirmModal`) et réactivation par une nouvelle
   *    invitation ;
   *  - formulaire d'invitation par emails (comptes existants seulement) avec
   *    retour par destinataire (introuvable, déjà membre, déjà emprunteur,
   *    réactivé, invité) ;
   *  - réglages : bascule du lien, ouverture de la modale du Lien emprunteur
   *    (`BorrowerLinkModal` : URL, QR, impression, régénération) et bascule
   *    « Autoriser les emprunteurs à déclarer un retour » expliquée ;
   *  - liste et réglages rafraîchis après chaque écriture (le store remplace
   *    les réglages depuis la réponse serveur et relit la liste après
   *    invitation/révocation) ;
   *  - garde d'écriture hors ligne au geste (`allowWrite()`, ADR 0016) sur
   *    invitation, révocation et bascules ;
   *  - échecs d'action sur `reportActionError` (toast + message inline) ;
   *    l'échec d'`ensure` d'ouverture reste inline et sans toast (écriture
   *    idempotente d'ouverture, `docs/ui-conventions.md` § Écriture hors ligne).
   */
  import { untrack } from "svelte";
  import { Info, Mail, UserPlus, RefreshCw } from "@lucide/svelte";
  import type { EnrichedNativeTeam as EnrichedTeam } from "$lib/types/aw_native_team.d";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { teamBorrowersStore } from "$lib/stores/TeamBorrowersStore.svelte";
  import {
    MAX_INVITE_EMAILS,
    normalizeBorrowerInviteEmails,
    resolveBorrowerSettingsError,
    type BorrowerInviteOutcome,
    type BorrowerInviteResult,
    type BorrowerLine,
  } from "$lib/services/pb-borrowers-owner";
  import { BORROWER_RETURN_SETTING_NAME } from "$lib/utils/borrower-accept-reminder";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import BorrowerLinkModal from "./BorrowerLinkModal.svelte";

  interface Props {
    team: EnrichedTeam;
  }

  let { team }: Props = $props();

  let settingsError = $state<string | null>(null);
  let actionError = $state<string | null>(null);
  let actionBusy = $state(false);
  let revoking = $state(false);
  let revokeTarget = $state<BorrowerLine | null>(null);
  let linkModalOpen = $state(false);

  let inviteInput = $state("");
  let inviting = $state(false);
  let inviteError = $state<string | null>(null);
  let inviteResults = $state<BorrowerInviteResult[]>([]);

  const settings = $derived(teamBorrowersStore.settings(team.id));
  const borrowers = $derived(teamBorrowersStore.borrowers(team.id));
  const borrowersLoaded = $derived(
    teamBorrowersStore.areBorrowersLoaded(team.id),
  );
  const borrowersLoading = $derived(
    teamBorrowersStore.isLoadingBorrowers(team.id),
  );
  const borrowersError = $derived(
    teamBorrowersStore.borrowersReadError(team.id),
  );

  // L'identité est notifiée au store (jeton secret d'équipe) : un changement
  // vide son cache.
  $effect(() => {
    const userId = globalState.userId ?? null;
    untrack(() => teamBorrowersStore.setIdentity(userId));
  });

  // Ouverture de l'onglet (ou changement d'équipe) : ensure des réglages +
  // chargement de la liste.
  $effect(() => {
    const id = team.id;
    if (!id) return;
    untrack(() => {
      void refreshAll(id);
    });
  });

  async function refreshAll(id: string): Promise<void> {
    settingsError = null;
    await Promise.allSettled([
      teamBorrowersStore.ensure(id),
      teamBorrowersStore.loadBorrowers(id),
    ]);
    if (!teamBorrowersStore.settings(id)) {
      settingsError =
        teamBorrowersStore.writeError ??
        "Impossible de charger les réglages du lien emprunteur.";
    }
  }

  async function toggleLink(): Promise<void> {
    if (!settings || actionBusy) return;
    if (!allowWrite()) return;
    actionBusy = true;
    actionError = null;
    try {
      await teamBorrowersStore.update(team.id, {
        linkEnabled: !settings.linkEnabled,
      });
    } catch (err) {
      actionError = reportActionError(err, {
        resolveDomainMessage: resolveBorrowerSettingsError,
        context: "TeamBorrowersPanel.toggleLink",
      });
    } finally {
      actionBusy = false;
    }
  }

  async function toggleAllowBorrowerReturn(): Promise<void> {
    if (!settings || actionBusy) return;
    if (!allowWrite()) return;
    actionBusy = true;
    actionError = null;
    try {
      await teamBorrowersStore.update(team.id, {
        allowBorrowerReturn: !settings.allowBorrowerReturn,
      });
    } catch (err) {
      actionError = reportActionError(err, {
        resolveDomainMessage: resolveBorrowerSettingsError,
        context: "TeamBorrowersPanel.toggleAllowBorrowerReturn",
      });
    } finally {
      actionBusy = false;
    }
  }

  async function submitInvite(): Promise<void> {
    if (inviting) return;
    if (!allowWrite()) return;
    inviteError = null;
    inviteResults = [];
    const emails = normalizeBorrowerInviteEmails(inviteInput.split(/[\s,;]+/));
    if (emails.length === 0) {
      inviteError = "Au moins une adresse email requise.";
      return;
    }
    if (emails.length > MAX_INVITE_EMAILS) {
      inviteError = "20 adresses email au maximum par invitation.";
      return;
    }
    inviting = true;
    try {
      inviteResults = await teamBorrowersStore.invite(team.id, emails);
      inviteInput = "";
    } catch (err) {
      inviteError = reportActionError(err, {
        resolveDomainMessage: resolveBorrowerSettingsError,
        context: "TeamBorrowersPanel.submitInvite",
      });
    } finally {
      inviting = false;
    }
  }

  async function confirmRevoke(): Promise<void> {
    const target = revokeTarget;
    revokeTarget = null;
    if (!target || revoking) return;
    if (!allowWrite()) return;
    revoking = true;
    actionError = null;
    try {
      await teamBorrowersStore.revoke(team.id, target.id);
    } catch (err) {
      actionError = reportActionError(err, {
        resolveDomainMessage: resolveBorrowerSettingsError,
        context: "TeamBorrowersPanel.confirmRevoke",
      });
    } finally {
      revoking = false;
    }
  }

  function lineName(line: BorrowerLine): string {
    return line.userName || line.user;
  }

  function formatDay(value: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
  }

  function sourceLabel(line: BorrowerLine): string {
    return line.source === "invitation"
      ? "Invitation d'un responsable"
      : "Lien emprunteur";
  }

  function lineDates(line: BorrowerLine): string {
    const parts = [`Depuis le ${formatDay(line.created)}`];
    if (line.status === "revoked" && line.revokedAt) {
      parts.push(`révoqué le ${formatDay(line.revokedAt)}`);
    }
    return parts.join(" — ");
  }

  function outcomeLabel(outcome: BorrowerInviteOutcome): string {
    switch (outcome) {
      case "not_found":
        return "Compte introuvable";
      case "already_member":
        return "Déjà membre";
      case "already_borrower":
        return "Déjà emprunteur";
      case "reactivated":
        return "Réactivé";
      case "invited":
        return "Invité";
    }
  }

  function outcomeBadgeClass(outcome: BorrowerInviteOutcome): string {
    return outcome === "invited" || outcome === "reactivated"
      ? "badge-success"
      : outcome === "not_found"
        ? "badge-error"
        : "badge-ghost";
  }
</script>

<div class="space-y-6" data-section="team-borrowers">
  <!-- Réglages du lien et du retour emprunteur -->
  <section class="space-y-3" data-section="borrower-settings">
    <h4 class="text-sm font-medium opacity-70">Accès et retour emprunteur</h4>

    {#if !settings && settingsError}
      <div
        class="alert alert-error alert-soft flex-wrap text-sm"
        role="alert"
        data-role="borrower-settings-error"
      >
        <span>{settingsError}</span>
        <button
          type="button"
          class="btn btn-sm"
          data-action="borrower-settings-retry"
          onclick={() => refreshAll(team.id)}
        >
          <RefreshCw size={16} />
          Réessayer
        </button>
      </div>
    {:else if !settings}
      <div
        class="flex items-center gap-2 text-sm opacity-70"
        data-role="borrower-settings-loading"
      >
        <span class="loading loading-sm loading-spinner"></span>
        Chargement des réglages emprunteur…
      </div>
    {:else}
      <div class="border-line bg-base-200 rounded-box space-y-3 border p-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span
              class="badge {settings.linkEnabled
                ? 'badge-success'
                : 'badge-ghost'}"
              data-role="borrower-link-status"
            >
              {settings.linkEnabled ? "Lien actif" : "Lien désactivé"}
            </span>
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              data-action="borrower-link-toggle"
              data-link-enabled={settings.linkEnabled}
              onclick={toggleLink}
              disabled={actionBusy}
            >
              {settings.linkEnabled ? "Désactiver le lien" : "Activer le lien"}
            </button>
          </div>
          <button
            type="button"
            class="btn btn-secondary btn-sm gap-2"
            data-action="open-borrower-link"
            onclick={() => (linkModalOpen = true)}
          >
            <UserPlus size={16} />
            Lien emprunteur (QR, impression)
          </button>
        </div>
        <p class="text-xs opacity-70">
          Désactiver le lien ou régénérer son jeton ne retire l'accès à aucun
          emprunteur existant ni à ses prêts : seules les nouvelles adhésions
          par l'ancien lien sont refusées.
        </p>
      </div>

      <div class="border-line bg-base-200 rounded-box space-y-2 border p-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span
              class="badge {settings.allowBorrowerReturn
                ? 'badge-success'
                : 'badge-ghost'}"
              data-role="allow-borrower-return-status"
              data-allow-borrower-return={settings.allowBorrowerReturn}
            >
              {settings.allowBorrowerReturn ? "Autorisé" : "Désactivé"}
            </span>
            <span class="text-sm font-medium">
              {BORROWER_RETURN_SETTING_NAME}
            </span>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            data-action="toggle-allow-borrower-return"
            onclick={toggleAllowBorrowerReturn}
            disabled={actionBusy}
          >
            {settings.allowBorrowerReturn ? "Désactiver" : "Activer"}
          </button>
        </div>
        <p class="text-xs opacity-70" data-role="allow-borrower-return-help">
          Quand ce réglage est activé, un emprunteur peut déclarer lui-même le
          retour de ses emprunts acceptés (quantités perdues ou cassées, note).
          Désactivé (par défaut), seul un membre de l'équipe peut enregistrer le
          retour. Vous pouvez le changer ici, dans l'onglet « Emprunteurs » des
          paramètres de l'équipe.
        </p>
      </div>

      {#if actionError}
        <div
          class="alert alert-error alert-soft text-sm"
          role="alert"
          data-role="borrower-action-error"
        >
          {actionError}
        </div>
      {/if}
    {/if}
  </section>

  <!-- Invitation par emails -->
  <section class="space-y-2" data-section="borrower-invite">
    <h4 class="text-sm font-medium opacity-70">Inviter des emprunteurs</h4>
    <p class="text-xs opacity-70">
      Comptes existants seulement : saisissez une ou plusieurs adresses email
      (virgule, espace ou retour à la ligne). Réinviter un emprunteur révoqué le
      réactive.
    </p>
    <div class="flex flex-wrap items-start gap-2">
      <label class="textarea textarea-bordered min-w-56 flex-1 gap-2">
        <Mail class="mt-1 opacity-50" size={16} />
        <textarea
          data-role="borrower-invite-input"
          bind:value={inviteInput}
          aria-label="Emails des personnes à inviter"
          placeholder="email@example.com"
          rows="2"
          disabled={inviting}></textarea>
      </label>
      <button
        type="button"
        class="btn btn-primary btn-sm"
        data-action="borrower-invite-submit"
        onclick={submitInvite}
        disabled={inviting}
      >
        {#if inviting}
          <span class="loading loading-sm loading-spinner"></span>
        {:else}
          <UserPlus size={16} />
        {/if}
        Inviter
      </button>
    </div>

    {#if inviteError}
      <div
        class="alert alert-error alert-soft text-sm"
        role="alert"
        data-role="borrower-invite-error"
      >
        {inviteError}
      </div>
    {/if}

    {#if inviteResults.length > 0}
      <ul class="space-y-1" data-role="borrower-invite-results">
        {#each inviteResults as item (item.email)}
          <li
            class="flex flex-wrap items-center justify-between gap-2 text-sm"
            data-role="borrower-invite-result"
            data-email={item.email}
            data-outcome={item.result}
          >
            <span>{item.email}</span>
            <span class="badge {outcomeBadgeClass(item.result)}">
              {outcomeLabel(item.result)}
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <!-- Liste des emprunteurs -->
  <section class="space-y-2" data-section="borrower-list">
    <h4 class="text-sm font-medium opacity-70">
      Emprunteurs de l'équipe ({borrowers.length})
    </h4>

    {#if borrowersError}
      <div
        class="alert alert-error alert-soft flex-wrap text-sm"
        role="alert"
        data-role="borrowers-error"
      >
        <span>{borrowersError}</span>
        <button
          type="button"
          class="btn btn-sm"
          data-action="borrowers-retry"
          onclick={() =>
            teamBorrowersStore.loadBorrowers(team.id, { force: true })}
        >
          <RefreshCw size={16} />
          Réessayer
        </button>
      </div>
    {/if}

    {#if borrowersLoading && !borrowersLoaded}
      <div
        class="flex items-center gap-2 text-sm opacity-70"
        data-role="borrowers-loading"
      >
        <span class="loading loading-sm loading-spinner"></span>
        Chargement des emprunteurs…
      </div>
    {:else if borrowers.length === 0}
      <div
        class="py-6 text-center text-sm opacity-60"
        data-role="borrowers-empty"
      >
        <Info class="mx-auto mb-1" size={24} />
        Aucun emprunteur pour le moment.
      </div>
    {:else}
      <div class="space-y-2">
        {#each borrowers as line (line.id)}
          <div
            class="border-line bg-base-100 rounded-lg border p-3"
            data-role="borrower-line"
            data-borrower-id={line.id}
            data-status={line.status}
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="space-y-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-medium" data-role="borrower-line-name">
                    {lineName(line)}
                  </span>
                  <span
                    class="badge {line.status === 'active'
                      ? 'badge-success'
                      : 'badge-ghost'}"
                    data-role="borrower-line-status"
                  >
                    {line.status === "active" ? "Actif" : "Révoqué"}
                  </span>
                </div>
                <div
                  class="text-xs opacity-70"
                  data-role="borrower-line-source"
                >
                  {sourceLabel(line)}
                </div>
                <div class="text-xs opacity-70" data-role="borrower-line-dates">
                  {lineDates(line)}
                </div>
              </div>

              {#if line.status === "active"}
                <button
                  type="button"
                  class="btn btn-error btn-sm"
                  data-action="borrower-revoke"
                  onclick={() => (revokeTarget = line)}
                  disabled={revoking}
                >
                  Révoquer
                </button>
              {:else}
                <p
                  class="text-xs opacity-70"
                  data-role="borrower-reactivate-hint"
                >
                  Pour réactiver cet emprunteur, invitez-le à nouveau par son
                  email ci-dessus.
                </p>
              {/if}
            </div>
          </div>
        {/each}
      </div>
    {/if}
  </section>
</div>

<BorrowerLinkModal
  teamId={team.id}
  teamName={team.name}
  isOpen={linkModalOpen}
  onClose={() => (linkModalOpen = false)}
/>

<ConfirmModal
  isOpen={revokeTarget !== null}
  title="Révoquer l'emprunteur"
  message={revokeTarget
    ? `L'accès de ${lineName(revokeTarget)} sera retiré : ses demandes d'emprunt en attente seront annulées. Ses emprunts acceptés restent intacts.`
    : ""}
  variant="danger"
  confirmLabel="Révoquer"
  cancelLabel="Annuler"
  onConfirm={confirmRevoke}
  onCancel={() => (revokeTarget = null)}
/>

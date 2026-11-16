<script lang="ts">
  import {
    CircleAlert,
    Crown,
    Info,
    RefreshCw,
    TriangleAlert,
  } from "@lucide/svelte";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { navigate } from "$lib/router";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { reportReadError } from "$lib/utils/report-read-error";
  import { describeActionError } from "$lib/utils/sync-error-messages";
  import {
    deleteAccount,
    designateSuccessor,
    fetchDeletionAudit,
    verifyPassword,
    type AuditEntry,
    type AuditKind,
    type DeletionAudit,
  } from "$lib/services/pb-account-deletion";

  interface Props {
    isOpen: boolean;
    onClose: () => void;
  }

  let { isOpen, onClose }: Props = $props();

  /** Mot de confirmation attendu (comparaison insensible à la casse). */
  const CONFIRM_WORD = "supprimer";

  type Step = "consequences" | "resolve" | "confirm";

  interface TeamMemberOption {
    id: string;
    name: string;
  }

  // =============================================================================
  // STATE
  // =============================================================================

  // Machine à états : conséquences → points à régler → confirmation.
  let step = $state<Step>("consequences");
  let audit = $state<DeletionAudit | null>(null);
  let auditLoading = $state(false);
  let password = $state("");
  let confirmWord = $state("");
  let busy = $state(false);
  let error = $state<string | null>(null);
  /** Successeur choisi par équipe bloquée (teamId → userId). */
  let successors = $state<Record<string, string>>({});
  /** Membres éligibles par équipe bloquée (membres moins l'utilisateur). */
  let teamMembers = $state<Record<string, TeamMemberOption[]>>({});

  // =============================================================================
  // DERIVED
  // =============================================================================

  const loanBlockers = $derived(
    audit?.blockers.filter((entry) => entry.kind === "active_loan") ?? [],
  );
  const teamBlockers = $derived(
    audit?.blockers.filter(
      (entry) => entry.kind === "team_without_successor",
    ) ?? [],
  );
  const hasBlockers = $derived((audit?.blockers.length ?? 0) > 0);
  const confirmWordValid = $derived(
    confirmWord.trim().toLowerCase() === CONFIRM_WORD,
  );
  const canDelete = $derived(password !== "" && confirmWordValid && !busy);

  // =============================================================================
  // HANDLERS
  // =============================================================================

  function errorStatus(err: unknown): number | undefined {
    if (err && typeof err === "object" && "status" in err) {
      return (err as { status?: number }).status;
    }
    return undefined;
  }

  /** Message métier d'un refus PocketBase (`ClientResponseError.response.message`). */
  function serverMessage(err: unknown): string | undefined {
    if (!err || typeof err !== "object" || !("response" in err))
      return undefined;
    const response = (err as { response?: unknown }).response;
    if (
      response &&
      typeof response === "object" &&
      "message" in response &&
      typeof response.message === "string" &&
      response.message.trim() !== ""
    ) {
      return response.message;
    }
    return undefined;
  }

  function warningSentence(kind: AuditKind): string {
    switch (kind) {
      case "owned_materiel":
        return "Vous êtes le propriétaire référent de ce matériel ; il restera sans propriétaire.";
      case "team_deleted":
        return "Cette équipe et tout son contenu (matériel, documents) sera supprimée avec votre compte.";
      default:
        return "";
    }
  }

  /**
   * Membres éligibles d'une équipe bloquée : le cache enrichi de `teamsStore`
   * d'abord (noms prêts à afficher), repli sur une revalidation full —
   * l'équivalent store du `getOne` avec `expand: "members"`.
   */
  async function resolveTeamMembers(
    teamId: string,
  ): Promise<TeamMemberOption[]> {
    const cached = teamsStore.getTeamById(teamId);
    const team = cached ?? (await teamsStore.fetchTeam(teamId));
    const userId = globalState.userId;
    return (team?.members ?? [])
      .filter((member) => member.userId !== userId)
      .map((member) => ({
        id: member.userId,
        name: member.name || member.userEmail,
      }));
  }

  async function loadAudit(): Promise<void> {
    auditLoading = true;
    error = null;
    try {
      const result = await fetchDeletionAudit();
      audit = result;
      for (const entry of result.blockers) {
        if (entry.kind !== "team_without_successor") continue;
        if (teamMembers[entry.id]) continue;
        teamMembers[entry.id] = await resolveTeamMembers(entry.id);
      }
    } catch (err) {
      error = reportReadError(err, { context: "AccountDeletionModal" });
    } finally {
      auditLoading = false;
    }
  }

  function goResolve(): void {
    step = "resolve";
    void loadAudit();
  }

  function goConfirm(): void {
    if (!audit || auditLoading || busy || hasBlockers) return;
    error = null;
    step = "confirm";
  }

  async function handleDesignate(entry: AuditEntry): Promise<void> {
    if (!allowWrite()) return;
    const successorId = successors[entry.id];
    if (!successorId || busy) return;
    busy = true;
    error = null;
    try {
      await designateSuccessor(entry.id, successorId);
      // Le bloqueur doit disparaître : refetch autoritaire de l'audit.
      await loadAudit();
    } catch (err) {
      error = reportActionError(err, {
        context: "AccountDeletionModal.designate",
      });
    } finally {
      busy = false;
    }
  }

  async function handleBusinessRefusal(err: unknown): Promise<void> {
    // Le message serveur nomme les prêts et équipes à régler : c'est l'information
    // métier, rendue inline dans la zone bloqueurs (pas un détail technique).
    const message = serverMessage(err) ?? describeActionError(err);
    password = "";
    confirmWord = "";
    step = "resolve";
    await loadAudit();
    if (!error) {
      error = message;
    }
  }

  async function completeDeletion(): Promise<void> {
    // Seul chemin autorisé pour la purge d'identité (ADR 0007 : ordre
    // endSession → purge), puis sortie vers l'accueil avec la confirmation.
    // Le 404 passe ici aussi : le compte est déjà parti, même sortie.
    await globalState.logout();
    navigate("/");
    toastService.success("Votre compte a été supprimé");
  }

  async function handleDelete(): Promise<void> {
    if (!allowWrite()) return;
    if (!canDelete) return;
    busy = true;
    error = null;
    try {
      if (!(await verifyPassword(password))) {
        error = "Mot de passe incorrect";
        return;
      }
      try {
        await deleteAccount();
      } catch (err) {
        const status = errorStatus(err);
        if (status === 400) {
          // Refus métier autoritaire du serveur : relancer l'audit et
          // revenir à l'étape « points à régler ».
          await handleBusinessRefusal(err);
          return;
        }
        if (status !== 404) {
          error = reportActionError(err, {
            context: "AccountDeletionModal.delete",
          });
          return;
        }
      }
      await completeDeletion();
    } finally {
      busy = false;
    }
  }
</script>

<ModalContainer {isOpen} {onClose}>
  <ModalHeader title="Supprimer mon compte" {onClose} />

  <ModalContent>
    {#if step === "consequences"}
      <div data-step="consequences">
        <p class="mb-4 text-sm">
          Cette action est définitive et ne peut pas être annulée.
        </p>
        <div class="border-error/30 bg-error/5 rounded-lg border p-3">
          <h4
            class="text-error mb-1 flex items-center gap-2 text-sm font-semibold"
          >
            <CircleAlert class="size-4" />
            Ce qui disparaît
          </h4>
          <p class="text-sm">
            Votre compte, votre email, votre avatar et vos préférences seront
            supprimés. Votre session sera fermée immédiatement.
          </p>
        </div>
        <div class="border-base-300 bg-base-200/50 mt-3 rounded-lg border p-3">
          <h4 class="mb-1 flex items-center gap-2 text-sm font-semibold">
            <Info class="size-4" />
            Ce qui reste
          </h4>
          <p class="text-sm">
            Vos recettes, vos avis, vos événements et vos dépenses sont
            conservés, avec votre nom — sans lien vers un compte.
          </p>
        </div>
      </div>
    {:else if step === "resolve"}
      <div data-step="resolve" class="space-y-4">
        {#if auditLoading}
          <div
            class="text-base-content/70 flex items-center gap-2 py-2 text-sm"
          >
            <span class="loading loading-sm loading-spinner"></span>
            <span>Analyse de votre compte…</span>
          </div>
        {:else if audit}
          {#if error}
            <div
              role="alert"
              class="alert alert-error alert-soft max-md:alert-vertical text-sm"
            >
              <CircleAlert class="size-4 flex-none" />
              <span class="min-w-0">{error}</span>
            </div>
          {/if}
          <div data-section="blockers" class="space-y-3">
            <h4 class="flex items-center gap-2 text-sm font-semibold">
              <TriangleAlert class="text-error size-4" />
              Points à régler
            </h4>
            {#if hasBlockers}
              {#if loanBlockers.length > 0}
                <div class="border-error/30 bg-error/5 rounded-lg border p-3">
                  <p class="mb-2 text-sm font-medium">
                    Clôturez ce prêt avant de supprimer votre compte :
                  </p>
                  <ul class="list-disc space-y-1 pl-5 text-sm">
                    {#each loanBlockers as entry (entry.id)}
                      <li>{entry.label}</li>
                    {/each}
                  </ul>
                </div>
              {/if}
              {#if teamBlockers.length > 0}
                <div
                  class="border-warning/30 bg-warning/5 rounded-lg border p-3"
                >
                  <p class="mb-2 text-sm font-medium">
                    Vous êtes le dernier responsable de ces équipes : désignez
                    un successeur avant de partir.
                  </p>
                  {#each teamBlockers as entry (entry.id)}
                    <div
                      class="mb-3"
                      data-section="team-blocker"
                      data-team-id={entry.id}
                    >
                      <p class="mb-1 text-sm font-medium">{entry.label}</p>
                      {#if (teamMembers[entry.id]?.length ?? 0) > 0}
                        <div class="flex flex-wrap items-center gap-2">
                          <select
                            class="select select-sm"
                            bind:value={successors[entry.id]}
                            data-role="successor-select"
                            aria-label={`Successeur de l'équipe ${entry.label}`}
                          >
                            <option value="" disabled>
                              Sélectionner un membre…
                            </option>
                            {#each teamMembers[entry.id] as member (member.id)}
                              <option value={member.id}>{member.name}</option>
                            {/each}
                          </select>
                          <button
                            class="btn btn-primary btn-sm"
                            disabled={!successors[entry.id] || busy}
                            onclick={() => void handleDesignate(entry)}
                          >
                            <Crown class="size-4" />
                            Désigner
                          </button>
                        </div>
                      {:else}
                        <p class="text-base-content/60 text-sm">
                          Liste des membres indisponible — réactualisez.
                        </p>
                      {/if}
                    </div>
                  {/each}
                </div>
              {/if}
            {:else}
              <div class="alert alert-success alert-soft text-sm">
                <span> Aucun point à régler : vous pouvez continuer. </span>
              </div>
            {/if}
          </div>
          {#if audit.warnings.length > 0}
            <div data-section="warnings" class="space-y-2">
              <h4 class="flex items-center gap-2 text-sm font-semibold">
                <Info class="text-warning size-4" />
                À noter, sans blocage
              </h4>
              {#each audit.warnings as entry (entry.kind + entry.id)}
                <p class="text-sm">
                  <span class="font-medium">{entry.label}</span>
                  — {warningSentence(entry.kind)}
                </p>
              {/each}
            </div>
          {/if}
        {:else if error}
          <div
            role="alert"
            class="alert alert-error alert-soft max-md:alert-vertical text-sm"
          >
            <CircleAlert class="size-4 flex-none" />
            <span class="min-w-0">{error}</span>
            <button class="btn btn-sm" onclick={() => void loadAudit()}>
              Réessayer
            </button>
          </div>
        {/if}
      </div>
    {:else}
      <div data-step="confirm" class="space-y-4">
        <p class="text-sm">
          Dernière étape : votre compte sera supprimé définitivement. Confirmez
          votre identité pour lancer l'opération.
        </p>
        {#if error}
          <div role="alert" class="alert alert-error alert-soft text-sm">
            <CircleAlert class="size-4 flex-none" />
            <span class="min-w-0">{error}</span>
          </div>
        {/if}
        <fieldset class="fieldset">
          <legend class="fieldset-legend">Mot de passe</legend>
          <label class="input w-full">
            <input
              type="password"
              class="grow"
              bind:value={password}
              placeholder="Votre mot de passe"
              autocomplete="current-password"
              disabled={busy}
              data-role="deletion-password"
            />
          </label>
        </fieldset>
        <fieldset class="fieldset">
          <legend class="fieldset-legend">
            Tapez «&nbsp;supprimer&nbsp;» pour confirmer
          </legend>
          <label class="input w-full">
            <input
              type="text"
              class="grow"
              bind:value={confirmWord}
              placeholder="supprimer"
              disabled={busy}
              data-role="confirm-word"
            />
          </label>
        </fieldset>
      </div>
    {/if}
  </ModalContent>

  <ModalFooter>
    {#if step === "consequences"}
      <button class="btn btn-primary" onclick={goResolve}>Continuer</button>
    {:else if step === "resolve"}
      <button
        class="btn btn-ghost"
        disabled={auditLoading || busy}
        onclick={() => void loadAudit()}
      >
        <RefreshCw class="size-4" />
        Réactualiser
      </button>
      <button
        class="btn btn-primary"
        disabled={!audit || auditLoading || busy || hasBlockers}
        onclick={goConfirm}
      >
        Continuer
      </button>
    {:else}
      <button
        class="btn btn-error"
        disabled={!canDelete}
        onclick={() => void handleDelete()}
      >
        {#if busy}
          <span class="loading loading-sm loading-spinner"></span>
        {:else}
          <TriangleAlert class="size-4" />
        {/if}
        Supprimer définitivement
      </button>
    {/if}
  </ModalFooter>
</ModalContainer>

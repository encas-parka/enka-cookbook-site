<script lang="ts">
  /**
   * Espace emprunteur — page publique `/emprunter/:teamId` (sans garde
   * d'authentification).
   *
   * Le paramètre `?token=` déclenche l'adhésion par le Lien emprunteur au
   * montage ; un visiteur non connecté voit son jeton mémorisé dans une clé
   * `sessionStorage` dédiée avant l'ouverture de l'AuthModal, puis l'adhésion
   * est reprise après connexion. L'issue `invalid_token` reste sur place
   * (aucune équipe résolue) ; dès qu'une réponse porte `teamId`, il fait foi
   * (l'URL est nettoyée du jeton, ou redirigée vers `/emprunter/{teamId}`
   * quand il diffère du paramètre). Le geste d'adhésion passe par `allowWrite()`
   * avant tout appel réseau.
   *
   * États affichés : `active` (Espace emprunteur : choix de période,
   * catalogue avec disponibilité, formulaire de Demande d'emprunt sans
   * événement et liste des demandes/emprunts renvoyés par la route, avec leur
   * phase libellée), `revoked` (« Accès retiré », section « Emprunts en
   * cours » limitée aux prêts renvoyés par la route et renvoi vers la page
   * publique de contact si présente), `none` (accès non accordé), `member`
   * (renvoi vers l'espace équipe) ; écrans d'issue du lien (invalide,
   * désactivé). Hors sync : uniquement les routes serveur et l'endpoint
   * collection `materiel_loan` pour le dépôt, aucune lecture Dexie.
   */
  import { onMount } from "svelte";
  import { fade } from "svelte/transition";
  import { TriangleAlert } from "@lucide/svelte";
  import { navigate, route, searchParams } from "$lib/router";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import AuthModal from "$lib/components/AuthModal.svelte";
  import {
    getBorrowerSpace,
    joinBorrowerByLink,
    BorrowerSpaceNotFoundError,
    type BorrowerSpace,
    type BorrowerSpaceCatalogueItem,
    type BorrowerSpaceLoan,
  } from "$lib/services/pb-borrowers-space";
  import BorrowerLoanRequestForm from "$lib/components/borrowerSpace/BorrowerLoanRequestForm.svelte";
  import BorrowerLoanActions from "$lib/components/borrowerSpace/BorrowerLoanActions.svelte";
  import {
    allowWrite,
    OFFLINE_WRITE_MESSAGE,
  } from "$lib/utils/write-guard.svelte";
  import {
    describeActionError,
    describeSyncError,
  } from "$lib/utils/sync-error-messages";
  import { reportReadError } from "$lib/utils/report-read-error";
  import { toInputDate } from "$lib/utils/date-helpers";
  import { getLoanPhase } from "$lib/utils/loan-lifecycle";
  import { getLoanPhaseLabel } from "$lib/utils/materiel.utils";

  type Step =
    | "loading"
    | "auth-required"
    | "invalid-token"
    | "link-disabled"
    | "space"
    | "redirect"
    | "error";

  const SESSION_STORAGE_KEY = "pending_borrower_join_token";

  let step = $state<Step>("loading");
  let errorMsg = $state("");
  let authModalOpen = $state(false);
  let space = $state<BorrowerSpace | null>(null);
  let joinTeamName = $state("");
  let currentTeamId = $state("");
  let catalogue = $state<BorrowerSpaceCatalogueItem[] | null>(null);
  let catalogueLoading = $state(false);
  let periodStart = $state("");
  let periodEnd = $state("");
  let spaceRequestSeq = 0;

  $effect(() => {
    navBarStore.setConfig({ title: "Espace emprunteur" });
  });

  function readUrlToken(): string {
    let value: string | number | boolean | null = null;
    try {
      value = searchParams.get("token");
    } catch {
      value = null;
    }
    if (!value && typeof window !== "undefined") {
      value = new URLSearchParams(window.location.search).get("token");
    }
    return typeof value === "string" ? value : "";
  }

  function readStoredToken(): string {
    return sessionStorage.getItem(SESSION_STORAGE_KEY) ?? "";
  }

  function clearStoredToken(): void {
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
  }

  /** Retire `?token=` de l'URL courante sans navigation (issue connue). */
  function clearTokenQuery(): void {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("token")) return;
    url.searchParams.delete("token");
    const next = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(window.history.state, "", next);
  }

  function redirectToTeamSpace(teamId: string): void {
    step = "redirect";
    navigate(
      teamId
        ? `/dashboard/materiel/${encodeURIComponent(teamId)}`
        : "/dashboard",
    );
  }

  async function loadSpace(teamId: string): Promise<void> {
    if (!teamId) {
      step = "error";
      errorMsg = "Équipe introuvable.";
      return;
    }
    spaceRequestSeq++;
    catalogue = null;
    catalogueLoading = false;
    periodStart = "";
    periodEnd = "";
    step = "loading";
    errorMsg = "";
    try {
      const response = await getBorrowerSpace(teamId);
      if (response.status === "member") {
        redirectToTeamSpace(teamId);
        return;
      }
      space = response;
      catalogue = response.catalogue ?? null;
      step = "space";
    } catch (err) {
      if (err instanceof BorrowerSpaceNotFoundError) {
        step = "error";
        errorMsg = err.message;
        return;
      }
      step = "error";
      errorMsg = describeSyncError(err);
    }
  }

  /** Recharge le catalogue disponible pour la période choisie (séquence anti-course). */
  async function handlePeriodChange(
    startDate: string,
    endDate: string,
  ): Promise<void> {
    periodStart = startDate;
    periodEnd = endDate;
    const seq = ++spaceRequestSeq;
    if (!startDate || !endDate || !(startDate < endDate)) {
      catalogue = null;
      catalogueLoading = false;
      return;
    }
    catalogue = null;
    catalogueLoading = true;
    try {
      const response = await getBorrowerSpace(currentTeamId, {
        startDate,
        endDate,
      });
      if (seq !== spaceRequestSeq) return;
      if (response.status === "active") {
        space = response;
        catalogue = response.catalogue ?? [];
      }
    } catch (err) {
      if (seq !== spaceRequestSeq) return;
      catalogue = null;
      reportReadError(err, {
        context: "BorrowerSpacePage.handlePeriodChange",
      });
    } finally {
      if (seq === spaceRequestSeq) catalogueLoading = false;
    }
  }

  /** Après dépôt réussi : rafraîchit la liste des demandes/emprunts de l'espace. */
  async function handleRequestCreated(): Promise<void> {
    const seq = ++spaceRequestSeq;
    const hasPeriod = !!(periodStart && periodEnd && periodStart < periodEnd);
    try {
      const response = await getBorrowerSpace(
        currentTeamId,
        hasPeriod ? { startDate: periodStart, endDate: periodEnd } : {},
      );
      if (seq !== spaceRequestSeq) return;
      if (response.status === "active") {
        space = response;
        catalogue = response.catalogue ?? (hasPeriod ? [] : null);
      }
    } catch (err) {
      reportReadError(err, {
        context: "BorrowerSpacePage.handleRequestCreated",
      });
    }
  }

  async function attemptJoin(token: string): Promise<void> {
    if (!allowWrite()) {
      step = "error";
      errorMsg = OFFLINE_WRITE_MESSAGE;
      return;
    }
    step = "loading";
    errorMsg = "";
    let response;
    try {
      response = await joinBorrowerByLink(token);
    } catch (err) {
      step = "error";
      errorMsg = describeActionError(err);
      return;
    }

    // Issue connue : le jeton mémorisé et le paramètre d'URL sont consommés.
    clearStoredToken();
    const resolvedTeamId = response.teamId ?? "";
    if (response.result === "invalid_token") {
      clearTokenQuery();
      step = "invalid-token";
      return;
    }
    if (resolvedTeamId && resolvedTeamId !== currentTeamId) {
      currentTeamId = resolvedTeamId;
      navigate(`/emprunter/${encodeURIComponent(resolvedTeamId)}`);
    } else {
      clearTokenQuery();
    }

    if (response.result === "link_disabled") {
      joinTeamName = response.teamName ?? "";
      step = "link-disabled";
      return;
    }
    if (response.result === "already_member") {
      redirectToTeamSpace(resolvedTeamId);
      return;
    }
    // joined / already_borrower / revoked → l'état de l'espace fait foi.
    await loadSpace(resolvedTeamId);
  }

  async function handleAuthSuccess(): Promise<void> {
    authModalOpen = false;
    await globalState.refreshAuthAfterLogin();
    const pendingToken = readStoredToken();
    if (pendingToken) {
      await attemptJoin(pendingToken);
      return;
    }
    if (globalState.isAuthenticated && globalState.userId) {
      await loadSpace(currentTeamId);
      return;
    }
    step = "error";
    errorMsg = "Une erreur est survenue lors de la connexion.";
  }

  async function retry(): Promise<void> {
    if (!globalState.isAuthenticated || !globalState.userId) {
      step = "auth-required";
      authModalOpen = true;
      return;
    }
    const pendingToken = readStoredToken();
    if (pendingToken) {
      await attemptJoin(pendingToken);
      return;
    }
    await loadSpace(currentTeamId);
  }

  onMount(async () => {
    currentTeamId = String(route.params.teamId ?? "");
    const urlToken = readUrlToken();
    const storedToken = readStoredToken();
    const token = urlToken || storedToken;
    if (urlToken) {
      sessionStorage.setItem(SESSION_STORAGE_KEY, urlToken);
    }
    if (!currentTeamId && !token) {
      step = "error";
      errorMsg = "Équipe introuvable.";
      return;
    }
    if (token) {
      if (globalState.isAuthenticated && globalState.userId) {
        await attemptJoin(token);
      } else {
        step = "auth-required";
        authModalOpen = true;
      }
      return;
    }
    if (globalState.isAuthenticated && globalState.userId) {
      await loadSpace(currentTeamId);
      return;
    }
    step = "auth-required";
    authModalOpen = true;
  });

  function loanPhaseLabel(loan: BorrowerSpaceLoan): string {
    return getLoanPhaseLabel(
      getLoanPhase(
        {
          id: loan.id,
          status: loan.status,
          startDate: loan.startDate,
          endDate: loan.endDate,
          expectedReturnDate: loan.expectedReturnDate,
          returnedAt: loan.returnedAt,
        },
        new Date(),
      ),
    );
  }

  function loanItemsLabel(loan: BorrowerSpaceLoan): string {
    return loan.materiels
      .map((item) => `${item.materielName} ×${item.quantity}`)
      .join(", ");
  }
</script>

<div
  class="bg-base-200 flex min-h-dvh items-center justify-center p-4"
  transition:fade
>
  <div class="card bg-base-100 w-full max-w-xl shadow-xl">
    <div class="card-body">
      {#if step === "loading"}
        <div
          class="flex flex-col items-center gap-3 text-center"
          data-role="borrower-space-loading"
        >
          <span class="loading loading-lg loading-spinner text-primary"></span>
          <p class="text-base-content/60 text-sm">
            Chargement de l'espace emprunteur…
          </p>
        </div>
      {:else if step === "auth-required"}
        <div
          class="flex flex-col items-center gap-2 text-center"
          data-role="borrower-space-auth"
        >
          <h1 class="card-title">Connectez-vous pour continuer</h1>
          <p class="text-base-content/60 text-sm">
            L'Espace emprunteur nécessite d'être connecté pour adhérer ou
            consulter vos emprunts.
          </p>
          <button
            type="button"
            class="btn btn-primary mt-2 w-full"
            data-action="borrower-space-open-auth"
            onclick={() => (authModalOpen = true)}
          >
            Se connecter / Créer un compte
          </button>
        </div>
      {:else if step === "invalid-token"}
        <div
          class="flex flex-col items-center gap-2 text-center"
          data-role="borrower-space-invalid"
        >
          <TriangleAlert class="text-warning" size={40} />
          <h1 class="card-title">Lien invalide</h1>
          <p class="text-base-content/60 text-sm">
            Ce lien emprunteur n'est pas valide ou a été remplacé. Demandez un
            nouveau lien à l'équipe.
          </p>
        </div>
      {:else if step === "link-disabled"}
        <div
          class="flex flex-col items-center gap-2 text-center"
          data-role="borrower-space-disabled"
        >
          <TriangleAlert class="text-warning" size={40} />
          <h1 class="card-title">Lien désactivé</h1>
          <p class="text-base-content/60 text-sm">
            {#if joinTeamName}
              Le lien emprunteur de l'équipe {joinTeamName} est désactivé.
            {:else}
              Le lien emprunteur de cette équipe est désactivé.
            {/if}
            L'équipe gère les emprunteurs par invitation.
          </p>
        </div>
      {:else if step === "redirect"}
        <div
          class="flex flex-col items-center gap-3 text-center"
          data-role="borrower-space-redirect"
        >
          <span class="loading loading-lg loading-spinner text-primary"></span>
          <p class="text-base-content/60 text-sm">
            Redirection vers l'espace équipe…
          </p>
        </div>
      {:else if step === "error"}
        <div
          class="flex flex-col items-center gap-2 text-center"
          data-role="borrower-space-error"
        >
          <TriangleAlert class="text-error" size={40} />
          <h1 class="card-title">Impossible de charger l'espace emprunteur</h1>
          <p
            class="text-base-content/60 text-sm"
            data-role="borrower-space-error-message"
          >
            {errorMsg}
          </p>
          <button
            type="button"
            class="btn btn-primary btn-sm mt-2"
            data-action="borrower-space-retry"
            onclick={retry}
          >
            Réessayer
          </button>
        </div>
      {:else if space?.status === "none"}
        <div
          class="flex flex-col items-center gap-2 text-center"
          data-role="borrower-space-none"
        >
          <TriangleAlert class="text-warning" size={40} />
          <h1 class="card-title">Accès non accordé</h1>
          <p class="text-base-content/60 text-sm">
            Ce compte n'a pas d'accès emprunteur à cette équipe. Demandez un
            lien ou une invitation à un responsable de l'équipe.
          </p>
        </div>
      {:else if space?.status === "active"}
        <div class="space-y-4" data-role="borrower-space-active">
          <div class="space-y-2">
            <span class="badge badge-success">Emprunteur d'équipe</span>
            <h1 class="card-title">
              {space.team?.name || "Espace emprunteur"}
            </h1>
            <p class="text-base-content/60 text-sm">
              vous disposez d'un accès emprunteur pour cette équipe.
            </p>
          </div>

          <section class="space-y-2" data-section="borrower-loan-request">
            <h2 class="text-base font-semibold">Demande d'emprunt</h2>
            <BorrowerLoanRequestForm
              teamId={currentTeamId}
              {catalogue}
              {catalogueLoading}
              onPeriodChange={handlePeriodChange}
              onCreated={handleRequestCreated}
            />
          </section>

          <section class="space-y-2" data-section="borrower-loans">
            <h2 class="text-base font-semibold">Mes demandes et emprunts</h2>
            {#if (space.loans ?? []).length === 0}
              <p
                class="text-base-content/60 text-sm"
                data-role="borrower-loans-empty"
              >
                Aucune demande d'emprunt pour le moment.
              </p>
            {:else}
              <ul class="space-y-2">
                {#each space.loans ?? [] as loan (loan.id)}
                  <li
                    class="border-line rounded-box border p-3 text-sm"
                    data-loan-id={loan.id}
                  >
                    <div class="flex flex-wrap items-center gap-2">
                      <span
                        class="badge badge-ghost"
                        data-role="borrower-loan-phase"
                      >
                        {loanPhaseLabel(loan)}
                      </span>
                      <span class="text-base-content/60">
                        {toInputDate(loan.startDate)} → {toInputDate(
                          loan.endDate,
                        )}
                      </span>
                    </div>
                    <p class="mt-1">{loanItemsLabel(loan)}</p>
                    {#if loan.notes}
                      <p class="text-base-content/60 mt-1 text-xs">
                        {loan.notes}
                      </p>
                    {/if}
                    <BorrowerLoanActions
                      {loan}
                      borrowerStatus="active"
                      {catalogue}
                      allowBorrowerReturn={space.settings
                        ?.allowBorrowerReturn === true}
                      onChanged={handleRequestCreated}
                    />
                  </li>
                {/each}
              </ul>
            {/if}
          </section>

          {#if space.settings?.allowBorrowerReturn === false}
            <p
              class="alert alert-info alert-soft text-sm"
              role="note"
              data-role="borrower-return-disabled"
            >
              Seul un membre de l'équipe peut enregistrer le retour de vos
              emprunts. Le responsable peut activer la déclaration de retour
              dans les réglages de l'équipe.
            </p>
          {/if}
        </div>
      {:else if space?.status === "revoked"}
        <div class="space-y-4" data-role="borrower-space-revoked">
          <div class="flex flex-col items-center gap-2 text-center">
            <TriangleAlert class="text-warning" size={40} />
            <h1 class="card-title">Accès retiré</h1>
            <p class="text-base-content/60 text-sm">
              Votre accès emprunteur à l'équipe {space.team?.name || ""} a été retiré.
              Vous pouvez encore clore vos emprunts en cours.
            </p>
          </div>

          <section data-section="borrower-loans-current" class="space-y-2">
            <h2 class="text-base font-semibold">Emprunts en cours</h2>
            {#if (space.loans ?? []).length === 0}
              <p
                class="text-base-content/60 text-sm"
                data-role="borrower-loans-empty"
              >
                Aucun emprunt en cours.
              </p>
            {:else}
              <ul class="space-y-2">
                {#each space.loans ?? [] as loan (loan.id)}
                  <li
                    class="border-line rounded-box border p-3 text-sm"
                    data-loan-id={loan.id}
                  >
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="badge badge-ghost">
                        {loanPhaseLabel(loan)}
                      </span>
                      <span class="text-base-content/60">
                        {toInputDate(loan.startDate)} → {toInputDate(
                          loan.endDate,
                        )}
                      </span>
                    </div>
                    <p class="mt-1">{loanItemsLabel(loan)}</p>
                    <BorrowerLoanActions
                      {loan}
                      borrowerStatus="revoked"
                      allowBorrowerReturn={space.settings
                        ?.allowBorrowerReturn === true}
                      onChanged={handleRequestCreated}
                    />
                  </li>
                {/each}
              </ul>
            {/if}
          </section>

          {#if space.settings?.allowBorrowerReturn === false}
            <p
              class="alert alert-info alert-soft text-sm"
              role="note"
              data-role="borrower-return-disabled"
            >
              Seul un membre de l'équipe peut enregistrer le retour de vos
              emprunts. Le responsable peut activer la déclaration de retour
              dans les réglages de l'équipe.
            </p>
          {/if}

          {#if space.contactUrl}
            <a
              class="btn btn-secondary btn-sm w-full"
              href={space.contactUrl}
              data-action="borrower-space-contact"
            >
              Contacter l'équipe
            </a>
          {/if}
        </div>
      {/if}
    </div>
  </div>
</div>

<AuthModal bind:isOpen={authModalOpen} onAuth_success={handleAuthSuccess} />

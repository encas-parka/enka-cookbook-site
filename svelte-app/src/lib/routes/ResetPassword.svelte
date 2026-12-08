<script lang="ts">
  import { onMount } from "svelte";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import {
    confirmPasswordReset,
    loginWithPassword,
    readResetTokenEmail,
  } from "$lib/services/pb-auth";
  import {
    navigate,
    navigateTo,
    preload,
    route,
    searchParams,
  } from "$lib/router";
  import { describeAuthError, statusOf } from "$lib/utils/sync-error-messages";

  import {
    AlertCircle,
    Check,
    ArrowLeft,
    KeyRound,
    Loader2,
  } from "@lucide/svelte";

  const LINK_INVALID_MESSAGE = "Ce lien est invalide ou a expiré.";
  const RESET_SUCCESS_MESSAGE =
    "Votre mot de passe a bien été modifié. Connectez-vous avec votre nouveau mot de passe.";

  // États
  let isLoading = $state(false);
  let errorMessage = $state("");
  let successMessage = $state("");
  let newPassword = $state("");
  let confirmPassword = $state("");
  let token = $state("");
  /** Email porté par le jeton — sert de préremplissage aux replis. */
  let tokenEmail = $state<string | null>(null);
  /** Jeton absent ou refusé : le formulaire laisse place à la re-demande. */
  let linkInvalid = $state(false);
  /** Reset confirmé mais session non ouverte : message de succès + reprise. */
  let resetSucceeded = $state(false);

  // Le jeton est lu puis retiré de l'URL. La page ne confirme rien au
  // montage : PocketBase ne valide le jeton qu'à la soumission du formulaire,
  // et un scanner d'emails ne doit pas consommer le lien.
  onMount(() => {
    navBarStore.reset();

    const fromUrl =
      typeof route.search.token === "string" ? route.search.token : "";
    token = fromUrl;

    if (!fromUrl) {
      markLinkInvalid(LINK_INVALID_MESSAGE);
      return;
    }

    // Le claim email n'est pas un contrat public : `null` = repli sur la
    // modale sans préremplissage.
    tokenEmail = readResetTokenEmail(fromUrl);
    removeTokenFromUrl();
  });

  /**
   * Retire le jeton de l'URL après lecture : il ne doit rester ni dans
   * l'historique, ni dans un `Referer`, ni dans un log. `searchParams` de
   * sv-router garde son état synchronisé avec l'URL ; `replace` évite une
   * entrée d'historique supplémentaire.
   */
  function removeTokenFromUrl() {
    searchParams.delete("token", undefined, { replace: true });
  }

  function markLinkInvalid(message: string) {
    linkInvalid = true;
    errorMessage = message;
    isLoading = false;
  }

  /** Seuls 400/404 signent un lien mort ; le reste est une panne à réessayer. */
  function isDeadLinkError(error: unknown): boolean {
    const status = statusOf(error);
    return status === 400 || status === 404;
  }

  function openRecoveryModal(email: string | null) {
    resetSucceeded = true;
    successMessage = RESET_SUCCESS_MESSAGE;
    globalState.openAuthModal({ prefillEmail: email ?? undefined });
  }

  function requestNewLink() {
    globalState.openAuthModal({
      initialView: "forgot",
      prefillEmail: tokenEmail ?? undefined,
    });
  }

  function openLoginModal() {
    globalState.openAuthModal({ prefillEmail: tokenEmail ?? undefined });
  }

  async function goToHome() {
    await navigate("/", { replace: true });
    globalState.openAuthModal();
  }

  async function handleResetPassword(event: Event) {
    event.preventDefault();

    // Guard : vérifier que le lien est valide
    if (!token || linkInvalid) {
      markLinkInvalid(LINK_INVALID_MESSAGE);
      return;
    }

    if (!newPassword || !confirmPassword) {
      errorMessage = "Veuillez remplir tous les champs";
      return;
    }

    if (newPassword !== confirmPassword) {
      errorMessage = "Les mots de passe ne correspondent pas.";
      return;
    }

    if (newPassword.length < 8) {
      errorMessage = "Le mot de passe doit contenir au moins 8 caractères.";
      return;
    }

    isLoading = true;
    errorMessage = "";

    try {
      await confirmPasswordReset(token, newPassword);
    } catch (error) {
      // Ne jamais logguer le jeton : seule l'erreur technique part en console.
      console.error("Erreur de confirmation de réinitialisation :", error);
      const message = describeAuthError(error, "reset-confirm");
      if (isDeadLinkError(error)) {
        markLinkInvalid(message);
      } else {
        errorMessage = message;
        isLoading = false;
      }
      return;
    }

    // Reset confirmé : PocketBase n'ouvre pas de session. On la crée avec le
    // mot de passe qui vient d'être défini, pour éviter une seconde saisie.
    const email = readResetTokenEmail(token) ?? tokenEmail;
    if (!email) {
      // Jeton sans email décodable : aucune connexion possible, la modale
      // reste la seule voie de reprise.
      openRecoveryModal(null);
      isLoading = false;
      return;
    }

    try {
      const origin = route.pathname;
      await loginWithPassword(email, newPassword);
      // Même fin de connexion que la modale : cache local prêt, présence,
      // sûreté de ré-authentification, toast d'hydratation, cible.
      const outcome = await globalState.completeLoginAfterAuth();
      if (!outcome.authenticated) {
        openRecoveryModal(email);
        isLoading = false;
        return;
      }

      // `preload` type ses cibles par littéral ; la cible est un chemin runtime.
      void preload(outcome.target as `/${string}`);

      // L'utilisateur a repris la main pendant l'hydratation locale : sa
      // navigation prime sur la redirection différée.
      if (route.pathname !== origin) return;
      await navigateTo(outcome.target);
    } catch (error) {
      // Le reset a réussi : ce n'est pas une erreur de lien, c'est la
      // connexion automatique qui a échoué.
      console.error(
        "Échec de la connexion automatique après réinitialisation :",
        error,
      );
      openRecoveryModal(email);
      isLoading = false;
    }
  }
</script>

<svelte:head>
  <meta name="referrer" content="no-referrer" />
</svelte:head>

<div class="bg-base-200 flex h-full items-center justify-center p-4">
  <div class="card bg-base-100 w-full max-w-md shadow-xl">
    <!-- Header -->
    <div class="card-body">
      <div class="text-center">
        <div class="mb-4 flex justify-center">
          <div class="bg-primary/10 rounded-full p-4">
            <KeyRound class="text-primary h-8 w-8" />
          </div>
        </div>
        <h2 class="card-title justify-center text-2xl">
          Réinitialisation du mot de passe
        </h2>
        {#if !linkInvalid && !resetSucceeded}
          <p class="text-base-content/70 mt-2">
            Entrez votre nouveau mot de passe
          </p>
        {/if}
      </div>

      {#if linkInvalid}
        <!-- Jeton absent, invalide ou expiré -->
        <div role="alert" class="alert alert-error max-md:alert-vertical mt-4">
          <AlertCircle class="h-6 w-6 shrink-0" />
          <span>{errorMessage}</span>
        </div>
        <div class="card-actions mt-6 flex-col gap-2">
          <button
            class="btn btn-primary w-full"
            data-action="request-new-link"
            onclick={requestNewLink}
          >
            Recevoir un nouveau lien
          </button>
          <button
            class="btn btn-ghost btn-sm"
            data-action="back-home"
            onclick={goToHome}
          >
            <ArrowLeft class="mr-1 h-4 w-4" />
            Retour à l'accueil
          </button>
        </div>
      {:else if resetSucceeded}
        <!-- Reset confirmé, session non ouverte : la connexion manuelle reprend -->
        <div
          role="alert"
          class="alert alert-success max-md:alert-vertical mt-4"
        >
          <Check class="h-6 w-6 shrink-0" />
          <span>{successMessage}</span>
        </div>
        <div class="card-actions mt-6 justify-center">
          <button
            class="btn btn-primary"
            data-action="reconnect"
            onclick={openLoginModal}
          >
            Se connecter
          </button>
        </div>
        <div class="card-actions mt-4 justify-center">
          <button
            class="btn btn-ghost btn-sm"
            data-action="back-home"
            onclick={goToHome}
          >
            <ArrowLeft class="mr-1 h-4 w-4" />
            Retour à l'accueil
          </button>
        </div>
      {:else}
        <!-- Formulaire -->
        {#if errorMessage}
          <div
            role="alert"
            class="alert alert-error max-md:alert-vertical mb-4"
          >
            <AlertCircle class="h-6 w-6 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        {/if}

        <form
          onsubmit={handleResetPassword}
          class="space-y-4"
          data-section="reset-form"
        >
          <!-- Nouveau mot de passe -->
          <fieldset class="fieldset">
            <legend class="legend">
              <span class="">Nouveau mot de passe</span>
            </legend>
            <input
              id="new-password"
              type="password"
              bind:value={newPassword}
              class="input w-full"
              minlength="8"
              required
              disabled={isLoading}
              autocomplete="new-password"
            />

            <p class="label text-base-content/50">Minimum 8 caractères</p>
          </fieldset>

          <!-- Confirmer le mot de passe -->
          <fieldset class="fieldset">
            <legend class="legend">
              <span>Confirmer le mot de passe</span>
            </legend>
            <input
              id="confirm-password"
              type="password"
              bind:value={confirmPassword}
              class="input w-full"
              minlength="8"
              required
              disabled={isLoading}
              autocomplete="new-password"
            />
          </fieldset>

          <!-- Bouton de soumission -->
          <div class=" mt-6">
            <button
              type="submit"
              class="btn btn-block btn-primary"
              disabled={isLoading}
            >
              {#if isLoading}
                <Loader2 class="mr-2 h-4 w-4 animate-spin" />
                Réinitialisation en cours...
              {:else}
                Réinitialiser le mot de passe
              {/if}
            </button>
          </div>
        </form>

        <!-- Lien retour -->
        <div class="card-actions mt-4 justify-center">
          <button
            onclick={goToHome}
            class="btn btn-ghost btn-sm"
            data-action="back-home"
            disabled={isLoading}
          >
            <ArrowLeft class="mr-1 h-4 w-4" />
            Retour à l'accueil
          </button>
        </div>
      {/if}
    </div>
  </div>
</div>

<style>
  .space-y-4 > :not([hidden]) ~ :not([hidden]) {
    margin-top: 1rem;
  }
</style>

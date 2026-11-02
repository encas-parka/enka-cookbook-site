<script lang="ts">
  import {
    loginWithPassword,
    register,
    requestPasswordReset,
  } from "../services/pb-auth";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import {
    CircleX,
    CircleCheck,
    Mail,
    Lock,
    User,
    CircleAlert,
  } from "@lucide/svelte";

  let {
    isOpen = $bindable(),
    onAuth_success = async () => {},
    showLogin: initialShowLogin = true,
    /** Email prérempli (retour d'un lien de réinitialisation de mot de passe). */
    defaultEmail = "",
    /**
     * Mode « session expirée » (ticket 10) : bandeau dédié, croix/backdrop/
     * Escape désactivés et échappatoire « Continuer sans compte ». Écrit
     * uniquement par le callback `onAuthError` de l'orchestrateur (refus
     * serveur 401/400) — jamais sur un échec réseau.
     */
    expired = false,
    /** `false` = modale bloquante : aucun chemin de fermeture. */
    dismissible = true,
    /** Échappatoire : logout propre → purge → home visiteur. */
    onContinueWithoutAccount = async () => {},
  } = $props();

  // États avec runes Svelte 5
  // svelte-ignore state_referenced_locally
  let showLogin = $state(initialShowLogin);
  let isLoading = $state(false);
  let errorMessage = $state("");
  let successMessage = $state("");
  let reinitPwd = $state(false);

  // Synchroniser showLogin avec la prop quand isOpen change
  $effect(() => {
    if (isOpen) {
      showLogin = initialShowLogin;
      showForgotPassword = false;
      if (defaultEmail) loginEmail = defaultEmail;
    }
  });

  // Formulaire de connexion
  let loginEmail = $state("");
  let loginPassword = $state("");

  // Formulaire d'inscription
  let registerName = $state("");
  let registerEmail = $state("");
  let registerPassword = $state("");
  let registerPasswordConfirm = $state("");

  // Formulaire mot de passe oublié
  let forgotEmail = $state("");
  let showForgotPassword = $state(false);

  // Références aux éléments form pour validation
  // svelte-ignore non_reactive_update
  let loginFormElement: HTMLFormElement;
  // svelte-ignore non_reactive_update
  let registerFormElement: HTMLFormElement;
  // svelte-ignore non_reactive_update
  let forgotFormElement: HTMLFormElement;

  // Gestionnaire de submit avec validation
  async function handleLoginSubmit(event: Event) {
    event.preventDefault();
    if (!loginFormElement.checkValidity()) {
      loginFormElement.reportValidity();
      errorMessage = "Formulaire invalide. Veuillez vérifier les champs.";
      return;
    }
    errorMessage = "";
    await handleLogin();
  }

  async function handleRegisterSubmit(event: Event) {
    event.preventDefault();

    // Validation d'égalité des mots de passe
    if (registerPassword !== registerPasswordConfirm) {
      errorMessage = "Les mots de passe ne correspondent pas.";
      return;
    }

    if (!registerFormElement.checkValidity()) {
      registerFormElement.reportValidity();
      errorMessage = "Formulaire invalide. Veuillez vérifier les champs.";
      return;
    }
    errorMessage = "";
    await handleRegister();
  }

  async function handleForgotSubmit(event: Event) {
    event.preventDefault();
    if (!forgotFormElement.checkValidity()) {
      forgotFormElement.reportValidity();
      errorMessage = "Formulaire invalide. Veuillez vérifier les champs.";
      return;
    }
    errorMessage = "";
    await handleForgotPassword();
  }

  async function handleLogin() {
    isLoading = true;

    try {
      await loginWithPassword(loginEmail, loginPassword);

      // Pas de message de succès : la redirection qui suit est le feedback.
      await onAuth_success();
    } catch (error: any) {
      console.error("Erreur de connexion:", error);
      errorMessage = error.message || "Erreur lors de la connexion";
    } finally {
      isLoading = false;
    }
  }

  async function handleRegister() {
    isLoading = true;

    try {
      await register(registerName, registerEmail, registerPassword);

      // Pas de message de succès : la redirection qui suit est le feedback.
      await onAuth_success();
    } catch (error: any) {
      console.error("Erreur d'inscription:", error);

      // Vérifier si l'email existe déjà
      if (
        error.response?.code === 400 &&
        (error.message?.includes("already") ||
          error.response?.data?.email?.code === "validation_not_unique")
      ) {
        try {
          // L'email existe déjà : envoyer un email de récupération de mot de passe
          await requestPasswordReset(registerEmail);

          // Message informatif pour l'utilisateur
          successMessage =
            "Un compte avec cet email existe déjà. Un email pour réinitialiser votre mot de passe vous a été envoyé.";
        } catch (recoveryError: any) {
          console.error(
            "Erreur lors de l'envoi de l'email de récupération:",
            recoveryError,
          );
          errorMessage =
            "Un compte avec cet email existe déjà, mais nous n'avons pas pu vous envoyer l'email de réinitialisation. Utilisez l'option 'Mot de passe oublié ?'.";
        }
      } else {
        errorMessage = error.message || "Erreur lors de la création du compte";
      }
    } finally {
      isLoading = false;
    }
  }

  async function handleForgotPassword() {
    isLoading = true;

    try {
      await requestPasswordReset(forgotEmail);

      successMessage = "Email de réinitialisation envoyé !";
      setTimeout(() => {
        showForgotPassword = false;
        forgotEmail = "";
      }, 2000);
    } catch (error: any) {
      console.error("Erreur mot de passe oublié:", error);
      errorMessage = error.message || "Erreur lors de l'envoi de l'email";
    } finally {
      isLoading = false;
    }
  }

  function closeModal() {
    // Modale bloquante (session expirée) : aucun chemin de fermeture —
    // l'utilisateur doit choisir « Se connecter » ou « Continuer sans compte ».
    if (!dismissible) return;
    if (!isLoading) {
      isOpen = false;
    }
  }

  // Reset des messages via effet réactif
  $effect(() => {
    if (showLogin || showForgotPassword) {
      errorMessage = "";
      successMessage = "";
    }
  });

  function getTitle() {
    if (showForgotPassword) return "Mot de passe oublié";
    if (showLogin) return "Connexion";
    return "Inscription";
  }
</script>

<ModalContainer {isOpen} onClose={closeModal} maxWidth="sm">
  <ModalHeader title={getTitle()} onClose={closeModal} {dismissible} />

  <ModalContent>
    <div class="space-y-4 py-4">
      <!-- Messages -->
      {#if expired}
        <div role="alert" class="alert alert-warning max-md:alert-vertical">
          <CircleAlert class="h-6 w-6 shrink-0 stroke-current" />
          <span>
            Votre session n'est plus valide. Reconnectez-vous pour continuer.
          </span>
        </div>
      {/if}

      {#if errorMessage}
        <div role="alert" class="alert alert-error max-md:alert-vertical">
          <CircleX class="h-6 w-6 shrink-0 stroke-current" />
          <span>{errorMessage}</span>
        </div>
      {/if}

      {#if successMessage}
        <div role="alert" class="alert alert-success max-md:alert-vertical">
          <CircleCheck class="h-6 w-6 shrink-0 stroke-current" />
          <span>{successMessage}</span>
        </div>
      {/if}

      <!-- Mot de passe oublié -->
      {#if showForgotPassword}
        <form
          id="forgotForm"
          bind:this={forgotFormElement}
          onsubmit={handleForgotSubmit}
          class="space-y-4"
        >
          <fieldset>
            <label class="required validator input w-full">
              <Mail class="h-4 w-4 opacity-50" />
              <input
                type="email"
                bind:value={forgotEmail}
                placeholder="votre@email.com"
                disabled={isLoading}
                required
                aria-required="true"
              />
            </label>
            <span class="validator-hint hidden"
              >Adresse email valide requise</span
            >
          </fieldset>

          <div class="alert alert-soft alert-info">
            Un email avec un lien vous sera envoyé pour renouveller votre mot de
            passe.". Pensez à vérifier s'il n'a pas attéri dans votre dossier
            spam.
          </div>
        </form>

        <div class="text-center">
          <button
            onclick={() => (showForgotPassword = false)}
            class="btn btn-ghost btn-sm"
            disabled={isLoading}
          >
            ← Retour à la connexion
          </button>
        </div>

        <!-- Connexion -->
      {:else if showLogin}
        <form
          id="loginForm"
          bind:this={loginFormElement}
          onsubmit={handleLoginSubmit}
          class="space-y-4"
        >
          <fieldset>
            <label class="required validator input w-full">
              <Mail class="h-4 w-4 opacity-50" />
              <input
                type="email"
                bind:value={loginEmail}
                placeholder="votre@email.com"
                disabled={isLoading}
                required
                aria-required="true"
              />
            </label>
            <span class="validator-hint hidden"
              >Adresse email valide requise</span
            >
          </fieldset>

          <fieldset>
            <label class="required validator input w-full">
              <Lock class="h-4 w-4 opacity-50" />
              <input
                type="password"
                bind:value={loginPassword}
                placeholder="Mot de passe"
                disabled={isLoading}
                required
                aria-required="true"
              />
            </label>
            <span class="validator-hint hidden">Mot de passe requis</span>
          </fieldset>
        </form>

        <div class="space-y-2 text-center">
          <button
            onclick={() => (showForgotPassword = true)}
            class="btn btn-link btn-primary btn-sm"
            disabled={isLoading}
          >
            Mot de passe oublié ?
          </button>

          <div class="text-base-content/70 text-sm">
            Pas encore de compte ?
            <button
              onclick={() => (showLogin = false)}
              class="btn btn-link btn-primary"
              disabled={isLoading}
            >
              Créer un compte
            </button>
          </div>
        </div>

        <!-- Inscription -->
      {:else}
        <form
          id="registerForm"
          bind:this={registerFormElement}
          onsubmit={handleRegisterSubmit}
          class="space-y-4"
        >
          <fieldset>
            <label class="required validator input w-full">
              <User class="h-4 w-4 opacity-50" />
              <input
                type="text"
                bind:value={registerName}
                placeholder="Votre nom"
                disabled={isLoading}
                required
                aria-required="true"
                minlength="3"
                maxlength="25"
              />
            </label>
            <span class="validator-hint hidden">
              Doit comporter entre 3 et 25 caractères.
            </span>
          </fieldset>

          <fieldset>
            <label class="required validator input w-full">
              <Mail class="h-4 w-4 opacity-50" />
              <input
                type="email"
                bind:value={registerEmail}
                placeholder="votre@email.com"
                disabled={isLoading}
                required
                aria-required="true"
              />
            </label>
            <span class="validator-hint hidden"
              >Adresse email valide requise</span
            >
          </fieldset>

          <fieldset>
            <label class="required validator input w-full">
              <Lock class="h-4 w-4 opacity-50" />
              <input
                type="password"
                bind:value={registerPassword}
                placeholder="Mot de passe"
                disabled={isLoading}
                required
                aria-required="true"
                minlength="8"
                maxlength="25"
              />
            </label>
            <span class="validator-hint hidden">
              Doit comporter entre 8 et 25 caractères.
            </span>
          </fieldset>

          <fieldset>
            <label class="required validator input w-full">
              <Lock class="h-4 w-4 opacity-50" />
              <input
                type="password"
                bind:value={registerPasswordConfirm}
                placeholder="Confirmer le mot de passe"
                disabled={isLoading}
                required
                aria-required="true"
                minlength="8"
                maxlength="25"
              />
            </label>
            <span class="validator-hint hidden">
              Doit être identique au mot de passe ci-dessus.
            </span>
          </fieldset>

          <div class="alert alert-soft alert-info">
            Un email avec un lien vous sera envoyé. Pensez à vérifier s'il n'a
            pas attéri dans votre dossier spam.
          </div>
        </form>

        <div class="text-base-content/70 text-center text-sm">
          Déjà un compte ?
          <button
            onclick={() => (showLogin = true)}
            class="btn btn-link btn-primary"
            disabled={isLoading}
          >
            Se connecter
          </button>
        </div>
      {/if}
    </div>
  </ModalContent>

  <ModalFooter>
    {#if showForgotPassword}
      <button
        form="forgotForm"
        type="submit"
        class="btn btn-block btn-primary"
        disabled={isLoading}
      >
        {#if isLoading}
          <span class="loading loading-spinner"></span>
        {:else}
          Envoyer l'email de réinitialisation
        {/if}
      </button>
    {:else if showLogin}
      <button
        form="loginForm"
        type="submit"
        class="btn btn-block btn-primary"
        disabled={isLoading}
      >
        {#if isLoading}
          <span class="loading loading-spinner"></span>
        {:else}
          Se connecter
        {/if}
      </button>
    {:else}
      <button
        form="registerForm"
        type="submit"
        class="btn btn-block btn-success"
        disabled={isLoading}
      >
        {#if isLoading}
          <span class="loading loading-spinner"></span>
        {:else}
          Créer un compte
        {/if}
      </button>
    {/if}

    {#if expired}
      <button
        type="button"
        class="btn btn-block btn-ghost"
        onclick={() => {
          void onContinueWithoutAccount();
        }}
        disabled={isLoading}
      >
        Continuer sans compte
      </button>
    {/if}
  </ModalFooter>
</ModalContainer>

<style>
  .space-y-4 > :not([hidden]) ~ :not([hidden]) {
    margin-top: 1rem;
  }

  .space-y-2 > :not([hidden]) ~ :not([hidden]) {
    margin-top: 0.5rem;
  }
</style>

<script module lang="ts">
  import type { AuthView } from "$lib/auth/auth-view";

  export type { AuthView };
</script>

<script lang="ts">
  import {
    loginWithPassword,
    register,
    requestPasswordReset,
    requestOTP,
    authWithOTP,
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
    KeyRound,
  } from "@lucide/svelte";
  import {
    describeAuthError,
    isDuplicateEmailError,
    statusOf,
  } from "$lib/utils/sync-error-messages";
  import { onDestroy, untrack } from "svelte";

  /** Cooldown PocketBase par compte sur la demande de reset. */
  const RESET_LINK_COOLDOWN_SECONDS = 120;
  /** Décompte court aligné sur le rate limit OTP. */
  const OTP_RESEND_COOLDOWN_SECONDS = 30;
  /** Réponse identique quel que soit le compte, pour ne pas le révéler. */
  const RESET_LINK_SENT_MESSAGE =
    "Si un compte existe, un email vient de partir.";
  /** Rejet local commun aux formulaires email/mot de passe. */
  const INVALID_FORM_MESSAGE =
    "Formulaire invalide. Veuillez vérifier les champs.";
  /** Rejet local du formulaire de saisie du code. */
  const INVALID_CODE_MESSAGE = "Formulaire invalide. Vérifiez le code.";

  interface Props {
    isOpen?: boolean;
    onAuth_success?: () => Promise<void> | void;
    showLogin?: boolean;
    /**
     * Vue d'ouverture explicite. Prioritaire sur `showLogin` ; permet d'ouvrir
     * la récupération (« forgot ») ou la connexion par code sans détour.
     */
    initialView?: AuthView;
    /** Email prérempli (retour d'un lien de réinitialisation, email legacy). */
    defaultEmail?: string;
    /**
     * Mode « session expirée » : bandeau dédié, croix/backdrop/
     * Escape désactivés et échappatoire « Continuer sans compte ». Écrit
     * uniquement par le callback `onAuthError` de l'orchestrateur (refus
     * serveur 401/400) — jamais sur un échec réseau.
     */
    expired?: boolean;
    /**
     * Contexte cutover Appwrite → PocketBase. Affiche le bandeau explicatif et
     * les actions de récupération dans les vues login/inscription/oubli. La
     * fermeture du bandeau ne fait ni logout ni purge : `onContinueWithoutAccount`
     * reste réservé au mode `expired`.
     */
    cutover?: boolean;
    /** `false` = modale bloquante : aucun chemin de fermeture. */
    dismissible?: boolean;
    /** Échappatoire : logout propre → purge → home visiteur. */
    onContinueWithoutAccount?: () => Promise<void> | void;
  }

  /**
   * État de la connexion par code, regroupé : `resetOtpState` le remet à zéro
   * d'un seul geste, et la bascule demande → saisie conserve l'`id`.
   */
  interface OtpState {
    email: string;
    id: string;
    code: string;
    cooldown: number;
  }

  let {
    isOpen = $bindable(false),
    onAuth_success = async () => {},
    showLogin: initialShowLogin = true,
    initialView = undefined,
    defaultEmail = "",
    expired = false,
    cutover = false,
    dismissible = true,
    onContinueWithoutAccount = async () => {},
  }: Props = $props();

  // ===========================================================================
  // ÉTAT DE VUE
  // ===========================================================================

  let view = $state<AuthView>("login");
  let isLoading = $state(false);
  let errorMessage = $state("");
  let successMessage = $state("");

  // Blocs de récupération (visibilité uniquement, réinitialisée à chaque vue).
  let loginFailedBlock = $state(false);
  let duplicateBlock = $state(false);
  let duplicateEmail = $state("");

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

  // Connexion par code
  let otp = $state<OtpState>({ email: "", id: "", code: "", cooldown: 0 });

  // Cooldown partagé du lien de reset (persiste entre les vues de la modale).
  let linkCooldown = $state(0);

  // Références aux éléments form pour validation
  // svelte-ignore non_reactive_update
  let loginFormElement: HTMLFormElement;
  // svelte-ignore non_reactive_update
  let registerFormElement: HTMLFormElement;
  // svelte-ignore non_reactive_update
  let forgotFormElement: HTMLFormElement;
  // svelte-ignore non_reactive_update
  let otpRequestFormElement: HTMLFormElement;
  // svelte-ignore non_reactive_update
  let otpEntryFormElement: HTMLFormElement;

  // Identifiant de l'intervalle de décompte (unique timer du composant).
  let ticker: ReturnType<typeof setInterval> | null = null;

  // ===========================================================================
  // RÉINITIALISATION À L'OUVERTURE
  // ===========================================================================

  // À l'ouverture : la vue, l'email prérempli, l'état OTP et les blocs de
  // récupération repartent de zéro (aucune donnée d'une ouverture précédente
  // ne fuit). Seul le cooldown du lien survit au cycle ouvert/fermé, voir
  // ci-dessous.
  // `untrack` est indispensable : la réinitialisation lit les décomptes pour
  // arrêter le ticker. Sans lui, chaque tick relancerait cet effet et
  // remettrait les comptes à zéro (la réinitialisation s'auto-annulerait).
  $effect(() => {
    if (!isOpen) return;
    const email = defaultEmail;

    untrack(() => {
      view = resolveInitialView();
      errorMessage = "";
      successMessage = "";
      loginFailedBlock = false;
      duplicateBlock = false;
      // Le cooldown du lien n'est pas remis à zéro à l'ouverture : PocketBase
      // garde son propre cooldown de 2 min par compte, et l'UI doit éviter
      // un renvoi silencieusement inopérant après fermeture/réouverture.
      resetOtpState();

      if (email) {
        loginEmail = email;
        forgotEmail = email;
        otp.email = email;
      }
    });
  });

  // ===========================================================================
  // COMPTE À REBOURS
  // ===========================================================================

  function startTicker() {
    if (ticker) return;
    ticker = setInterval(() => {
      if (linkCooldown > 0) linkCooldown -= 1;
      if (otp.cooldown > 0) otp.cooldown -= 1;
      if (linkCooldown <= 0 && otp.cooldown <= 0) stopTicker();
    }, 1000);
  }

  function stopTicker() {
    if (!ticker) return;
    clearInterval(ticker);
    ticker = null;
  }

  onDestroy(stopTicker);

  // ===========================================================================
  // VUES
  // ===========================================================================

  function resolveInitialView(): AuthView {
    if (initialView) return initialView;
    return initialShowLogin ? "login" : "register";
  }

  function resetOtpState() {
    otp = { email: "", id: "", code: "", cooldown: 0 };
    if (linkCooldown <= 0) stopTicker();
  }

  /**
   * Changement de vue : les messages et les blocs de récupération sont
   * remis à zéro. L'état OTP est réinitialisé sauf pour la bascule
   * demande → saisie, qui doit conserver l'`otp.id`.
   */
  function goTo(next: AuthView, options: { keepOtp?: boolean } = {}) {
    view = next;
    errorMessage = "";
    successMessage = "";
    loginFailedBlock = false;
    duplicateBlock = false;
    if (!options.keepOtp) resetOtpState();
  }

  // ===========================================================================
  // VALIDATION LOCALE
  // ===========================================================================

  /**
   * Garde de soumission : toute la validation locale d'un formulaire passe par
   * ici. `true` = l'envoi peut suivre ; sinon le message propre au formulaire
   * est posé et la soumission s'arrête.
   */
  function validateForm(form: HTMLFormElement, message: string): boolean {
    if (form.checkValidity()) return true;
    form.reportValidity();
    errorMessage = message;
    return false;
  }

  // ===========================================================================
  // CONNEXION / INSCRIPTION
  // ===========================================================================

  async function handleLoginSubmit(event: Event) {
    event.preventDefault();
    if (!validateForm(loginFormElement, INVALID_FORM_MESSAGE)) return;
    errorMessage = "";
    loginFailedBlock = false;
    await handleLogin();
  }

  async function handleRegisterSubmit(event: Event) {
    event.preventDefault();

    // Validation d'égalité des mots de passe
    if (registerPassword !== registerPasswordConfirm) {
      errorMessage = "Les mots de passe ne correspondent pas.";
      return;
    }

    if (!validateForm(registerFormElement, INVALID_FORM_MESSAGE)) return;
    errorMessage = "";
    duplicateBlock = false;
    await handleRegister();
  }

  async function handleLogin() {
    isLoading = true;

    try {
      await loginWithPassword(loginEmail, loginPassword);

      // Pas de message de succès : la redirection qui suit est le feedback.
      await onAuth_success();
    } catch (error: unknown) {
      console.error("Erreur de connexion:", error);
      errorMessage = describeAuthError(error, "login");
      // Bloc de récupération après échec : aucune requête n'est déclenchée
      // ici, les actions du bloc ne partent que sur clic explicite.
      loginFailedBlock = statusOf(error) === 400;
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
    } catch (error: unknown) {
      console.error("Erreur d'inscription:", error);

      if (isDuplicateEmailError(error)) {
        // Plus d'envoi automatique : le bloc propose les trois issues, elles
        // ne s'exécutent qu'au clic.
        duplicateBlock = true;
        duplicateEmail = registerEmail;
      } else {
        errorMessage = describeAuthError(error, "register");
      }
    } finally {
      isLoading = false;
    }
  }

  // ===========================================================================
  // RÉCUPÉRATION — LIEN ET CODE
  // ===========================================================================

  /**
   * Actions des blocs de récupération. Le rendu est unique (snippet
   * `recoveryActions` ci-dessous) : chaque bloc ne fournit que sa liste
   * ordonnée et l'email concerné.
   */
  type RecoveryActionId = "receive-link" | "receive-code" | "sign-in";

  interface RecoveryAction {
    id: RecoveryActionId;
    variant: "primary" | "secondary" | "ghost";
    /** Libellé propre au bloc ; `recoveryLabel` fournit le défaut. */
    label?: string;
    /** Le libellé du lien affiche le décompte du cooldown de renvoi. */
    countdown?: boolean;
  }

  const CUTOVER_ACTIONS: RecoveryAction[] = [
    { id: "receive-link", variant: "primary", countdown: true },
    { id: "receive-code", variant: "secondary" },
    {
      id: "sign-in",
      variant: "ghost",
      label: "Se connecter avec un mot de passe",
    },
  ];

  const LOGIN_RECOVERY_ACTIONS: RecoveryAction[] = [
    { id: "receive-link", variant: "primary", countdown: true },
    { id: "receive-code", variant: "secondary" },
  ];

  const DUPLICATE_ACTIONS: RecoveryAction[] = [
    { id: "sign-in", variant: "primary" },
    { id: "receive-link", variant: "secondary", countdown: true },
    { id: "receive-code", variant: "secondary" },
  ];

  async function handleForgotSubmit(event: Event) {
    event.preventDefault();
    if (!validateForm(forgotFormElement, INVALID_FORM_MESSAGE)) return;
    errorMessage = "";
    await sendResetLink(forgotEmail);
  }

  /**
   * Envoi du lien de définition de mot de passe : chemin unique, appelé par le
   * formulaire « mot de passe oublié » et par les actions de récupération.
   * Sans email connu, bascule sur la vue « mot de passe oublié » pour le
   * saisir. Un envoi réussi laisse la vue en place : seul un geste de
   * l'utilisateur en change.
   */
  async function sendResetLink(email: string) {
    const target = email.trim();
    if (!target) {
      goTo("forgot");
      return;
    }
    if (linkCooldown > 0) return;

    isLoading = true;
    try {
      await requestPasswordReset(target);
      successMessage = RESET_LINK_SENT_MESSAGE;
      linkCooldown = RESET_LINK_COOLDOWN_SECONDS;
      startTicker();
    } catch (error: unknown) {
      console.error("Erreur mot de passe oublié:", error);
      errorMessage = describeAuthError(error, "reset-request");
    } finally {
      isLoading = false;
    }
  }

  function openForgotWith(email: string) {
    goTo("forgot");
    if (email.trim()) forgotEmail = email.trim();
  }

  function openOtpRequest(email: string) {
    goTo("otp-request");
    otp.email = email.trim();
  }

  function switchToLoginWith(email: string) {
    if (email.trim()) loginEmail = email.trim();
    goTo("login");
  }

  function activeEmail(): string {
    if (view === "register") return registerEmail;
    if (view === "forgot") return forgotEmail;
    return loginEmail;
  }

  function recoveryLabel(action: RecoveryAction): string {
    if (action.id === "receive-link") {
      return action.countdown && linkCooldown > 0
        ? `Recevoir un lien (${linkCooldown}s)`
        : (action.label ?? "Recevoir un lien");
    }
    if (action.id === "receive-code") {
      return action.label ?? "Recevoir un code";
    }
    return action.label ?? "Se connecter";
  }

  function recoveryDisabled(action: RecoveryAction): boolean {
    return action.id === "receive-link"
      ? isLoading || linkCooldown > 0
      : isLoading;
  }

  function runRecoveryAction(action: RecoveryAction, email: string) {
    if (action.id === "receive-link") void sendResetLink(email);
    else if (action.id === "receive-code") openOtpRequest(email);
    else switchToLoginWith(email);
  }

  // ===========================================================================
  // CONNEXION PAR CODE
  // ===========================================================================

  async function handleOtpRequestSubmit(event: Event) {
    event.preventDefault();
    if (!validateForm(otpRequestFormElement, INVALID_FORM_MESSAGE)) return;
    errorMessage = "";
    await requestOtp(otp.email);
  }

  async function requestOtp(email: string) {
    if (otp.cooldown > 0) return;

    isLoading = true;
    try {
      const id = await requestOTP(email.trim());
      otp.email = email.trim();
      otp.id = id;
      otp.code = "";
      goTo("otp-entry", { keepOtp: true });
      otp.cooldown = OTP_RESEND_COOLDOWN_SECONDS;
      startTicker();
    } catch (error: unknown) {
      errorMessage = describeAuthError(error);
    } finally {
      isLoading = false;
    }
  }

  function handleOtpResend() {
    if (isLoading || otp.cooldown > 0) return;
    void requestOtp(otp.email);
  }

  async function handleOtpEntrySubmit(event: Event) {
    event.preventDefault();
    if (!validateForm(otpEntryFormElement, INVALID_CODE_MESSAGE)) return;
    errorMessage = "";

    isLoading = true;
    try {
      await authWithOTP(otp.id, otp.code);
      await onAuth_success();
    } catch (error: unknown) {
      errorMessage = describeAuthError(error, "otp");
    } finally {
      isLoading = false;
    }
  }

  // ===========================================================================
  // FERMETURE / TITRE
  // ===========================================================================

  function closeModal() {
    // Modale bloquante (session expirée) : aucun chemin de fermeture —
    // l'utilisateur doit choisir « Se connecter » ou « Continuer sans compte ».
    if (!dismissible) return;
    if (!isLoading) {
      isOpen = false;
    }
  }

  function getTitle() {
    if (view === "forgot") return "Mot de passe oublié";
    if (view === "otp-request" || view === "otp-entry")
      return "Connexion par code";
    if (view === "login") return "Connexion";
    return "Inscription";
  }
</script>

<!-- Rendu unique des actions de récupération : les trois blocs (bandeau
     cutover, bloc post-400, bloc doublon) passent leur liste d'actions et
     l'email concerné. L'état (`isLoading`, `linkCooldown`) reste partagé et
     unique. -->
{#snippet recoveryActions(actions: RecoveryAction[], email: string)}
  <div class="flex flex-wrap gap-2">
    {#each actions as item}
      <button
        type="button"
        class="btn btn-sm btn-{item.variant}"
        data-auth-action={item.id}
        disabled={recoveryDisabled(item)}
        onclick={() => runRecoveryAction(item, email)}
      >
        {recoveryLabel(item)}
      </button>
    {/each}
  </div>
{/snippet}

<ModalContainer {isOpen} onClose={closeModal} maxWidth="sm">
  <ModalHeader title={getTitle()} onClose={closeModal} {dismissible} />

  <ModalContent>
    <div class="space-y-4 py-4" data-auth-view={view}>
      <!-- Messages -->
      {#if expired}
        <div role="alert" class="alert alert-warning max-md:alert-vertical">
          <CircleAlert class="shrink-0 stroke-current" size={24} />
          <span>
            Votre session n'est plus valide. Reconnectez-vous pour continuer.
          </span>
        </div>
      {/if}

      {#if errorMessage}
        <div
          role="alert"
          data-auth-feedback="error"
          class="alert alert-error max-md:alert-vertical"
        >
          <CircleX class="shrink-0 stroke-current" size={24} />
          <span>{errorMessage}</span>
        </div>
      {/if}

      {#if successMessage}
        <div
          role="status"
          data-auth-feedback="success"
          class="alert alert-success max-md:alert-vertical"
        >
          <CircleCheck class="shrink-0 stroke-current" size={24} />
          <span>{successMessage}</span>
        </div>
      {/if}

      <!-- Bandeau cutover : explication + trois gestes. Fermable sans logout. -->
      {#if cutover && !expired && !loginFailedBlock && !duplicateBlock && (view === "login" || view === "register" || view === "forgot")}
        <div
          role="alert"
          data-auth-cutover
          class="alert alert-warning max-md:alert-vertical"
        >
          <CircleAlert class="shrink-0 stroke-current" size={24} />
          <div class="space-y-2">
            <p>
              Votre session a été fermée lors de la migration. Vos équipes,
              événements et recettes sont conservés, mais l'ancien mot de passe
              ne fonctionne plus.
            </p>
            {@render recoveryActions(CUTOVER_ACTIONS, activeEmail())}
          </div>
          <button
            type="button"
            class="btn btn-sm btn-ghost self-start"
            data-auth-action="dismiss-cutover"
            disabled={isLoading}
            onclick={closeModal}
          >
            Plus tard
          </button>
        </div>
      {/if}

      <!-- Bloc après un 400 de connexion : aucune requête avant clic. -->
      {#if view === "login" && loginFailedBlock}
        <div
          role="alert"
          data-auth-block="login-recovery"
          class="alert alert-info max-md:alert-vertical"
        >
          <CircleAlert class="shrink-0 stroke-current" size={24} />
          <div class="space-y-2">
            <p>
              Compte créé avant le cutover ? Votre ancien mot de passe Appwrite
              ne fonctionne plus.
            </p>
            {@render recoveryActions(LOGIN_RECOVERY_ACTIONS, loginEmail)}
          </div>
        </div>
      {/if}

      <!-- Bloc sur doublon d'inscription : aucune requête avant clic. -->
      {#if view === "register" && duplicateBlock}
        <div
          role="alert"
          data-auth-block="duplicate-email"
          class="alert alert-warning max-md:alert-vertical"
        >
          <CircleAlert class="shrink-0 stroke-current" size={24} />
          <div class="space-y-2">
            <p>Un compte existe déjà avec cet email.</p>
            {@render recoveryActions(DUPLICATE_ACTIONS, duplicateEmail)}
          </div>
        </div>
      {/if}

      <!-- Mot de passe oublié -->
      {#if view === "forgot"}
        <form
          id="forgotForm"
          data-section="forgot-form"
          bind:this={forgotFormElement}
          onsubmit={handleForgotSubmit}
          class="space-y-4"
        >
          <fieldset>
            <label class="required validator input w-full">
              <Mail class="opacity-50" size={16} />
              <input
                type="email"
                name="email"
                aria-label="Email"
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
            Un email avec un lien vous sera envoyé pour renouveler votre mot de
            passe. Pensez à vérifier s'il n'a pas atterri dans votre dossier
            spam.
          </div>
        </form>

        <div class="text-center">
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            data-auth-action="back-to-login"
            disabled={isLoading}
            onclick={() => goTo("login")}
          >
            ← Retour à la connexion
          </button>
        </div>

        <!-- Demande de code -->
      {:else if view === "otp-request"}
        <form
          id="otpRequestForm"
          data-section="otp-request-form"
          bind:this={otpRequestFormElement}
          onsubmit={handleOtpRequestSubmit}
          class="space-y-4"
        >
          <fieldset>
            <label class="required validator input w-full">
              <Mail class="opacity-50" size={16} />
              <input
                type="email"
                name="email"
                aria-label="Email"
                bind:value={otp.email}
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
            Un code à 8 chiffres vous sera envoyé. Il est valable 180 secondes.
          </div>
        </form>

        <div class="text-center">
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            data-auth-action="back-to-login"
            disabled={isLoading}
            onclick={() => goTo("login")}
          >
            ← Retour à la connexion
          </button>
        </div>

        <!-- Saisie du code -->
      {:else if view === "otp-entry"}
        <form
          id="otpEntryForm"
          data-section="otp-entry-form"
          bind:this={otpEntryFormElement}
          onsubmit={handleOtpEntrySubmit}
          class="space-y-4"
        >
          <fieldset>
            <label class="required validator input w-full">
              <KeyRound class="opacity-50" size={16} />
              <input
                type="text"
                name="code"
                aria-label="Code de connexion"
                bind:value={otp.code}
                placeholder="Code à 8 chiffres"
                inputmode="numeric"
                autocomplete="one-time-code"
                pattern={"[0-9]{8}"}
                maxlength="8"
                disabled={isLoading}
                required
                aria-required="true"
              />
            </label>
            <span class="validator-hint hidden">
              Le code comporte 8 chiffres.
            </span>
          </fieldset>

          <div class="alert alert-soft alert-info">
            Si un compte existe, un code vient de partir. Il est valable 180
            secondes. Adresse demandée : {otp.email}
          </div>
        </form>

        <div class="space-y-2 text-center">
          <button
            type="button"
            class="btn btn-link btn-primary btn-sm"
            data-auth-action="resend-code"
            disabled={isLoading || otp.cooldown > 0}
            onclick={handleOtpResend}
          >
            {#if otp.cooldown > 0}
              Recevoir un nouveau code ({otp.cooldown}s)
            {:else}
              Recevoir un nouveau code
            {/if}
          </button>
          <div>
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              data-auth-action="back-to-login"
              disabled={isLoading}
              onclick={() => goTo("login")}
            >
              ← Retour à la connexion
            </button>
          </div>
        </div>

        <!-- Connexion -->
      {:else if view === "login"}
        <form
          id="loginForm"
          data-section="login-form"
          bind:this={loginFormElement}
          onsubmit={handleLoginSubmit}
          class="space-y-4"
        >
          <fieldset>
            <label class="required validator input w-full">
              <Mail class="opacity-50" size={16} />
              <input
                type="email"
                name="email"
                aria-label="Email"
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
              <Lock class="opacity-50" size={16} />
              <input
                type="password"
                name="password"
                aria-label="Mot de passe"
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
            type="button"
            class="btn btn-link btn-primary btn-sm"
            data-auth-action="forgot-password"
            disabled={isLoading}
            onclick={() => openForgotWith(loginEmail)}
          >
            Mot de passe oublié ?
          </button>

          <div class="text-base-content/70 text-sm">
            Pas encore de compte ?
            <button
              type="button"
              class="btn btn-link btn-primary"
              data-auth-action="show-register"
              disabled={isLoading}
              onclick={() => goTo("register")}
            >
              Créer un compte
            </button>
          </div>
        </div>

        <!-- Inscription -->
      {:else}
        <form
          id="registerForm"
          data-section="register-form"
          bind:this={registerFormElement}
          onsubmit={handleRegisterSubmit}
          class="space-y-4"
        >
          <fieldset>
            <label class="required validator input w-full">
              <User class="opacity-50" size={16} />
              <input
                type="text"
                name="name"
                aria-label="Votre nom"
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
              <Mail class="opacity-50" size={16} />
              <input
                type="email"
                name="email"
                aria-label="Email"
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
              <Lock class="opacity-50" size={16} />
              <input
                type="password"
                name="password"
                aria-label="Mot de passe"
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
              <Lock class="opacity-50" size={16} />
              <input
                type="password"
                name="passwordConfirm"
                aria-label="Confirmer le mot de passe"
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
            pas atterri dans votre dossier spam.
          </div>
        </form>

        <div class="text-base-content/70 text-center text-sm">
          Déjà un compte ?
          <button
            type="button"
            class="btn btn-link btn-primary"
            data-auth-action="show-login"
            disabled={isLoading}
            onclick={() => goTo("login")}
          >
            Se connecter
          </button>
        </div>
      {/if}
    </div>
  </ModalContent>

  <ModalFooter>
    {#if view === "forgot"}
      <button
        form="forgotForm"
        type="submit"
        class="btn btn-block btn-primary"
        disabled={isLoading || linkCooldown > 0}
      >
        {#if isLoading}
          <span class="loading loading-spinner"></span>
        {:else if linkCooldown > 0}
          Renvoyer dans {linkCooldown}s
        {:else}
          Envoyer l'email de réinitialisation
        {/if}
      </button>
    {:else if view === "otp-request"}
      <button
        form="otpRequestForm"
        type="submit"
        class="btn btn-block btn-primary"
        disabled={isLoading}
      >
        {#if isLoading}
          <span class="loading loading-spinner"></span>
        {:else}
          Recevoir le code
        {/if}
      </button>
    {:else if view === "otp-entry"}
      <button
        form="otpEntryForm"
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
    {:else if view === "login"}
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
        data-auth-action="continue-without-account"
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

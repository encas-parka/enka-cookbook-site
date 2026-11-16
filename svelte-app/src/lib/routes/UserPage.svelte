<script lang="ts">
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { navigate } from "$lib/router";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { changePassword, updateUserName } from "$lib/services/pb-auth";
  import NotificationPreferencesCard from "$lib/components/account/NotificationPreferencesCard.svelte";
  import AccountDeletionModal from "$lib/components/account/AccountDeletionModal.svelte";
  import { onMount } from "svelte";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";

  import {
    User,
    Lock,
    Key,
    Save,
    ArrowLeft,
    TriangleAlert,
  } from "@lucide/svelte";

  onMount(() => {
    navBarStore.reset();
  });

  // =============================================================================
  // STATE
  // =============================================================================

  // Nom d'utilisateur
  let newName = $state("");
  let isUpdatingName = $state(false);

  // Mot de passe
  let oldPassword = $state("");
  let newPassword = $state("");
  let confirmPassword = $state("");
  let isUpdatingPassword = $state(false);

  // Zone de danger — la modale est montée conditionnellement : un démontage
  // remet la machine à états au début (étape conséquences, audit refetché au
  // passage à l'étape 2).
  let showDeletionModal = $state(false);

  // =============================================================================
  // DERIVED
  // =============================================================================

  const hasNameChanges = $derived(
    newName.trim() !== "" && newName.trim() !== globalState.userName,
  );

  const hasPasswordChanges = $derived(
    oldPassword !== "" && newPassword !== "" && confirmPassword !== "",
  );

  const passwordError = $derived.by(() => {
    if (newPassword !== confirmPassword) {
      return "Les mots de passe ne correspondent pas";
    }
    if (newPassword.length < 8) {
      return "Le mot de passe doit contenir au moins 8 caractères";
    }
    return null;
  });

  // =============================================================================
  // EFFECTS
  // =============================================================================

  $effect(() => {
    // Initialiser avec le nom actuel
    if (globalState.userName) {
      newName = globalState.userName;
    }
  });

  // =============================================================================
  // HANDLERS
  // =============================================================================

  async function handleUpdateName(event: Event) {
    event.preventDefault();

    if (!hasNameChanges || isUpdatingName) return;

    isUpdatingName = true;

    try {
      await toastService.track(updateUserName(newName.trim()), {
        loading: "Mise à jour du nom d'utilisateur...",
        success: "Nom d'utilisateur mis à jour avec succès",
      });

      // Mettre à jour globalState
      await globalState.refreshAuthAfterLogin();
    } catch (error) {
      console.error("[UserPage] Erreur lors de la mise à jour du nom:", error);
    } finally {
      isUpdatingName = false;
    }
  }

  async function handleUpdatePassword(event: Event) {
    event.preventDefault();

    if (!hasPasswordChanges || isUpdatingPassword || passwordError) return;

    isUpdatingPassword = true;

    try {
      await toastService.track(changePassword(oldPassword, newPassword), {
        loading: "Mise à jour du mot de passe...",
        success: "Mot de passe mis à jour avec succès",
      });

      // Réinitialiser les champs
      oldPassword = "";
      newPassword = "";
      confirmPassword = "";
    } catch (error) {
      console.error(
        "[UserPage] Erreur lors de la mise à jour du mot de passe:",
        error,
      );
    } finally {
      isUpdatingPassword = false;
    }
  }

  function handleBack() {
    navigate("/dashboard");
  }
</script>

<!-- TODO : ajouter un lien de reinitialisation du mot de passe -->
<div class="container mx-auto max-w-6xl space-y-6 p-4">
  <!-- Header -->
  <div class="mb-6 flex items-center gap-4">
    <button
      onclick={handleBack}
      class="btn btn-circle btn-ghost btn-sm"
      aria-label="Retour au tableau de bord"
    >
      <ArrowLeft class="size-5" />
    </button>
    <h1 class="text-2xl font-bold">Mon compte</h1>
  </div>

  <!-- Section 1 : Nom d'utilisateur -->
  <section class="card bg-base-100 mb-6 shadow-xl">
    <div class="card-body">
      <h2 class="card-title mb-4 flex items-center gap-2">
        <User class="size-5" />
        Modifier le nom d'utilisateur
      </h2>

      <form onsubmit={handleUpdateName}>
        <label class="input flex items-center gap-2">
          <User class="h-4 w-4 opacity-50" />
          <input
            type="text"
            bind:value={newName}
            placeholder="Nouveau nom d'utilisateur"
            required
            disabled={isUpdatingName}
            maxlength="25"
          />
        </label>

        <div class="card-actions mt-4 justify-end">
          <button
            type="submit"
            class="btn btn-primary"
            disabled={!hasNameChanges || isUpdatingName}
          >
            {#if isUpdatingName}
              <span class="loading loading-sm loading-spinner"></span>
            {:else}
              <Save class="size-4" />
            {/if}
            Mettre à jour
          </button>
        </div>
      </form>
    </div>
  </section>

  <!-- Section 2 : Mot de passe -->
  <section class="card bg-base-100 shadow-xl">
    <div class="card-body">
      <h2 class="card-title mb-4 flex items-center gap-2">
        <Lock class="size-5" />
        Modifier le mot de passe
      </h2>

      <form onsubmit={handleUpdatePassword}>
        <fieldset class="fieldset mb-4">
          <legend class="fieldset-legend">Ancien mot de passe</legend>
          <label class="input flex items-center gap-2">
            <Key class="h-4 w-4 opacity-50" />
            <input
              type="password"
              bind:value={oldPassword}
              placeholder="Entrez votre ancien mot de passe"
              required
              disabled={isUpdatingPassword}
            />
          </label>
        </fieldset>

        <fieldset class="fieldset mb-4">
          <legend class="fieldset-legend">Nouveau mot de passe</legend>
          <label class="input flex items-center gap-2">
            <Lock class="h-4 w-4 opacity-50" />
            <input
              type="password"
              bind:value={newPassword}
              placeholder="Nouveau mot de passe (min. 8 caractères)"
              required
              disabled={isUpdatingPassword}
            />
          </label>
        </fieldset>

        <fieldset class="fieldset mb-4">
          <legend class="fieldset-legend"
            >Confirmer le nouveau mot de passe</legend
          >
          <label class="input flex items-center gap-2">
            <Lock class="h-4 w-4 opacity-50" />
            <input
              type="password"
              bind:value={confirmPassword}
              placeholder="Confirmez le nouveau mot de passe"
              required
              disabled={isUpdatingPassword}
            />
          </label>
          {#if passwordError && confirmPassword !== ""}
            <div class="label text-error">
              <span class="label-text-alt">{passwordError}</span>
            </div>
          {/if}
        </fieldset>

        <div class="card-actions justify-end">
          <button
            type="submit"
            class="btn btn-primary"
            disabled={!hasPasswordChanges ||
              isUpdatingPassword ||
              !!passwordError}
          >
            {#if isUpdatingPassword}
              <span class="loading loading-sm loading-spinner"></span>
            {:else}
              <Save class="size-4" />
            {/if}
            Mettre à jour
          </button>
        </div>
      </form>
    </div>
  </section>

  <!-- Section 3 : Notifications -->
  <NotificationPreferencesCard
    enabled={globalState.user?.notifyRecipeReviews ?? false}
  />

  <!-- Section 4 : Zone de danger -->
  <section class="card bg-base-100 shadow-xl">
    <div class="card-body">
      <h2 class="card-title mb-4 flex items-center gap-2">
        <TriangleAlert class="size-5" />
        Zone de danger
      </h2>

      <p class="mb-4 text-sm">
        Cette action est définitive. Vos recettes, avis et participations sont
        conservés ; votre compte, votre email et votre avatar sont supprimés.
      </p>

      <div class="card-actions justify-end">
        <button
          class="btn btn-outline btn-error"
          onclick={() => (showDeletionModal = true)}
        >
          <TriangleAlert class="size-4" />
          Supprimer mon compte
        </button>
      </div>
    </div>
  </section>
</div>

{#if showDeletionModal}
  <AccountDeletionModal
    isOpen={showDeletionModal}
    onClose={() => (showDeletionModal = false)}
  />
{/if}

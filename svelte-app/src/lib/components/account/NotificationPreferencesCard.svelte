<script lang="ts">
  import { Bell } from "@lucide/svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import {
    updateMailingOptOut,
    updateReviewNotifications,
  } from "$lib/services/pb-auth";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { allowWrite } from "$lib/utils/write-guard.svelte";

  interface Props {
    /**
     * Préférence portée par le record de session (`users.notifyRecipeReviews`).
     * Elle n'est lue qu'à l'initialisation : les changements suivants passent
     * par la sauvegarde immédiate du composant.
     */
    enabled?: boolean;
    /**
     * Opt-out des campagnes (`users.mailingOptOut`). Même contrat : valeur
     * initiale seulement, puis sauvegarde immédiate au geste.
     */
    mailingOptOut?: boolean;
  }

  let { enabled = false, mailingOptOut = false }: Props = $props();

  // svelte-ignore state_referenced_locally
  let reviews = $state(enabled);
  // svelte-ignore state_referenced_locally
  let optOut = $state(mailingOptOut);
  let savingReviews = $state(false);
  let savingOptOut = $state(false);

  function refreshSession(): void {
    globalState.refreshAuthAfterLogin().catch((error) => {
      console.error(
        "[NotificationPreferencesCard] Rafraîchissement de la session échoué:",
        error,
      );
    });
  }

  async function handleReviewsChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    if (savingReviews) return;

    // La garde parle avant toute mutation : le DOM a déjà basculé au clic,
    // on le remet sur la valeur persistée sans toucher à l'état local.
    if (!allowWrite()) {
      input.checked = reviews;
      return;
    }

    const next = input.checked;
    const previous = reviews;
    reviews = next;
    savingReviews = true;

    try {
      await toastService.track(updateReviewNotifications(next), {
        loading: "Enregistrement de la préférence...",
        success: next
          ? "Résumé quotidien activé"
          : "Résumé quotidien désactivé",
      });
    } catch (error) {
      // Le toast d'erreur est porté par `track` ; l'UI revient à la valeur
      // serveur connue.
      reviews = previous;
      console.error(
        "[NotificationPreferencesCard] Échec de l'enregistrement:",
        error,
      );
      return;
    } finally {
      savingReviews = false;
    }

    // Le SDK a réécrit `authStore.record` ; l'état global (snapshot `user`)
    // doit suivre. Un échec de rafraîchissement ne remet pas la préférence
    // en cause : l'écriture serveur a abouti.
    refreshSession();
  }

  async function handleOptOutChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    if (savingOptOut) return;

    if (!allowWrite()) {
      input.checked = optOut;
      return;
    }

    const next = input.checked;
    const previous = optOut;
    optOut = next;
    savingOptOut = true;

    try {
      await toastService.track(updateMailingOptOut(next), {
        loading: "Enregistrement de la préférence...",
        success: next
          ? "Emails d'information désactivés"
          : "Emails d'information activés",
      });
    } catch (error) {
      optOut = previous;
      console.error(
        "[NotificationPreferencesCard] Échec de l'enregistrement de l'opt-out:",
        error,
      );
      return;
    } finally {
      savingOptOut = false;
    }

    refreshSession();
  }
</script>

<section class="card bg-base-100 mb-6 shadow-xl">
  <div class="card-body">
    <h2 class="card-title mb-4 flex items-center gap-2">
      <Bell class="size-5" />
      Notifications
    </h2>

    <label class="flex cursor-pointer items-center gap-3">
      <input
        type="checkbox"
        class="toggle toggle-primary"
        data-role="notify-recipe-reviews"
        checked={reviews}
        disabled={savingReviews}
        aria-busy={savingReviews}
        onchange={handleReviewsChange}
      />
      <span>
        Recevoir un résumé quotidien quand quelqu'un laisse un avis sur mes
        recettes
      </span>
    </label>

    <label class="mt-3 flex cursor-pointer items-center gap-3">
      <input
        type="checkbox"
        class="toggle toggle-primary"
        data-role="mailing-opt-out"
        checked={optOut}
        disabled={savingOptOut}
        aria-busy={savingOptOut}
        onchange={handleOptOutChange}
      />
      <span>Ne pas recevoir les emails d'information de l'association</span>
    </label>
  </div>
</section>

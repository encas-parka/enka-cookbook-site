<script lang="ts">
  import { Bell } from "@lucide/svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { updateReviewNotifications } from "$lib/services/pb-auth";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { allowWrite } from "$lib/utils/write-guard.svelte";

  interface Props {
    /**
     * Préférence portée par le record de session (`users.notifyRecipeReviews`).
     * Elle n'est lue qu'à l'initialisation : les changements suivants passent
     * par la sauvegarde immédiate du composant.
     */
    enabled?: boolean;
  }

  let { enabled = false }: Props = $props();

  // svelte-ignore state_referenced_locally
  let preference = $state(enabled);
  let saving = $state(false);

  async function handleChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    if (saving) return;

    // La garde parle avant toute mutation : le DOM a déjà basculé au clic,
    // on le remet sur la valeur persistée sans toucher à l'état local.
    if (!allowWrite()) {
      input.checked = preference;
      return;
    }

    const next = input.checked;
    const previous = preference;
    preference = next;
    saving = true;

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
      preference = previous;
      console.error(
        "[NotificationPreferencesCard] Échec de l'enregistrement:",
        error,
      );
      return;
    } finally {
      saving = false;
    }

    // Le SDK a réécrit `authStore.record` ; l'état global (snapshot `user`)
    // doit suivre. Un échec de rafraîchissement ne remet pas la préférence
    // en cause : l'écriture serveur a abouti.
    globalState.refreshAuthAfterLogin().catch((error) => {
      console.error(
        "[NotificationPreferencesCard] Rafraîchissement de la session échoué:",
        error,
      );
    });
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
        checked={preference}
        disabled={saving}
        aria-busy={saving}
        onchange={handleChange}
      />
      <span>
        Recevoir un résumé quotidien quand quelqu'un laisse un avis sur mes
        recettes
      </span>
    </label>
  </div>
</section>

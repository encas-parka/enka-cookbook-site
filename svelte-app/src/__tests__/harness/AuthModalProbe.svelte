<!--
  Sonde de test pour le câblage App.svelte → AuthModal.
  Expose l'état des props dans le DOM et les deux intentions émises par la
  modale réelle (`onAuth_success`, fermeture). Aucune logique d'auth ici.
-->
<script lang="ts">
  let {
    isOpen = $bindable(false),
    showLogin = true,
    initialView = undefined,
    defaultEmail = "",
    cutover = false,
    expired = false,
    dismissible = true,
    onAuth_success = undefined,
    onContinueWithoutAccount = undefined,
  } = $props();
</script>

<div
  data-auth-probe
  data-open={String(isOpen)}
  data-show-login={String(showLogin)}
  data-initial-view={initialView ?? "none"}
  data-default-email={defaultEmail}
  data-cutover={String(cutover)}
  data-expired={String(expired)}
  data-dismissible={String(dismissible)}
>
  <button type="button" data-probe-close onclick={() => (isOpen = false)}>
    fermer
  </button>
  <button type="button" data-probe-success onclick={() => onAuth_success?.()}>
    succès
  </button>
  <button
    type="button"
    data-probe-continue
    onclick={() => onContinueWithoutAccount?.()}
  >
    continuer sans compte
  </button>
</div>

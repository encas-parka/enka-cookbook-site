<script lang="ts">
  import { CircleAlert } from "@lucide/svelte";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";

  interface Props {
    isOpen?: boolean;
    /** Email du compte qui a pris la main dans l'autre onglet. */
    externalEmail?: string | null;
    /** Charge la page à nouveau — l'identité externe devient la session. */
    onReload?: () => void;
    /** Quitte le profil (logout local, fonctionne hors-ligne). */
    onLogout?: () => void | Promise<void>;
  }

  let {
    isOpen = $bindable(false),
    externalEmail = null,
    onReload = () => {},
    onLogout = () => {},
  }: Props = $props();

  // Modale impérative : aucun chemin de fermeture — l'utilisateur tranche
  // entre recharger et se déconnecter (ADR 0011 — superviseur unique).
  function ignoreClose(): void {}
</script>

<ModalContainer {isOpen} onClose={ignoreClose} maxWidth="sm">
  <ModalHeader
    title="Compte changé"
    onClose={ignoreClose}
    dismissible={false}
    showBackButton={false}
  />

  <ModalContent>
    <div class="space-y-4 py-4">
      <div role="alert" class="alert alert-warning max-md:alert-vertical">
        <CircleAlert class="h-6 w-6 shrink-0 stroke-current" />
        <span>
          {#if externalEmail}
            Un autre compte ({externalEmail}) s'est connecté dans un autre
            onglet.
          {:else}
            Un autre compte s'est connecté dans un autre onglet.
          {/if}
          Rechargez la page pour continuer avec ce compte, ou déconnectez-vous.
        </span>
      </div>

      <p class="text-base-content/70 text-sm">
        Les données affichées restent celles de votre session actuelle tant que
        vous n'avez pas choisi.
      </p>
    </div>
  </ModalContent>

  <ModalFooter>
    <button type="button" class="btn btn-primary" onclick={onReload}>
      Recharger
    </button>
    <button
      type="button"
      class="btn btn-ghost"
      onclick={() => {
        void onLogout();
      }}
    >
      Se déconnecter
    </button>
  </ModalFooter>
</ModalContainer>

<script lang="ts">
  import { untrack } from "svelte";
  import {
    fetchTeamPagePreview,
    TeamPagePreviewError,
  } from "$lib/services/pb-team-pages";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";

  interface Props {
    isOpen: boolean;
    slug: string | null;
    onClose: () => void;
  }

  let { isOpen, slug, onClose }: Props = $props();

  let loading = $state(false);
  let html = $state<string | null>(null);
  let error = $state<string | null>(null);
  /** Jeton de chargement : une réponse d'un aperçu précédent est ignorée. */
  let loadToken = 0;

  // L'aperçu lit toujours l'état enregistré côté serveur : aucun état local du
  // formulaire n'est envoyé. Le HTML est posé en `srcdoc` d'une iframe sandbox
  // sans `allow-scripts` (pas d'onglet blob).
  $effect(() => {
    const open = isOpen;
    const currentSlug = slug;
    if (!open || !currentSlug) {
      untrack(() => {
        loadToken += 1;
        loading = false;
        html = null;
        error = null;
      });
      return;
    }

    const token = ++loadToken;
    untrack(() => {
      loading = true;
      html = null;
      error = null;
      void fetchTeamPagePreview(currentSlug)
        .then((text) => {
          if (token !== loadToken) return;
          html = text;
        })
        .catch((err: unknown) => {
          if (token !== loadToken) return;
          html = null;
          error =
            err instanceof TeamPagePreviewError
              ? err.message
              : "Impossible de charger l'aperçu de la page publique.";
        })
        .finally(() => {
          if (token === loadToken) loading = false;
        });
    });
  });
</script>

<ModalContainer {isOpen} {onClose} maxWidth="xl">
  <ModalHeader title="Aperçu de la page publique" {onClose} />
  <ModalContent>
    {#if loading}
      <div
        class="flex items-center justify-center gap-2 p-6 text-sm opacity-70"
        role="status"
      >
        <span class="loading loading-sm loading-spinner"></span>
        Chargement de l'aperçu...
      </div>
    {:else if error}
      <div
        class="alert alert-soft alert-error"
        role="alert"
        data-role="preview-error"
      >
        {error}
      </div>
    {:else if html !== null}
      <iframe
        class="border-line rounded-box h-[70vh] w-full border"
        title="Aperçu de la page publique"
        sandbox="allow-same-origin"
        srcdoc={html}
        data-role="preview-frame"
      ></iframe>
    {/if}
  </ModalContent>
  <ModalFooter>
    <button class="btn btn-ghost" onclick={onClose}>Fermer</button>
  </ModalFooter>
</ModalContainer>

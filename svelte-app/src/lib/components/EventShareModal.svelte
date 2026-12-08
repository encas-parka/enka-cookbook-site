<script lang="ts">
  import { eventShareStore } from "$lib/stores/EventShareStore.svelte";
  import { getOrEnsureShareLinks } from "$lib/services/pb-invitations";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ShareLinkBlock from "$lib/components/ShareLinkBlock.svelte";

  /**
   * Modale d'invitation partagée, montée une fois par `EventLayout`.
   *
   * Elle s'ouvre depuis le slot de barre (`eventShareStore.openModal`) et
   * récupère le lien à l'ouverture : `getOrEnsureShareLinks` est une écriture
   * (il crée le lien de l'événement s'il manque), d'où la garde `canEdit` en
   * amont dans le store. Aucune régénération ici : il n'existe pas de surface
   * active pour cela.
   */
  let links = $state<string[]>([]);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let wasOpen = false;
  let requestToken = 0;

  $effect(() => {
    const open = eventShareStore.open;
    if (open && !wasOpen) void load();
    wasOpen = open;
  });

  async function load(): Promise<void> {
    const eventId = eventShareStore.eventId;
    const userId = eventShareStore.userId;
    if (!eventId || !userId) return;
    const token = ++requestToken;
    loading = true;
    error = null;
    links = [];
    try {
      const result = await getOrEnsureShareLinks(eventId, userId);
      if (token !== requestToken || eventShareStore.eventId !== eventId) return;
      links = result;
    } catch {
      if (token !== requestToken || eventShareStore.eventId !== eventId) return;
      error =
        "Impossible de récupérer le lien de partage. Réessayez en rouvrant cette fenêtre.";
    } finally {
      if (token === requestToken) loading = false;
    }
  }

  function close() {
    eventShareStore.closeModal();
  }
</script>

<ModalContainer isOpen={eventShareStore.open} onClose={close} maxWidth="md">
  <ModalHeader title="Inviter" onClose={close} />
  <ModalContent>
    <ShareLinkBlock
      {links}
      status={loading ? "loading" : error ? "error" : "ready"}
      errorMessage={error ?? undefined}
    />
  </ModalContent>
</ModalContainer>

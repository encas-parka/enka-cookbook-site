<script lang="ts">
  import { onMount } from "svelte";
  import { Clock, FileText, Plus } from "@lucide/svelte";
  import { tooltip } from "$lib/attachments/tooltip.svelte";
  import { formatDateRelativeShort } from "@/lib/utils/date-helpers";
  import type { Teamdocs } from "$lib/types/pb";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
  import { documentsSeen } from "$lib/documents/seen.svelte";
  import { documentsAccess } from "$lib/documents/documents-access.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";

  interface Props {
    eventId: string;
    tag: string;
    tagLabel: string;
    canEdit: boolean;
  }

  let { eventId, tag, tagLabel, canEdit }: Props = $props();

  const docs = $derived(teamdocsStore.getEventDocumentsByTag(eventId, tag));

  // Tri par date de modification (plus récent d'abord). Pas de plafond :
  // la rangée défile horizontalement.
  const sortedDocs = $derived(
    [...docs].sort(
      (a, b) =>
        new Date(b.updated || 0).getTime() - new Date(a.updated || 0).getTime(),
    ),
  );

  const eventDocCount = $derived(
    teamdocsStore.getEventDocuments(eventId).length,
  );
  // Convention des cartes dashboard : spinner seulement sans document en
  // cache et sans verdict de passe ; l'état vide attend une passe tranchée.
  const isLoading = $derived(
    sortedDocs.length === 0 && teamdocsStore.syncFailed === null,
  );
  // Un lecteur sans document de page ni document d'event n'a rien à voir ici.
  const isSilent = $derived(
    !canEdit && sortedDocs.length === 0 && eventDocCount === 0,
  );

  // Le même store pilote le point ici, dans le rail et dans le panneau :
  // marquer « vu » depuis une surface efface les autres sans remontage.
  const hasUnread = $derived(
    sortedDocs.some((doc) =>
      documentsSeen.isUnread(doc, globalState.userId || ""),
    ),
  );
  let fadeStart = $state(false);
  let fadeEnd = $state(false);
  let offscreen = $state(false);

  function markSeen(doc: Teamdocs): void {
    documentsSeen.markSeen(doc, globalState.userId || "");
  }

  function isUnread(doc: Teamdocs): boolean {
    return documentsSeen.isUnread(doc, globalState.userId || "");
  }

  // Une seule inscription active : le dock et le rail lisent ce contexte.
  // Le cleanup est gardé par jeton dans le store (démontage tardif sans effet).
  $effect(() => documentsAccess.register({ eventId, tag, tagLabel, canEdit }));

  // Rail desktop : seulement quand la rangée est sortie du viewport.
  function trackVisibility(node: HTMLElement) {
    if (typeof IntersectionObserver === "undefined") return {};
    const observer = new IntersectionObserver((entries) => {
      offscreen = !entries[0]?.isIntersecting;
    });
    observer.observe(node);
    return {
      destroy() {
        observer.disconnect();
        offscreen = false;
      },
    };
  }

  // Fondu aux bords uniquement si la rangée déborde ; la mesure suit le scroll
  // et les changements de largeur, sans overlay quand tout tient.
  function trackOverflow(
    node: HTMLElement,
    report: (edges: { start: boolean; end: boolean }) => void,
  ) {
    const measure = () => {
      const max = node.scrollWidth - node.clientWidth;
      report({
        start: max > 1 && node.scrollLeft > 1,
        end: max > 1 && node.scrollLeft < max - 1,
      });
    };
    measure();
    node.addEventListener("scroll", measure, { passive: true });
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(measure);
    observer?.observe(node);
    // Les chips peuvent arriver après le montage (realtime) : la largeur du
    // conteneur ne bouge pas, mais son contenu peut commencer à déborder.
    const mutations =
      typeof MutationObserver === "undefined"
        ? null
        : new MutationObserver(measure);
    mutations?.observe(node, { childList: true });
    return {
      destroy() {
        node.removeEventListener("scroll", measure);
        observer?.disconnect();
        mutations?.disconnect();
      },
    };
  }
</script>

{#if !isSilent}
  <div
    use:trackVisibility
    class="border-line bg-base-100 drop-shadow-accent flex items-center gap-3 rounded-lg border px-3 py-2 drop-shadow-xs"
    role="group"
    aria-label={`Documents ${tagLabel}`}
  >
    <div class="relative flex min-w-0 flex-1 items-center">
      {#if sortedDocs.length > 0}
        <div
          class="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto"
          use:trackOverflow={(edges) => {
            fadeStart = edges.start;
            fadeEnd = edges.end;
          }}
        >
          {#each sortedDocs as doc (doc.id)}
            <a
              class="hover:bg-base-200 border-primary/40 flex shrink-0 items-center gap-2 rounded-lg border px-2 py-1 text-sm transition-colors"
              data-doc-id={doc.id}
              href={`/event/${eventId}/document/${doc.id}`}
              onclick={(event) => {
                event.preventDefault();
                markSeen(doc);
                documentsAccess.select(doc.id);
                documentsAccess.open();
              }}
            >
              <FileText class="text-primary  shrink-0" />
              <span class="max-w-40 truncate font-medium">{doc.title}</span>
              {#if isUnread(doc)}
                <span
                  class="bg-accent size-1.5 shrink-0 rounded-full"
                  aria-hidden="true"
                ></span>
                <span class="sr-only">Modifié depuis votre dernière visite</span
                >
              {/if}
              <span
                class="text-base-content/60 inline-flex shrink-0 items-center gap-1 text-xs"
              >
                <Clock class="size-3 shrink-0" />
                <span>{formatDateRelativeShort(doc.updated)}</span>
              </span>
            </a>
          {/each}
        </div>
        {#if fadeStart}
          <span
            class="from-base-100 pointer-events-none absolute inset-y-0 start-0 w-6 bg-linear-to-r to-transparent"
            aria-hidden="true"
          ></span>
        {/if}
        {#if fadeEnd}
          <span
            class="from-base-100 pointer-events-none absolute inset-y-0 end-0 w-6 bg-linear-to-l to-transparent"
            aria-hidden="true"
          ></span>
        {/if}
      {:else if isLoading}
        <div
          class="flex items-center gap-2"
          role="status"
          aria-label="Chargement des documents"
        >
          <span class="loading loading-spinner loading-sm"></span>
        </div>
      {:else if teamdocsStore.syncFailed === true}
        <RetryNotice
          message="Impossible de charger les documents."
          retrying={teamdocsStore.loading}
          onRetry={() => teamdocsStore.retry()}
        />
      {:else}
        <div
          class="text-base-content/60 flex items-center text-sm"
          data-state="empty"
        >
          <FileText class="me-2 inline" /> <span> Aucun document lié</span>
        </div>
      {/if}
    </div>

    <div class="flex shrink-0 items-center gap-2">
      {#if eventDocCount > 0}
        <a
          class="btn btn-soft btn-sm shrink-0"
          href={`/event/${eventId}/documents`}
          aria-label={`Voir les ${eventDocCount} documents de l'événement`}
        >
          <span class="hidden sm:inline">Tout voir</span>
          <span class="badge badge-sm">{eventDocCount}</span>
        </a>
      {/if}
      {#if canEdit}
        <button
          type="button"
          class="btn btn-soft btn-primary border-primary/30 btn-sm shrink-0"
          data-action="create-document"
          aria-label={`Nouveau document ${tagLabel}`}
          onclick={() => void documentsAccess.startCreate()}
        >
          <Plus class="size-3 shrink-0" />
          <span class="hidden sm:inline">Nouveau</span>
        </button>
      {/if}
    </div>
  </div>

  {#if sortedDocs.length > 0 && offscreen}
    <button
      type="button"
      class="border-line bg-base-100 indicator fixed top-1/3 right-0 z-30 hidden rounded-l-lg border border-e-0 px-2 py-2 shadow-md hover:cursor-pointer lg:flex"
      aria-label={`Ouvrir les documents ${tagLabel}`}
      {@attach tooltip({ text: `Documents ${tagLabel}`, placement: "left" })}
      onclick={() => documentsAccess.open()}
    >
      <FileText class="text-primary size-5 shrink-0" />
      <span class="indicator-item indicator-start badge badge-xs badge-primary">
        {sortedDocs.length}
      </span>
      {#if hasUnread}
        <span class="bg-accent size-1.5 rounded-full" aria-hidden="true"></span>
      {/if}
    </button>
  {/if}
{/if}

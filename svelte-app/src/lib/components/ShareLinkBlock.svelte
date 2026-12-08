<script lang="ts">
  import { Copy, Share2 } from "@lucide/svelte";
  import { copyLink, shareLink } from "$lib/utils/share-utils";

  /**
   * Bloc « lien de partage » partagé par la modale d'invitation et le fieldset
   * des réglages d'édition : une seule implémentation de l'explication, du
   * rendu des liens, de la copie et du partage.
   *
   * L'appelant possède le chargement (réseau) et le transmet via `status` ;
   * `ready` avec une liste vide affiche `emptyMessage`.
   */
  interface Props {
    /** Identifiants de liens (`share_links`) actifs. */
    links: string[];
    /** État de la récupération réseau, portée par l'appelant. */
    status?: "ready" | "loading" | "error";
    emptyMessage?: string;
    errorMessage?: string;
    shareTitle?: string;
    shareText?: string;
  }

  let {
    links,
    status = "ready",
    emptyMessage = "Lien de partage indisponible — réessayez en rouvrant cette page.",
    errorMessage = "Impossible de récupérer le lien de partage.",
    shareTitle = "Invitation à un événement",
    shareText,
  }: Props = $props();

  const url = (linkId: string) => `${window.location.origin}/join/${linkId}`;
</script>

<div class="alert alert-info alert-soft">
  <div class="text-sm">
    <p>
      Le lien d'invitation permet de rejoindre l'événement et d'accéder à ces
      pages. Partagez-le avec des personnes que vous souhaitez inviter à
      collaborer sur l'organisation de la cantine.
    </p>
  </div>
</div>

{#if status === "loading"}
  <div class="text-base-content/70 mt-4 flex items-center gap-2 text-sm">
    <span class="loading loading-spinner loading-sm"></span>
    Chargement du lien…
  </div>
{:else if status === "error"}
  <div class="alert alert-error alert-soft mt-4 text-sm" role="alert">
    {errorMessage}
  </div>
{:else if links.length > 0}
  <div class="mt-4 space-y-2">
    {#each links as linkId (linkId)}
      <div
        class="bg-info/10 ring-info flex items-center justify-between gap-2 rounded-md p-2 ring-2"
      >
        <div class="text-base-content flex-1 overflow-auto font-mono text-sm">
          {url(linkId)}
        </div>
        <div class="flex shrink-0 gap-2">
          <button
            type="button"
            class="btn btn-info btn-sm"
            aria-label="Copier"
            title="Copier le lien"
            onclick={() => void copyLink(url(linkId))}
          >
            <Copy class="h-4 w-4" />
          </button>
          <button
            type="button"
            class="btn btn-info btn-sm"
            aria-label="Partager"
            title="Partager le lien"
            onclick={() =>
              void shareLink(url(linkId), {
                title: shareTitle,
                text: shareText,
              })}
          >
            <Share2 class="h-4 w-4" />
          </button>
        </div>
      </div>
    {/each}
  </div>
{:else}
  <p class="text-base-content/50 mt-2 py-4 text-sm italic">
    {emptyMessage}
  </p>
{/if}

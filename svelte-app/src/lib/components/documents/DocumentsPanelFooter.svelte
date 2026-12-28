<script lang="ts">
  /**
   * Pied d'actions du panneau documents, partagé par le panneau desktop et la
   * modale mobile. En aperçu : Nouveau à gauche, Éditer à droite. En édition :
   * les actions enregistrées par `DocumentPanelEditor` (Annuler / Enregistrer,
   * garde et état de sauvegarde portés par l'éditeur) — une seule surface,
   * sans doublon de barre dans le corps.
   */
  import { Plus, Pencil, Save, XCircle } from "@lucide/svelte";
  import { documentsAccess } from "$lib/documents/documents-access.svelte";

  interface Props {
    /** `ModalFooter` porte déjà bordure et padding en plein écran. */
    bare?: boolean;
  }

  let { bare = false }: Props = $props();

  const config = $derived(documentsAccess.config);
  const selected = $derived(documentsAccess.selectedDoc);
  const actions = $derived(documentsAccess.editActions);
  const rootClass = $derived(
    bare
      ? "flex shrink-0 flex-wrap items-center gap-2"
      : "border-line flex shrink-0 flex-wrap items-center gap-2 border-t px-4 py-3",
  );
</script>

{#if config}
  <div class={rootClass}>
    {#if actions}
      <div class="ms-auto flex items-center gap-2">
        <button
          class="btn btn-ghost btn-sm"
          data-action="editor-cancel"
          onclick={actions.onCancel}
        >
          <XCircle class="h-4 w-4" /> Annuler
        </button>
        <button
          class="btn btn-primary btn-sm"
          data-action="editor-save"
          onclick={actions.onSave}
          disabled={!actions.valid || !actions.dirty || actions.saving}
        >
          {#if actions.saving}
            <span class="loading loading-sm loading-spinner"></span>
          {:else}
            <Save class="h-4 w-4" />
          {/if}
          Enregistrer
        </button>
      </div>
    {:else}
      {#if config.canEdit}
        <a
          class="btn btn-primary btn-sm"
          data-action="panel-create"
          href={`/event/${config.eventId}/document/create?tag=${config.tag}`}
        >
          <Plus class="size-4 shrink-0" />
          Nouveau
        </a>
      {/if}
      {#if selected && config.canEdit}
        <div class="ml-auto flex items-center gap-2">
          <button
            type="button"
            class="btn btn-outline btn-sm"
            data-action="panel-edit"
            onclick={() => documentsAccess.startEdit(selected!.id)}
          >
            <Pencil class="size-4 shrink-0" />
            Éditer
          </button>
        </div>
      {/if}
    {/if}
  </div>
{/if}

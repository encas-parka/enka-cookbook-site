<script lang="ts">
  /**
   * Sélecteur « Lier aux pages » partagé entre la page d'édition événement et
   * l'éditeur du tiroir. Aucune logique de route ni de session : le champ est
   * bindable, l'hôte possède le brouillon.
   */
  import { PAGE_TAGS, PAGE_TAG_LABELS } from "$lib/documents/page-tags";

  interface Props {
    tags: string[];
  }

  let { tags = $bindable() }: Props = $props();
</script>

<fieldset class="fieldset">
  <legend class="fieldset-legend">Lier aux pages</legend>
  <div class="flex flex-wrap gap-2">
    {#each PAGE_TAGS as tag (tag)}
      <button
        type="button"
        class="btn btn-sm {tags.includes(tag) ? 'btn-primary' : 'btn-outline'}"
        onclick={() => {
          if (tags.includes(tag)) {
            tags = tags.filter((t) => t !== tag);
          } else {
            tags = [...tags, tag];
          }
        }}
      >
        {PAGE_TAG_LABELS[tag]}
      </button>
    {/each}
  </div>
  <p class="text-base-content/60 text-xs">
    Sélectionnez les pages où ce document apparaîtra
  </p>
</fieldset>

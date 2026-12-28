<script lang="ts">
  /**
   * Sélecteur « Lier aux pages » partagé entre la page d'édition événement et
   * l'éditeur du panneau. Aucune logique de route ni de session : le champ est
   * bindable, l'hôte possède le brouillon.
   */
  import { PAGE_TAGS, PAGE_TAG_LABELS } from "$lib/documents/page-tags";
  import { rovingTabindex } from "$lib/attachments/rovingTabindex.svelte";
  import CheckboxBadge from "$lib/components/ui/CheckboxBadge.svelte";

  interface Props {
    tags: string[];
  }

  let { tags = $bindable() }: Props = $props();

  function toggleTag(tag: string) {
    if (tags.includes(tag)) {
      tags = tags.filter((t) => t !== tag);
    } else {
      tags = [...tags, tag];
    }
  }
</script>

<fieldset class="fieldset">
  <legend class="fieldset-legend">Lier aux pages</legend>
  <div
    class="flex flex-wrap gap-2"
    role="group"
    aria-label="Lier aux pages"
    {@attach rovingTabindex()}
  >
    {#each PAGE_TAGS as tag (tag)}
      <CheckboxBadge
        checked={tags.includes(tag)}
        label={PAGE_TAG_LABELS[tag]}
        value={tag}
        color="primary"
        rovingItem={true}
        onchange={() => toggleTag(tag)}
      />
    {/each}
  </div>
  <p class="text-base-content/60 text-xs">
    Sélectionnez les pages où ce document apparaîtra
  </p>
</fieldset>

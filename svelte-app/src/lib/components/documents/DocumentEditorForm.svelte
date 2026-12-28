<script lang="ts">
  import type { Snippet } from "svelte";
  import MarkdownEditorAdvanced from "$lib/components/MarkdownEditorAdvanced.svelte";

  /**
   * Formulaire d'édition d'un document : titre puis éditeur markdown.
   * Purement présentationnel — ni route, ni session, ni tags, ni mode. Le
   * point d'insertion `between` garde l'ordre propre à chaque page (le
   * sélecteur de tags événement se trouve entre le titre et l'éditeur).
   */
  interface Props {
    title: string;
    content: string;
    contentError: string | null;
    canEdit: boolean;
    maxLength: number;
    titleMaxLength?: number;
    /** Transmis à la surface Tiptap (le panneau utilise une surface compacte). */
    contentClass?: string;
    between?: Snippet;
  }

  let {
    title = $bindable(),
    content = $bindable(),
    contentError,
    canEdit,
    maxLength,
    titleMaxLength = 50,
    contentClass,
    between,
  }: Props = $props();
</script>

<fieldset class="fieldset flex">
  <label class="input w-full">
    <span class="label">Nom</span>
    <input
      type="text"
      bind:value={title}
      placeholder="Titre du document"
      disabled={!canEdit}
      maxlength={titleMaxLength}
      required
    />
  </label>
</fieldset>

{@render between?.()}

<fieldset class="fieldset">
  <MarkdownEditorAdvanced
    bind:value={content}
    placeholder="Commencez à rédiger votre document..."
    {maxLength}
    {contentClass}
    error={contentError ?? undefined}
  />
</fieldset>

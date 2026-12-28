<script lang="ts">
  /**
   * Bascule Lire / Éditer d'un document : un `btn-group` de `btn-sm`, posé en
   * haut à droite de la surface (toolbar de l'éditeur ou rangée du titre de
   * l'aperçu). Les deux boutons portent `data-roving-item` pour entrer dans le
   * roving tabindex de la toolbar qui les contient.
   */
  import { BookOpen, Pencil } from "@lucide/svelte";

  interface Props {
    mode: "read" | "edit";
    canEdit: boolean;
    disabledReason?: string;
    onRead: () => void;
    onEdit: () => void;
  }

  let { mode, canEdit, disabledReason = "", onRead, onEdit }: Props = $props();
</script>

<div class="join" role="group" aria-label="Mode du document">
  <button
    type="button"
    data-roving-item
    class={["btn btn-sm join-item gap-1", { "btn-active": mode === "read" }]}
    aria-pressed={mode === "read"}
    onclick={onRead}
  >
    <BookOpen class="size-4" aria-hidden="true" />
    <span>Lire</span>
  </button>
  <button
    type="button"
    data-roving-item
    class={["btn btn-sm join-item gap-1", { "btn-active": mode === "edit" }]}
    aria-pressed={mode === "edit"}
    disabled={!canEdit}
    aria-label={disabledReason
      ? `Édition indisponible : ${disabledReason}`
      : "Éditer le document"}
    title={disabledReason || undefined}
    onclick={onEdit}
  >
    <Pencil class="size-4" aria-hidden="true" />
    <span>Éditer</span>
  </button>
</div>

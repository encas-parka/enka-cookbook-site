<script lang="ts">
  import { Bookmark } from "@lucide/svelte";
  import { tooltip } from "$lib/attachments/tooltip.svelte";
  import { favoritesStore } from "$lib/stores/FavoritesStore.svelte";

  /**
   * Bouton favori de la fiche recette — une seule implémentation, deux
   * montages : dans le contenu (visible ≥ 1024 px) et dans la barre d'actions
   * mobile (`dockIcon`, visible sous le seuil). Les deux instances lisent le
   * même store : l'état et l'écriture ne divergent jamais.
   */
  interface Props {
    /** Recette ciblée ; sans identifiant, le bouton reste inerte. */
    recipeId?: string | null;
    /** Marqueur d'icône de la barre (`data-dock-icon`) : carré 44 px. */
    dockIcon?: boolean;
    /** Classes de contexte, ajoutées au chrome de base du bouton. */
    class?: string;
  }

  let {
    recipeId = null,
    dockIcon = false,
    class: className = "",
  }: Props = $props();

  const isFavorite = $derived(recipeId ? favoritesStore.has(recipeId) : false);
  const label = $derived(
    isFavorite ? "Retirer des favoris" : "Ajouter aux favoris",
  );
</script>

<button
  type="button"
  class={[
    `btn btn-ghost max-md:btn-circle btn-sm shrink-0 print:hidden ${className}`,
    { "text-primary": isFavorite },
  ]}
  data-role="favorite-toggle"
  data-dock-icon={dockIcon ? "" : undefined}
  aria-label={label}
  aria-pressed={isFavorite}
  title={dockIcon ? undefined : label}
  {@attach dockIcon && tooltip({ text: label, placement: "top" })}
  onclick={() => {
    if (recipeId) void favoritesStore.toggle(recipeId);
  }}
>
  <Bookmark
    size={20}
    class={isFavorite ? "fill-current" : ""}
    aria-hidden="true"
  />
  <span class="max-md:hidden">{label}</span>
</button>

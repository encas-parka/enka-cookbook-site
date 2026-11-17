<!--
  PROTOTYPE — barre d'actions au-dessus des listes (jetable).

  Maquette consolidée après arbitrage :
    - recherche promue dans la barre pour les deux listes, retirée du leftPanel
      pour le matériel ;
    - tri : select custom popover en desktop (icône par option, coche active),
      select natif + flèche join en mobile ;
    - slot contextuel à droite : portée des recettes (liens join) ou ajout de
      matériel ; aucun bouton « créer une recette » ici ;
    - filtres actifs supprimables en dernière ligne, en remplacement des
      read-only ; le compteur de résultats reste hors de la barre ;
    - aucune carte ni header de page autour de la barre : rangée nue.

  Aucune donnée réelle, aucune écriture. À supprimer après arbitrage.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { searchParams } from "$lib/router";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import ActionBarScene from "$lib/prototype/action-bar/ActionBarScene.svelte";
  import ActionBarSwitcher from "$lib/prototype/action-bar/ActionBarSwitcher.svelte";
  import type { Context } from "$lib/prototype/action-bar/fixtures";

  const context = $derived(
    searchParams.get("context") === "materiel"
      ? ("materiel" as const)
      : ("recipes" as const),
  );

  onMount(() => {
    navBarStore.setConfig({ title: "Prototype · barre d'actions" });
  });
</script>

<div class="mx-auto max-w-7xl px-4 py-6 pb-32">
  <header class="mb-6 space-y-2">
    <div class="flex flex-wrap items-center gap-2">
      <span class="badge badge-primary badge-sm">PROTOTYPE</span>
      <h1>Barre d'actions au-dessus des listes</h1>
    </div>
    <p class="text-base-content/70 max-w-3xl text-sm">
      Une rangée d'outils nue : recherche, tri, action contextuelle à droite,
      puis filtres actifs supprimables. Les facettes restent dans le
      <code>leftPanel</code> ; la barre ne les expose pas.
    </p>
    <p class="text-base-content/50 text-xs">
      Chrome fixe : données et lignes de liste. Évalué : la barre, le select de
      tri desktop/mobile, le slot contextuel et la ligne de filtres actifs.
    </p>
  </header>

  {#key context}
    <ActionBarScene {context} />
  {/key}
</div>

{#if import.meta.env.DEV}
  <ActionBarSwitcher {context} />
{/if}

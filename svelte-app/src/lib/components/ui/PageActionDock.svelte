<script lang="ts">
  import { tick } from "svelte";
  import { Search } from "@lucide/svelte";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { panelTriggerStore } from "$lib/stores/PanelTriggerStore.svelte";
  import ListSearchInput from "./ListSearchInput.svelte";

  /**
   * Barre d'actions mobile (chrome bas), montée par la coquille `App.svelte`
   * à la racine du conteneur.
   *
   * Deux sources, dans cet ordre : le déclencheur de panneau enregistré par
   * `LeftPanel` (à gauche) et le snippet d'actions de la navbar (à droite).
   * La barre lit `navBarStore.dockActions`, qui applique le repli sur `actions`
   * et la garde anti-périmé ; le header, lui, lit `navBarStore.actions`.
   *
   * Rendu : aucune source → rien ; panneau seul → déclencheur compact ;
   * action(s) → barre pleine largeur (une action `flex:1` remplit, plusieurs
   * se partagent la largeur, sans comptage JS).
   *
   * Slot de recherche : la barre rend le magnifier et gère la révélation ; la
   * ligne d'input flotte au-dessus de la barre (jamais dans le `fixed` de la
   * barre, donc `--dock-h` ne bouge pas). Échap referme et rend le focus au
   * magnifier ; l'effacement reste celui de `ListSearchInput`.
   */
  const actions = $derived(navBarStore.dockActions);
  const trigger = $derived(panelTriggerStore.trigger);
  const search = $derived(navBarStore.dockSearch);
  const compact = $derived(navBarStore.dockMode === "compact");
  const panelOnly = $derived(!!trigger && !actions && !search);
  const visible = $derived(!!trigger || !!actions || !!search);

  let triggerButton = $state<HTMLButtonElement | null>(null);
  let searchButton = $state<HTMLButtonElement | null>(null);
  let searchRow = $state<HTMLDivElement | null>(null);
  let searchRevealed = $state(false);

  function toggleSearch() {
    searchRevealed = !searchRevealed;
    if (!searchRevealed) return;
    tick().then(() =>
      searchRow?.querySelector<HTMLInputElement>("input")?.focus(),
    );
  }

  function closeSearch() {
    searchRevealed = false;
    searchButton?.focus();
  }

  function onSearchKeydown(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    closeSearch();
  }

  // Refermer la recherche révélée dès qu'on change de page (même de
  // recherche à recherche : le transitoire `undefined` du store peut tomber
  // dans le même flush que le nouveau slot) ou quand le slot disparaît.
  let lastPath = navBarStore.currentPath;
  $effect(() => {
    const path = navBarStore.currentPath;
    const navigated = path !== lastPath;
    lastPath = path;
    if (navigated || !navBarStore.dockSearch) searchRevealed = false;
  });

  // Expose l'élément rendu au store : `LeftPanel` y rend le focus à la
  // fermeture du panneau. Ré-posé si le déclencheur enregistré est remplacé.
  $effect(() => {
    if (!panelTriggerStore.trigger) return;
    panelTriggerStore.setElement(triggerButton);
    return () => panelTriggerStore.clearElement(triggerButton);
  });
</script>

{#if visible}
  {#if search && searchRevealed}
    <div
      bind:this={searchRow}
      id="page-action-dock-search"
      class="page-action-dock__search bg-base-100 fixed inset-x-0 z-40 px-2 py-2 shadow-md lg:hidden print:hidden"
    >
      <ListSearchInput
        value={search.value()}
        onInput={search.onInput}
        placeholder={search.placeholder}
        ariaLabel={search.ariaLabel ?? search.placeholder}
        onKeydown={onSearchKeydown}
      />
    </div>
  {/if}

  <div
    class="page-action-dock border-base-300 bg-base-100 fixed inset-x-0 bottom-0 z-40 flex items-stretch gap-2 border-t px-2 pt-2 lg:hidden print:hidden"
    class:page-action-dock--panel={panelOnly}
    class:page-action-dock--compact={compact}
    role="toolbar"
    aria-label="Actions de la page"
  >
    {#if trigger}
      {@const Icon = trigger.icon}
      <div class="page-action-dock__panel">
        <button
          bind:this={triggerButton}
          type="button"
          class="btn btn-ghost"
          aria-label={trigger.label}
          onclick={trigger.onOpen}
        >
          <Icon class="size-5 shrink-0" />
          <span class="page-action-dock__label">{trigger.label}</span>
        </button>
      </div>
    {/if}

    {#if search}
      <button
        bind:this={searchButton}
        type="button"
        class="btn btn-ghost"
        data-dock-icon
        aria-label={search.ariaLabel ?? "Rechercher"}
        aria-expanded={searchRevealed}
        aria-controls={searchRevealed ? "page-action-dock-search" : undefined}
        onclick={toggleSearch}
      >
        <Search class="size-5 shrink-0" />
      </button>
    {/if}

    {#if actions}
      <div class="page-action-dock__actions">
        {@render actions()}
      </div>
    {/if}
  </div>
{/if}

<style>
  /* Zone sûre iOS : la hauteur publiée par `--dock-h` (app.css) la comprend
     déjà ; ici seule la respiration interne de la barre l'ajoute. */
  .page-action-dock {
    padding-bottom: calc(0.5rem + env(safe-area-inset-bottom));
  }

  /* Ligne de recherche révélée : sœur `fixed` de la barre, posée juste
     au-dessus. Elle lit `--dock-h` (déjà 4rem + zone sûre) et n'ajoute aucune
     hauteur réservée. */
  .page-action-dock__search {
    bottom: calc(var(--dock-h));
  }

  /* Panneau seul : déclencheur compact ancré à gauche, pas de barre pleine
     largeur (un item unique se lirait comme un CTA primaire). */
  .page-action-dock--panel {
    inset-inline-end: auto;
    width: fit-content;
  }

  /* Pilule compacte : largeur du contenu, ancrée à gauche — jamais la barre
     pleine largeur ni son filet supérieur. La hauteur interne (et donc
     `--dock-h`, fixe à 4rem + zone sûre) ne bouge pas. */
  .page-action-dock--compact {
    inset-inline-end: auto;
    width: fit-content;
    border-top-width: 0;
    border-radius: 9999px;
    background-color: var(--color-base-100);
    box-shadow: 0 2px 10px -2px rgb(0 0 0 / 0.25);
  }

  /* En compact, rien ne s'étire : chaque item prend sa taille de contenu. */
  .page-action-dock--compact .page-action-dock__actions,
  .page-action-dock--compact .page-action-dock__actions > :global(*),
  .page-action-dock--compact .page-action-dock__actions :global(.btn),
  .page-action-dock--compact .page-action-dock__actions :global(.dropdown) {
    flex: 0 0 auto;
  }

  /* Le déclencheur de panneau est une icône nommée dans les deux modes de la
     barre (barre pleine largeur comme pilule compacte) : libellé masqué au
     visuel, nom accessible conservé par `aria-label`. Variante panneau seul
     exceptée : là le libellé est la seule matière de la pilule. */
  .page-action-dock:not(.page-action-dock--panel) .page-action-dock__label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .page-action-dock__panel {
    display: flex;
    flex: 0 0 auto;
    align-items: stretch;
  }

  /* Séparation visuelle panneau ↔ actions, seulement quand les deux existent. */
  .page-action-dock__panel:not(:only-child) {
    border-inline-end: 1px solid var(--color-base-300);
    padding-inline-end: 0.5rem;
  }

  .page-action-dock__actions {
    display: flex;
    flex: 1 1 0%;
    min-width: 0;
    align-items: stretch;
    gap: 0.5rem;
  }

  /* Le snippet enveloppe souvent ses boutons (div flex) : l'enveloppe doit
     occuper la largeur pour que les `.btn` internes se la partagent. */
  .page-action-dock__actions > :global(*) {
    flex: 1 1 0%;
    min-width: 0;
  }

  .page-action-dock__actions > :global(:not(.btn)) {
    display: flex;
    align-items: stretch;
    gap: 0.5rem;
  }

  /* Items de largeur égale : une action seule remplit la barre, plusieurs se
     partagent la largeur — sans compter les actions en JS. */
  .page-action-dock__actions :global(.btn),
  .page-action-dock__actions :global(.dropdown) {
    flex: 1 1 0%;
    min-width: 0;
  }

  .page-action-dock__actions :global(.dropdown) {
    display: flex;
    align-items: stretch;
  }

  .page-action-dock__actions :global(.dropdown > .btn) {
    width: 100%;
  }

  /* Normalisation du snippet : colonne icône + libellé, cible ≥ 44 px. */
  .page-action-dock :global(.btn) {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.125rem;
    min-height: 2.75rem;
    min-width: 2.75rem;
    padding-inline: 0.5rem;
    line-height: 1.1;
  }

  .page-action-dock :global(.btn > span:not(.loading)),
  .page-action-dock__label {
    font-size: 0.6875rem;
    line-height: 1.1;
  }

  /* Utilitaire marqué par la page (`data-dock-icon`) : carré de 44 px, libellé
     masqué au visuel, nom accessible conservé. Placé après les règles
     d'étirement pour les neutraliser à spécificité égale. La portée
     `.page-action-dock` isole la règle : le même bouton reste libellé dans le
     header. */
  .page-action-dock :global([data-dock-icon]) {
    flex: 0 0 auto;
    width: 2.75rem;
    padding-inline: 0;
  }

  .page-action-dock :global([data-dock-icon] > span:not(.loading)) {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* Même contrat pour un menu marqué : son déclencheur reste un carré, même
     dans une barre pleine largeur où les actions libellées se partagent la
     place. */
  .page-action-dock__actions :global(.dropdown:has(> summary[data-dock-icon])) {
    flex: 0 0 auto;
  }

  /* Menus de la barre : ancrés au bord droit de l'écran et ouverts vers le
     haut, quel que soit l'emplacement du déclencheur (une pilule ancrée à
     gauche sortirait sinon de l'écran). Le header desktop garde son propre
     `dropdown-end`. */
  .page-action-dock :global(.dropdown .dropdown-content) {
    position: fixed;
    top: auto;
    left: auto;
    right: 0.5rem;
    bottom: calc(var(--dock-h) + 0.25rem);
    max-width: calc(100vw - 1rem);
    margin-block-end: 0;
    transform-origin: bottom;
    z-index: 50;
  }
</style>

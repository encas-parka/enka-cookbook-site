<script lang="ts">
  import { tick } from "svelte";
  import { ArrowLeft, FileText, Search, UserPlus } from "@lucide/svelte";
  import { tooltip } from "$lib/attachments/tooltip.svelte";
  import { documentsAccess } from "$lib/documents/documents-access.svelte";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { panelTriggerStore } from "$lib/stores/PanelTriggerStore.svelte";
  import { eventShareStore } from "$lib/stores/EventShareStore.svelte";
  import ListSearchInput from "./ListSearchInput.svelte";

  /**
   * Barre d'actions mobile (chrome bas), montée par la coquille `App.svelte`
   * à la racine du conteneur.
   *
   * Sources, dans cet ordre : le déclencheur de panneau enregistré par
   * `LeftPanel`, le bouton « Inviter » enregistré par `EventLayout`, le
   * magnifier, puis le snippet d'actions de la navbar. La barre lit
   * `navBarStore.dockActions`, qui applique le repli sur `actions` et la garde
   * anti-périmé ; le header, lui, lit `navBarStore.actions`.
   *
   * Rendu : aucune source → rien ; panneau seul → déclencheur compact ;
   * sinon barre pleine largeur (les actions se partagent la place, sans
   * comptage JS).
   *
   * Recherche : un mode intégré remplace tout le contenu du dock par
   * `[←][input][X]`, à la même hauteur (`--dock-h` inchangé). Échap et ←
   * reviennent au dock normal en conservant la requête ; X efface la saisie
   * sans quitter le mode ; navigation → sortie du mode.
   */
  const actions = $derived(navBarStore.dockActions);
  const trigger = $derived(panelTriggerStore.trigger);
  const search = $derived(navBarStore.dockSearch);
  const share = $derived(eventShareStore.active);
  const documents = $derived(
    documentsAccess.active && documentsAccess.docCount > 0,
  );
  const searchActive = $derived(!!search && search.value() !== "");
  const panelOnly = $derived(
    !!trigger && !actions && !search && !share && !documents,
  );
  const visible = $derived(
    !!trigger || !!actions || !!search || share || documents,
  );
  const searchLabel = $derived(search?.ariaLabel ?? "Rechercher");

  let triggerButton = $state<HTMLButtonElement | null>(null);
  let searchButton = $state<HTMLButtonElement | null>(null);
  let searchRow = $state<HTMLDivElement | null>(null);
  let searchMode = $state(false);

  function enterSearch() {
    searchMode = true;
    tick().then(() =>
      searchRow?.querySelector<HTMLInputElement>("input")?.focus(),
    );
  }

  function exitSearch() {
    if (!searchMode) return;
    searchMode = false;
    tick().then(() => searchButton?.focus());
  }

  function onSearchKeydown(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    exitSearch();
  }

  // Sortir du mode recherche au changement de page (même de recherche à
  // recherche : le transitoire `undefined` du store peut tomber dans le même
  // flush que le nouveau slot) ou quand le slot disparaît.
  let lastPath = navBarStore.currentPath;
  $effect(() => {
    const path = navBarStore.currentPath;
    const navigated = path !== lastPath;
    lastPath = path;
    if (navigated || !navBarStore.dockSearch) searchMode = false;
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
  <div
    class={[
      "page-action-dock border-base-300 bg-base-100 fixed inset-x-0 bottom-0 z-40 flex items-stretch gap-2 border-t px-2 pt-2 lg:hidden print:hidden",
      { "page-action-dock--panel": panelOnly },
    ]}
    role="toolbar"
    aria-label="Actions de la page"
  >
    {#if search && searchMode}
      <div bind:this={searchRow} class="page-action-dock__search">
        <button
          type="button"
          class="btn btn-ghost"
          data-dock-icon
          aria-label="Quitter la recherche"
          {@attach tooltip({ text: "Quitter la recherche", placement: "top" })}
          onclick={exitSearch}
        >
          <ArrowLeft class="size-5 shrink-0" />
        </button>
        <ListSearchInput
          value={search.value()}
          onInput={search.onInput}
          placeholder={search.placeholder}
          ariaLabel={search.ariaLabel ?? search.placeholder}
          onKeydown={onSearchKeydown}
        />
      </div>
    {:else}
      {#if trigger}
        {const Icon = $derived(trigger.icon)}
        <div class="page-action-dock__panel">
          <button
            bind:this={triggerButton}
            type="button"
            class="btn btn-ghost"
            aria-label={trigger.label}
            {@attach tooltip({ text: trigger.label, placement: "top" })}
            onclick={trigger.onOpen}
          >
            <Icon class="size-5 shrink-0" />
            <span class="page-action-dock__label">{trigger.label}</span>
          </button>
        </div>
      {/if}

      {#if share}
        <button
          type="button"
          class="btn btn-ghost"
          data-dock-icon
          aria-label="Inviter"
          {@attach tooltip({ text: "Inviter", placement: "top" })}
          onclick={() => eventShareStore.openModal()}
        >
          <UserPlus class="size-5 shrink-0" />
        </button>
      {/if}

      {#if documents}
        <button
          type="button"
          class="btn btn-ghost indicator"
          data-dock-icon
          data-dock-documents
          aria-label={`Documents ${documentsAccess.config?.tagLabel || ""}`}
          {@attach tooltip({
            text: `Documents ${documentsAccess.config?.tagLabel || ""}`,
            placement: "top",
          })}
          onclick={() => documentsAccess.open()}
        >
          <FileText class="size-5 shrink-0" />
          <span
            class="indicator-item badge badge-xs badge-primary badge-soft"
            style="--indicator-x: 0%; --indicator-y: 0%"
          >
            {documentsAccess.docCount}
          </span>
          {#if documentsAccess.hasUnread}
            <span
              class="indicator-item indicator-bottom indicator-start bg-accent size-1.5 rounded-full"
              style="--indicator-x: 0%; --indicator-y: 0%"
              aria-hidden="true"
            ></span>
          {/if}
        </button>
      {/if}

      {#if search}
        <button
          bind:this={searchButton}
          type="button"
          class={["btn btn-ghost", { "btn-active": searchActive }]}
          data-dock-icon
          aria-label={searchLabel}
          aria-pressed={searchActive}
          {@attach tooltip({ text: searchLabel, placement: "top" })}
          onclick={enterSearch}
        >
          <Search class="size-5 shrink-0" />
        </button>
      {/if}

      {#if actions}
        <div class="page-action-dock__actions">
          {@render actions()}
        </div>
      {/if}
    {/if}
  </div>
{/if}

<style>
  /* Zone sûre iOS : la hauteur publiée par `--dock-h` (app.css) la comprend
     déjà ; ici seule la respiration interne de la barre l'ajoute. */
  .page-action-dock {
    padding-bottom: calc(0.5rem + env(safe-area-inset-bottom));
    box-shadow: 0 -4px 8px -2px
      color-mix(in oklch, var(--color-base-content) 10%, transparent);
  }

  /* Recherche intégrée : le contenu du dock est remplacé par `[←][input]`, à
     la même hauteur. Le jeton `--dock-h` ne bouge pas. */
  .page-action-dock__search {
    display: flex;
    flex: 1 1 0%;
    min-width: 0;
    align-items: center;
    gap: 0.5rem;
  }

  .page-action-dock__search :global(.input) {
    flex: 1 1 0%;
    min-width: 0;
  }

  /* Panneau seul : déclencheur compact ancré à gauche, pas de barre pleine
     largeur (un item unique se lirait comme un CTA primaire). */
  .page-action-dock--panel {
    inset-inline-end: auto;
    width: fit-content;
  }

  /* Le déclencheur de panneau est une icône nommée dans la barre : libellé
     masqué au visuel, nom accessible conservé par `aria-label`. Variante
     panneau seul exceptée : là le libellé est la seule matière de la barre. */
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

  /* Le menu d'overflow est toujours le dernier item, poussé au bord droit,
     quel que soit l'ordre de composition de la page. */
  .page-action-dock__actions > :global(:has(> summary[data-dock-overflow])) {
    margin-inline-start: auto;
  }

  /* Primaire marqué (`data-dock-primary`) : l'espace libre se place avant lui,
     pas entre lui et l'overflow, pour que l'accent reste collé au burger. Le
     burger qui le suit abandonne son propre `margin-inline-start: auto`, sinon
     l'espace libre se partagerait entre les deux marges. */
  .page-action-dock__actions > :global(:has(> summary[data-dock-primary])) {
    margin-inline-start: auto;
  }

  .page-action-dock__actions
    > :global(
      :has(> summary[data-dock-primary]) + :has(> summary[data-dock-overflow])
    ) {
    margin-inline-start: 0;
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

  .page-action-dock
    :global([data-dock-icon] > span:not(.loading):not(.indicator-item)) {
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

  /* Menus de la barre : le menu du burger s'ancre au bord droit de l'écran et
     s'ouvre vers le haut, quel que soit l'emplacement du déclencheur. Le menu
     marqué vit dans le top layer (Popover API, `ActionMenu`) ; cette règle fixe
     sa position. `margin`/`border` neutralisent les défauts du popover. Le
     header desktop garde son propre `dropdown-end`. */
  .page-action-dock
    :global(.dropdown:has(> summary[data-dock-overflow]) .dropdown-content) {
    position: fixed;
    top: auto;
    left: auto;
    right: 0.5rem;
    bottom: calc(var(--dock-h) + 0.25rem);
    transform-origin: bottom;
    z-index: 50;
  }

  /* Menu ancré au déclencheur (`data-dock-anchor="trigger"`) : ses coordonnées
     viennent de l'attachment `popoverAnchor` (clamp/flip viewport). La barre ne
     pose ici que le contrat commun des menus en top layer. */
  .page-action-dock :global(.dropdown .dropdown-content) {
    max-width: calc(100vw - 1rem);
    margin: 0;
    color: inherit;
    z-index: 50;
  }
</style>

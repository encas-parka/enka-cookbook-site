<script lang="ts">
  import { Heading1, Palette } from "@lucide/svelte";
  import {
    TEAM_PAGE_THEMES,
    TEAM_PAGE_HEADING_SIZES,
  } from "$lib/services/pb-team-pages";

  interface Props {
    theme: string;
    headingSize: string;
    headingUnderline: boolean;
    headingCapitalize: boolean;
    disabled?: boolean;
  }

  let {
    theme = $bindable("enka"),
    headingSize = $bindable("normal"),
    headingUnderline = $bindable(true),
    headingCapitalize = $bindable(false),
    disabled = false,
  }: Props = $props();

  const THEME_LABELS: Record<string, string> = {
    enka: "Enka",
    ocean: "Océan",
    foret: "Forêt",
    ambre: "Ambre",
    aubergine: "Aubergine",
    corail: "Corail",
    ardoise: "Ardoise",
    nuit: "Nuit",
    cave: "Cave",
  };

  const HEADING_SIZE_LABELS: Record<string, string> = {
    compact: "Compact",
    normal: "Actuel",
    large: "Ample",
  };
</script>

<svelte:head>
  <link rel="stylesheet" href="/team-pages-themes.css" />
</svelte:head>

<div class="space-y-6">
  <section class="card bg-base-100 shadow-xl" data-section="public-page-theme">
    <div class="card-body">
      <h3 class="card-title flex items-center gap-2">
        <Palette class="size-5" aria-hidden="true" />
        Thème de couleurs
      </h3>
      <fieldset class="fieldset" {disabled}>
        <legend class="fieldset-legend">Choisissez un thème</legend>
        <div class="grid grid-cols-3 gap-3" data-role="public-page-theme-group">
          {#each TEAM_PAGE_THEMES as slug (slug)}
            <label
              class="rounded-box has-[:focus-visible]:ring-primary flex cursor-pointer flex-col items-center gap-2 border p-2 transition has-[:focus-visible]:ring-2
              {theme === slug
                ? 'border-primary ring-primary/30 ring-2'
                : 'border-base-200'}"
              data-role={`public-page-theme-${slug}`}
            >
              <input
                type="radio"
                name="public-page-theme"
                value={slug}
                bind:group={theme}
                {disabled}
                class="sr-only"
                aria-label={THEME_LABELS[slug] ?? slug}
                data-role={`public-page-theme-radio-${slug}`}
              />
              <span
                class="theme-{slug} block h-16 w-full overflow-hidden rounded-md"
                style="background: var(--tp-bg);"
                aria-hidden="true"
              >
                <span class="flex h-full flex-col">
                  <span
                    class="flex h-6 items-center justify-center text-xs font-semibold"
                    style="background: var(--tp-primary); color: var(--tp-on-primary);"
                  >
                    Aa
                  </span>
                  <span class="flex flex-1 items-end gap-1 p-1">
                    <span
                      class="h-3 w-3 rounded-sm"
                      style="background: var(--tp-accent);"
                    ></span>
                    <span
                      class="h-1 flex-1 rounded-sm"
                      style="background: var(--tp-underline);"
                    ></span>
                  </span>
                  <span class="h-4" style="background: var(--tp-footer-bg);"
                  ></span>
                </span>
              </span>
              <span class="text-xs font-medium"
                >{THEME_LABELS[slug] ?? slug}</span
              >
            </label>
          {/each}
        </div>
      </fieldset>
    </div>
  </section>

  <section
    class="card bg-base-100 shadow-xl"
    data-section="public-page-heading"
  >
    <div class="card-body">
      <h3 class="card-title flex items-center gap-2">
        <Heading1 class="size-5" aria-hidden="true" />
        Réglages des titres
      </h3>

      <div class="flex flex-wrap items-end gap-x-6 gap-y-4">
        <fieldset class="fieldset">
          <legend class="fieldset-legend">Taille des titres</legend>
          <select
            class="select w-auto min-w-36"
            bind:value={headingSize}
            {disabled}
            aria-label="Taille des titres"
            data-role="public-page-heading-size"
          >
            {#each TEAM_PAGE_HEADING_SIZES as size (size)}
              <option value={size}>{HEADING_SIZE_LABELS[size] ?? size}</option>
            {/each}
          </select>
        </fieldset>

        <fieldset class="fieldset">
          <legend class="fieldset-legend">Soulignement</legend>
          <label class="toggle-row">
            <input
              type="checkbox"
              class="toggle toggle-primary"
              bind:checked={headingUnderline}
              {disabled}
              data-role="public-page-heading-underline"
            />
            <span class="toggle-row-label">Souligner les titres</span>
          </label>
        </fieldset>

        <fieldset class="fieldset">
          <legend class="fieldset-legend">Majuscules</legend>
          <label class="toggle-row">
            <input
              type="checkbox"
              class="toggle toggle-primary"
              bind:checked={headingCapitalize}
              {disabled}
              data-role="public-page-heading-capitalize"
            />
            <span class="toggle-row-label"
              >Forcer les majuscules sur les titres</span
            >
          </label>
        </fieldset>
      </div>

      <span class="fieldset-label text-xs">
        Compact, actuel (défaut) ou ample pour les titres h1 et h2.
      </span>
    </div>
  </section>
</div>

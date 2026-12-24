<script lang="ts">
  import { MapPin } from "@lucide/svelte";
  import {
    TEAM_PAGE_ANNONCES_MAX,
    TEAM_PAGE_BODY_MAX,
    TEAM_PAGE_CITY_MAX,
    TEAM_PAGE_DEPARTMENT_MAX,
    TEAM_PAGE_NAME_MAX,
    TEAM_PAGE_REGIONS,
    TEAM_PAGE_SUMMARY_MAX,
  } from "$lib/services/pb-team-pages";
  import { DEPARTEMENTS, type Departement } from "$lib/data/departements";
  import AutocompleteInput from "$lib/components/ui/AutocompleteInput.svelte";

  interface Props {
    name: string;
    city: string;
    department: string;
    annonces: string;
    summary: string;
    body: string;
    region: string;
    contactFormEnabled: boolean;
    contactEmail: string;
    slug?: string;
    disabled?: boolean;
  }

  let {
    name = $bindable(),
    city = $bindable(),
    department = $bindable(),
    annonces = $bindable(),
    summary = $bindable(),
    body = $bindable(),
    region = $bindable(""),
    contactFormEnabled = $bindable(true),
    contactEmail = $bindable(""),
    slug = "",
    disabled = false,
  }: Props = $props();

  function departmentLabel(item: Departement): string {
    return `${item.label} (${item.code})`;
  }
</script>

<div class="@container space-y-6">
  <section class="space-y-4" data-section="public-identity">
    <h3 class="text-sm font-semibold">Identité publique</h3>
    <fieldset class="fieldset">
      <legend class="fieldset-legend">Nom public</legend>
      <input
        type="text"
        class="input w-full"
        bind:value={name}
        maxlength={TEAM_PAGE_NAME_MAX}
        {disabled}
        required
        aria-required="true"
        aria-label="Nom public"
        data-role="public-page-name"
      />
      <span class="fieldset-label text-xs"
        >Nom affiché sur la page et dans l'annuaire. Requis pour publier la
        page.</span
      >
    </fieldset>
  </section>

  <section
    class="border-line space-y-4 border-t pt-4"
    data-section="public-location"
  >
    <h3 class="text-sm font-semibold">Localisation</h3>
    <div class="grid gap-4 sm:grid-cols-2">
      <fieldset class="fieldset">
        <legend class="fieldset-legend">Ville</legend>
        <input
          type="text"
          class="input w-full"
          bind:value={city}
          maxlength={TEAM_PAGE_CITY_MAX}
          {disabled}
          aria-label="Ville"
          data-role="public-page-city"
        />
        <span class="fieldset-label text-xs"
          >Affichée sur la page et dans l'annuaire.</span
        >
      </fieldset>

      <fieldset class="fieldset">
        <legend class="fieldset-legend">Département</legend>
        <div data-role="public-page-department">
          <AutocompleteInput
            bind:value={department}
            items={DEPARTEMENTS}
            itemToString={departmentLabel}
            onSelect={(item) => {
              department = item.label;
            }}
            placeholder="Ex : Gironde"
            ariaLabel="Département"
            {disabled}
            clearOnSelect={false}
            maxResults={20}
          />
        </div>
        <span class="fieldset-label text-xs"
          >Texte libre ; l'auto-complétion propose les départements français (le
          libellé est enregistré, le code n'est qu'un repère).</span
        >
      </fieldset>
    </div>

    <fieldset class="fieldset">
      <legend class="fieldset-legend flex items-center gap-1">
        <MapPin size={16} />
        Région
      </legend>
      <select
        class="select w-full"
        bind:value={region}
        {disabled}
        required
        aria-required="true"
        aria-label="Région"
        data-role="public-page-region"
      >
        <option value="">Choisir une région…</option>
        {#each TEAM_PAGE_REGIONS as option (option.slug)}
          <option value={option.slug}>{option.label}</option>
        {/each}
      </select>
      <span class="fieldset-label text-xs">Requis pour publier la page.</span>
    </fieldset>
  </section>

  <section
    class="border-line space-y-4 border-t pt-4"
    data-section="public-presentation"
  >
    <h3 class="text-sm font-semibold">Présentation</h3>

    <fieldset class="fieldset">
      <legend class="fieldset-legend">Résumé</legend>
      <textarea
        class="textarea w-full"
        rows="2"
        bind:value={summary}
        maxlength={TEAM_PAGE_SUMMARY_MAX}
        {disabled}
        aria-label="Résumé"
        data-role="public-page-summary"></textarea>
      <span class="fieldset-label text-xs"
        >{summary.length}/{TEAM_PAGE_SUMMARY_MAX} caractères</span
      >
    </fieldset>

    <fieldset class="fieldset">
      <legend class="fieldset-legend">Présentation</legend>
      <textarea
        class="textarea w-full"
        rows="6"
        bind:value={body}
        maxlength={TEAM_PAGE_BODY_MAX}
        {disabled}
        aria-label="Présentation"
        data-role="public-page-body"></textarea>
      <span class="fieldset-label text-xs"
        >{body.length}/{TEAM_PAGE_BODY_MAX} caractères</span
      >
    </fieldset>

    <fieldset class="fieldset">
      <legend class="fieldset-legend">Annonces</legend>
      <textarea
        class="textarea w-full"
        rows="4"
        bind:value={annonces}
        maxlength={TEAM_PAGE_ANNONCES_MAX}
        {disabled}
        aria-label="Annonces"
        data-role="public-page-annonces"></textarea>
      <span class="fieldset-label text-xs"
        >{annonces.length}/{TEAM_PAGE_ANNONCES_MAX} caractères</span
      >
    </fieldset>
  </section>

  <section
    class="border-line space-y-3 border-t pt-4"
    data-section="public-contact"
  >
    <h3 class="text-sm font-semibold">Contact</h3>
    <fieldset class="fieldset">
      <legend class="fieldset-legend">Formulaire de contact</legend>
      <label class="flex cursor-pointer items-center gap-3">
        <input
          type="checkbox"
          class="toggle toggle-primary"
          bind:checked={contactFormEnabled}
          {disabled}
          data-role="public-page-contact-toggle"
        />
        <span>Afficher le formulaire de contact</span>
      </label>
      <span class="fieldset-label text-xs"
        >Décochez pour présenter l'équipe et ses événements sans être
        contactable.</span
      >
    </fieldset>

    <fieldset class="fieldset">
      <legend class="fieldset-legend">Adresse email de contact</legend>
      <input
        type="email"
        class="input w-full"
        bind:value={contactEmail}
        required={contactFormEnabled}
        aria-required={contactFormEnabled}
        {disabled}
        aria-label="Adresse email de contact"
        data-role="public-page-contact-email"
      />
      <span class="fieldset-label text-xs"
        >Adresse de réponse utilisée quand vous répondez à une demande ; jamais
        affichée sur la page, mais visible par le visiteur à qui vous répondez —
        préférez une adresse d'équipe. Requise pour publier si le formulaire est
        activé.</span
      >
    </fieldset>
  </section>

  {#if slug}
    <section
      class="border-line space-y-4 border-t pt-4"
      data-section="public-slug"
    >
      <fieldset class="fieldset">
        <legend class="fieldset-legend">Adresse de la page</legend>
        <input
          type="text"
          class="input font-mono"
          value={slug}
          readonly
          aria-label="Adresse de la page publique"
          data-role="public-page-slug"
        />
        <span class="fieldset-label text-xs"
          >Générée automatiquement à l'enregistrement, elle ne change plus.</span
        >
      </fieldset>
    </section>
  {/if}
</div>

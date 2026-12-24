<script lang="ts">
  import { MapPin } from "@lucide/svelte";
  import {
    TEAM_PAGE_BODY_MAX,
    TEAM_PAGE_REGIONS,
    TEAM_PAGE_SUMMARY_MAX,
  } from "$lib/services/pb-team-pages";

  interface Props {
    summary: string;
    body: string;
    region: string;
    contactFormEnabled: boolean;
    contactEmail: string;
    slug?: string;
    disabled?: boolean;
  }

  let {
    summary = $bindable(),
    body = $bindable(),
    region = $bindable(""),
    contactFormEnabled = $bindable(true),
    contactEmail = $bindable(""),
    slug = "",
    disabled = false,
  }: Props = $props();
</script>

<div class="@container space-y-4">
  <fieldset class="fieldset">
    <legend class="fieldset-legend">Résumé</legend>
    <textarea
      class="textarea w-full"
      rows="2"
      bind:value={summary}
      maxlength={TEAM_PAGE_SUMMARY_MAX}
      {disabled}
      data-role="public-page-summary"></textarea>
    <span class="fieldset-label text-xs"
      >{summary.length}/{TEAM_PAGE_SUMMARY_MAX} caractères</span
    >
  </fieldset>

  <div class="border-line border-t pt-4">
    <fieldset class="fieldset">
      <legend class="fieldset-legend">Présentation</legend>
      <textarea
        class="textarea w-full"
        rows="6"
        bind:value={body}
        maxlength={TEAM_PAGE_BODY_MAX}
        {disabled}
        data-role="public-page-body"></textarea>
      <span class="fieldset-label text-xs"
        >{body.length}/{TEAM_PAGE_BODY_MAX} caractères</span
      >
    </fieldset>
  </div>

  <div class="border-line border-t pt-4">
    <fieldset class="fieldset">
      <legend class="fieldset-legend flex items-center gap-1">
        <MapPin class="h-4 w-4" />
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
  </div>

  <div class="border-line space-y-3 border-t pt-4">
    <fieldset class="fieldset">
      <legend class="fieldset-legend">Contact</legend>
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
        préférez une adresse d'équipe.</span
      >
    </fieldset>
  </div>

  {#if slug}
    <div class="border-line border-t pt-4">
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
    </div>
  {/if}
</div>

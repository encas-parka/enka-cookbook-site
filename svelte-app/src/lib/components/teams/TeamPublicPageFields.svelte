<script lang="ts">
  import {
    Building,
    CalendarDays,
    Copy,
    FileText,
    IdCard,
    Mail,
    MapPin,
    Type,
  } from "@lucide/svelte";
  import {
    TEAM_PAGE_ANNONCES_MAX,
    TEAM_PAGE_BODY_MAX,
    TEAM_PAGE_CITY_MAX,
    TEAM_PAGE_CONTACT_FORM_INTRO_MAX,
    TEAM_PAGE_DEPARTMENT_MAX,
    TEAM_PAGE_NAME_MAX,
    TEAM_PAGE_REGIONS,
    TEAM_PAGE_SECTION_TITLE_MAX,
    TEAM_PAGE_SUMMARY_MAX,
    DEFAULT_SECTION_ABOUT_TITLE,
    DEFAULT_SECTION_ANNONCES_TITLE,
    DEFAULT_SECTION_CANTINES_TITLE,
    DEFAULT_SECTION_CONTACT_TITLE,
    DEFAULT_CONTACT_FORM_INTRO,
  } from "$lib/services/pb-team-pages";
  import { DEPARTEMENTS, type Departement } from "$lib/data/departements";
  import { copyLink } from "$lib/utils/share-utils";
  import AutocompleteInput from "$lib/components/ui/AutocompleteInput.svelte";

  interface FieldError {
    role: string;
    text: string;
  }

  interface Props {
    name: string;
    city: string;
    department: string;
    annonces: string;
    summary: string;
    body: string;
    region: string;
    sectionAboutTitle: string;
    sectionAnnoncesTitle: string;
    sectionCantinesTitle: string;
    sectionContactTitle: string;
    contactFormIntro: string;
    contactFormEnabled: boolean;
    contactEmail: string;
    publicEventsEnabled: boolean;
    replyViaContactEmail: boolean;
    slug?: string;
    /** URL absolue de la page publique, vide tant que la page n'existe pas. */
    publicPageUrl?: string;
    /** La page part publiée : nom public et email de contact sont requis. */
    requireForPublish?: boolean;
    disabled?: boolean;
    fieldError?: FieldError | null;
    onTouch?: (role: string) => void;
  }

  let {
    name = $bindable(),
    city = $bindable(),
    department = $bindable(),
    annonces = $bindable(),
    summary = $bindable(),
    body = $bindable(),
    region = $bindable(""),
    sectionAboutTitle = $bindable(DEFAULT_SECTION_ABOUT_TITLE),
    sectionAnnoncesTitle = $bindable(DEFAULT_SECTION_ANNONCES_TITLE),
    sectionCantinesTitle = $bindable(DEFAULT_SECTION_CANTINES_TITLE),
    sectionContactTitle = $bindable(DEFAULT_SECTION_CONTACT_TITLE),
    contactFormIntro = $bindable(DEFAULT_CONTACT_FORM_INTRO),
    contactFormEnabled = $bindable(true),
    contactEmail = $bindable(""),
    publicEventsEnabled = $bindable(true),
    replyViaContactEmail = $bindable(false),
    slug = "",
    publicPageUrl = "",
    requireForPublish = false,
    disabled = false,
    fieldError = null,
    onTouch,
  }: Props = $props();

  const nameError = $derived(fieldError?.role === "public-page-name");
  const contactEmailError = $derived(
    fieldError?.role === "public-page-contact-email",
  );
  // L'adresse de contact ne sert qu'au mode « réponse directe par email »
  // sous un formulaire actif ; le champ reste affiché mais désactivé sinon.
  const contactEmailActive = $derived(
    contactFormEnabled && replyViaContactEmail,
  );

  function departmentLabel(item: Departement): string {
    return `${item.label} (${item.code})`;
  }
</script>

<div class="@container space-y-6">
  <section class="card bg-base-100 shadow-xl" data-section="public-identity">
    <div class="card-body">
      <h3 class="card-title mb-2 flex items-center gap-2">
        <IdCard class="size-5" aria-hidden="true" />
        Identité publique
      </h3>
      <fieldset class="fieldset">
        <legend class="fieldset-legend">Nom public</legend>
        <input
          type="text"
          class="input w-full {nameError ? 'input-error' : ''}"
          bind:value={name}
          maxlength={TEAM_PAGE_NAME_MAX}
          {disabled}
          required={requireForPublish}
          aria-required={requireForPublish}
          aria-invalid={nameError}
          aria-describedby={nameError ? "public-page-name-error" : undefined}
          aria-label="Nom public"
          data-role="public-page-name"
          oninput={() => onTouch?.("public-page-name")}
          onblur={() => onTouch?.("public-page-name")}
        />
        {#if nameError}
          <span
            id="public-page-name-error"
            class="fieldset-label text-error text-xs"
            role="alert">{fieldError?.text}</span
          >
        {/if}
        <span class="fieldset-label text-xs"
          >Nom affiché sur la page et dans l'annuaire. Requis pour publier la
          page.</span
        >
      </fieldset>

      {#if slug}
        <fieldset class="fieldset">
          <legend class="fieldset-legend">Adresse de la page</legend>
          <input
            type="text"
            class="input w-full font-mono"
            value={slug}
            readonly
            aria-label="Adresse de la page publique"
            data-role="public-page-slug"
          />
          <span class="fieldset-label text-xs"
            >Générée automatiquement à l'enregistrement, elle ne change plus.</span
          >
        </fieldset>
      {/if}

      {#if publicPageUrl}
        <fieldset class="fieldset">
          <legend class="fieldset-legend">Lien public</legend>
          <div class="flex items-center gap-2">
            <code
              class="bg-base-200 rounded-box min-w-0 flex-1 overflow-x-auto px-3 py-2 font-mono text-xs"
              data-role="public-page-url">{publicPageUrl}</code
            >
            <button
              type="button"
              class="btn btn-square btn-ghost btn-sm"
              data-action="copy-public-link"
              aria-label="Copier le lien public"
              title="Copier le lien public"
              onclick={() => void copyLink(publicPageUrl)}
            >
              <Copy class="size-4" aria-hidden="true" />
            </button>
          </div>
          <span class="fieldset-label text-xs"
            >L'adresse à partager aux visiteurs.</span
          >
        </fieldset>
      {/if}
    </div>
  </section>

  <section class="card bg-base-100 shadow-xl" data-section="public-location">
    <div class="card-body">
      <h3 class="card-title mb-2 flex items-center gap-2">
        <MapPin class="size-5" aria-hidden="true" />
        Localisation
      </h3>
      <span class="fieldset-label text-sm"
        >Ces informations seront affichées sur la page et dans l'annuaire.</span
      >
      <fieldset class="fieldset">
        <legend class="fieldset-legend flex items-center gap-1">
          <MapPin size={16} />
          Région
        </legend>
        <select
          class="select w-full"
          bind:value={region}
          {disabled}
          aria-label="Région"
          data-role="public-page-region"
          onchange={() => null}
        >
          <option value="">Choisir une région…</option>
          {#each TEAM_PAGE_REGIONS as option (option.slug)}
            <option value={option.slug}>{option.label}</option>
          {/each}
        </select>
      </fieldset>

      <div class="grid gap-4 sm:grid-cols-2">
        <fieldset class="fieldset">
          <legend class="fieldset-legend">Département</legend>
          <div data-role="public-page-department">
            <AutocompleteInput
              bind:value={department}
              items={DEPARTEMENTS}
              itemToString={departmentLabel}
              onSelect={(item) => {
                department = item.label;
                null;
              }}
              placeholder="Ex : Gironde"
              ariaLabel="Département"
              {disabled}
              clearOnSelect={false}
              maxResults={20}
            />
          </div>
        </fieldset>

        <fieldset class="fieldset">
          <legend class="fieldset-legend">Ville</legend>
          <label class="input flex w-full items-center gap-2">
            <Building class="h-4 w-4 opacity-50" aria-hidden="true" />
            <input
              type="text"
              class="grow"
              bind:value={city}
              maxlength={TEAM_PAGE_CITY_MAX}
              {disabled}
              aria-label="Ville"
              data-role="public-page-city"
              oninput={() => null}
            />
          </label>
        </fieldset>
      </div>
    </div>
  </section>

  <section
    class="card bg-base-100 shadow-xl"
    data-section="public-presentation"
  >
    <div class="card-body">
      <h3 class="card-title mb-2 flex items-center gap-2">
        <FileText class="size-5" aria-hidden="true" />
        Présentation
      </h3>
      <p class="fieldset-label text-sm" data-role="public-page-empty-hint">
        Les sections sans contenu ne s'affichent pas : « À propos » exige un
        résumé ou une présentation, « Annonces » exige des annonces.
      </p>

      <fieldset class="fieldset">
        <legend class="fieldset-legend">Votre cantine, en quelques mots</legend>
        <textarea
          class="textarea w-full"
          rows="2"
          bind:value={summary}
          maxlength={TEAM_PAGE_SUMMARY_MAX}
          {disabled}
          aria-label="Votre cantine, en quelques mots"
          data-role="public-page-summary"
          oninput={() => null}></textarea>
        <div class="flex flex-wrap justify-between gap-x-4 gap-y-1">
          <span class="fieldset-label text-xs"
            >Apparaît en tête de votre page, sur votre carte dans l'annuaire des
            cantines et dans la description de la page.</span
          >
          <span class="fieldset-label text-xs"
            >{summary.length}/{TEAM_PAGE_SUMMARY_MAX} caractères</span
          >
        </div>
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
          data-role="public-page-body"
          oninput={() => null}></textarea>
        <div class="flex flex-wrap justify-between gap-x-4 gap-y-1">
          <span class="fieldset-label text-xs"
            >Apparaît dans la section « À propos » de votre page, sous le
            résumé.</span
          >
          <span class="fieldset-label text-xs"
            >{body.length}/{TEAM_PAGE_BODY_MAX} caractères</span
          >
        </div>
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
          data-role="public-page-annonces"
          oninput={() => null}></textarea>
        <div class="flex flex-wrap justify-between gap-x-4 gap-y-1">
          <span class="fieldset-label text-xs"
            >Apparaît dans une section « Annonces » de votre page, juste après
            la présentation.</span
          >
          <span class="fieldset-label text-xs"
            >{annonces.length}/{TEAM_PAGE_ANNONCES_MAX} caractères</span
          >
        </div>
      </fieldset>
    </div>
  </section>

  <section
    class="card bg-base-100 shadow-xl"
    data-section="public-section-texts"
  >
    <div class="card-body">
      <h3 class="card-title mb-2 flex items-center gap-2">
        <Type class="size-5" aria-hidden="true" />
        Textes des sections
      </h3>
      <span class="fieldset-label text-sm"
        >Laissez un champ vide pour revenir au texte par défaut.</span
      >

      <div class="grid gap-4 sm:grid-cols-2">
        <fieldset class="fieldset">
          <legend class="fieldset-legend">Titre — À propos</legend>
          <input
            type="text"
            class="input w-full"
            bind:value={sectionAboutTitle}
            maxlength={TEAM_PAGE_SECTION_TITLE_MAX}
            {disabled}
            aria-label="Titre de la section À propos"
            data-role="public-page-section-about-title"
            oninput={() => null}
          />
          <span class="fieldset-label text-xs"
            >{sectionAboutTitle.length}/{TEAM_PAGE_SECTION_TITLE_MAX} caractères</span
          >
        </fieldset>

        <fieldset class="fieldset">
          <legend class="fieldset-legend">Titre — Annonces</legend>
          <input
            type="text"
            class="input w-full"
            bind:value={sectionAnnoncesTitle}
            maxlength={TEAM_PAGE_SECTION_TITLE_MAX}
            {disabled}
            aria-label="Titre de la section Annonces"
            data-role="public-page-section-annonces-title"
            oninput={() => null}
          />
          <span class="fieldset-label text-xs"
            >{sectionAnnoncesTitle.length}/{TEAM_PAGE_SECTION_TITLE_MAX} caractères</span
          >
        </fieldset>

        <fieldset class="fieldset">
          <legend class="fieldset-legend"
            >Titre — Nos prochaines cantines</legend
          >
          <input
            type="text"
            class="input w-full"
            bind:value={sectionCantinesTitle}
            maxlength={TEAM_PAGE_SECTION_TITLE_MAX}
            disabled={disabled || !publicEventsEnabled}
            aria-label="Titre de la section Nos prochaines cantines"
            data-role="public-page-section-cantines-title"
            oninput={() => null}
          />
          {#if publicEventsEnabled}
            <span class="fieldset-label text-xs"
              >{sectionCantinesTitle.length}/{TEAM_PAGE_SECTION_TITLE_MAX} caractères</span
            >
          {:else}
            <span
              class="fieldset-label text-xs"
              data-role="public-page-section-cantines-hint"
              >Activez « Afficher les prochaines cantines » pour modifier ce
              titre.</span
            >
          {/if}
        </fieldset>

        <fieldset class="fieldset">
          <legend class="fieldset-legend">Titre — Nous contacter</legend>
          <input
            type="text"
            class="input w-full"
            bind:value={sectionContactTitle}
            maxlength={TEAM_PAGE_SECTION_TITLE_MAX}
            disabled={disabled || !contactFormEnabled}
            aria-label="Titre de la section Nous contacter"
            data-role="public-page-section-contact-title"
            oninput={() => null}
          />
          {#if contactFormEnabled}
            <span class="fieldset-label text-xs"
              >{sectionContactTitle.length}/{TEAM_PAGE_SECTION_TITLE_MAX} caractères</span
            >
          {:else}
            <span
              class="fieldset-label text-xs"
              data-role="public-page-section-contact-hint"
              >Activez « Afficher le formulaire de contact » pour modifier ce
              titre.</span
            >
          {/if}
        </fieldset>
      </div>

      <fieldset class="fieldset">
        <legend class="fieldset-legend"
          >Introduction du formulaire de contact</legend
        >
        <textarea
          class="textarea w-full"
          rows="3"
          bind:value={contactFormIntro}
          maxlength={TEAM_PAGE_CONTACT_FORM_INTRO_MAX}
          disabled={disabled || !contactFormEnabled}
          aria-label="Introduction du formulaire de contact"
          data-role="public-page-contact-form-intro"
          oninput={() => null}></textarea>
        {#if contactFormEnabled}
          <div class="flex flex-wrap justify-between gap-x-4 gap-y-1">
            <span class="fieldset-label text-xs"
              >Message affiché au-dessus du formulaire de contact.</span
            >
            <span class="fieldset-label text-xs"
              >{contactFormIntro.length}/{TEAM_PAGE_CONTACT_FORM_INTRO_MAX} caractères</span
            >
          </div>
        {:else}
          <span
            class="fieldset-label text-xs"
            data-role="public-page-section-intro-hint"
            >Activez « Afficher le formulaire de contact » pour modifier ce
            texte.</span
          >
        {/if}
      </fieldset>
    </div>
  </section>

  <section class="card bg-base-100 shadow-xl" data-section="public-events">
    <div class="card-body">
      <h3 class="card-title mb-2 flex items-center gap-2">
        <CalendarDays class="size-5" aria-hidden="true" />
        Événements
      </h3>
      <fieldset class="fieldset">
        <legend class="fieldset-legend">Prochaines cantines</legend>
        <label class="toggle-row">
          <input
            type="checkbox"
            class="toggle toggle-primary"
            bind:checked={publicEventsEnabled}
            {disabled}
            data-role="public-page-events-toggle"
            onchange={() => null}
          />
          <span class="toggle-row-label">Afficher les prochaines cantines</span>
        </label>
        <span class="fieldset-label text-xs"
          >Les informations sur ces événements (nom, dates, description, lieu)
          se renseignent depuis la page d'édition de chaque événement, section «
          Pages publiques ». Seuls les événements confirmés et publiés
          apparaîtront.</span
        >
      </fieldset>
    </div>
  </section>

  <section class="card bg-base-100 shadow-xl" data-section="public-contact">
    <div class="card-body">
      <h3 class="card-title mb-2 flex items-center gap-2">
        <Mail class="size-5" aria-hidden="true" />
        Contact
      </h3>
      <fieldset class="fieldset">
        <legend class="fieldset-legend">Formulaire de contact</legend>
        <label class="toggle-row">
          <input
            type="checkbox"
            class="toggle toggle-primary"
            bind:checked={contactFormEnabled}
            {disabled}
            data-role="public-page-contact-toggle"
            onchange={() => null}
          />
          <span class="toggle-row-label">Afficher le formulaire de contact</span
          >
        </label>
        <span class="fieldset-label text-xs"
          >Décochez pour présenter l'équipe et ses événements sans être
          contactable.</span
        >
      </fieldset>

      <fieldset class="fieldset">
        <legend class="fieldset-legend">Réponses des visiteurs</legend>
        <label class="toggle-row">
          <input
            type="checkbox"
            class="toggle toggle-primary"
            bind:checked={replyViaContactEmail}
            disabled={disabled || !contactFormEnabled}
            data-role="public-page-reply-via-email-toggle"
            onchange={() => null}
          />
          <span class="toggle-row-label"
            >Autoriser la réponse directe par email</span
          >
        </label>
        <span class="fieldset-label text-xs"
          >Par défaut, le visiteur répond depuis une page dédiée (bouton «
          Répondre à l'équipe » dans l'email) : sa réponse est enregistrée dans
          l'application et l'équipe est notifiée par email. Garder les échanges
          dans l'application donne une meilleure visibilité des conversations en
          cours à tous les membres de l'équipe. Activé, le visiteur répond
          directement à l'email depuis sa messagerie : la réponse arrive dans la
          boîte de l'adresse de contact ci-dessous et n'apparaît pas dans
          l'application. Dans les deux cas, les admins et les membres ayant
          activé les notifications reçoivent un email à chaque nouvelle demande.</span
        >
        {#if !contactFormEnabled}
          <span
            class="fieldset-label text-xs"
            data-role="public-page-reply-disabled-hint"
            >Activez le formulaire de contact pour configurer les réponses des
            visiteurs.</span
          >
        {/if}
      </fieldset>

      <fieldset class="fieldset">
        <legend class="fieldset-legend">Adresse email de contact</legend>
        <label
          class="input flex w-full items-center gap-2 {contactEmailError
            ? 'input-error'
            : ''}"
        >
          <Mail class="h-4 w-4 opacity-50" aria-hidden="true" />
          <input
            type="email"
            class="grow"
            bind:value={contactEmail}
            required={contactEmailActive && requireForPublish}
            aria-required={contactEmailActive && requireForPublish}
            aria-invalid={contactEmailError}
            aria-describedby={contactEmailError
              ? "public-page-contact-email-error"
              : undefined}
            disabled={disabled || !contactEmailActive}
            aria-label="Adresse email de contact"
            data-role="public-page-contact-email"
            oninput={() => onTouch?.("public-page-contact-email")}
            onblur={() => onTouch?.("public-page-contact-email")}
          />
        </label>
        {#if contactEmailError}
          <span
            id="public-page-contact-email-error"
            class="fieldset-label text-error text-xs"
            role="alert">{fieldError?.text}</span
          >
        {/if}
        <span class="fieldset-label text-xs"
          >Les réponses directes des visiteurs arrivent à cette adresse ; elle
          n'est jamais affichée sur la page publique — préférez une adresse
          d'équipe.</span
        >
        {#if !contactEmailActive}
          <span
            class="fieldset-label text-xs"
            data-role="public-page-contact-email-disabled-hint"
          >
            {#if !contactFormEnabled}
              Activez « Afficher le formulaire de contact » pour utiliser une
              adresse de contact.
            {:else}
              Activez « Autoriser la réponse directe par email » pour renseigner
              cette adresse.
            {/if}
          </span>
        {/if}
      </fieldset>
    </div>
  </section>
</div>

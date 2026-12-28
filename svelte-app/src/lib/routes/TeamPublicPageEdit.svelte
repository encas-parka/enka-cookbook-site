<script lang="ts">
  /**
   * Configuration de la page publique d'une équipe (page drill-in).
   *
   * La page vit hors moteur de sync via `TeamPageStore` (cache mémoire TTL
   * 60 s). Le formulaire couvre la publication, l'identité publique (nom,
   * ville, département, annonces), la présentation, le contact et le slug en
   * lecture seule. La bascule « Page visible publiquement » est un champ du
   * formulaire : la page est créée au premier enregistrement, et la
   * publication part avec le même enregistrement. Quand il expose la page
   * (brouillon → publiée), `ConfirmModal` confirme avant d'écrire ; masquer
   * n'est jamais bloqué par la validation des champs, qui ne joue que sur une
   * page envoyée publiée (règle miroir du serveur).
   *
   * Cadre : accès owner/membre/non-membre, bascule de publication
   * toujours rendue en tête, deux onglets `Contenu`/`Apparence`, validation
   * réactive avec bascule d'onglet + focus.
   */
  import { untrack, tick, onDestroy } from "svelte";
  import {
    ExternalLink,
    FileText,
    Globe,
    Palette,
    Save,
    Store,
  } from "@lucide/svelte";
  import { navigate, route } from "$lib/router";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { teamPageStore } from "$lib/stores/TeamPageStore.svelte";
  import {
    isTeamPageRegion,
    isValidTeamPageContactEmail,
    teamPageFileUrl,
    TEAM_PAGE_THEMES,
    TEAM_PAGE_HEADING_SIZES,
    TEAM_PAGE_NAME_MAX,
    DEFAULT_SECTION_ABOUT_TITLE,
    DEFAULT_SECTION_ANNONCES_TITLE,
    DEFAULT_SECTION_CANTINES_TITLE,
    DEFAULT_SECTION_CONTACT_TITLE,
    DEFAULT_CONTACT_FORM_INTRO,
    type TeamPage,
    type TeamPageInput,
  } from "$lib/services/pb-team-pages";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import PageBack from "$lib/components/ui/PageBack.svelte";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import UnsavedChangesGuard from "$lib/components/ui/UnsavedChangesGuard.svelte";
  import TeamPublicPageFields from "$lib/components/teams/TeamPublicPageFields.svelte";
  import TeamPublicPageAppearance from "$lib/components/teams/TeamPublicPageAppearance.svelte";
  import TeamPublicPageMedia from "$lib/components/teams/TeamPublicPageMedia.svelte";
  import { prepareImage } from "$lib/utils/prepare-image";

  const teamId = $derived(String(route.params.teamId ?? ""));
  const team = $derived(teamId ? teamsStore.getTeamById(teamId) : undefined);

  // Appartenance déduite de l'équipe en store (patron isTeamOwner).
  const isMember = $derived.by(() => {
    if (!team || !globalState.userId) return false;
    return team.members.some(
      (m) => m.id === globalState.userId || m.userId === globalState.userId,
    );
  });
  const isOwner = $derived(isMember && globalState.isTeamOwner(teamId));

  // --- Formulaire ---------------------------------------------------------
  let published = $state(false);
  let name = $state("");
  let city = $state("");
  let department = $state("");
  let annonces = $state("");
  let summary = $state("");
  let body = $state("");
  let region = $state("");
  let contactFormEnabled = $state(true);
  let contactEmail = $state("");
  let publicEventsEnabled = $state(true);
  let replyViaContactEmail = $state(false);
  let theme = $state("enka");
  let headingSize = $state("normal");
  let headingUnderline = $state(true);
  let headingCapitalize = $state(false);
  let sectionAboutTitle = $state(DEFAULT_SECTION_ABOUT_TITLE);
  let sectionAnnoncesTitle = $state(DEFAULT_SECTION_ANNONCES_TITLE);
  let sectionCantinesTitle = $state(DEFAULT_SECTION_CANTINES_TITLE);
  let sectionContactTitle = $state(DEFAULT_SECTION_CONTACT_TITLE);
  let contactFormIntro = $state(DEFAULT_CONTACT_FORM_INTRO);
  let logoPendingFile = $state<File | null>(null);
  let logoPendingUrl = $state<string | null>(null);
  let logoRemoved = $state(false);
  let logoError = $state<string | null>(null);
  let bannerPendingFile = $state<File | null>(null);
  let bannerPendingUrl = $state<string | null>(null);
  let bannerRemoved = $state(false);
  let bannerError = $state<string | null>(null);
  let initializedFor = $state<string | null>(null);
  let saving = $state(false);
  let confirmPublishSave = $state(false);
  let validationError = $state<{
    role: string;
    text: string;
    signature: string;
  } | null>(null);
  let touchedName = $state(false);
  let touchedEmail = $state(false);
  let baseline = $state("");

  type Tab = "contenu" | "apparence";
  let activeTab = $state<Tab>("contenu");

  const page = $derived(teamId ? teamPageStore.page(teamId) : null);
  const loaded = $derived(teamId ? teamPageStore.isLoaded(teamId) : false);
  const loading = $derived(teamId ? teamPageStore.isLoading(teamId) : false);
  const readError = $derived(teamId ? teamPageStore.readError(teamId) : null);

  const dirty = $derived(initializedFor !== null && signature() !== baseline);

  const nameValid = $derived(name.trim().length > 0);
  // L'adresse email de contact ne sert qu'aux réponses des visiteurs : elle
  // n'est requise que quand ce mode est actif sous un formulaire actif.
  const contactEmailRequired = $derived(
    contactFormEnabled && replyViaContactEmail,
  );
  const contactEmailValid = $derived(
    !contactEmailRequired || isValidTeamPageContactEmail(contactEmail),
  );
  // La bascule est un champ du formulaire : seuls le rôle, la lecture et
  // l'écriture en vol la désactivent. Une page publiée expose son contenu,
  // c'est la seule confirmation de l'écran.
  const publishDisabledReason = $derived.by(() => {
    if (!isOwner)
      return "Seuls les responsables de l'équipe peuvent modifier la page publique.";
    if (!loaded) return "Chargement de la page…";
    if (saving) return "Enregistrement en cours…";
    return "";
  });
  const publishToggleDisabled = $derived(!isOwner || !loaded || saving);
  const visibleValidationError = $derived(
    validationError && validationError.signature === signature()
      ? validationError
      : null,
  );
  // Nom public et email ne sont exigés que pour une page envoyée publiée :
  // un brouillon incomplet s'enregistre, et masquer n'est jamais bloqué
  // (règle miroir de `onRecordValidate`).
  const fieldError = $derived.by(() => {
    if (visibleValidationError) return visibleValidationError;
    if (!published) return null;
    if (touchedName && !nameValid)
      return {
        role: "public-page-name",
        text: "Renseignez un nom public pour publier la page.",
      };
    if (touchedEmail && !contactEmailValid)
      return {
        role: "public-page-contact-email",
        text: "Renseignez une adresse email valide pour recevoir les réponses par email.",
      };
    return null;
  });
  const publicPageUrl = $derived(
    page ? `${window.location.origin}/cantines/${page.slug}` : "",
  );
  const logoServerUrl = $derived(
    page?.logo ? teamPageFileUrl(page.id, page.logo) : null,
  );
  const bannerServerUrl = $derived(
    page?.banner ? teamPageFileUrl(page.id, page.banner) : null,
  );
  const logoPreviewUrl = $derived(
    logoRemoved ? null : (logoPendingUrl ?? logoServerUrl),
  );
  const bannerPreviewUrl = $derived(
    bannerRemoved ? null : (bannerPendingUrl ?? bannerServerUrl),
  );
  const showActions = $derived(!!team && isOwner);

  // L'identité est notifiée au store (le store ne lit ni globalState ni
  // pb.authStore). Un changement vide son cache.
  $effect(() => {
    const userId = globalState.userId;
    untrack(() => teamPageStore.setIdentity(userId ?? null));
  });

  // Charge la page pour un membre (TTL géré par le store). Un non-membre ne
  // déclenche aucune lecture.
  $effect(() => {
    const id = teamId;
    const member = isMember;
    const knownTeam = !!team;
    const userId = globalState.userId ?? null;
    if (!id || !member || !knownTeam || !userId) return;
    untrack(() => {
      void teamPageStore.load(id);
    });
  });

  // Remplit le formulaire une fois par équipe quand la lecture est résolue
  // (page présente ou absente). Une mutation ultérieure du store (publication)
  // ne réécrit pas la saisie en cours.
  $effect(() => {
    const id = teamId;
    const ready = loaded;
    const current = page;
    const member = isMember;
    if (!id || !member || !ready || initializedFor === id || saving) return;
    untrack(() => {
      initializedFor = id;
      fillFormFrom(current);
      baseline = signature();
    });
  });

  $effect(() => {
    navBarStore.setConfig({
      title: "Page publique",
      actions: showActions ? navActions : undefined,
      dockActions: showActions ? dockActions : undefined,
    });
  });

  function signature(): string {
    return JSON.stringify([
      published,
      name,
      city,
      department,
      annonces,
      summary,
      body,
      region,
      contactFormEnabled,
      contactEmail,
      publicEventsEnabled,
      replyViaContactEmail,
      theme,
      headingSize,
      headingUnderline,
      headingCapitalize,
      sectionAboutTitle,
      sectionAnnoncesTitle,
      sectionCantinesTitle,
      sectionContactTitle,
      contactFormIntro,
      logoPendingFile
        ? `logo:file:${logoPendingFile.name}:${logoPendingFile.size}`
        : logoRemoved
          ? "logo:removed"
          : "logo:keep",
      bannerPendingFile
        ? `banner:file:${bannerPendingFile.name}:${bannerPendingFile.size}`
        : bannerRemoved
          ? "banner:removed"
          : "banner:keep",
    ]);
  }

  function fillFormFrom(source: TeamPage | null): void {
    if (logoPendingUrl) URL.revokeObjectURL(logoPendingUrl);
    if (bannerPendingUrl) URL.revokeObjectURL(bannerPendingUrl);
    logoPendingFile = null;
    logoPendingUrl = null;
    logoRemoved = false;
    logoError = null;
    bannerPendingFile = null;
    bannerPendingUrl = null;
    bannerRemoved = false;
    bannerError = null;
    const teamName = (team?.name ?? "").slice(0, TEAM_PAGE_NAME_MAX).trimEnd();
    published = source?.published ?? false;
    name = source?.name ?? teamName;
    city = source?.city ?? "";
    department = source?.department ?? "";
    annonces = source?.annonces ?? "";
    summary = source?.summary ?? "";
    body = source?.body ?? "";
    region = source?.region ?? "";
    contactFormEnabled = source?.contactFormEnabled ?? true;
    contactEmail = source?.contactEmail ?? "";
    publicEventsEnabled = source?.publicEventsEnabled ?? true;
    replyViaContactEmail = source?.replyViaContactEmail ?? false;
    const rawTheme = source?.theme?.trim() ?? "";
    theme = TEAM_PAGE_THEMES.includes(rawTheme) ? rawTheme : "enka";
    const rawSize = source?.headingSize?.trim() ?? "";
    headingSize = TEAM_PAGE_HEADING_SIZES.includes(rawSize)
      ? rawSize
      : "normal";
    headingUnderline = source?.headingUnderline ?? true;
    headingCapitalize = source?.headingCapitalize ?? false;
    sectionAboutTitle = source?.sectionAboutTitle?.trim()
      ? source.sectionAboutTitle
      : DEFAULT_SECTION_ABOUT_TITLE;
    sectionAnnoncesTitle = source?.sectionAnnoncesTitle?.trim()
      ? source.sectionAnnoncesTitle
      : DEFAULT_SECTION_ANNONCES_TITLE;
    sectionCantinesTitle = source?.sectionCantinesTitle?.trim()
      ? source.sectionCantinesTitle
      : DEFAULT_SECTION_CANTINES_TITLE;
    sectionContactTitle = source?.sectionContactTitle?.trim()
      ? source.sectionContactTitle
      : DEFAULT_SECTION_CONTACT_TITLE;
    contactFormIntro = source?.contactFormIntro?.trim()
      ? source.contactFormIntro
      : DEFAULT_CONTACT_FORM_INTRO;
  }

  function currentPageInput(): TeamPageInput {
    return {
      published,
      name: name.trim(),
      city: city.trim(),
      department: department.trim(),
      annonces: annonces.trim(),
      summary: summary.trim(),
      body: body.trim(),
      region: isTeamPageRegion(region) ? region : "",
      contactEmail: contactEmail.trim(),
      contactFormEnabled,
      publicEventsEnabled,
      replyViaContactEmail,
      theme,
      headingSize,
      headingUnderline,
      headingCapitalize,
      sectionAboutTitle: sectionAboutTitle.trim(),
      sectionAnnoncesTitle: sectionAnnoncesTitle.trim(),
      sectionCantinesTitle: sectionCantinesTitle.trim(),
      sectionContactTitle: sectionContactTitle.trim(),
      contactFormIntro: contactFormIntro.trim(),
    };
  }

  function goBack() {
    navigate("/dashboard");
  }

  function touchField(role: string): void {
    if (role === "public-page-name") touchedName = true;
    if (role === "public-page-contact-email") touchedEmail = true;
  }

  /**
   * Validation locale ordonnée avant écriture, pour une page envoyée publiée
   * seulement : nom public, puis email quand les réponses par email sont
   * actives. Un brouillon part tel quel (même règle que `onRecordValidate`).
   */
  function validationProblem(): { role: string; text: string } | null {
    if (!published) return null;
    if (!nameValid) {
      return {
        role: "public-page-name",
        text: "Renseignez un nom public pour publier la page.",
      };
    }
    if (!contactEmailValid) {
      return {
        role: "public-page-contact-email",
        text: "Renseignez une adresse email valide pour recevoir les réponses par email.",
      };
    }
    return null;
  }

  function revealField(role: string): void {
    const element = document.querySelector<HTMLElement>(
      `[data-role="${role}"]`,
    );
    if (!element) return;
    element.scrollIntoView?.({ block: "center" });
    element.focus?.();
  }

  const FIELD_TAB: Record<string, Tab> = {
    "public-page-name": "contenu",
    "public-page-contact-email": "contenu",
  };

  const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
  const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

  async function selectImage(kind: "logo" | "banner", file: File) {
    const max = kind === "logo" ? 512 : 1600;
    const setError =
      kind === "logo"
        ? (v: string | null) => (logoError = v)
        : (v: string | null) => (bannerError = v);
    const getPendingUrl = () =>
      kind === "logo" ? logoPendingUrl : bannerPendingUrl;
    const setPending = (f: File | null, url: string | null) => {
      if (kind === "logo") {
        logoPendingFile = f;
        logoPendingUrl = url;
        logoRemoved = false;
      } else {
        bannerPendingFile = f;
        bannerPendingUrl = url;
        bannerRemoved = false;
      }
    };
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setError("Format d'image non supporté (jpeg, png, webp).");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError("Image trop volumineuse (2 Mo max).");
      return;
    }
    setError(null);
    const prev = getPendingUrl();
    if (prev) URL.revokeObjectURL(prev);
    const prepared = await prepareImage(file, max);
    setPending(prepared, URL.createObjectURL(prepared));
  }

  function removeImage(kind: "logo" | "banner") {
    if (kind === "logo") {
      if (logoPendingUrl) URL.revokeObjectURL(logoPendingUrl);
      logoPendingFile = null;
      logoPendingUrl = null;
      logoRemoved = true;
      logoError = null;
    } else {
      if (bannerPendingUrl) URL.revokeObjectURL(bannerPendingUrl);
      bannerPendingFile = null;
      bannerPendingUrl = null;
      bannerRemoved = true;
      bannerError = null;
    }
  }

  onDestroy(() => {
    if (logoPendingUrl) URL.revokeObjectURL(logoPendingUrl);
    if (bannerPendingUrl) URL.revokeObjectURL(bannerPendingUrl);
  });

  async function savePage() {
    if (!allowWrite()) return;
    if (!teamId || !dirty || !isOwner) return;

    const problem = validationProblem();
    if (problem) {
      touchedName = problem.role === "public-page-name" ? true : touchedName;
      touchedEmail =
        problem.role === "public-page-contact-email" ? true : touchedEmail;
      validationError = { ...problem, signature: signature() };
      toastService.error(problem.text);
      const targetTab = FIELD_TAB[problem.role] ?? activeTab;
      if (targetTab !== activeTab) activeTab = targetTab;
      revealField(problem.role);
      await tick();
      revealField(problem.role);
      return;
    }
    validationError = null;

    // Exposer la page passe par une confirmation ; l'annulation ne touche à
    // rien — le formulaire reste sale, la bascule à sa nouvelle valeur.
    if (published && !(page?.published ?? false)) {
      confirmPublishSave = true;
      return;
    }
    await persistPage();
  }

  function cancelPublishSave() {
    confirmPublishSave = false;
  }

  async function confirmPublishAndSave() {
    confirmPublishSave = false;
    if (!allowWrite()) return;
    await persistPage();
  }

  /** L'écriture unique du formulaire : contenu, médias et état de publication. */
  async function persistPage() {
    if (!teamId || !isOwner) return;
    saving = true;
    try {
      const input = currentPageInput();
      const files =
        logoPendingFile || logoRemoved || bannerPendingFile || bannerRemoved
          ? {
              logo: logoRemoved ? null : (logoPendingFile ?? undefined),
              banner: bannerRemoved ? null : (bannerPendingFile ?? undefined),
            }
          : undefined;
      const saved = page
        ? await teamPageStore.update(teamId, page.id, input, files)
        : await teamPageStore.create(teamId, input, files);
      initializedFor = teamId;
      fillFormFrom(saved);
      await tick();
      baseline = signature();
      toastService.success(
        saved.published
          ? "Les changements sont visibles publiquement d'ici 5 minutes."
          : "Page enregistrée en brouillon : elle n'est pas visible publiquement.",
      );
    } catch (err) {
      const data = (err as { response?: { data?: Record<string, unknown> } })
        ?.response?.data;
      if (data?.logo) {
        logoError = "Le serveur a refusé l'image (logo).";
        activeTab = "apparence";
      }
      if (data?.banner) {
        bannerError = "Le serveur a refusé l'image (bannière).";
        activeTab = "apparence";
      }
      reportActionError(err, { context: "TeamPublicPageEdit.savePage" });
    } finally {
      saving = false;
    }
  }

  function retryLoad() {
    if (!teamId) return;
    void teamPageStore.load(teamId, { force: true });
  }

  // --- Onglets ------------------------------------------------------------
  const TABS: Tab[] = ["contenu", "apparence"];

  function focusTab(tab: Tab): void {
    const el = document.querySelector<HTMLElement>(`[data-tab="${tab}"]`);
    el?.focus();
  }

  function handleTabKeydown(event: KeyboardEvent): void {
    const idx = TABS.indexOf(activeTab);
    let next = idx;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      next = (idx + 1) % TABS.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      next = (idx - 1 + TABS.length) % TABS.length;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = TABS.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    activeTab = TABS[next];
    tick().then(() => focusTab(TABS[next]));
  }
</script>

{#snippet saveAction()}
  <button
    class="btn btn-primary btn-sm"
    data-action="public-page-save"
    onclick={savePage}
    disabled={!dirty || saving || !loaded || !isOwner}
  >
    {#if saving}
      <span class="loading loading-sm loading-spinner"></span>
    {:else}
      <Save size={18} class="mr-1" />
    {/if}
    <span>Enregistrer</span>
  </button>
{/snippet}

{#snippet navActions()}
  <div class="flex items-center gap-2">
    {@render saveAction()}
  </div>
{/snippet}

{#snippet dockActions()}
  {@render saveAction()}
{/snippet}

<PageContent width="reading">
  <PageBack label="Retour au tableau de bord" go={goBack} />

  {#if !teamId || !team}
    <div class="alert alert-warning" role="alert">
      <span>Équipe introuvable.</span>
    </div>
    <div class="mt-4">
      <button class="btn btn-primary btn-sm" onclick={goBack}>
        Retour au tableau de bord
      </button>
    </div>
  {:else if !isMember}
    <PageHeader title="Page publique">
      {#snippet meta()}
        <p
          class="text-base-content/70 text-sm"
          data-role="public-page-team-name"
        >
          {team.name}
        </p>
      {/snippet}
    </PageHeader>
    <div
      class="alert alert-warning"
      role="alert"
      data-role="public-page-forbidden"
    >
      <span>La page publique est réservée aux responsables de l'équipe.</span>
    </div>
    <div class="mt-4">
      <button class="btn btn-primary btn-sm" onclick={goBack}>
        Retour au tableau de bord
      </button>
    </div>
  {:else}
    <PageHeader title="Page publique -  {team.name}">
      {#snippet badge()}
        {#if page}
          <span
            class="badge badge-soft whitespace-nowrap {page.published
              ? 'badge-success'
              : ''}"
            data-role="public-page-status"
          >
            {page.published ? "Publiée" : "Brouillon"}
          </span>
        {/if}
      {/snippet}

      {#snippet actions()}
        {#if page?.published}
          <a
            class="btn btn-outline"
            href={publicPageUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-action="open-public-page"
          >
            <ExternalLink size={16} />
            Voir la page publique
          </a>
        {/if}
        <a
          class="btn btn-ghost"
          href="/cantines"
          target="_blank"
          rel="noopener noreferrer"
          data-action="open-directory"
        >
          <Store size={16} />
          Voir les autres cantines
        </a>
      {/snippet}
    </PageHeader>

    {#if !isOwner}
      <div
        class="alert alert-info mb-4"
        role="status"
        data-role="public-page-readonly-hint"
      >
        <span
          >Seuls les responsables de l'équipe peuvent modifier la page publique.</span
        >
      </div>
    {/if}

    <p
      class="text-base-content/80 mb-6 leading-relaxed"
      data-role="public-page-intro"
    >
      Votre page publique est la vitrine de votre cantine : une fois publiée,
      elle est visible par tout le monde et présente votre équipe, vos
      prochaines cantines et un formulaire pour vous contacter. Elle est
      distincte de la description interne, réservée aux membres de votre équipe.
    </p>

    <!-- Bascule de publication en tête -->
    <section
      class="card bg-base-100 mb-6 shadow-xl"
      data-role="public-page-publish-toggle"
    >
      <div class="card-body">
        <h2 class="card-title flex items-center gap-2">
          <Globe class="size-5" aria-hidden="true" />
          Page publique
        </h2>
        <label class="toggle-row">
          <input
            type="checkbox"
            class="toggle toggle-primary toggle-lg"
            bind:checked={published}
            data-action="toggle-publish"
            disabled={publishToggleDisabled}
          />
          <span class="toggle-row-label">Page visible publiquement</span>
        </label>
        {#if publishDisabledReason}
          <p
            class="text-base-content/70 text-sm"
            data-role="publish-disabled-reason"
          >
            {publishDisabledReason}
          </p>
        {/if}
        <p class="text-base-content/70 text-sm" data-role="publish-hint">
          {published
            ? "La page deviendra publique à l'enregistrement ; les changements sont visibles d'ici 5 minutes."
            : "La page reste un brouillon, invisible publiquement, jusqu'à sa publication."}
        </p>
      </div>
    </section>

    {#if !loaded && !readError}
      <div
        class="flex justify-center py-12"
        data-role="public-page-loading"
        role="status"
      >
        <div class="text-center">
          <div class="loading loading-lg loading-spinner text-primary"></div>
          <p class="text-base-content/60 mt-4 text-sm">
            Chargement de la page publique...
          </p>
        </div>
      </div>
    {:else if readError && !page}
      <RetryNotice
        message="Impossible de charger la page publique."
        retrying={loading}
        onRetry={retryLoad}
      />
    {:else}
      {#if !page}
        <div
          class="rounded-box border-base-200 bg-base-200 mb-6 border-2 border-dashed px-4 py-6 text-center"
          data-role="public-page-empty"
        >
          <Globe class="mx-auto mb-2 opacity-40" size={32} />
          <p class="text-base-content/70 text-sm">
            Pas encore de page publique — enregistrez pour la créer.
          </p>
        </div>
      {/if}

      <!-- Onglets -->
      <div
        class="tabs tabs-border sm:tabs-lg mb-6 flex-wrap font-bold"
        role="tablist"
        aria-label="Configuration de la page publique"
      >
        <button
          type="button"
          role="tab"
          data-tab="contenu"
          id="tab-contenu"
          aria-selected={activeTab === "contenu"}
          aria-controls="panel-contenu"
          tabindex={activeTab === "contenu" ? 0 : -1}
          class="tab {activeTab === 'contenu' ? 'tab-active' : ''}"
          onclick={() => (activeTab = "contenu")}
          onkeydown={handleTabKeydown}
        >
          <FileText class="mr-1 size-4" aria-hidden="true" />
          Contenu
        </button>
        <button
          type="button"
          role="tab"
          data-tab="apparence"
          id="tab-apparence"
          aria-selected={activeTab === "apparence"}
          aria-controls="panel-apparence"
          tabindex={activeTab === "apparence" ? 0 : -1}
          class="tab {activeTab === 'apparence' ? 'tab-active' : ''}"
          onclick={() => (activeTab = "apparence")}
          onkeydown={handleTabKeydown}
        >
          <Palette class="mr-1 size-4" aria-hidden="true" />
          Apparence
        </button>
      </div>

      {#if activeTab === "contenu"}
        <div
          role="tabpanel"
          id="panel-contenu"
          aria-labelledby="tab-contenu"
          data-tabpanel="contenu"
          class="space-y-6"
        >
          <TeamPublicPageFields
            bind:name
            bind:city
            bind:department
            bind:annonces
            bind:summary
            bind:body
            bind:region
            bind:contactFormEnabled
            bind:contactEmail
            bind:publicEventsEnabled
            bind:replyViaContactEmail
            bind:sectionAboutTitle
            bind:sectionAnnoncesTitle
            bind:sectionCantinesTitle
            bind:sectionContactTitle
            bind:contactFormIntro
            slug={page?.slug ?? ""}
            {publicPageUrl}
            requireForPublish={published}
            disabled={saving || !isOwner}
            {fieldError}
            onTouch={touchField}
          />
        </div>
      {:else}
        <div
          role="tabpanel"
          id="panel-apparence"
          aria-labelledby="tab-apparence"
          data-tabpanel="apparence"
          class="space-y-6"
        >
          <TeamPublicPageAppearance
            bind:theme
            bind:headingSize
            bind:headingUnderline
            bind:headingCapitalize
            disabled={saving || !isOwner}
          />

          <TeamPublicPageMedia
            {logoPreviewUrl}
            {bannerPreviewUrl}
            {logoError}
            {bannerError}
            disabled={saving || !isOwner}
            onLogoSelect={(f) => selectImage("logo", f)}
            onBannerSelect={(f) => selectImage("banner", f)}
            onLogoRemove={() => removeImage("logo")}
            onBannerRemove={() => removeImage("banner")}
          />
        </div>
      {/if}
    {/if}
  {/if}
</PageContent>

<UnsavedChangesGuard
  routeKey={`team-public-page-${teamId}`}
  shouldProtect={() => dirty && isOwner}
  message="Vous avez des modifications non sauvegardées. Voulez-vous quitter sans enregistrer ?"
/>

<ConfirmModal
  isOpen={confirmPublishSave}
  title="Publier la page publique"
  message="La page sera enregistrée et accessible publiquement à tous à l'adresse du lien public."
  variant="warning"
  confirmLabel="Publier"
  cancelLabel="Annuler"
  onConfirm={confirmPublishAndSave}
  onCancel={cancelPublishSave}
/>

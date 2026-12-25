<script lang="ts">
  /**
   * Configuration de la page publique d'une équipe (page drill-in, owners
   * seuls — la règle serveur `team_pages` est owners).
   *
   * La page vit hors moteur de sync via `TeamPageStore` (cache mémoire TTL
   * 60 s). Le formulaire couvre l'identité publique (nom, ville, département,
   * annonces), la présentation, le contact et le slug en lecture seule. Le
   * brouillon est créé au premier enregistrement ; la publication est une
   * bascule explicite confirmée par `ConfirmModal`.
   */
  import { untrack } from "svelte";
  import { Copy, ExternalLink, Eye, Globe, Save, Store } from "@lucide/svelte";
  import { navigate, route } from "$lib/router";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { teamPageStore } from "$lib/stores/TeamPageStore.svelte";
  import {
    isTeamPageRegion,
    isValidTeamPageContactEmail,
    TEAM_PAGE_NAME_MAX,
    type TeamPage,
    type TeamPageInput,
  } from "$lib/services/pb-team-pages";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { copyLink } from "$lib/utils/share-utils";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import PageBack from "$lib/components/ui/PageBack.svelte";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import UnsavedChangesGuard from "$lib/components/ui/UnsavedChangesGuard.svelte";
  import TeamPublicPageFields from "$lib/components/teams/TeamPublicPageFields.svelte";
  import TeamPagePreviewModal from "$lib/components/teams/TeamPagePreviewModal.svelte";

  const teamId = $derived(String(route.params.teamId ?? ""));
  const team = $derived(teamId ? teamsStore.getTeamById(teamId) : undefined);
  const isOwner = $derived(teamId ? globalState.isTeamOwner(teamId) : false);

  // --- Formulaire ---------------------------------------------------------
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
  // Baseline d'ouverture : signature des champs au remplissage puis après
  // save. Le dirty est dérivé, jamais recalculé par un effet (canon
  // LoanReturnForm, docs/ui-conventions.md § Formulaires d'édition).
  let baseline = $state("");
  let initializedFor = $state<string | null>(null);
  let saving = $state(false);
  let publishBusy = $state(false);
  let confirmPublishToggle = $state(false);
  let previewOpen = $state(false);
  let previewSlug = $state<string | null>(null);
  let validationError = $state<{
    role: string;
    text: string;
    signature: string;
  } | null>(null);

  const page = $derived(teamId ? teamPageStore.page(teamId) : null);
  const loaded = $derived(teamId ? teamPageStore.isLoaded(teamId) : false);
  const loading = $derived(teamId ? teamPageStore.isLoading(teamId) : false);
  const readError = $derived(teamId ? teamPageStore.readError(teamId) : null);

  const dirty = $derived(initializedFor !== null && signature() !== baseline);

  const nameValid = $derived(name.trim().length > 0);
  const contactEmailValid = $derived(
    !contactFormEnabled || isValidTeamPageContactEmail(contactEmail),
  );
  const pageValid = $derived(nameValid && contactEmailValid);
  const publishBlockReason = $derived.by(() => {
    if (dirty) return "Enregistrez vos modifications avant de publier";
    if (!nameValid) return "Renseignez un nom public pour publier la page.";
    if (!contactEmailValid)
      return "Renseignez une adresse email valide pour publier avec le formulaire de contact.";
    return "";
  });
  const publishBlocked = $derived(dirty || !pageValid || saving || publishBusy);
  const visibleValidationError = $derived(
    validationError && validationError.signature === signature()
      ? validationError
      : null,
  );
  const publicPageUrl = $derived(
    page ? `${window.location.origin}/cantines/${page.slug}` : "",
  );
  const showActions = $derived(!!team && isOwner);

  // L'identité est notifiée au store (le store ne lit ni globalState ni
  // pb.authStore). Un changement vide son cache.
  $effect(() => {
    const userId = globalState.userId;
    untrack(() => teamPageStore.setIdentity(userId ?? null));
  });

  // Charge la page pour un owner (TTL géré par le store). Un non-owner ne
  // déclenche aucune lecture : la règle API la refuserait.
  $effect(() => {
    const id = teamId;
    const owner = isOwner;
    const knownTeam = !!team;
    const userId = globalState.userId ?? null;
    if (!id || !owner || !knownTeam || !userId) return;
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
    if (!id || !isOwner || !ready || initializedFor === id) return;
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
    ]);
  }

  function fillFormFrom(source: TeamPage | null): void {
    const teamName = (team?.name ?? "").slice(0, TEAM_PAGE_NAME_MAX).trimEnd();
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
  }

  function currentPageInput(): TeamPageInput {
    return {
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
    };
  }

  function goBack() {
    navigate("/dashboard");
  }

  /** Validation locale ordonnée avant écriture : nom public, puis email si formulaire actif. */
  function validationProblem(): { role: string; text: string } | null {
    if (!nameValid) {
      return {
        role: "public-page-name",
        text: "Renseignez un nom public pour enregistrer la page.",
      };
    }
    if (!contactEmailValid) {
      return {
        role: "public-page-contact-email",
        text: "Renseignez une adresse email valide pour enregistrer la page avec le formulaire de contact.",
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

  async function savePage() {
    if (!allowWrite()) return;
    if (!teamId || !dirty) return;

    const problem = validationProblem();
    if (problem) {
      validationError = { ...problem, signature: signature() };
      toastService.error(problem.text);
      revealField(problem.role);
      return;
    }
    validationError = null;

    saving = true;
    try {
      const input = currentPageInput();
      const saved = page
        ? await teamPageStore.update(teamId, page.id, input)
        : await teamPageStore.create(teamId, input);
      // Relit l'état persisté (le serveur a généré le slug et forcé le
      // brouillon) : la baseline recapturée rend Enregistrer inactif.
      fillFormFrom(saved);
      baseline = signature();
      initializedFor = teamId;
    } catch (err) {
      reportActionError(err, { context: "TeamPublicPageEdit.savePage" });
    } finally {
      saving = false;
    }
  }

  function requestPublishToggle() {
    if (!page || dirty || !pageValid) return;
    confirmPublishToggle = true;
  }

  async function togglePublished() {
    if (!allowWrite()) return;
    if (!teamId || !page || dirty || !pageValid) return;

    publishBusy = true;
    try {
      await teamPageStore.setPublished(teamId, page.id, !page.published);
      confirmPublishToggle = false;
    } catch (err) {
      reportActionError(err, {
        context: "TeamPublicPageEdit.togglePublished",
      });
    } finally {
      publishBusy = false;
    }
  }

  function openPreview() {
    if (!page) return;
    previewSlug = page.slug;
    previewOpen = true;
  }

  function closePreview() {
    previewOpen = false;
  }

  function retryLoad() {
    if (!teamId) return;
    void teamPageStore.load(teamId, { force: true });
  }
</script>

{#snippet saveAction()}
  <button
    class="btn btn-primary btn-sm"
    data-action="public-page-save"
    onclick={savePage}
    disabled={!dirty || saving || publishBusy || !loaded}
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
  {:else if !isOwner}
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

    <p
      class="text-base-content/80 mb-6 leading-relaxed"
      data-role="public-page-intro"
    >
      Votre page publique est la vitrine de votre cantine : une fois publiée,
      elle est visible par tout le monde et présente votre équipe, vos
      prochaines cantines et un formulaire pour vous contacter. Elle est
      distincte de la description interne, réservée aux membres de votre équipe.
    </p>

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
            Pas encore de page publique — enregistrez pour créer le brouillon.
          </p>
        </div>
      {/if}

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
        slug={page?.slug ?? ""}
        disabled={saving || publishBusy}
        fieldError={visibleValidationError}
      />

      {#if page}
        <section
          class="border-line mt-6 space-y-3 border-t pt-4"
          data-section="publication"
        >
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="btn btn-sm {page.published
                ? 'btn-warning'
                : 'btn-primary'}"
              data-action="toggle-publish"
              onclick={requestPublishToggle}
              disabled={publishBlocked}
              aria-busy={publishBusy}
            >
              {#if publishBusy}
                <span class="loading loading-xs loading-spinner"></span>
              {/if}
              {page.published ? "Masquer la page" : "Publier la page"}
            </button>
          </div>
          {#if publishBlockReason}
            <p class="text-xs opacity-70" data-role="publish-block-reason">
              {publishBlockReason}
            </p>
          {/if}
        </section>

        <section
          class="border-line mt-6 space-y-3 border-t pt-4"
          data-section="public-page-link"
        >
          <h4 class="text-base font-semibold">Lien public</h4>
          <code
            class="bg-base-200 rounded-box block overflow-x-auto px-3 py-2 font-mono text-xs"
            data-role="public-page-url">{publicPageUrl}</code
          >
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              class="btn btn-sm btn-outline"
              data-action="copy-public-link"
              onclick={() => void copyLink(publicPageUrl)}
            >
              <Copy size={16} />
              Copier le lien public
            </button>
            <button
              type="button"
              class="btn btn-sm btn-outline"
              data-action="public-page-preview"
              onclick={openPreview}
            >
              <Eye size={16} />
              Aperçu
            </button>
          </div>
        </section>
      {/if}
    {/if}
  {/if}
</PageContent>

<UnsavedChangesGuard
  routeKey={`team-public-page-${teamId}`}
  shouldProtect={() => dirty}
  message="Vous avez des modifications non sauvegardées. Voulez-vous quitter sans enregistrer ?"
/>

{#if page}
  <ConfirmModal
    isOpen={confirmPublishToggle}
    title={page.published
      ? "Masquer la page publique"
      : "Publier la page publique"}
    message={page.published
      ? "La page publique ne sera plus accessible (404) tant qu'elle n'est pas republiée."
      : "La page publique sera accessible publiquement à tous à l'adresse du lien public."}
    variant="warning"
    confirmLabel={page.published ? "Masquer" : "Publier"}
    cancelLabel="Annuler"
    onConfirm={togglePublished}
    onCancel={() => (confirmPublishToggle = false)}
  />
{/if}

<TeamPagePreviewModal
  isOpen={previewOpen}
  slug={previewSlug}
  onClose={closePreview}
/>

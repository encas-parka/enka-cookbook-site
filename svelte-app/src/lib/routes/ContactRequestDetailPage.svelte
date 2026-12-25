<script lang="ts">
  /**
   * Détail d'une demande de contact (page drill-in) : expéditeur, objet,
   * message initial, fil à deux voix (`messages`, auteurs visiteur/équipe),
   * formulaire de réponse par email, archivage (membres) et suppression
   * définitive (owners).
   *
   * À l'ouverture d'une demande encore `new`, la page pose `status = "read"`
   * par update partiel `{ status: "read" }` (seule transition permise par la
   * règle update ; un record complet périmé serait refusé par les gardes
   * `:changed`). Une seule tentative par demande montée.
   */
  import { untrack } from "svelte";
  import { Archive, Send, Trash2 } from "@lucide/svelte";
  import { navigate, route } from "$lib/router";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { contactRequestsStore } from "$lib/stores/ContactRequestsStore.svelte";
  import {
    CONTACT_REPLY_MAX,
    parseContactMessages,
  } from "$lib/services/pb-contact-requests";
  import {
    contactRequestStatusBadgeClass,
    contactRequestStatusLabel,
    formatContactRequestDate,
    formatContactRequestEventDate,
  } from "$lib/utils/contact-request-status";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { toastService } from "$lib/services/toast.service.svelte";
  import PageBack from "$lib/components/ui/PageBack.svelte";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";

  const teamId = $derived(String(route.params.teamId ?? ""));
  const requestId = $derived(String(route.params.requestId ?? ""));
  const team = $derived(teamId ? teamsStore.getTeamById(teamId) : undefined);

  let replyBody = $state("");
  let sendingReply = $state(false);
  let replyError = $state<string | null>(null);
  let archiving = $state(false);
  let pendingDelete = $state(false);
  let deleting = $state(false);
  let markReadAttempted = $state<string | null>(null);

  $effect(() => {
    const userId = globalState.userId ?? null;
    untrack(() => contactRequestsStore.setIdentity(userId));
  });

  $effect(() => {
    const id = teamId;
    const userId = globalState.userId ?? null;
    if (!id || !userId) return;
    untrack(() => {
      void contactRequestsStore.load(id);
    });
  });

  // Titre navbar : continuité de la boîte de réception. Sans config, le
  // header garderait le titre de la page précédente (NavBarStore.title n'est
  // pas estampillé par le chemin).
  $effect(() => {
    navBarStore.setConfig({ title: "Demandes de contact" });
  });

  const loaded = $derived(
    teamId ? contactRequestsStore.isLoaded(teamId) : false,
  );
  const loading = $derived(
    teamId ? contactRequestsStore.isLoading(teamId) : false,
  );
  const readError = $derived(
    teamId ? contactRequestsStore.readError(teamId) : null,
  );
  const request = $derived(
    teamId && requestId
      ? contactRequestsStore.findRequest(teamId, requestId)
      : null,
  );
  const messages = $derived(parseContactMessages(request?.messages));
  const eventDate = $derived(
    request && request.requestType === "event"
      ? formatContactRequestEventDate(request.eventDate)
      : "",
  );
  const isOwner = $derived(globalState.isTeamOwner(teamId));
  const replyValid = $derived(
    replyBody.trim().length > 0 && replyBody.length <= CONTACT_REPLY_MAX,
  );

  // Passage `new → read` à l'ouverture : update partiel, une tentative par
  // demande. Un échec laisse le statut `new` et se signale sans boucle.
  $effect(() => {
    const id = teamId;
    const reqId = requestId;
    const current = request;
    if (!id || !reqId || !current || current.status !== "new") return;
    if (markReadAttempted === reqId) return;
    untrack(() => {
      markReadAttempted = reqId;
      void contactRequestsStore.markRead(id, reqId).catch((error) => {
        reportActionError(error, {
          context: "ContactRequestDetailPage.markRead",
        });
      });
    });
  });

  function goBackToList() {
    if (!teamId) {
      navigate("/dashboard");
      return;
    }
    navigate(`/dashboard/teams/${teamId}/contact`);
  }

  async function handleReplySubmit(event: Event) {
    event.preventDefault();
    if (!replyValid || sendingReply) return;
    if (!allowWrite()) return;

    sendingReply = true;
    replyError = null;
    try {
      const fresh = await contactRequestsStore.reply(
        teamId,
        requestId,
        replyBody,
      );
      replyBody = "";
      toastService.success("Réponse envoyée");
      if (!fresh) {
        // Réponse acceptée côté serveur mais relecture différée : la liste
        // est rechargée pour retrouver le statut et la réponse.
        await contactRequestsStore.load(teamId, { force: true });
      }
    } catch (error) {
      replyError = reportActionError(error, {
        context: "ContactRequestDetailPage.reply",
      });
    } finally {
      sendingReply = false;
    }
  }

  async function handleArchive() {
    if (archiving) return;
    if (!allowWrite()) return;

    archiving = true;
    try {
      await contactRequestsStore.archive(teamId, requestId);
      toastService.success("Demande archivée");
    } catch (error) {
      reportActionError(error, {
        context: "ContactRequestDetailPage.archive",
      });
    } finally {
      archiving = false;
    }
  }

  async function handleDelete() {
    if (deleting || !pendingDelete) return;
    if (!allowWrite()) return;

    deleting = true;
    try {
      await contactRequestsStore.remove(teamId, requestId);
      pendingDelete = false;
      toastService.success("Demande supprimée");
      goBackToList();
    } catch (error) {
      pendingDelete = false;
      reportActionError(error, {
        context: "ContactRequestDetailPage.delete",
      });
    } finally {
      deleting = false;
    }
  }
</script>

<PageContent width="reading">
  <PageBack
    label="Retour aux demandes de contact"
    go={goBackToList}
    disabled={sendingReply || archiving || deleting}
  />

  {#if !teamId || !requestId}
    <div class="alert alert-warning" role="alert">
      <span>Demande de contact introuvable.</span>
    </div>
  {:else if !loaded && !readError}
    <div class="flex justify-center py-12" data-role="contact-loading">
      <div class="text-center">
        <div class="loading loading-lg loading-spinner text-primary"></div>
        <p class="text-base-content/60 mt-4 text-sm">
          Chargement de la demande...
        </p>
      </div>
    </div>
  {:else if readError && !request}
    <RetryNotice
      message="Impossible de charger la demande de contact."
      retrying={loading}
      onRetry={() => {
        void contactRequestsStore.load(teamId, { force: true });
      }}
    />
  {:else if !request}
    <div
      class="rounded-box border-base-200 bg-base-200 border-2 border-dashed py-16 text-center"
      data-role="contact-not-found"
    >
      <p class="text-base-content/70 text-sm">
        Cette demande de contact est introuvable ou vous n'y avez pas accès.
      </p>
    </div>
  {:else}
    <PageHeader title={request.senderName}>
      {#snippet badge()}
        <span
          class="badge badge-soft whitespace-nowrap {contactRequestStatusBadgeClass(
            request.status,
          )}"
          data-role="contact-status"
        >
          {contactRequestStatusLabel(request.status)}
        </span>
      {/snippet}

      {#snippet meta()}
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <a
            class="link break-all"
            href={`mailto:${request.senderEmail}`}
            data-role="contact-sender-email"
          >
            {request.senderEmail}
          </a>
          <span class="text-base-content/60" data-role="contact-date">
            Reçue le {formatContactRequestDate(request.created, true)}
          </span>
          {#if request.subject}
            <span data-role="contact-subject">Objet : {request.subject}</span>
          {/if}
          {#if team}
            <span class="text-base-content/60">Équipe {team.name}</span>
          {/if}
        </div>
      {/snippet}

      {#snippet actions()}
        {#if request.status !== "archived"}
          <button
            class="btn gap-1"
            data-action="archive-request"
            disabled={archiving || sendingReply || deleting}
            onclick={handleArchive}
          >
            {#if archiving}
              <span class="loading loading-sm loading-spinner"></span>
            {:else}
              <Archive size={16} />
            {/if}
            Archiver
          </button>
        {/if}
        {#if isOwner}
          <button
            class="btn btn-outline btn-error gap-1"
            data-action="delete-request"
            disabled={deleting || sendingReply || archiving}
            onclick={() => (pendingDelete = true)}
          >
            <Trash2 size={16} />
            Supprimer la demande
          </button>
        {/if}
      {/snippet}
    </PageHeader>

    <section
      class="rounded-box border-line bg-base-100 mb-6 border p-4 shadow-sm"
      data-section="contact-message"
    >
      <h2 class="mb-2 text-base font-semibold">Message</h2>
      <p class="text-base-content/60 mb-1 text-xs">
        Visiteur — {formatContactRequestDate(request.created, true)}
      </p>
      <p class="text-sm whitespace-pre-line" data-role="contact-message">
        {request.message}
      </p>
    </section>

    {#if request.requestType === "event"}
      <section
        class="rounded-box border-line bg-base-100 mb-6 border p-4 shadow-sm"
        data-section="contact-event"
      >
        <h2 class="mb-2 text-base font-semibold">Proposition d'événement</h2>
        <dl class="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
          {#if eventDate}
            <div>
              <dt class="text-base-content/60">Date de l'événement</dt>
              <dd data-role="contact-event-date">{eventDate}</dd>
            </div>
          {/if}
          {#if (request.eventCovers ?? 0) > 0}
            <div>
              <dt class="text-base-content/60">Couverts</dt>
              <dd data-role="contact-event-covers">{request.eventCovers}</dd>
            </div>
          {/if}
          {#if request.eventLocation}
            <div>
              <dt class="text-base-content/60">Lieu</dt>
              <dd data-role="contact-event-location">
                {request.eventLocation}
              </dd>
            </div>
          {/if}
        </dl>
      </section>
    {/if}

    <section
      class="rounded-box border-line bg-base-100 mb-6 border p-4 shadow-sm"
      data-section="contact-messages"
    >
      <h2 class="mb-3 text-base font-semibold">Échanges</h2>
      {#if messages.length === 0}
        <p class="text-base-content/60 text-sm" data-role="contact-no-messages">
          Aucun échange pour le moment.
        </p>
      {:else}
        <ol class="space-y-3">
          {#each messages as entry, index (index)}
            <li
              class="border-line bg-base-200/60 rounded-lg border p-3"
              data-role="contact-message-entry"
            >
              <p class="text-base-content/60 text-xs">
                {entry.author === "visitor"
                  ? "Visiteur"
                  : entry.byName || "Équipe"} — {formatContactRequestDate(
                  entry.at,
                  true,
                )}
                {#if entry.author === "team" && !entry.emailOk}
                  <span>· email non envoyé</span>
                {/if}
              </p>
              <p class="mt-1 text-sm whitespace-pre-line">{entry.body}</p>
            </li>
          {/each}
        </ol>
      {/if}
    </section>

    <section
      class="rounded-box border-line bg-base-100 border p-4 shadow-sm"
      data-section="contact-reply-form"
    >
      <h2 class="mb-2 text-base font-semibold">Répondre au visiteur</h2>
      <p class="text-base-content/70 mb-3 text-sm">
        La réponse est envoyée par email au visiteur et conservée dans
        l'historique de la demande. Le visiteur peut poursuivre l'échange par le
        lien présent dans cet email.
      </p>

      <form onsubmit={handleReplySubmit}>
        <label class="label" for="contact-reply-body">Votre réponse</label>
        <textarea
          id="contact-reply-body"
          class="textarea w-full"
          data-role="reply-body"
          rows="5"
          maxlength={CONTACT_REPLY_MAX}
          placeholder="Écrivez votre réponse au visiteur…"
          bind:value={replyBody}
          disabled={sendingReply}></textarea>
        <div class="text-base-content/60 mt-1 text-right text-xs">
          {replyBody.length}/{CONTACT_REPLY_MAX}
        </div>

        {#if replyError}
          <div
            class="alert alert-error alert-soft mt-3"
            role="alert"
            data-role="reply-error"
          >
            <span>{replyError}</span>
          </div>
        {/if}

        <div class="mt-4 flex justify-end">
          <button
            type="submit"
            class="btn btn-primary gap-1"
            data-action="send-reply"
            disabled={!replyValid || sendingReply}
          >
            {#if sendingReply}
              <span class="loading loading-sm loading-spinner"></span>
            {:else}
              <Send size={16} />
            {/if}
            Envoyer la réponse
          </button>
        </div>
      </form>
    </section>
  {/if}
</PageContent>

{#if pendingDelete}
  <ConfirmModal
    isOpen={pendingDelete}
    title="Supprimer la demande"
    message="Cette demande de contact et ses réponses seront supprimées définitivement. Cette action est irréversible."
    variant="danger"
    confirmLabel="Supprimer"
    onConfirm={handleDelete}
    onCancel={() => (pendingDelete = false)}
  />
{/if}

<script lang="ts">
  /**
   * Création d'un document dans le panneau. Le document n'existe pas encore :
   * aucun bail n'est pris, la sauvegarde passe par `createEventDocument`.
   *
   * Le tag de la page est pré-coché — le bouton Nouveau du panneau est celui de
   * la page. La clé d'intention appartient à cette ouverture du formulaire :
   * deux créations successives n'ont pas le même id, une resoumission après un
   * échec ambigu garde le sien.
   *
   * Toute sortie (Annuler, croix, backdrop, changement de document) passe par
   * la garde enregistrée sur `documentsAccess` : brouillon sale → confirmation
   * inline. Aucune URL, navbar ou status bar écrite depuis ici.
   */
  import { onDestroy, untrack } from "svelte";
  import { online } from "svelte/reactivity/window";
  import {
    TEAMDOC_CONTENT_MAX_LENGTH,
    teamdocContentError,
  } from "$lib/utils/teamdocs";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
  import type { Teamdocs } from "$lib/types/pb";
  import { IntentKey } from "$lib/db-sync/intent-key";
  import { documentsAccess } from "$lib/documents/documents-access.svelte";
  import DocumentEditorForm from "./DocumentEditorForm.svelte";
  import DocumentTagsFieldset from "./DocumentTagsFieldset.svelte";
  import DocumentDraftConfirm from "./DocumentDraftConfirm.svelte";

  interface Props {
    eventId: string;
    tag: string;
    canEdit: boolean;
    onCreated: (doc: Teamdocs) => void;
    onExit: () => void;
  }

  let { eventId, tag, canEdit, onCreated, onExit }: Props = $props();

  // Une clé par ouverture du formulaire : le composant est démonté quand la
  // création se termine ou s'abandonne.
  const intent = new IntentKey(
    `event-document:create:${untrack(() => eventId)}`,
  );

  let title = $state("");
  let content = $state("");
  // Pré-lié à la page d'où part le geste (la page de création reçoit le même
  // tag par query param).
  let tags = $state<string[]>(untrack(() => [tag]));
  let saving = $state(false);
  let showConfirm = $state(false);
  let confirmResolve: ((proceed: boolean) => void) | null = null;

  const contentError = $derived(teamdocContentError(content));
  const valid = $derived(
    title.trim().length > 0 && contentError === null && canEdit,
  );
  const dirty = $derived(
    JSON.stringify({ title, content, tags }) !==
      JSON.stringify({ title: "", content: "", tags: [tag] }),
  );
  const canEditBody = $derived(!!online.current && canEdit && !saving);

  onDestroy(() => {
    answerConfirm(false);
  });

  // Garde unique, même contrat que l'éditeur du panneau.
  $effect(() =>
    documentsAccess.registerCloseGuard(
      () =>
        new Promise<boolean>((resolve) => {
          if (!dirty) {
            resolve(true);
            return;
          }
          confirmResolve = resolve;
          showConfirm = true;
        }),
    ),
  );

  // Une seule surface d'actions : le pied partagé les rend pendant la création.
  $effect(() =>
    documentsAccess.registerEditActions({
      get valid() {
        return valid;
      },
      get dirty() {
        return dirty;
      },
      get saving() {
        return saving;
      },
      submitLabel: "Créer",
      onCancel: () => {
        void guardedExit();
      },
      onSave: () => {
        void handleCreate();
      },
    }),
  );

  function answerConfirm(proceed: boolean): void {
    showConfirm = false;
    const resolve = confirmResolve;
    confirmResolve = null;
    resolve?.(proceed);
  }

  async function guardedExit(): Promise<void> {
    const proceed = await documentsAccess.requestExit();
    if (proceed) onExit();
  }

  async function handleCreate(): Promise<void> {
    if (!allowWrite()) return;
    if (!canEdit || !valid || saving) return;
    saving = true;
    try {
      const doc = await teamdocsStore.createEventDocument(
        {
          title: title.trim(),
          content,
          tags: [...tags],
        },
        eventId,
        intent,
      );
      intent.clear();
      toastService.success("Document créé avec succès");
      onCreated(doc);
    } catch (error) {
      reportActionError(error, { context: "DocumentPanelCreator.create" });
    } finally {
      saving = false;
    }
  }

  function handleKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key === "s") {
      event.preventDefault();
      void handleCreate();
    }
  }

  $effect(() => {
    window.addEventListener("keydown", handleKeydown);
    return () => window.removeEventListener("keydown", handleKeydown);
  });
</script>

<div class="flex h-full min-h-0 flex-col">
  <div class="min-h-0 flex-1 space-y-0 overflow-y-auto py-1">
    <DocumentEditorForm
      bind:title
      bind:content
      {contentError}
      canEdit={canEditBody}
      maxLength={TEAMDOC_CONTENT_MAX_LENGTH}
      contentClass="prose prose-sm max-w-none focus:outline-none min-h-[12rem] p-2 prose-li:marker:text-base-content/50"
    />
    <DocumentTagsFieldset bind:tags />
  </div>

  {#if showConfirm}
    <DocumentDraftConfirm
      message="Vous avez un brouillon non enregistré. Voulez-vous quitter sans créer le document ?"
      stayLabel="Continuer la création"
      onStay={() => answerConfirm(false)}
      onLeave={() => answerConfirm(true)}
    />
  {/if}
</div>

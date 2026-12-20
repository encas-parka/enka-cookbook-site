/**
 * Session d'édition de document — logique headless partagée par les pages
 * événement/équipe (et, plus tard, le drawer).
 *
 * La session possède le bail (la primitive `createEditLock` n'est jamais
 * réimplémentée), le brouillon et son snapshot, la propagation des updates
 * distants, l'autosave et la fin de vie du bail. Elle ne connaît ni URL, ni
 * mode, ni navbar, ni status bar, ni rendu : chaque hôte traduit les issues
 * renvoyées (`SessionOutcome`, `EnterEditResult`, `LoadResult`) en navigation
 * et en messages.
 *
 * Une session par montage : le wrapper `{#key}` d'une page document remonte
 * l'hôte — et donc la session — au changement d'id.
 */

import { online } from "svelte/reactivity/window";
import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
import { globalState } from "$lib/stores/GlobalState.svelte";
import { createEditLock } from "$lib/locks/edit-lock.svelte";
import { allowWrite, isOnline } from "$lib/utils/write-guard.svelte";
import { teamdocContentError } from "$lib/utils/teamdocs";
import {
  resolveRemoteDocUpdate,
  type DocDraftState,
} from "$lib/utils/doc-remote-sync";

// ===========================================================================
//  TYPES PUBLICS
// ===========================================================================

export interface DocumentEditSessionOptions {
  /** Fixe pour un montage : le wrapper {#key} gère le changement d'id. */
  docId: string;
  /** Autorisation métier (RSVP événement / appartenance équipe), relue à l'usage. */
  canWrite: () => boolean;
  /** Sauvegarde de fond périodique ; sans bail tenu, jamais de timer. */
  autosave?: boolean;
  /** Latence de la vue liveQuery après le full (page événement). */
  waitForStore?: boolean;
  /** Le save équipe envoie `null` pour une liste de tags vide. */
  emptyTagsAsNull?: boolean;
  /** La validité équipe inclut l'appartenance (l'événement la garde à part). */
  validRequiresWriteAccess?: boolean;
  onLoadError?: (error: unknown) => void;
  onAutosaveError?: (error: unknown) => void;
  onAutosaved?: () => void;
  /** Sauvegarde manuelle différée par un autosave en vol : l'hôte la traite. */
  onDeferredSave?: () => void;
}

export type LoadResult =
  { found: true } | { found: false; reason: "missing" | "error" };

export interface EnterEditResult {
  acquired: boolean;
  /** Acquisition résolue après destruction : l'hôte ne touche plus ni URL ni toast. */
  unmounted: boolean;
  holderName: string | null;
}

export interface SessionOutcome {
  action: "saved" | "draft-kept" | "abandoned";
  /** Échec d'écriture à présenter par l'hôte via `reportActionError`. */
  error?: unknown;
  /** Brouillon invalide au passage en aperçu (message dédié de la page). */
  invalid?: boolean;
}

export interface DocumentEditSession {
  title: string;
  content: string;
  tags: string[];
  readonly dirty: boolean;
  readonly contentError: string | null;
  readonly valid: boolean;
  readonly loading: boolean;
  readonly saving: boolean;
  readonly held: boolean;
  readonly lockedByOthers: boolean;
  /** Le bail lui-même est passé en `other` (observation ou acquisition). */
  readonly blockedByLease: boolean;
  readonly holderName: string | null;
  readonly canEdit: boolean;
  load(): Promise<LoadResult>;
  enterEdit(): Promise<EnterEditResult>;
  requestPreview(): Promise<SessionOutcome>;
  scheduleAutosave(): void;
  save(): Promise<SessionOutcome>;
  cancel(): Promise<void>;
  end(): Promise<void>;
  destroy(): void;
}

// ===========================================================================
//  FACTORY
// ===========================================================================

const AUTOSAVE_DELAY = 300_000; // 5 minutes

export function createDocumentEditSession(
  options: DocumentEditSessionOptions,
): DocumentEditSession {
  const lock = createEditLock({
    resourceId: `doc_${options.docId}`,
    userId: () => globalState.userId,
    userName: () => globalState.userName || "",
    enabled: () => true,
  });

  let title = $state("");
  let content = $state("");
  let tags = $state<string[]>([]);
  let snapshot = $state("");
  let loading = $state(true);
  let saving = $state(false);
  let pendingManualSave = $state(false);

  // Durée de vie : un timer réarmé, jamais d'intervalle orphelin ; une
  // acquisition en vol est fermée avant de détruire le bail.
  let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  let unmounted = false;
  let unmountClosed = false;
  let pendingBegin: Promise<boolean> | null = null;

  const storeDoc = $derived(
    options.docId ? teamdocsStore.getDocumentById(options.docId) : undefined,
  );

  const dirty = $derived(JSON.stringify({ title, content, tags }) !== snapshot);
  const contentError = $derived(teamdocContentError(content));
  const valid = $derived(
    title.trim().length > 0 &&
      contentError === null &&
      (!options.validRequiresWriteAccess || options.canWrite()),
  );
  const held = $derived(lock.lease.held);
  const lockedByOthers = $derived(lock.observation.state === "other");
  const blockedByLease = $derived(lock.lease.state === "other");
  const holderName = $derived(lock.observation.holderName);
  const canEdit = $derived(
    !!online.current && options.canWrite() && held && !loading && !saving,
  );

  // -- autosave -------------------------------------------------------------

  function stopAutosave(): void {
    if (autosaveTimer !== null) {
      clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
  }

  function scheduleAutosave(): void {
    stopAutosave();
    if (!options.autosave || unmounted || !lock.lease.held) return;
    autosaveTimer = setTimeout(() => {
      autosaveTimer = null;
      void performAutosave();
    }, AUTOSAVE_DELAY);
  }

  function writePayload(): {
    title: string;
    content: string;
    tags: string[] | null;
  } {
    return {
      title: title.trim(),
      content,
      tags: options.emptyTagsAsNull
        ? tags.length > 0
          ? [...tags]
          : null
        : [...tags],
    };
  }

  async function performAutosave(): Promise<void> {
    const token = lock.token();
    if (!token) return;
    // Sauvegarde de fond : hors ligne ou sans autorisation métier, on saute
    // sans toast répété — le save manuel portera le message.
    if (!isOnline() || !options.canWrite()) return;
    if (!dirty || saving || !storeDoc || !valid || !online.current) return;
    if (!lock.holds(token)) return;

    saving = true;
    try {
      await teamdocsStore.updateDocument(options.docId, writePayload());
      // Bail perdu pendant l'écriture : ni snapshot, ni callback, ni relance.
      if (!lock.holds(token)) return;
      snapshot = JSON.stringify({ title, content, tags });
      options.onAutosaved?.();
      // La session se poursuit : aucun end() ici, le heartbeat est au bail.
    } catch (error) {
      options.onAutosaveError?.(error);
    } finally {
      saving = false;
      if (pendingManualSave) {
        pendingManualSave = false;
        if (lock.lease.held) options.onDeferredSave?.();
      }
      scheduleAutosave();
    }
  }

  // -- fin de vie -----------------------------------------------------------

  function closeAfterUnmount(): void {
    if (unmountClosed) return;
    unmountClosed = true;
    // End puis destroy : l'acquisition périmée rend elle-même le verrou, sans
    // second release enfilé par destroy().
    void lock.end();
    lock.destroy();
  }

  function destroy(): void {
    unmounted = true;
    stopAutosave();
    if (pendingBegin) {
      void pendingBegin.then(closeAfterUnmount, closeAfterUnmount);
    } else {
      lock.destroy();
    }
  }

  // -- effets de cycle de vie ----------------------------------------------

  // La vue liveQuery peut accuser un tour sur l'écriture Dexie terminée : on
  // répercute l'update distant tant que le brouillon local est propre.
  $effect(() => {
    if (loading || !storeDoc || !snapshot) return;

    const incoming: DocDraftState = {
      title: storeDoc.title || "",
      content: storeDoc.content || "",
      tags: storeDoc.tags || [],
    };
    const local: DocDraftState = { title, content, tags };
    const base = JSON.parse(snapshot) as DocDraftState;

    const decision = resolveRemoteDocUpdate(local, base, incoming);
    if (decision.action === "apply") {
      title = decision.draft.title;
      content = decision.draft.content;
      tags = [...decision.draft.tags];
      snapshot = JSON.stringify(decision.draft);
    }
  });

  $effect(() => {
    if (!lock.lease.held) stopAutosave();
  });

  $effect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (dirty && lock.lease.held) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  });

  $effect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void lock.refresh();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  });

  // -- API ------------------------------------------------------------------

  /** Charge le store et hydrate le brouillon ; l'hôte gèle la navigation d'erreur. */
  async function load(): Promise<LoadResult> {
    // `isInitialized` = pont Dexie armé : si le boot a déjà armé le store, on
    // ne relance pas un fetch concurrent ; le poll ci-dessous attend la passe
    // réseau tant qu'elle n'a pas de verdict (`syncFailed`).
    if (!teamdocsStore.isInitialized) await teamdocsStore.initialize();
    loading = true;
    try {
      let doc = teamdocsStore.getDocumentById(options.docId);
      if (!doc && options.waitForStore && teamdocsStore.syncFailed !== true) {
        const deadline = Date.now() + 1000;
        while (Date.now() < deadline) {
          doc = teamdocsStore.getDocumentById(options.docId);
          if (doc) break;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
      }
      if (!doc) return { found: false, reason: "missing" };
      title = doc.title || "";
      content = doc.content || "";
      tags = doc.tags || [];
      snapshot = JSON.stringify({ title, content, tags });
      return { found: true };
    } catch (error) {
      options.onLoadError?.(error);
      return { found: false, reason: "error" };
    } finally {
      loading = false;
    }
  }

  /**
   * Ouvre le bail. Le jeton n'est capturé qu'à l'issue de l'acquisition ; un
   * retour d'onglet peut invalider le bail entre le refresh et l'écriture.
   */
  async function enterEdit(): Promise<EnterEditResult> {
    const begun = lock.begin();
    pendingBegin = begun;
    let acquired: boolean;
    try {
      acquired = await begun;
    } finally {
      if (pendingBegin === begun) pendingBegin = null;
    }
    const gone = unmounted;
    if (gone) closeAfterUnmount();
    return {
      acquired,
      unmounted: gone,
      holderName: lock.observation.holderName,
    };
  }

  async function save(): Promise<SessionOutcome> {
    await lock.refresh();
    const token = lock.token();
    if (!token || !allowWrite()) return { action: "draft-kept" };
    if (!options.canWrite()) return { action: "draft-kept" };
    if (!lock.holds(token)) return { action: "draft-kept" };
    if (!valid || !storeDoc || !options.docId) return { action: "draft-kept" };
    // Un autosave en cours diffère la demande ; sa finally le rejoue si le
    // bail est toujours tenu à la fin de l'écriture.
    if (saving) {
      pendingManualSave = true;
      return { action: "draft-kept" };
    }
    saving = true;
    try {
      await teamdocsStore.updateDocument(options.docId, writePayload());
      if (!lock.holds(token)) return { action: "draft-kept" };
      snapshot = JSON.stringify({ title, content, tags });
      void lock.end();
      return { action: "saved" };
    } catch (error) {
      return { action: "draft-kept", error };
    } finally {
      saving = false;
    }
  }

  /** Sortie du mode édition : l'hôte choisit l'URL et le message. */
  async function requestPreview(): Promise<SessionOutcome> {
    if (!dirty || !lock.lease.held) return { action: "abandoned" };
    if (!valid) return { action: "draft-kept", invalid: true };
    return save();
  }

  async function cancel(): Promise<void> {
    if (storeDoc) {
      title = storeDoc.title || "";
      content = storeDoc.content || "";
      tags = storeDoc.tags || [];
      snapshot = JSON.stringify({ title, content, tags });
    }
    stopAutosave();
    await lock.end();
  }

  function end(): Promise<void> {
    return lock.end().then(() => undefined);
  }

  // L'hôte appelle destroy() depuis son onDestroy : il garde son propre
  // nettoyage (status bar, URL) mais plus aucun état du bail.

  return {
    get title() {
      return title;
    },
    set title(value: string) {
      title = value;
    },
    get content() {
      return content;
    },
    set content(value: string) {
      content = value;
    },
    get tags() {
      return tags;
    },
    set tags(value: string[]) {
      tags = value;
    },
    get dirty() {
      return dirty;
    },
    get contentError() {
      return contentError;
    },
    get valid() {
      return valid;
    },
    get loading() {
      return loading;
    },
    get saving() {
      return saving;
    },
    get held() {
      return held;
    },
    get lockedByOthers() {
      return lockedByOthers;
    },
    get blockedByLease() {
      return blockedByLease;
    },
    get holderName() {
      return holderName;
    },
    get canEdit() {
      return canEdit;
    },
    load,
    enterEdit,
    requestPreview,
    scheduleAutosave,
    save,
    cancel,
    end,
    destroy,
  };
}

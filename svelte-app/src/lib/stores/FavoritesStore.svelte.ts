/**
 * Favoris des recettes — marqueur personnel porté par le record `users`,
 * hors moteur db-sync (pas de participant, pas de Dexie, pas de SSE).
 *
 * Source de vérité locale : `pb.authStore.record.favorites`, déjà persisté en
 * localStorage par le SDK. Le store maintient un `SvelteSet` réactif et une
 * file d'attente dédiée (ops idempotentes add/remove, clé par userId) pour le
 * hors-ligne. Toutes les écritures et le couple drain → authRefresh sont
 * sérialisés dans `#chain` : un refresh ne doit jamais écraser une op locale.
 *
 * Les transitions d'identité sont couvertes par `pb.authStore.onChange`
 * (login, logout, cross-tab via le `storage` du SDK) — aucun branchement dans
 * `GlobalState`, sinon le seam `refreshAuthToken` (voir `GlobalState.svelte.ts`).
 */

import type { RecordModel } from "pocketbase";
import { SvelteSet } from "svelte/reactivity";

import { pb } from "$lib/db-sync/pb-sync";
import { PB_AUTH_STORAGE_KEY, refreshAuthToken } from "$lib/services/pb-auth";
import { reportActionError } from "$lib/utils/report-action-error";

/** Fraîcheur d'une surface qui affiche des favoris (spec D5). */
export const FAVORITES_TTL_MS = 15 * 60 * 1000;

const QUEUE_PREFIX = "enka-favorites-pending:";

type FavoriteOp = { op: "add" | "remove"; recipeId: string };
type FavoriteQueue = { userId: string; ops: FavoriteOp[] };

type AuthRecord = { id?: unknown; favorites?: unknown } & Record<
  string,
  unknown
>;

function readRecord(): AuthRecord | null {
  return (pb.authStore.record as AuthRecord | null) ?? null;
}

function recordFavorites(record: AuthRecord | null): string[] {
  const raw = record?.favorites;
  if (!Array.isArray(raw)) return [];
  return raw.filter((id): id is string => typeof id === "string");
}

class FavoritesStore {
  #ids = new SvelteSet<string>();
  #userId: string | null = null;
  #lastFreshAt: number | null = null;
  #freshPromise: Promise<void> | null = null;
  #chain: Promise<unknown> = Promise.resolve();
  #unsubscribeAuth: (() => void) | null = null;
  // Transition venue d'un autre onglet : le SDK a déjà réécrit authStore ici.
  // On diffère d'un microtask pour laisser le listener `storage` marquer le
  // cas avant de toucher à l'identité ou à la file (docs/flux-session.md §6).
  #externalTransition = false;
  // Sauvegarde locale en cours : l'émission `onChange` qui l'accompagne ne
  // doit pas ré-appliquer une op de file déjà périmée par ce toggle.
  #selfWrite = false;

  constructor() {
    if (typeof window === "undefined") return;
    this.#userId = (readRecord()?.id as string | undefined) ?? null;
    this.#hydrate();
    this.#unsubscribeAuth = pb.authStore.onChange((_token, record) => {
      const next = (record as AuthRecord | null) ?? null;
      const selfWrite = this.#selfWrite;
      // Même différé que GlobalState : le listener `storage` marque la
      // transition externe pendant ce microtask (docs/flux-session.md §6).
      queueMicrotask(() => {
        // Transition externe : l'adoption du record appartient à GlobalState,
        // qui arme la barrière avant de publier. Ce listener ne rejoue pas ses
        // effets ici : la file reste attachée à son identité d'origine.
        if (this.#externalTransition || selfWrite) return;
        this.#handleAuthChange(next);
      });
    });
    // La session PocketBase porte les transitions inter-onglets : un `storage`
    // sur sa clé précède l'adoption du record par GlobalState.
    window.addEventListener("storage", (event) => {
      if (event.key !== PB_AUTH_STORAGE_KEY) return;
      this.#externalTransition = true;
      queueMicrotask(() => {
        this.#externalTransition = false;
      });
    });
    window.addEventListener("online", () => {
      void this.#enqueue(() => this.#drain());
    });
  }

  /** Oui si la recette est favorites de l'identité courante. */
  has(recipeId: string): boolean {
    return this.#ids.has(recipeId);
  }

  /** Ids des favoris, dans l'ordre de la relation PB (fin = plus récents). */
  get ids(): string[] {
    return [...this.#ids];
  }

  /**
   * Passe sans refresh : rejouer la file puis `authRefresh` puis réhydrater.
   * Câblé sur le handler `refreshAuthToken` de l'orchestrateur (GlobalState).
   */
  refreshAfterDrain(): Promise<void> {
    return this.#enqueue(async () => {
      await this.#drain();
      await refreshAuthToken();
      this.#hydrate();
      this.#lastFreshAt = Date.now();
    });
  }

  /**
   * Rafraîchissement à la demande (montage des surfaces), au plus toutes les
   * 15 min. Les appels concurrents partagent la même passe.
   */
  ensureFresh(): Promise<void> {
    if (typeof window === "undefined") return Promise.resolve();
    if (
      this.#lastFreshAt !== null &&
      Date.now() - this.#lastFreshAt < FAVORITES_TTL_MS
    ) {
      return Promise.resolve();
    }
    if (this.#freshPromise) return this.#freshPromise;
    this.#freshPromise = this.refreshAfterDrain().finally(() => {
      this.#freshPromise = null;
    });
    return this.#freshPromise;
  }

  /** Bascule un favori : optimiste puis écriture `users.favorites`. */
  toggle(recipeId: string): Promise<void> {
    return this.#enqueue(async () => {
      const record = readRecord();
      if (!record?.id) return; // visiteur : aucun marqueur, aucune écriture
      const userId = String(record.id);
      const adding = !this.#ids.has(recipeId);
      const next = recordFavorites(record);
      if (adding) {
        if (!next.includes(recipeId)) next.push(recipeId);
      } else {
        const idx = next.indexOf(recipeId);
        if (idx !== -1) next.splice(idx, 1);
      }
      this.#applyLocally(next);
      try {
        await pb.collection("users").update(userId, { favorites: next });
        this.#clearQueue(userId);
      } catch (err) {
        this.#pushOp(userId, { op: adding ? "add" : "remove", recipeId });
        reportActionError(err, { context: "FavoritesStore.toggle" });
      }
    });
  }

  // ---------------------------------------------------------------------------
  // INTERNE
  // ---------------------------------------------------------------------------

  /** Sérialise toutes les passes (toggle, drain, refresh, ensureFresh). */
  #enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.#chain.then(fn, fn);
    this.#chain = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  #handleAuthChange(record: AuthRecord | null): void {
    const userId = typeof record?.id === "string" ? record.id : null;
    if (userId !== this.#userId) {
      if (this.#userId) this.#clearQueue(this.#userId);
      this.#userId = userId;
      this.#lastFreshAt = null;
    }
    this.#hydrate();
    // Cross-tab : le record de l'autre onglet peut écraser une op locale non
    // drainée. On la réapplique au Set local ; le prochain drain l'écrira.
    const queue = this.#readQueue();
    if (queue) this.#applyOps(this.#ids, queue.ops);
  }

  #hydrate(): void {
    this.#ids.clear();
    for (const id of recordFavorites(readRecord())) this.#ids.add(id);
  }

  #applyLocally(ids: string[]): void {
    const record = readRecord();
    if (record) {
      this.#selfWrite = true;
      try {
        pb.authStore.save(pb.authStore.token, {
          ...record,
          favorites: ids,
        } as unknown as RecordModel);
      } finally {
        this.#selfWrite = false;
      }
    }
    this.#ids.clear();
    for (const id of ids) this.#ids.add(id);
  }

  #applyOps(target: SvelteSet<string>, ops: FavoriteOp[]): void {
    for (const op of ops) {
      if (op.op === "add") target.add(op.recipeId);
      else target.delete(op.recipeId);
    }
  }

  async #drain(): Promise<void> {
    const userId = this.#userId;
    if (!userId) return;
    const queue = this.#readQueue();
    if (!queue || queue.ops.length === 0) return;
    const record = readRecord();
    if (!record) return;

    const next = new Set(recordFavorites(record));
    this.#applyOps(next as SvelteSet<string>, queue.ops);
    const ids = [...next];
    this.#applyLocally(ids);

    try {
      await pb.collection("users").update(userId, { favorites: ids });
      this.#clearQueue(userId);
    } catch (err) {
      // La file reste intacte jusqu'au succès : la spec n'assume la perte
      // que par purge du navigateur, pas par épuisement de tentatives.
      reportActionError(err, { context: "FavoritesStore.drain" });
    }
  }

  #queueKey(userId: string): string {
    return `${QUEUE_PREFIX}${userId}`;
  }

  #readQueue(): FavoriteQueue | null {
    if (!this.#userId) return null;
    try {
      const raw = localStorage.getItem(this.#queueKey(this.#userId));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as FavoriteQueue;
      // Une file d'un autre propriétaire est rejetée, jamais rejouée.
      if (parsed.userId !== this.#userId || !Array.isArray(parsed.ops)) {
        localStorage.removeItem(this.#queueKey(this.#userId));
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  #writeQueue(userId: string, queue: FavoriteQueue): void {
    localStorage.setItem(this.#queueKey(userId), JSON.stringify(queue));
  }

  #pushOp(userId: string, op: FavoriteOp): void {
    const queue = this.#readQueue() ?? { userId, ops: [] };
    // Une seule op par recette : la dernière intention gagne. Garder les
    // deux ops d'un add→remove→add rejouerait « retirer » en fin de file.
    queue.ops = queue.ops.filter((o) => o.recipeId !== op.recipeId);
    queue.ops.push(op);
    this.#writeQueue(userId, queue);
  }

  #clearQueue(userId: string): void {
    localStorage.removeItem(this.#queueKey(userId));
  }
}

export const favoritesStore = new FavoritesStore();

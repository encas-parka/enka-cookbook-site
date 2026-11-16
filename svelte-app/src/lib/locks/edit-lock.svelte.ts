/**
 * Primitive de bail d'édition — `createEditLock`.
 *
 * Deux durées de vie distinctes :
 *   - l'observation de la ressource (lecture initiale + souscription SSE via
 *     `locksService`, jamais le SDK) vit jusqu'à `destroy()` et ne décide
 *     jamais d'acquérir ;
 *   - le bail (une session d'édition : acquisition, heartbeat, libération)
 *     est ouvert par `begin()`, fermé par `end()` et numéroté par génération.
 *
 * Toutes les mutations réseau du verrou (acquire, refresh, release) passent
 * par une file sérialisée par instance : la file garantit l'ordre, la
 * génération décide de l'application de l'état. Une acquisition périmée qui
 * a obtenu le verrou le rend dans la même opération. Un échec d'acquisition
 * laisse l'état `error` (réconciliation `getLock` unique) — aucune reprise
 * automatique : seul un `begin()` explicite retente.
 *
 * Le module ne connaît ni toast, ni status bar, ni routing : l'observation
 * porte l'état et le nom du détenteur, l'UI décide du message. Le jeton
 * d'écriture (`token()` / `holds()`) est le garde des écritures de page.
 */

import {
  locksService,
  type Lock,
  type ReleaseOutcome,
} from "$lib/services/pb-locks";

// ===========================================================================
//  TYPES PUBLICS
// ===========================================================================

export type LockObservationState = "unknown" | "free" | "mine" | "other";
export type LeaseState = "idle" | "acquiring" | "held" | "other" | "error";

export interface LockObservation {
  readonly state: LockObservationState;
  readonly lock: Lock | null;
  readonly holderName: string | null;
}

export interface LeaseRef {
  readonly state: LeaseState;
  readonly held: boolean;
  readonly acquiring: boolean;
  readonly error: unknown;
}

export interface EditLockOptions {
  /** Fixe pour un montage : le wrapper {#key} gère A→B. */
  resourceId: string;
  userId: () => string | null;
  userName: () => string;
  /** false = ressource mono-éditeur (smart lock) : tenu sans réseau. */
  enabled?: () => boolean;
}

export interface EditLock {
  readonly observation: LockObservation;
  readonly lease: LeaseRef;
  begin(): Promise<boolean>;
  end(): Promise<ReleaseOutcome>;
  destroy(): void;
  /** Heartbeat manuel (visibilité d'onglet) ; no-op hors bail réseau. */
  refresh(): Promise<void>;
  /** Jeton d'écriture : null hors bail. À capturer avant toute écriture. */
  token(): symbol | null;
  holds(token: symbol): boolean;
}

/** TTL serveur de 7 min : le heartbeat possédé rafraîchit aux 4 min. */
export const LOCK_HEARTBEAT_MS = 240_000;

// ===========================================================================
//  PRIMITIVE
// ===========================================================================

export function createEditLock(options: EditLockOptions): EditLock {
  // --- état réactif (exposé en lecture seule via getters) ---
  let observationState = $state<LockObservationState>("unknown");
  let observationLock = $state<Lock | null>(null);
  let holderName = $state<string | null>(null);
  let leaseState = $state<LeaseState>("idle");
  let leaseError = $state<unknown>(null);

  // --- état interne (jamais rendu) ---
  let destroyed = false;
  let generation = 0;
  let writeToken: symbol | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let heartbeatGeneration = -1;
  let inFlightBegin: Promise<boolean> | null = null;
  let unsubscribe: (() => void) | null = null;
  let observationStarted = false;
  let queue: Promise<unknown> = Promise.resolve();

  const isSmart = (): boolean => (options.enabled ? !options.enabled() : false);

  /** File sérialisée par instance : une opération à la fois, dans l'ordre d'enfilage. */
  function runQueued<T>(op: () => Promise<T>): Promise<T> {
    const result = queue.then(op);
    // La chaîne survit à une opération rejetée : la file reste utilisable.
    queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  // --- observation ---------------------------------------------------------

  /** L'observation nourrit le bail : takeover et libération surprise sont fail-closed. */
  function feedLease(): void {
    if (leaseState !== "held") return;
    if (observationState === "other") {
      // Verrou d'autrui : pas de vol, la page décide d'une reprise explicite.
      leaseState = "other";
      writeToken = null;
      stopHeartbeat();
    } else if (observationState === "free") {
      // Libre sans passer par end() : le bail est mort côté serveur.
      leaseState = "error";
      leaseError = new Error("Verrou libéré côté serveur pendant la session");
      writeToken = null;
      stopHeartbeat();
    }
  }

  function applyObservation(lock: Lock | null): void {
    if (lock) {
      observationLock = lock;
      holderName = lock.userName || null;
      const uid = options.userId();
      observationState = uid && lock.userId === uid ? "mine" : "other";
    } else {
      observationLock = null;
      observationState = "free";
      // Le nom du détenteur est conservé jusqu'au prochain état non libre.
    }
    feedLease();
  }

  function setupObservation(): void {
    if (observationStarted) return;
    observationStarted = true;
    void (async () => {
      // Lecture initiale best-effort : le temps réel fait foi pour la suite.
      try {
        const lock = await locksService.getLock(options.resourceId);
        if (!destroyed) applyObservation(lock);
      } catch (err) {
        if (!destroyed) {
          console.warn(
            "[editLock] Lecture initiale du verrou impossible :",
            err,
          );
        }
      }
      if (destroyed) return;
      try {
        const unsub = await locksService.subscribeToLock(
          options.resourceId,
          (lock) => {
            if (destroyed) return;
            applyObservation(lock);
          },
        );
        // Souscription obtenue après destroy() : annulée une fois, puis oubliée.
        if (destroyed) {
          unsub();
          return;
        }
        unsubscribe = unsub;
      } catch (err) {
        if (!destroyed) {
          console.warn("[editLock] Souscription au verrou impossible :", err);
        }
      }
    })();
  }

  // --- heartbeat possédé (un seul par session) -----------------------------

  function stopHeartbeat(): void {
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    heartbeatGeneration = -1;
  }

  function startHeartbeat(gen: number, uid: string): void {
    stopHeartbeat();
    heartbeatGeneration = gen;
    heartbeatTimer = setInterval(() => {
      if (
        destroyed ||
        generation !== heartbeatGeneration ||
        leaseState !== "held"
      ) {
        stopHeartbeat();
        return;
      }
      void refreshNow(gen, uid);
    }, LOCK_HEARTBEAT_MS);
  }

  function becomeHeld(gen: number, uid: string): void {
    leaseState = "held";
    leaseError = null;
    writeToken = Symbol("edit-lock");
    startHeartbeat(gen, uid);
  }

  // --- opérations réseau, toutes sérialisées -------------------------------

  function acquireNow(gen: number, uid: string): Promise<boolean> {
    return runQueued(async () => {
      let lock: Lock;
      try {
        lock = await locksService.acquireLock(
          options.resourceId,
          uid,
          options.userName(),
        );
      } catch (err) {
        // Génération/destruction capturées avant l'await (invariant 4).
        if (destroyed || generation !== gen) return false;
        // Une seule réconciliation : le refus technique peut masquer une prise
        // concurrente (la règle update répond 404 quand autrui a repris).
        let reconciled: Lock | null = null;
        try {
          reconciled = await locksService.getLock(options.resourceId);
        } catch {
          reconciled = null;
        }
        if (destroyed || generation !== gen) return false;
        if (reconciled && reconciled.userId === uid) {
          applyObservation(reconciled);
          becomeHeld(gen, uid);
          return true;
        }
        leaseError = err;
        leaseState = reconciled ? "other" : "error";
        if (reconciled) applyObservation(reconciled);
        return false;
      }

      if (destroyed || generation !== gen) {
        // Acquisition obsolète devenue ours : rendre le verrou dans la MÊME
        // opération sérialisée (avant tout acquire suivant), sans heartbeat.
        if (lock.userId === uid) {
          try {
            await locksService.releaseLock(options.resourceId, uid);
          } catch {
            // Best-effort : la file enchaîne malgré un release en échec.
          }
        }
        return false;
      }

      applyObservation(lock);
      if (lock.userId === uid) {
        becomeHeld(gen, uid);
        return true;
      }
      // Verrou actif d'autrui renvoyé par le service : bail bloqué.
      leaseState = "other";
      return false;
    });
  }

  function refreshNow(gen: number, uid: string): Promise<void> {
    return runQueued(async () => {
      let lock: Lock;
      try {
        lock = await locksService.acquireLock(
          options.resourceId,
          uid,
          options.userName(),
        );
      } catch {
        // Erreur de heartbeat : le bail tient, le TTL serveur est le filet.
        return;
      }
      if (destroyed || generation !== gen || leaseState !== "held") return;
      // applyObservation alimente déjà le bail (other/free → plus de jeton,
      // heartbeat arrêté) : un refresh ne vole jamais le verrou d'autrui.
      applyObservation(lock);
    });
  }

  function releaseNow(uid: string): Promise<ReleaseOutcome> {
    return runQueued(async () => {
      let outcome: ReleaseOutcome;
      try {
        outcome = await locksService.releaseLock(options.resourceId, uid);
      } catch {
        // Le contrat de service ne lève plus ; filet pour un ancien service.
        outcome = { ok: false, reason: "unknown" };
      }
      if (!outcome.ok) {
        // Aucune reprise, pas de toast ici (décision ADR 0015) ; au moins
        // une trace actionnable si le verrou survit jusqu'au TTL.
        console.warn(
          `[editLock] Libération impossible pour ${options.resourceId} (${outcome.reason})`,
        );
      }
      return outcome;
    });
  }

  // --- API publique --------------------------------------------------------

  function begin(): Promise<boolean> {
    if (destroyed) return Promise.resolve(false);

    // Aucune session, même en smart lock, sans identité résolue (règle 8).
    const uid = options.userId();
    if (!uid) return Promise.resolve(false);

    // Smart lock : tenu sans réseau. `enabled()` est relu à chaque begin().
    if (isSmart()) {
      if (leaseState === "held") return Promise.resolve(true);
      leaseError = null;
      leaseState = "held";
      writeToken = Symbol("edit-lock");
      return Promise.resolve(true);
    }

    if (leaseState === "held") return Promise.resolve(true);
    // Acquisition déjà en vol pour cette session : la même promesse, un seul
    // acquire réseau (end() pendant le vol ayant clearé inFlightBegin).
    if (inFlightBegin) return inFlightBegin;

    // Une ressource d'abord mono-éditeur peut devenir multi-éditeurs
    // (lien d'event) : le premier begin() réseau arme l'observation une fois,
    // sans toucher au smart lock tant qu'aucun verrou n'existe.
    if (!observationStarted) setupObservation();

    // Nouvelle session : la génération sépare cette acquisition de la
    // précédente (begin() après end() n'est pas un latch définitif).
    const gen = ++generation;
    leaseError = null;
    leaseState = "acquiring";
    const acquired = acquireNow(gen, uid);
    const promise = acquired.finally(() => {
      if (inFlightBegin === promise) inFlightBegin = null;
    });
    inFlightBegin = promise;
    return promise;
  }

  function end(): Promise<ReleaseOutcome> {
    const wasHeld = leaseState === "held";
    const wasAcquiring = leaseState === "acquiring";
    // Fermeture locale AVANT le réseau : un release lent ne laisse pas la page
    // tenue, et le SSE de libération ne peut plus relancer d'acquisition.
    leaseState = "idle";
    leaseError = null;
    writeToken = null;
    stopHeartbeat();
    inFlightBegin = null;

    if (destroyed) return Promise.resolve({ ok: true, freed: false });
    if (isSmart()) return Promise.resolve({ ok: true, freed: wasHeld });
    const uid = options.userId();
    if (!uid || (!wasHeld && !wasAcquiring)) {
      return Promise.resolve({ ok: true, freed: false });
    }
    // Résultat rendu à l'appelant, aucune reprise automatique.
    return releaseNow(uid);
  }

  function destroy(): void {
    if (destroyed) return;
    destroyed = true;
    generation++;
    const wasHeld = leaseState === "held";
    const wasAcquiring = leaseState === "acquiring";
    leaseState = "idle";
    leaseError = null;
    writeToken = null;
    stopHeartbeat();
    inFlightBegin = null;

    if (unsubscribe) {
      const unsub = unsubscribe;
      unsubscribe = null;
      unsub();
    }
    // Une souscription encore en vol s'annule elle-même à sa résolution.

    const uid = options.userId();
    if (!isSmart() && uid && (wasHeld || wasAcquiring)) {
      // Enfilé sans être attendu : destroy() reste synchrone et terminal.
      void releaseNow(uid);
    }
  }

  async function refresh(): Promise<void> {
    // Manuel (visibilité d'onglet) : no-op hors bail réseau.
    if (destroyed || isSmart()) return;
    const uid = options.userId();
    if (!uid || leaseState !== "held") return;
    await refreshNow(generation, uid);
  }

  // Une ressource déjà multi-éditeurs arme l'observation au montage ; une
  // ressource mono-éditeur l'arme au premier begin() réseau (voir begin()).
  // Aucun réseau dans les deux cas tant que le smart lock suffit.
  if (!isSmart()) setupObservation();

  const observation: LockObservation = {
    get state() {
      return observationState;
    },
    get lock() {
      return observationLock;
    },
    get holderName() {
      return holderName;
    },
  };

  const lease: LeaseRef = {
    get state() {
      return leaseState;
    },
    get held() {
      return leaseState === "held";
    },
    get acquiring() {
      return leaseState === "acquiring";
    },
    get error() {
      return leaseError;
    },
  };

  return {
    observation,
    lease,
    begin,
    end,
    destroy,
    refresh,
    token(): symbol | null {
      if (destroyed || leaseState !== "held") return null;
      return writeToken;
    },
    holds(token: symbol): boolean {
      return (
        !destroyed &&
        leaseState === "held" &&
        writeToken !== null &&
        token === writeToken
      );
    },
  };
}

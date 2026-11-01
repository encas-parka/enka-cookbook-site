/**
 * db-sync — Orchestrateur de session unifié (ADR 0005)
 *
 * Boot et login suivent LE MÊME chemin d'orchestration, piloté par le
 * registre : `startSession` (phases réseau + realtime + extensions),
 * `resync` (rattrapage intra-session), `purgeIdentity` (purge des caches
 * privés). Aucune liste de stores : les participants se déclarent une fois
 * (`registry.ts`) et chaque phase itère une requête de capacités — la classe
 * de bug « liste oubliée » disparaît structurellement.
 *
 * La lib reste sans concept d'identité : `startSession` reçoit l'identité
 * réduite à un booléen de mode (`{ userId }` — null = visiteur) et un garde
 * `isStale` fourni par l'app (discard d'une session remplacée en vol) ; le
 * mode de resync vient du prédicat `isAuthenticated` du câblage. La phase
 * locale du login (purge + cache Dexie, point de coupe navigation) reste
 * app-side : c'est de l'UX, pas de la sync.
 *
 * Symétrie boot/login (C3) : `setupRealtime` s'exécute TOUJOURS, succès ou
 * échec de la phase réseau (le chemin retenu est celui du boot — le SSE
 * armé portera les données du resync à venir). Le resync ré-arme en plus
 * les souscriptions manquantes (`ensureRealtime`) : le SDK PocketBase ne
 * retente pas une souscription dont la tentative initiale a échoué.
 *
 * Contrat du statut serveur (écriture via le callback `onStatus`, l'app
 * câble l'affichage) : `unreachable` sur échec de resync ou de phase réseau,
 * `connected` sur resync complet ET SSE haut — un resync réussi avec SSE
 * mort n'affiche pas « connecté ». Les signaux SSE écrivent `disconnected`
 * (`pb-realtime.ts`) ; la remise à null reste au teardown.
 *
 * @module db-sync/session-orchestrator
 */

import { pb } from "./pb";
import { syncRegistry, type SyncRegistry } from "./registry";

/** Raison d'un resync — un déclencheur par source d'événement. */
export type ResyncReason =
  "visibility" | "pageshow" | "sse-reconnect" | "online";

export interface ResyncTrigger {
  forceReconnect: boolean;
  reason: ResyncReason;
}

/** Statuts serveur écrits par l'orchestrateur. */
export type OrchestratorStatus = "connected" | "unreachable";

export interface SessionOrchestratorHandlers {
  /** Écrivain du statut serveur — l'app câble l'affichage (StatusBar). */
  onStatus: (status: OrchestratorStatus) => void;
  /** Mode de session au moment du resync — la lib ne connaît pas l'identité. */
  isAuthenticated: () => boolean;
}

/**
 * Seuil sous lequel on skippe le resync post-retour d'onglet. 30 s couvre le
 * throttling budget-based de Firefox (`dom.timeout.throttling_delay: 30000`)
 * : en dessous, la connexion SSE n'a pas été assez retenue pour rater des
 * données.
 */
const RESYNC_THRESHOLD_MS = 30_000;

/**
 * Au-delà de cette durée masqué, la connexion SSE est supposée zombie
 * (kill iOS, timeout proxy, throttling intensif Chrome). Le SDK reconnecte
 * l'EventSource de son côté — `forceReconnect` ne sert qu'au diagnostic.
 */
const RECONNECT_THRESHOLD_MS = 5 * 60_000;

/**
 * Durée masquée par défaut d'une restauration bfcache (iOS Safari) : le
 * `pageshow` peut survenir sans `visibilitychange` préalable — on suppose
 * une absence assez longue pour justifier un resync.
 */
const BFCACHE_DEFAULT_HIDDEN_MS = 10 * 60_000;

/** Fusion de déclencheurs rapprochés (visibility + sse-reconnect même tick). */
const RESYNC_DEBOUNCE_MS = 500;

export class SessionOrchestrator {
  #handlers: SessionOrchestratorHandlers;
  #registry: SyncRegistry;

  /** Timestamp (ms) du dernier passage en arrière-plan. */
  #lastHiddenAt: number | null = null;
  /** Timer du debounce de resync. */
  #resyncTimeout: ReturnType<typeof setTimeout> | null = null;
  /**
   * Garde de ré-entrée : un déclencheur arrivant pendant un resync est
   * droppé (avec warn) au lieu d'empiler des resyncs concurrents. Les
   * joins in-flight des stores absorbent le chevauchement login/resync.
   */
  #isResyncing = false;

  constructor(
    handlers: SessionOrchestratorHandlers,
    registry: SyncRegistry = syncRegistry,
  ) {
    this.#handlers = handlers;
    this.#registry = registry;
  }

  // ===========================================================================
  // SESSION — le même chemin pour le boot et le login
  // ===========================================================================

  /**
   * Démarre une session (boot existant, boot visiteur ou login) : phase
   * réseau (`syncInitial` des participants hors event-scopés — leur scope
   * se charge au flux page event), puis realtime et extensions pour une
   * session authentifiée.
   *
   * Retourne l'issue de la phase réseau (`true` = complet) — consommée par
   * le feedback d'hydratation de l'app ; une session incomplète est une
   * session en mode hors ligne, pas un échec d'authentification.
   * `isStale` discard une session remplacée en vol sans connaître
   * l'identité : la suite est alors abandonnée sans souscrire ni afficher.
   */
  async startSession(
    identity: { userId: string | null },
    isStale: () => boolean,
  ): Promise<boolean> {
    const authenticated = identity.userId !== null;
    console.log(
      `[sync] Démarrage de session (${authenticated ? "authentifiée" : "visiteur"})...`,
    );

    // Phase réseau : fetch de début de session, en parallèle.
    const initialTargets = this.#registry
      .withCapability("syncInitial")
      .filter((p) =>
        authenticated ? p.scope !== "event-scoped" : p.scope === "public",
      );
    const results = await Promise.allSettled(
      initialTargets.map((p) => p.syncInitial!()),
    );
    const complete = results.every((r) => r.status === "fulfilled");

    if (isStale()) {
      console.log("[sync] Session remplacée en vol — abandon sans souscrire");
      return false;
    }

    if (!complete) {
      const failures = results.filter((r) => r.status === "rejected");
      console.error(
        `[sync] Phase réseau de session incomplète: ${failures.length} participant(s) en échec`,
        failures,
      );
      this.#handlers.onStatus("unreachable");
    }

    // Symétrie C3 : le realtime s'arme TOUJOURS, succès ou échec de la phase
    // réseau. Visiteur : pas de souscription (lecture publique REC-2).
    if (authenticated) {
      const realtimeTargets = this.#registry
        .withCapability("setupRealtime")
        .filter((p) => p.scope !== "event-scoped");
      const realtimeResults = await Promise.allSettled(
        realtimeTargets.map((p) => p.setupRealtime!()),
      );
      for (const result of realtimeResults) {
        if (result.status === "rejected") {
          console.error("[sync] Setup realtime échoué:", result.reason);
        }
      }
    }

    return complete;
  }

  // ===========================================================================
  // RESYNC — rattrapage intra-session (mécanique éprouvée du resync app)
  // ===========================================================================

  /** Déclencheurs bruts — l'app câble DOM/SSE et délègue ici. */

  notifyVisibilityChange(hidden: boolean): void {
    if (hidden) {
      this.#lastHiddenAt = Date.now();
      return;
    }
    const hiddenDuration =
      this.#lastHiddenAt !== null ? Date.now() - this.#lastHiddenAt : 0;
    this.#lastHiddenAt = null;
    if (hiddenDuration < RESYNC_THRESHOLD_MS) return;
    this.#scheduleResync({
      forceReconnect: hiddenDuration > RECONNECT_THRESHOLD_MS,
      reason: "visibility",
    });
  }

  notifyPageShow(persisted: boolean): void {
    if (!persisted) return;
    const hiddenDuration =
      this.#lastHiddenAt !== null
        ? Date.now() - this.#lastHiddenAt
        : BFCACHE_DEFAULT_HIDDEN_MS;
    this.#lastHiddenAt = null;
    if (hiddenDuration < RESYNC_THRESHOLD_MS) return;
    this.#scheduleResync({
      forceReconnect: hiddenDuration > RECONNECT_THRESHOLD_MS,
      reason: "pageshow",
    });
  }

  notifyOnline(): void {
    // Une coupure réseau a très probablement tué la connexion SSE — le SDK
    // reconnecte de son côté, le resync delta rattrape les events manqués.
    this.#scheduleResync({ forceReconnect: true, reason: "online" });
  }

  notifySseReconnect(): void {
    // Le callback PB_CONNECT ne signale pas une absence prolongée, juste une
    // reconnexion réseau : pas de forceReconnect.
    this.#scheduleResync({ forceReconnect: false, reason: "sse-reconnect" });
  }

  /**
   * Fusionne les déclencheurs rapprochés en un seul resync, droppé (warn) si
   * une passe est déjà en vol. La passe effective est `performResync`.
   */
  #scheduleResync(trigger: ResyncTrigger): void {
    if (this.#isResyncing) {
      console.warn(
        `[sync] Resync already in progress, skipping trigger (reason=${trigger.reason})`,
      );
      return;
    }
    if (this.#resyncTimeout) clearTimeout(this.#resyncTimeout);
    this.#resyncTimeout = setTimeout(async () => {
      this.#resyncTimeout = null;
      this.#isResyncing = true;
      try {
        await this.performResync(trigger.forceReconnect, trigger.reason);
      } finally {
        this.#isResyncing = false;
      }
    }, RESYNC_DEBOUNCE_MS);
  }

  /**
   * Passe effective du resync : delta de tous les participants à
   * `syncRevalidate` (les event-scopés no-op hors scope actif ; en mode
   * visiteur, le public seul — les collections auth-scopées rejetteraient
   * et afficheraient à tort « Serveur indisponible »), puis ré-arme du
   * realtime manquant, puis verdict de statut.
   */
  async performResync(
    forceReconnect: boolean,
    reason: ResyncReason,
  ): Promise<void> {
    if (forceReconnect && !pb.realtime.isConnected) {
      console.warn(
        "[sync] SSE déconnecté — reconnexion laissée au SDK PocketBase (resync delta en cours)",
      );
    }

    console.log(`[sync] Resyncing active stores (reason=${reason})...`);
    const authenticated = this.#handlers.isAuthenticated();
    const participants = this.#registry
      .withCapability("syncRevalidate")
      .filter((p) => authenticated || p.scope === "public");
    const results = await Promise.allSettled(
      participants.map((p) => p.syncRevalidate!()),
    );
    const failures = results.filter((r) => r.status === "rejected");
    if (failures.length > 0) {
      console.error(
        `[sync] Resync incomplet: ${failures.length} participant(s) en échec`,
        failures,
      );
      this.#handlers.onStatus("unreachable");
      return;
    }

    if (authenticated) await this.#ensureRealtime();

    // « Connecté » exige un resync complet ET le SSE haut : un resync
    // réussi avec SSE mort ne doit pas afficher « connecté » — le retour
    // du SSE repassera par un resync (PB_CONNECT) qui tranchera.
    if (pb.realtime.isConnected) {
      console.log("[sync] All stores resynced successfully");
      this.#handlers.onStatus("connected");
    } else {
      console.warn(
        "[sync] Resync complet mais SSE bas — statut « connecté » non posé",
      );
    }
  }

  /**
   * Ré-arme les souscriptions manquantes : le SDK PocketBase ne retente pas
   * une souscription dont la tentative initiale a échoué tant qu'aucune
   * connexion n'a abouti — sans ceci, un login hors-ligne restait muet
   * pour toujours. Ne rappelle QUE les participants déclarant
   * `setupRealtime` avec `realtimeActive === false` (souscription non
   * établie), jamais `subscribe()` nu — les souscriptions ne sont pas
   * idempotentes.
   */
  async #ensureRealtime(): Promise<void> {
    const stale = this.#registry
      .withCapability("setupRealtime")
      .filter((p) => p.scope !== "event-scoped" && !p.realtimeActive);
    if (stale.length === 0) return;

    console.log(
      `[sync] Ré-arme du realtime manquant: ${stale.map((p) => p.id).join(", ")}`,
    );
    const results = await Promise.allSettled(
      stale.map((p) => p.setupRealtime!()),
    );
    for (const result of results) {
      if (result.status === "rejected") {
        console.error("[sync] Ré-arme realtime échoué:", result.reason);
      }
    }
  }

  // ===========================================================================
  // PURGE D'IDENTITÉ — délègue au registre
  // ===========================================================================

  /**
   * Purge les caches liés à l'identité : itère `withCapability("purgeLocal")`
   * (les participants publics — recettes, catalogues — ne déclarent pas la
   * capacité et ne sont jamais purgés). Le marqueur de cache (qui possède le
   * Dexie courant) reste app-side : il s'écrit après une purge réussie.
   */
  async purgeIdentity(): Promise<void> {
    for (const participant of this.#registry.withCapability("purgeLocal")) {
      await participant.purgeLocal!();
    }
  }
}

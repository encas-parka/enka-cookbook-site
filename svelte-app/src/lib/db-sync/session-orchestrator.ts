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
 * Symétrie boot/login (C3) : les déclarations realtime sont armées TOUJOURS,
 * succès ou échec de la phase réseau (le SSE armé portera les données du
 * resync à venir). L'armement est celui des participants (`setupRealtime`) ;
 * ensuite **un seul point d'entrée** pilote le transport : la réconciliation
 * du superviseur de session (`reconcileSessionRealtime`). Un resync ne
 * ré-arme aucune déclaration : elles vivent au superviseur pour la session et
 * un wipe du SDK est détecté/réparé par l'adaptateur.
 *
 * Contrat du statut serveur (écriture via le callback `onStatus`, l'app en
 * fait une observation de présence — `presence.ts` en dérive l'affichage) :
 * `unreachable` sur échec de resync ou de phase réseau, `realtime-unavailable`
 * quand une phase réseau réussit alors que le superviseur n'est pas vivant
 * (socket basse OU une déclaration refusée), `connected` sur resync complet
 * ET direct vivant (ADR 0007 §3/§6). Un resync réussi avec SSE mort ne
 * produit pas « connecté ». Les signaux SSE signalent l'état du transport
 * (`up`/`down`) ; la remise à `null` reste au teardown. Une déclaration
 * **en attente** (`submitted`, ou posée pendant un lot en vol) n'est pas
 * dégradée : un verdict tombé pendant l'établissement afficherait sinon un
 * faux « temps réel indisponible ».
 *
 * Récupération bornée (ADR 0007 §8) : un `403` `isSameAuth` observé par le
 * superviseur (issue de lot) déclenche **un** reset d'identité puis une
 * réconciliation — `reset("auth-mismatch")` conserve les déclarations, les
 * retire du transport et les rejoue ; le signal de connexion appartient à
 * l'adaptateur et survit. La récupération n'écrit **aucun** statut : un resync
 * de constatation (`realtime-recovery`) applique le verdict normal. Une
 * seconde récupération est impossible dans la même session ; un second `403`
 * ne programme rien — pas de boucle.
 *
 * Cycle de vie possédé par l'orchestrateur (ADR 0007 §1) : `startSession`
 * ouvre (signaux SSE puis phases), `endSession` ferme dans l'ordre
 * signaux → purge d'identité → transport. L'effacement de l'authentification
 * reste app-side, après `endSession`. `performResync` ré-arme aussi les
 * signaux en préambule (idempotent) : un boot hors-ligne dont l'init avait
 * échoué se répare au premier retour réseau ou d'onglet.
 *
 * Suspension (ADR 0007 §8) : `suspend()` gèle la session quand un autre
 * onglet change d'identité dans le même profil — signaux et transport fermés,
 * AUCUNE purge. Toutes les phases, déclencheurs et l'armement realtime
 * deviennent des no-ops jusqu'à `endSession`.
 *
 * Refresh proactif (spec §7) : préambule de `startSession` et de
 * `performResync` — token dans la marge d'expiration → rotation silencieuse
 * par le handler `refreshAuthToken` de l'app. Un refus serveur remonte par
 * `onAuthError` et aborde la passe : chaque fetch suivant serait un 401
 * inutile, et « unreachable » serait un mensonge (le serveur est joignable,
 * il refuse la session). L'écriture du statut « expired » et la modale
 * appartiennent à l'app ; un échec réseau (status 0) n'est jamais un refus —
 * les phases tranchent vers « unreachable ».
 *
 * Échec de transport d'un lot realtime : les déclarations restent en vol au
 * superviseur (`submitted`), la socket retombe, et le SDK re-soumet sa map à
 * la reconnexion — `onConnect` réconcilie alors une seule fois. Aucun chemin
 * ne se rappelle (un `403` de re-soumission est une issue, pas un rejeu).
 *
 * Taxonomie d'erreur par opération, status et forme (ADR 0007 §7) : un `401`
 * est un refus d'auth quelle que soit l'opération ; un `400` ne l'est que
 * sur `authRefresh` (ou si `response.code === 401`) — ailleurs c'est une
 * passe incomplète, jamais « Session expirée ». Un `403`/`404` est un refus
 * de permission ou un introuvable : outcome `forbidden`, ni expiration ni
 * panne, aucun statut écrit (la synchronisation d'arrière-plan continue).
 * `0`, réseau, `5xx`, `408` et `429` restent des passes incomplètes →
 * « unreachable ».
 *
 * @module db-sync/session-orchestrator
 */

import { isTokenExpired } from "pocketbase";
import { pb } from "./pb";
import { teardownRealtimeSignals } from "./pb-realtime";
import { syncRegistry, type SyncRegistry } from "./registry";
import {
  onSessionRealtimeAuthMismatch,
  reconcileSessionRealtime,
  resetSessionRealtime,
  sessionRealtimeLive,
} from "./session-realtime";

/** Raison d'un resync — un déclencheur par source d'événement. */
export type ResyncReason =
  | "visibility"
  | "pageshow"
  | "sse-reconnect"
  | "online"
  | "auth-safety"
  /** Constatation après une récupération 403 : elle seule écrit le statut. */
  | "realtime-recovery";

export interface ResyncTrigger {
  forceReconnect: boolean;
  reason: ResyncReason;
}

/** Statuts serveur écrits par l'orchestrateur. */
export type OrchestratorStatus =
  "connected" | "unreachable" | "realtime-unavailable";

/**
 * Verdict d'une phase réseau : complète, refusée par le serveur (session
 * morte), interdite par les règles (`403`/`404`), ou incomplète (transport).
 */
export type NetworkPhaseOutcome =
  "complete" | "refused" | "forbidden" | "incomplete";

/** Opération qui a produit l'erreur — la classification du `400` en dépend. */
type AuthOperation = "authRefresh" | "fetch";

export interface SessionOrchestratorHandlers {
  /** Écrivain du statut serveur — l'app câble l'affichage (StatusBar). */
  onStatus: (status: OrchestratorStatus) => void;
  /**
   * Arme les signaux SSE de session (idempotent). Fourni par l'app : la lib
   * ne connaît ni l'affichage ni le câblage des callbacks `onStatus` des
   * signaux. Appelé par `startSession` pour une session authentifiée,
   * AVANT la phase réseau et donc avant toute souscription des stores.
   */
  ensureRealtimeSignals: () => Promise<void>;
  /** Mode de session au moment du resync — la lib ne connaît pas l'identité. */
  isAuthenticated: () => boolean;
  /**
   * Refresh proactif du token (préambule de session/resync quand le token
   * entre dans la marge d'expiration). Fourni par la couche auth de l'app :
   * la lib ne connaît ni la collection d'auth ni la modale de réauth.
   */
  refreshAuthToken: () => Promise<void>;
  /**
   * Refus d'authentification (401 partout ; 400 sur `authRefresh` ou
   * `response.code === 401`) : la session est morte côté serveur. L'app
   * écrit « expired » et ouvre la modale de réauth — un échec réseau
   * (status 0) ou un refus de permission (403/404) ne passe JAMAIS ici
   * (respectivement « unreachable » et `forbidden`, pas une session
   * expirée).
   */
  onAuthError: (err: unknown) => void;
  /**
   * Passe réseau terminée (session ou resync) : verdict + horodatage de la
   * dernière passe complète. L'orchestrateur garde la vérité (`lastSyncAt`,
   * `lastOutcome`) ; l'app décide du canal d'affichage (bannière de fraîcheur).
   */
  onSyncPass?: (
    outcome: NetworkPhaseOutcome,
    lastSyncAt: number | null,
  ) => void;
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

/**
 * Marge du refresh proactif : quand `exp` du token passe sous 7 jours (sur
 * les 30 de la durée de vie serveur), chaque session/resync tente une
 * rotation silencieuse — détection locale (claims du JWT), zéro réseau
 * avant l'appel de refresh lui-même.
 */
const AUTH_REFRESH_MARGIN_S = 7 * 24 * 60 * 60;

export class SessionOrchestrator {
  #handlers: SessionOrchestratorHandlers;
  #registry: SyncRegistry;

  /** Timestamp (ms) du dernier passage en arrière-plan. */
  #lastHiddenAt: number | null = null;
  /** Timer du debounce de resync. */
  #resyncTimeout: ReturnType<typeof setTimeout> | null = null;
  /**
   * Passe de resync en vol. Un déclencheur qui arrive pendant ce temps est
   * mémorisé (`#pendingTrigger`) et rejoué UNE fois en fin de passe — jamais
   * perdu jusqu'au déclencheur suivant, jamais boucle (ADR 0008 §7).
   */
  #isResyncing = false;
  /**
   * Déclencheur arrivé pendant la passe en vol : raison la plus récente,
   * `forceReconnect` en OU. Consommé par la passe de rejeu unique.
   */
  #pendingTrigger: ResyncTrigger | null = null;
  /** Vrai pendant la passe de rejeu — un déclencheur y est abandonné. */
  #isReplaying = false;
  /**
   * Session suspendue par une transition d'identité externe (ADR 0007 §8) :
   * le profil navigateur porte déjà un autre compte, tout fetch/resync de
   * cette session doit être coupé sans purger le cache affiché.
   */
  #isSuspended = false;
  /**
   * Une seule **récupération** `isSameAuth` par session (ADR 0007 §8). Ce
   * garde ne fige pas le statut : il empêche un second reset d'identité.
   * Remis à zéro à l'ouverture/fermeture de session.
   */
  #realtimeAuthRecovered = false;
  /** Horodatage de la dernière passe réseau complète (ms) — fraîcheur. */
  #lastSyncAt: number | null = null;
  /** Verdict de la dernière passe réseau exécutée. */
  #lastOutcome: NetworkPhaseOutcome | null = null;
  /**
   * Session fermée par `endSession` : plus aucun protocole realtime tardif
   * (récupération 403, préambule de resync, ré-armement des signaux) ne doit
   * réouvrir le transport. `startSession` rouvre la session ; l'état initial
   * est « ouverte » car l'orchestrateur ne connaît pas le boot avant son
   * premier appel.
   */
  #sessionClosed = false;
  /**
   * Génération de session : incrémentée à l'ouverture et à la fermeture.
   * Un resync ou une récupération capture la sienne et abandonne après ses
   * awaits si une autre session a pris la main (même rôle que le `isStale`
   * de `startSession`, côté orchestrateur).
   */
  #sessionGeneration = 0;

  constructor(
    handlers: SessionOrchestratorHandlers,
    registry: SyncRegistry = syncRegistry,
  ) {
    this.#handlers = handlers;
    this.#registry = registry;
    // Un `403` observé par le superviseur (issue de lot) déclenche la
    // récupération bornée — l'orchestrateur possède le reset d'identité.
    onSessionRealtimeAuthMismatch(() => {
      void this.#recoverAuthMismatch();
    });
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
    if (this.#isSuspended) {
      console.warn("[sync] Session suspendue — démarrage ignoré");
      return false;
    }
    this.#sessionClosed = false;
    this.#sessionGeneration++;
    this.#realtimeAuthRecovered = false;
    // Un déclencheur hérité d'une session précédente n'a plus de sens.
    this.#pendingTrigger = null;
    this.#isReplaying = false;
    const authenticated = identity.userId !== null;
    console.log(
      `[sync] Démarrage de session (${authenticated ? "authentifiée" : "visiteur"})...`,
    );

    // Préambule : rotation silencieuse si le token entre dans la marge. Un
    // refus serveur aborde la session — l'app a écrit « expired » et ouvert
    // la modale via onAuthError ; armer le realtime d'un token mort ne
    // servirait à rien.
    if ((await this.#proactiveAuthRefresh(authenticated)) === "refused") {
      return false;
    }
    if (isStale()) return false;

    // Signaux SSE : l'orchestrateur ouvre le cycle de vie de la connexion
    // (ADR 0007 §1). Branchés avant la phase réseau — donc avant toute
    // souscription des stores : la première connexion est consommée ici
    // (hasConnectedOnce), les suivantes passent par le resync.
    if (authenticated) {
      await this.#handlers.ensureRealtimeSignals();
      // Session fermée pendant l'armement (logout concurrent) : refermer les
      // signaux, sinon le teardown de `endSession` a pu passer avant que le
      // subscribe PB_CONNECT ne se résolve.
      if (isStale()) {
        await teardownRealtimeSignals();
        return false;
      }
    }

    // Phase réseau : fetch de début de session, en parallèle.
    const initialTargets = this.#registry
      .withCapability("syncInitial")
      .filter((p) =>
        authenticated ? p.scope !== "event-scoped" : p.scope === "public",
      );
    const results = await Promise.allSettled(
      initialTargets.map((p) => p.syncInitial!()),
    );

    if (isStale()) {
      console.log("[sync] Session remplacée en vol — abandon sans souscrire");
      return false;
    }

    const outcome = this.#handleNetworkPhase(results, {
      refusal:
        "[sync] Session refusée par le serveur (401/400) — réauth demandée",
      incomplete: (failures) =>
        `[sync] Phase réseau de session incomplète: ${failures} participant(s) en échec`,
    });
    this.#recordPass(outcome);
    if (outcome === "refused") return false;
    // `forbidden` ne coupe pas la session : un refus de permission sur
    // l'arrière-plan ne doit pas interrompre l'application — le realtime
    // s'arme quand même et la passe se solde par `false` (session ouverte,
    // données partielles).

    // Phase 3 : realtime. Symétrie C3 — armé TOUJOURS, succès ou échec de la
    // phase réseau. L'armement crée les déclarations de session ; la
    // réconciliation du superviseur est ensuite le seul point d'entrée du
    // transport (un lot en vol est « en attente », pas mort : le verdict qui
    // suit n'attend pas le POST). Visiteur : pas de souscription (lecture
    // publique REC-2).
    if (authenticated) {
      await this.#armRealtimeDeclarations();
      if (isStale()) return false;
      void reconcileSessionRealtime();
      // Verdict lu APRÈS l'armement/la réconciliation — l'inverse de
      // `performResync` : le lot vient de partir, une soumission en vol est
      // vivante (sinon un login afficherait un faux « temps réel
      // indisponible »). Un direct dégradé (SSE bas ou déclaration refusée)
      // avec HTTP joignable n'est ni « connecté » ni « serveur
      // indisponible » : statut dédié (ADR 0007 §6). Une phase incomplète a
      // déjà posé « unreachable » — ne pas le dégrader.
      if (outcome === "complete" && !this.#realtimeIsLive()) {
        this.#handlers.onStatus("realtime-unavailable");
      }
    }

    return outcome === "complete";
  }

  /**
   * Ferme la session (ADR 0007 §1-2) : signaux SSE → purge d'identité (chaque
   * `purgeLocal` désabonne AVANT de vider) → invalidation des déclarations
   * restantes → transport. Une étape qui échoue n'empêche ni la purge ni
   * l'effacement de l'auth côté app : la livraison doit être arrêtée avant
   * que l'identité ne disparaisse.
   *
   * L'invalidation couvre les participants **sans** `purgeLocal` (données
   * publiques/page-scoped, ex. `RecipeDataStore`) : sans elle, leurs entrées
   * app-side survivraient au wipe SDK en se croyant déclarées et l'armement de
   * session suivant ne les ré-armerait jamais.
   */
  async endSession(): Promise<void> {
    // Une session fermée n'a plus d'identité externe à protéger : une
    // prochaine ouverture (login dans cet onglet) repart d'un état neuf.
    this.#isSuspended = false;
    this.#sessionClosed = true;
    this.#sessionGeneration++;
    this.#realtimeAuthRecovered = false;
    this.#pendingTrigger = null;
    this.#isReplaying = false;
    // La fraîcheur appartient à la session : une nouvelle ouverture ne doit
    // pas hériter de l'horodatage de l'identité précédente.
    this.#lastSyncAt = null;
    this.#lastOutcome = null;
    console.log("[sync] Fin de session...");
    try {
      await teardownRealtimeSignals();
    } catch (err) {
      console.error("[sync] Teardown des signaux SSE échoué:", err);
    }
    // Retire les déclarations de session du transport AVANT la purge : les
    // écouteurs de l'identité qui s'en va ne doivent plus recevoir de
    // livraison. Les boucles `resetRealtime` ci-dessous restent le nettoyage
    // app-side des participants encore sur l'ancien protocole.
    try {
      await resetSessionRealtime("logout");
    } catch (err) {
      console.error("[sync] Reset des déclarations realtime échoué:", err);
    }
    await this.purgeIdentity();
    // Oublie les déclarations que la purge n'a pas touchées (participants
    // publics ou page-scoped) : les handles SDK sont morts avec le wipe qui
    // suit, `realtimeActive` redevient faux et le prochain armement de session
    // ré-arme le scope réellement voulu.
    for (const participant of this.#registry.withCapability("resetRealtime")) {
      try {
        participant.resetRealtime!();
      } catch (err) {
        console.error(`[sync] resetRealtime ${participant.id} échoué:`, err);
      }
    }
    try {
      await pb.realtime.unsubscribe();
    } catch (err) {
      console.error("[sync] Fermeture du transport SSE échouée:", err);
    }
    console.log("[sync] Session fermée");
  }

  // ===========================================================================
  // SUSPENSION — transition d'identité externe (ADR 0007 §8)
  // ===========================================================================

  /** Vrai quand une transition d'identité externe a gelé cette session. */
  get isSuspended(): boolean {
    return this.#isSuspended;
  }

  /** Horodatage (ms) de la dernière passe réseau complète, ou null. */
  get lastSyncAt(): number | null {
    return this.#lastSyncAt;
  }

  /** Verdict de la dernière passe réseau exécutée, ou null. */
  get lastOutcome(): NetworkPhaseOutcome | null {
    return this.#lastOutcome;
  }

  /**
   * Enregistre le verdict d'une passe : seul `complete` avance `lastSyncAt`
   * (une passe partielle ne doit jamais paraître fraîche). L'app reçoit le
   * verdict pour son canal d'affichage ; les refus d'auth et de permission
   * n'écrivent pas de fraîcheur (la session / les règles portent le geste).
   */
  #recordPass(outcome: NetworkPhaseOutcome): void {
    this.#lastOutcome = outcome;
    if (outcome === "complete") this.#lastSyncAt = Date.now();
    this.#handlers.onSyncPass?.(outcome, this.#lastSyncAt);
  }

  /**
   * Gèle la session sans purger : un autre onglet a changé d'identité dans
   * le même profil navigateur. La connexion SSE est coupée (sinon un
   * resync d'arrière-plan fetcherait avec le token externe et écrirait une
   * autre identité dans le cache affiché) ; l'utilisateur garde ses données
   * et choisit de recharger ou de se déconnecter. Idempotent.
   */
  async suspend(): Promise<void> {
    if (this.#isSuspended) return;
    this.#isSuspended = true;
    this.#sessionGeneration++;
    this.#pendingTrigger = null;
    this.#isReplaying = false;
    if (this.#resyncTimeout) {
      clearTimeout(this.#resyncTimeout);
      this.#resyncTimeout = null;
    }
    console.warn(
      "[sync] Session suspendue — identité modifiée dans un autre onglet",
    );
    try {
      await teardownRealtimeSignals();
    } catch (err) {
      console.error("[sync] Teardown des signaux SSE échoué:", err);
    }
    try {
      await pb.realtime.unsubscribe();
    } catch (err) {
      console.error("[sync] Fermeture du transport SSE échouée:", err);
    }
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
   * Filet de sûreté 24 h (côté app, throttlé par le navigateur pour un
   * onglet longuement en arrière-plan) : déclenche un resync complet, dont
   * le préambule rafraîchit le token si la marge est atteinte. Le refresh
   * proactif vit dans les préambules de session/resync ; ce timer couvre
   * l'onglet qui ne revoit jamais un déclencheur DOM/SSE.
   */
  notifyAuthSafety(): void {
    this.#scheduleResync({ forceReconnect: false, reason: "auth-safety" });
  }

  /**
   * Fusionne les déclencheurs rapprochés en un seul resync (debounce). Un
   * déclencheur arrivé pendant une passe est mémorisé et rejoué une fois en
   * fin de passe ; celui qui arrive pendant le rejeu est abandonné avec log —
   * borne à deux passes, pas de boucle `PB_CONNECT` → resync → … (ADR 0008
   * §7).
   */
  #scheduleResync(trigger: ResyncTrigger): void {
    if (this.#isSuspended) return;
    if (this.#sessionClosed) return;
    if (this.#isResyncing) {
      if (this.#isReplaying) {
        console.warn(
          `[sync] Déclencheur arrivé pendant le rejeu — abandonné (reason=${trigger.reason})`,
        );
        return;
      }
      this.#pendingTrigger = {
        reason: trigger.reason,
        forceReconnect:
          (this.#pendingTrigger?.forceReconnect ?? false) ||
          trigger.forceReconnect,
      };
      console.log(
        `[sync] Déclencheur mémorisé pour rejeu (reason=${trigger.reason})`,
      );
      return;
    }
    if (this.#resyncTimeout) clearTimeout(this.#resyncTimeout);
    this.#resyncTimeout = setTimeout(() => {
      this.#resyncTimeout = null;
      void this.#runResyncPasses(trigger);
    }, RESYNC_DEBOUNCE_MS);
  }

  /**
   * Exécute la passe déclenchée, puis le rejeu mémorisé s'il y en a un. Le
   * rejeu n'est pas re-rejouable : `#isReplaying` coupe tout déclencheur qui
   * arriverait pendant lui.
   */
  async #runResyncPasses(trigger: ResyncTrigger): Promise<void> {
    this.#isResyncing = true;
    try {
      await this.performResync(trigger.forceReconnect, trigger.reason);
      const pending = this.#pendingTrigger;
      this.#pendingTrigger = null;
      if (!pending) return;
      if (this.#isSuspended || this.#sessionClosed) {
        console.warn(
          `[sync] Rejeu abandonné — session indisponible (reason=${pending.reason})`,
        );
        return;
      }
      this.#isReplaying = true;
      console.log(
        `[sync] Rejeu du déclencheur mémorisé (reason=${pending.reason})`,
      );
      try {
        await this.performResync(pending.forceReconnect, pending.reason);
      } finally {
        this.#isReplaying = false;
      }
    } finally {
      this.#isResyncing = false;
      this.#isReplaying = false;
      // Rien ne survit au rejeu : les déclencheurs ultérieurs repartent d'un
      // nouvel état, abandonnés pendant le rejeu (log ci-dessus).
      this.#pendingTrigger = null;
    }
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
    if (this.#isSuspended) {
      console.warn("[sync] Resync ignoré — session suspendue");
      return;
    }
    if (this.#sessionClosed) {
      console.warn("[sync] Resync ignoré — session fermée");
      return;
    }
    const sessionGeneration = this.#sessionGeneration;
    const staleSession = () =>
      this.#isSuspended ||
      this.#sessionClosed ||
      sessionGeneration !== this.#sessionGeneration;
    if (forceReconnect && !pb.realtime.isConnected) {
      console.warn(
        "[sync] SSE déconnecté — reconnexion laissée au SDK PocketBase (resync delta en cours)",
      );
    }

    console.log(`[sync] Resyncing active stores (reason=${reason})...`);
    const authenticated = this.#handlers.isAuthenticated();

    // Préambule : rotation silencieuse du token dans la marge. Refus
    // serveur → la passe s'arrête : « unreachable » serait un mensonge
    // (l'app écrit « expired » via onAuthError), et chaque fetch de la
    // passe serait un 401 inutile.
    if ((await this.#proactiveAuthRefresh(authenticated)) === "refused") {
      return;
    }
    // Session fermée/suspendue pendant le refresh : ne pas armer les signaux
    // d'une session morte (sinon PB_CONNECT démarre après le teardown).
    if (staleSession()) return;

    // Préambule signaux (idempotent) : un boot/login hors-ligne dont l'init
    // PB_CONNECT avait échoué se répare au premier retour réseau/onglet.
    if (authenticated) {
      await this.#handlers.ensureRealtimeSignals();
      if (this.#isSuspended || this.#sessionClosed) {
        // L'init s'est résolue après le teardown de la session : refermer
        // les signaux qu'elle vient d'installer (aucun PB_CONNECT zombie).
        try {
          await teardownRealtimeSignals();
        } catch (err) {
          console.error("[sync] Teardown des signaux SSE échoué:", err);
        }
        return;
      }
      // Une nouvelle session a pris la main : elle possède ses signaux.
      if (sessionGeneration !== this.#sessionGeneration) return;
    }

    const participants = this.#registry
      .withCapability("syncRevalidate")
      .filter((p) => authenticated || p.scope === "public");
    const results = await Promise.allSettled(
      participants.map((p) => p.syncRevalidate!()),
    );
    // Session remplacée pendant les fetchs : aucun statut pour une session
    // qui n'est plus la courante.
    if (staleSession()) return;
    const outcome = this.#handleNetworkPhase(results, {
      refusal:
        "[sync] Resync refusé par le serveur (401/400) — réauth demandée",
      incomplete: (failures) =>
        `[sync] Resync incomplet: ${failures} participant(s) en échec`,
    });
    this.#recordPass(outcome);
    if (outcome !== "complete") return;

    if (authenticated) {
      // Verdict lu AVANT la réconciliation — l'inverse de `startSession` :
      // une déclaration non accusée le reste tant qu'un lot ne l'a pas
      // rejouée, et un refus de protocole déjà constaté ne doit pas être
      // masqué par le lot de rejeu. Puis un rejeu unique (le point d'entrée
      // du transport) répare ce qui est réparable — wipe du SDK, refus
      // transitoire ; le verdict suivant le constatera. Un échec de transport,
      // lui, attend la reconnexion (`onConnect`).
      const live = this.#realtimeIsLive();
      void reconcileSessionRealtime();

      // « Connecté » exige un resync complet ET un direct réellement vivant :
      // socket haute ET toutes les déclarations accusées ou en vol
      // (`live` du superviseur, ADR 0007 §3). Un `403` de **règle** peut
      // laisser la socket haute avec une déclaration refusée : afficher
      // « connecté » serait un mensonge. Le statut dédié dit la vérité : HTTP
      // répond, le direct est partiel ou coupé (ADR 0007 §6).
      if (live) {
        console.log("[sync] All stores resynced successfully");
        this.#handlers.onStatus("connected");
      } else {
        console.warn(
          "[sync] Resync complet mais direct dégradé — « temps réel indisponible »",
        );
        this.#handlers.onStatus("realtime-unavailable");
      }
    }
  }

  // ===========================================================================
  // REFRESH PROACTIF — préambule de session et de resync (spec §7)
  // ===========================================================================

  /**
   * Rotation silencieuse du token quand il entre dans la marge
   * d'expiration (`isTokenExpired` du SDK, claims locaux, zéro réseau avant
   * l'appel). Succès : la rotation a déclenché `onAuthChange` même identité
   * côté app (re-scope du cache no-op). Refus serveur (401/400) :
   * `onAuthError` — l'app écrit « expired » et ouvre la modale. Échec
   * réseau (status 0 ou autre) : pas de modale, les phases suivantes
   * trancheront vers « unreachable » si le réseau est vraiment coupé.
   */
  async #proactiveAuthRefresh(
    authenticated: boolean,
  ): Promise<"skipped" | "refreshed" | "refused" | "offline"> {
    if (!authenticated) return "skipped";
    const token = pb.authStore?.token;
    if (!token || !isTokenExpired?.(token, AUTH_REFRESH_MARGIN_S)) {
      return "skipped";
    }
    try {
      await this.#handlers.refreshAuthToken();
      console.log("[sync] Token rafraîchi proactivement (marge 7 j atteinte)");
      return "refreshed";
    } catch (err) {
      if (this.#isAuthRefusal(err, "authRefresh")) {
        console.error(
          "[sync] Refresh refusé par le serveur (401/400) — réauth demandée",
          err,
        );
        this.#handlers.onAuthError(err);
        return "refused";
      }
      console.warn(
        "[sync] Refresh proactif échoué (réseau ?) — les phases suivantes tranchent",
        err,
      );
      return "offline";
    }
  }

  /**
   * Refus d'authentification, classé par opération (ADR 0007 §7).
   * - `401` : refus d'auth partout.
   * - `400` : refus d'auth **seulement** sur `authRefresh` (PocketBase
   *   répond 400 à un refresh de token mort) ou quand le corps porte
   *   `response.code === 401`. Un `400` de validation sur un fetch est une
   *   passe incomplète — l'afficher « Session expirée » ouvrirait une fausse
   *   modale bloquante.
   * - `403`/`404` ne sont jamais des refus d'auth (voir `#isForbidden`).
   *
   * Vérification structurelle (`status`, `response.code`) plutôt
   * qu'`instanceof` : les erreurs du transport de test et des proxys sont des
   * objets simples, et une seconde copie du SDK ferait échouer l'identité de
   * classe.
   */
  #isAuthRefusal(err: unknown, operation: AuthOperation): boolean {
    const status = (err as { status?: unknown } | null | undefined)?.status;
    if (status === 401) return true;
    if (status !== 400) return false;
    if (operation === "authRefresh") return true;
    const code = (err as { response?: { code?: unknown } } | null | undefined)
      ?.response?.code;
    return code === 401;
  }

  /**
   * Refus de permission (`403`) ou record introuvable/masqué par les règles
   * (`404`) : le serveur répond, il n'y a ni session morte ni panne. */
  #isForbidden(err: unknown): boolean {
    const status = (err as { status?: unknown } | null | undefined)?.status;
    return status === 403 || status === 404;
  }

  /**
   * Verdict d'une phase réseau à partir de ses résultats `allSettled` :
   * `complete` sans rejet ; `refused` si un 401 (ou 400 de refresh) trahit
   * une session morte côté serveur (effet `onAuthError` — l'app écrit
   * « expired » et ouvre la modale) ; `forbidden` si **toutes** les erreurs
   * sont des `403`/`404` (permission/introuvable : log seul, ni expiration
   * ni panne) ; `incomplete` sinon (`onStatus("unreachable")`, y compris un
   * `400` de validation et les erreurs de transport). Les libellés de log
   * sont paramétrés pour que session et resync gardent les leurs.
   */
  #handleNetworkPhase(
    results: PromiseSettledResult<unknown>[],
    labels: {
      refusal: string;
      incomplete: (failures: number) => string;
    },
  ): NetworkPhaseOutcome {
    const failures = results.filter((r) => r.status === "rejected");
    if (failures.length === 0) return "complete";

    // Un 401 dans les fetchs de phase = session refusée, pas un serveur
    // injoignable : on délègue à l'app sans écrire d'état mensonger.
    const refusal = failures.find((r) =>
      this.#isAuthRefusal(r.reason, "fetch"),
    );
    if (refusal) {
      console.error(labels.refusal, refusal.reason);
      this.#handlers.onAuthError(refusal.reason);
      return "refused";
    }

    // Permission refusée / record introuvable : le serveur est joignable et
    // la session est valide. « Serveur indisponible » serait un mensonge et
    // « Session expirée » une fausse modale ; aucun statut n'est écrit. Un
    // échec de transport mélangé reste, lui, une passe incomplète.
    const transportFailures = failures.filter(
      (r) => !this.#isForbidden(r.reason),
    );
    if (transportFailures.length === 0) {
      console.warn(
        `[sync] ${failures.length} participant(s) refusé(s) par les règles (403/404) — aucun statut`,
        failures,
      );
      return "forbidden";
    }

    console.error(
      labels.incomplete(transportFailures.length),
      transportFailures,
    );
    this.#handlers.onStatus("unreachable");
    return "incomplete";
  }

  /**
   * Arme les déclarations realtime de la session, une fois à son ouverture.
   *
   * Les participants déclarent leurs portées au superviseur (`setupRealtime`,
   * idempotent par construction depuis la bascule : une portée déjà déclarée
   * est remplacée, pas empilée) ; ce passage ne dépend donc pas de
   * `realtimeActive`. Chaque `declare` du foyer réconcilie aussitôt : le
   * premier lot part pendant ce passage, et le `reconcileSessionRealtime()`
   * explicite de l'appelant le rejoint (coalescé) pour couvrir les
   * participants qui n'ont rien déclaré de neuf.
   *
   * Les déclarations vivent ensuite pour toute la session : un resync ne
   * ré-arme rien, et un wipe du SDK est réparé par l'adaptateur au lot
   * suivant. Un participant qui échoue est journalisé sans interrompre les
   * autres — une portée manquante ne doit pas bloquer la session.
   */
  async #armRealtimeDeclarations(): Promise<void> {
    if (this.#isSuspended) return;
    const participants = this.#registry.withCapability("setupRealtime");
    if (participants.length === 0) return;
    console.log(
      `[sync] Armement des déclarations realtime: ${participants
        .map((p) => p.id)
        .join(", ")}`,
    );
    const results = await Promise.allSettled(
      participants.map((p) => p.setupRealtime!()),
    );
    for (const result of results) {
      if (result.status === "rejected") {
        console.error("[sync] Armement realtime échoué:", result.reason);
      }
    }
  }

  /**
   * État observé du direct (ADR 0007 §3), lu au propriétaire unique : la
   * vivacité du superviseur de session — socket haute **et** toutes les
   * déclarations accusées ou en vol. Une déclaration posée pendant un lot en
   * vol est « en attente », pas morte. Aucune déclaration : vrai (rien à
   * contredire) ; sans instance de session, seule la socket parle.
   */
  #realtimeIsLive(): boolean {
    return sessionRealtimeLive();
  }

  /**
   * Récupération bornée d'un désaccord d'auth realtime (ADR 0007 §8),
   * déclenchée par le `403` que le superviseur voit dans l'issue du lot.
   *
   * Séquence unique : `reset("auth-mismatch")` — qui conserve les
   * déclarations, les retire du transport et les rejoue — puis une
   * réconciliation. Le signal de connexion appartient à l'adaptateur et
   * survit au retrait des topics de données : rien d'autre à ré-armer.
   * **Aucun statut n'est écrit ici** : le resync de constatation
   * (`realtime-recovery`) applique le verdict normal.
   *
   * Une seule récupération par session (`#realtimeAuthRecovered`) : un second
   * `403` est journalisé sans nouveau reset et **sans** programmer de resync —
   * un resync qui se rappellerait sur un refus persistant ferait une boucle.
   * Bornée à la session : un `403` tardif après `endSession`/`suspend` est
   * ignoré, et un changement de génération pendant le reset abandonne la
   * suite à son prochain await.
   */
  async #recoverAuthMismatch(): Promise<void> {
    if (this.#isSuspended) return;
    if (this.#sessionClosed) return;
    if (!this.#handlers.isAuthenticated()) return;
    if (this.#realtimeAuthRecovered) {
      console.warn(
        "[sync] 403 d'auth realtime répété — aucune nouvelle récupération",
      );
      return;
    }

    this.#realtimeAuthRecovered = true;
    const sessionGeneration = this.#sessionGeneration;
    const stale = () =>
      this.#isSuspended ||
      this.#sessionClosed ||
      sessionGeneration !== this.#sessionGeneration;

    console.warn(
      "[sync] 403 d'auth realtime — reset d'identité puis réconciliation",
    );

    try {
      // `reset("auth-mismatch")` conserve l'ensemble, le retire du transport
      // puis le rejoue lui-même (un lot, coalescé) : pas de seconde
      // réconciliation ici, elle rejouerait un lot déjà complet.
      await resetSessionRealtime("auth-mismatch");
    } catch (err) {
      console.error("[sync] Reset des déclarations realtime échoué:", err);
    }
    if (stale()) return;

    this.#scheduleResync({
      forceReconnect: false,
      reason: "realtime-recovery",
    });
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

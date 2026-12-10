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
 * Symétrie boot/login (C3) : les déclarations realtime naissent du **chemin de
 * données** des participants (`loadCache` / `setupRealtime` / `subscribe`),
 * succès ou échec de la phase réseau (un scope local s'ouvre hors ligne). Le
 * registre ne porte plus de capacité realtime : `startSession` ne fait que
 * réconcilier le lot déjà déclaré, **un seul point d'entrée** du transport
 * (`reconcileSessionRealtime`). Un resync ne ré-arme aucune déclaration :
 * elles vivent au superviseur pour la session et un wipe du SDK est
 * détecté/réparé par l'adaptateur.
 *
 * Contrat du statut serveur (écriture via le callback `onStatus`, l'app en
 * fait une observation de présence — `presence.ts` en dérive l'affichage) :
 * `unreachable` sur échec de resync ou de phase réseau, `realtime-unavailable`
 * quand une phase réseau réussit alors que le superviseur n'est pas vivant
 * (socket basse OU une déclaration refusée), `connected` sur resync complet
 * ET direct vivant (ADR 0011 — superviseur unique ; ADR 0007 — statut
 * honnête SSE/HTTP). Un resync réussi avec SSE mort ne
 * produit pas « connecté ». Les signaux SSE signalent l'état du transport
 * (`up`/`down`) ; la remise à `null` reste au teardown. Une déclaration
 * **en attente** (`submitted`, ou posée pendant un lot en vol) n'est pas
 * dégradée : un verdict tombé pendant l'établissement afficherait sinon un
 * faux « temps réel indisponible ».
 *
 * Récupération bornée (ADR 0011 — superviseur unique) : un `403` `isSameAuth`
 * observé par le superviseur (issue de lot) déclenche **un** reset d'identité
 * puis une réconciliation — `reset("auth-mismatch")` conserve les déclarations,
 * les retire du transport et les rejoue ; le signal de connexion appartient à
 * l'adaptateur et survit. La récupération n'écrit **aucun** statut : un resync
 * de constatation (`realtime-recovery`) applique le verdict normal. Une
 * seconde récupération est impossible dans la même session ; un second `403`
 * ne programme rien — pas de boucle.
 *
 * Cycle de vie possédé par l'orchestrateur (ADR 0011 — superviseur unique,
 * amendement 06-11) : `startSession` ouvre (signal de session puis phases),
 * `endSession` ferme dans l'ordre signal → `reset("logout")` → purge
 * d'identité ; l'effacement de l'authentification reste app-side, après
 * `endSession`. La socket est
 * fermée par le SDK lui-même quand la map vidée le lui impose. `performResync`
 * ré-ouvre le signal en préambule (idempotent) : un boot hors-ligne dont
 * l'init avait échoué se répare au premier retour réseau ou d'onglet.
 *
 * Suspension (ADR 0011 — superviseur unique) : `suspend()` coupe une session
 * remplacée en vol — signaux et transport fermés, AUCUNE purge. Toutes les
 * phases, déclencheurs et l'armement realtime deviennent des no-ops jusqu'à
 * `endSession`. Un changement d'identité dans un autre onglet ne suspend pas :
 * le record de l'`authStore` est l'autorité, adopté immédiatement dans tous
 * les onglets avec le mandat armé avant publication ; un avis non bloquant
 * remplace l'ancien gel et sa modale (ADR 0021). Les passes déjà en vol sont
 * couvertes par la barrière de la lib, pas par ce drapeau.
 *
 * Refresh proactif : préambule de `startSession` et de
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
 * Taxonomie d'erreur par opération, status et forme
 * (ADR 0007 — taxonomie d'erreur par opération) : un `401`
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
import { syncRegistry, type SyncRegistry } from "./registry";
import {
  closeSessionRealtime,
  onSessionRealtimeAuthMismatch,
  reconcileSessionRealtime,
  resetSessionRealtime,
  sessionRealtimeConnected,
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

/**
 * Résultat agrégé d'une purge d'identité : les seuls participants en échec.
 * Une liste vide signifie que le cache peut changer de propriétaire ; une
 * liste non vide laisse le marqueur en place pour que la transition suivante
 * retente la purge. Aucun participant n'interrompt les suivants.
 */
export interface PurgeResult {
  readonly failed: string[];
}

/**
 * Issue d'un démarrage de session : le verdict réseau quand une passe a eu
 * lieu, ou la cause de la sortie anticipée — `"suspended"` (session coupée
 * par `suspend()`, sans passe) ou `"superseded"` (session remplacée en vol
 * avant toute passe). Un changement d'identité externe n'est PAS une cause
 * de suspension : il est adopté dans tous les onglets (ADR 0021). Les sorties
 * anticipées n'écrivent pas de verdict de passe : elles ne doivent pas être
 * confondues avec un mode hors ligne.
 */
export type SessionStartOutcome =
  NetworkPhaseOutcome | "suspended" | "superseded";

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
   * perdu jusqu'au déclencheur suivant, jamais boucle
   * (ADR 0008 — rejeu des déclencheurs de resync).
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
   * Session suspendue par `suspend()` — session remplacée en vol (ADR 0011 —
   * superviseur unique) : tout fetch/resync de cette session doit être coupé
   * sans purger le cache affiché. Un changement d'identité dans un autre
   * onglet ne pose pas ce drapeau : l'identité est adoptée immédiatement dans
   * tous les onglets, sans gel ni modale impérative (ADR 0021).
   */
  #isSuspended = false;
  /**
   * Une seule **récupération** `isSameAuth` par session
   * (ADR 0011 — superviseur unique). Ce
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
   * Retourne l'issue : le verdict de la phase réseau (`complete`, `refused`,
   * `forbidden`, `incomplete`) quand elle a eu lieu, ou la cause de la sortie
   * anticipée (`suspended`, `superseded`) quand aucune passe n'a été
   * enregistrée. Consommée par le feedback d'hydratation de l'app ; une
   * session incomplète est un mode hors ligne, pas un échec
   * d'authentification. `isStale` discard une session remplacée en vol sans
   * connaître l'identité : la suite est alors abandonnée sans souscrire ni
   * afficher.
   */
  async startSession(
    identity: { userId: string | null },
    isStale: () => boolean,
  ): Promise<SessionStartOutcome> {
    if (this.#isSuspended) {
      console.warn("[sync] Session suspendue — démarrage ignoré");
      return "suspended";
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
      // Le refus tient lieu de passe pour cette session : sans
      // `#recordPass`, `lastOutcome` resterait celui d'une session
      // précédente et le canal de fraîcheur mentirait sur celle-ci.
      this.#recordPass("refused");
      return "refused";
    }
    if (isStale()) return "superseded";

    // Signaux SSE : l'orchestrateur ouvre le cycle de vie de la connexion
    // (ADR 0011 — superviseur unique). Branchés avant la phase réseau — donc
    // souscription des stores : la première connexion est consommée ici, les
    // suivantes passent par le resync.
    if (authenticated) {
      await this.#handlers.ensureRealtimeSignals();
      // Session fermée pendant l'armement (logout concurrent) : refermer la
      // session de signal, sinon la fermeture de `endSession` a pu passer
      // avant que le subscribe `PB_CONNECT` ne se résolve.
      if (isStale()) {
        closeSessionRealtime();
        return "superseded";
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
      return "superseded";
    }

    const outcome = this.#handleNetworkPhase(results, {
      refusal:
        "[sync] Session refusée par le serveur (401/400) — réauth demandée",
      incomplete: (failures) =>
        `[sync] Phase réseau de session incomplète: ${failures} participant(s) en échec`,
    });
    this.#recordPass(outcome);
    if (outcome === "refused") return outcome;
    // `forbidden` ne coupe pas la session : un refus de permission sur
    // l'arrière-plan ne doit pas interrompre l'application — le realtime
    // s'arme quand même et la passe se solde par `forbidden` (session
    // ouverte, données partielles).

    // Phase 3 : realtime. Les déclarations de portée ont été créées par le
    // chemin de données des participants (`loadCache`, exécuté avant cette
    // passe) ; on ne fait ici que réconcilier le lot une fois la phase réseau
    // connue (coalescé avec les réconciliations déjà déclenchées par chaque
    // `declare`). Visiteur : rien n'est déclaré (lecture publique REC-2).
    if (authenticated) {
      void reconcileSessionRealtime();
      // Verdict lu APRÈS l'armement/la réconciliation — l'inverse de
      // `performResync` : le lot vient de partir, une soumission en vol est
      // vivante (sinon un login afficherait un faux « temps réel
      // indisponible »). Un direct dégradé (SSE bas ou déclaration refusée)
      // avec HTTP joignable n'est ni « connecté » ni « serveur
      // indisponible » : statut dédié (ADR 0007 — statut honnête SSE/HTTP).
      // Une phase incomplète a déjà posé « unreachable » — ne pas le dégrader.
      if (outcome === "complete" && !sessionRealtimeLive()) {
        this.#handlers.onStatus("realtime-unavailable");
      }
    }

    return outcome;
  }

  /**
   * Ferme la session (ADR 0011 — superviseur unique) : signaux SSE → retrait
   * des déclarations → purge d'identité agrégée → effacement du token côté
   * app. Chaque `purgeLocal` est isolé : un échec est journalisé et rendu dans
   * le résultat, les suivants continuent, et `GlobalState` efface le token
   * quoi qu'il arrive. Les handlers de livraison sont rendus muets avant la
   * purge, sans exiger que chaque participant désabonne lui-même.
   *
   * L'invalidation couvre les participants **sans** `purgeLocal` (données
   * publiques/page-scoped, ex. `RecipeDataStore`) : sans elle, leurs entrées
   * app-side survivraient au wipe SDK en se croyant déclarées et l'armement de
   * session suivant ne les ré-armerait jamais.
   */
  async endSession(): Promise<PurgeResult> {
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
    // Signaux d'abord : l'auditeur reçoit la fin de session et `PB_CONNECT`
    // est rangé. Le `reset` qui suit retire les déclarations ; la map SDK
    // devenue vide, le SDK ferme l'EventSource de lui-même.
    closeSessionRealtime();
    // Retire les déclarations de session du transport AVANT la purge : les
    // écouteurs de l'identité qui s'en va ne doivent plus recevoir de
    // livraison. Le prochain login les recrée depuis le chemin de données
    // (`loadCache`) — aucune capacité realtime au registre ne les rejoue.
    try {
      await resetSessionRealtime("logout");
    } catch (err) {
      console.error("[sync] Reset des déclarations realtime échoué:", err);
    }
    const purge = await this.purgeIdentity();
    console.log("[sync] Session fermée");
    return purge;
  }

  // ===========================================================================
  // SUSPENSION — session remplacée en vol (ADR 0011 — superviseur unique)
  // ===========================================================================

  /** Vrai quand `suspend()` a coupé cette session (remplacée en vol), jamais sur un changement d'identité externe adopté. */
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
   * Coupe la session sans purger : une session l'a remplacée en vol. La
   * connexion SSE est fermée (plus aucune livraison n'atteint le cache
   * affiché) ; phases, déclencheurs et récupérations deviennent no-ops
   * jusqu'à `endSession`, qui lève le drapeau. Idempotent.
   *
   * Un changement d'identité dans un autre onglet NE passe PAS ici : le record
   * de l'`authStore` est l'autorité, adopté immédiatement dans tous les
   * onglets avec le mandat armé avant publication ; un avis non bloquant
   * remplace l'ancien gel et sa modale (ADR 0021 ; `db-sync/README.md`,
   * `docs/flux-session.md`). Les fetchs déjà en vol sont couverts par la
   * barrière de la lib, pas par ce drapeau.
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
    // Signaux puis déclarations : plus aucune livraison n'atteint le cache
    // affiché, et la map SDK vidée laisse le SDK fermer la socket.
    closeSessionRealtime();
    try {
      await resetSessionRealtime("logout");
    } catch (err) {
      console.error("[sync] Reset des déclarations realtime échoué:", err);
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
   * borne à deux passes, pas de boucle `PB_CONNECT` → resync → …
   * (ADR 0008 — rejeu des déclencheurs de resync).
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
   * et afficheraient à tort « Serveur indisponible »), puis verdict de statut
   * du direct (le lot déjà déclaré est réconcilié une fois).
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
    if (forceReconnect && !sessionRealtimeConnected()) {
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
        // L'init s'est résolue après le teardown de la session : ranger le
        // signal qu'elle vient d'installer (aucun `PB_CONNECT` zombie).
        closeSessionRealtime();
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
      const live = sessionRealtimeLive();
      void reconcileSessionRealtime();

      // « Connecté » exige un resync complet ET un direct réellement vivant :
      // socket haute ET toutes les déclarations accusées ou en vol
      // (`live` du superviseur, ADR 0011 — superviseur unique). Un `403` de
      // **règle** peut laisser la socket haute avec une déclaration refusée :
      // afficher « connecté » serait un mensonge. Le statut dédié dit la
      // vérité : HTTP répond, le direct est partiel ou coupé
      // (ADR 0007 — statut honnête SSE/HTTP).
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
  // REFRESH PROACTIF — préambule de session et de resync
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
   * Refus d'authentification, classé par opération
   * (ADR 0007 — taxonomie d'erreur par opération).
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
   * Récupération bornée d'un désaccord d'auth realtime
   * (ADR 0011 — superviseur unique), déclenchée par le `403` que le
   * superviseur voit dans l'issue du lot.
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
   * capacité et ne sont jamais purgés). Chaque participant est isolé : un
   * rejet est journalisé, ajouté au résultat, et les suivants continuent —
   * la sortie doit se terminer même si IndexedDB échoue. Le marqueur de cache
   * reste app-side : il ne s'écrit que si `failed` est vide.
   */
  async purgeIdentity(): Promise<PurgeResult> {
    const failed: string[] = [];
    for (const participant of this.#registry.withCapability("purgeLocal")) {
      try {
        await participant.purgeLocal!();
      } catch (err) {
        failed.push(participant.id);
        console.error(`[sync] Purge de ${participant.id} échouée:`, err);
      }
    }
    return { failed };
  }
}

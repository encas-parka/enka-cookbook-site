/**
 * Câblage app de la lib db-sync et mécanique de session. La lib reste ignorante
 * de l'identité et de l'UI : l'orchestrateur reçoit des callbacks injectés
 * (`AuthIdentity`, `AuthUI`), construits avant toute façade — aucun accès à
 * `globalState` pendant la construction.
 *
 * Participants non-collection déclarés une fois au chargement ; aucune session
 * n'est ouverte ici, seul le superviseur temps réel est armé.
 */

import {
  db,
  clearGuarded,
  presence,
  syncRegistry,
  SessionOrchestrator,
} from "$lib/db-sync/pb-sync";
import {
  getSessionRealtime,
  openSessionRealtime,
} from "$lib/db-sync/session-realtime";
import { wireRealtimePresence } from "$lib/stores/realtime-presence";
import { favoritesStore } from "$lib/stores/FavoritesStore.svelte";
import { syncFreshnessStore } from "$lib/stores/SyncFreshnessStore.svelte";
import { authIdentity, type AuthIdentity } from "./auth-identity.svelte";
import { authUI, type AuthUI } from "./auth-ui.svelte";

export class SessionCoordinator {
  readonly sessionOrchestrator: SessionOrchestrator;
  // Fermeture en cours : une livraison realtime tardive ne doit pas écrire
  // pour une session en train de se terminer.
  #endingSession = false;
  // Rafraîchissement des events injecté : aucun import du store depuis ce module
  // pendant que la baseline de cycles contient encore le cycle des trois stores.
  #onTeamUpdate: (() => Promise<void>) | null = null;

  constructor(
    private readonly identity: AuthIdentity,
    private readonly ui: AuthUI,
  ) {
    // Câblage app des signaux SSE : la lib observe l'état du transport, l'app
    // en fait une observation de présence. Enregistré au chargement — aucun
    // transport créé tant qu'aucune déclaration n'existe.
    wireRealtimePresence();

    // Orchestrateur de session (ADR 0005) — singleton app-side : la lib est
    // construite avec ses callbacks (statut, mode de session) et ne connaît ni
    // StatusBar ni le concept d'identité. main.ts délègue ses déclencheurs
    // (visibilitychange/pageshow/online/reconnexion SSE) ici.
    this.sessionOrchestrator = new SessionOrchestrator({
      // Le verdict de direct est une observation : la présence en dérive
      // l'affichage, et une preuve positive ultérieure la réfute.
      onStatus: (status) => {
        if (status === "unreachable") presence.recordPass("incomplete");
        else presence.recordRealtime(status === "connected");
      },
      // Fraîcheur : canal distinct de la connectivité (ADR 0009).
      onSyncPass: (outcome, lastSyncAt) => {
        presence.recordPass(outcome);
        // Canal de fraîcheur non bloquant : il ne retarde pas le verdict de passe.
        void syncFreshnessStore.recordPassWithCache(outcome, lastSyncAt);
      },
      isAuthenticated: () => this.identity.isAuthenticated,
      // Les ops favoris en file sont rejouées avant tout refresh serveur,
      // sinon le record reçu écraserait l'état optimiste local.
      refreshAuthToken: () => favoritesStore.refreshAfterDrain(),
      // Signaux SSE possédés par le cycle de vie de session (ADR 0011) :
      // `startSession` les ouvre, `endSession` les ferme. Idempotent — un boot
      // qui précède un login ne re-souscrit pas PB_CONNECT.
      ensureRealtimeSignals: () => openSessionRealtime(),
      /**
       * Refus d'authentification (401 partout ; 400 sur le seul `authRefresh`) :
       * la session est morte côté serveur. L'app écrit « expired » (priorité
       * d'affichage StatusBar) et ouvre la modale bloquante de réauthentification.
       * Un échec réseau (status 0) ou un refus de permission (403/404) ne passe
       * jamais ici — l'orchestrateur les tranche respectivement en « unreachable »
       * et `forbidden` sans modale.
       */
      onAuthError: () => {
        presence.recordAuthExpired();
        // Une session PocketBase existe mais le serveur la refuse : le contexte
        // cutover (navigateur sans identité PB) ne s'applique pas. `expired` force
        // `cutover = false` et conserve son échappatoire.
        this.ui.openAuthModal({ expired: true, cutover: false });
      },
    });

    // Participants non-collection (ADR 0005) : déclarés une fois — la purge
    // des joinLinks et l'ouverture du topic utilisateur sont consommées par
    // l'orchestrateur via le registre, comme n'importe quel participant.
    syncRegistry.register({
      id: "joinLinks-cache",
      scope: "auth-scoped",
      purgeLocal: async () => {
        await clearGuarded(db.joinLinks);
      },
    });
    syncRegistry.register({
      id: "user-topics",
      scope: "auth-scoped",
      // Le topic naît du chemin de données de session (boot/login), comme
      // les collections : `loadLocalCache` ouvre la portée, le foyer de
      // session la retire au reset d'identité.
      loadCache: () => {
        const uid = this.identity.userId;
        return uid ? this.setupUserRealtime(uid) : Promise.resolve();
      },
    });
  }

  setTeamUpdateHandler(handler: () => Promise<void>): void {
    this.#onTeamUpdate = handler;
  }

  beginSessionEnd(): void {
    this.#endingSession = true;
  }

  endSessionEnd(): void {
    this.#endingSession = false;
  }

  /**
   * Déclare le topic SSE custom de l'utilisateur (`user_${userId}`) à la
   * session temps réel. La clé porte l'identité : une même identité rétablie
   * remplace la déclaration (pas d'empilement), et un topic d'une autre
   * session ne peut pas s'y substituer.
   *
   * Effets des messages :
   *   - team_joined / team_left : reset des curseurs AVANT resync ;
   *   - team_updated : rafraîchissement des events.
   */
  async setupUserRealtime(userId: string): Promise<void> {
    const topic = `user_${userId}`;
    const session = getSessionRealtime();
    // La clé porte l'identité : un changement de compte sans `endSession`
    // (réauth autre compte après expiration) créerait une clé nouvelle sans
    // jamais retirer l'ancienne. Une seule identité déclarée à la fois.
    for (const diagnostic of session.diagnostics()) {
      if (diagnostic.key.startsWith("user_") && diagnostic.key !== topic) {
        await session.undeclare(diagnostic.key);
        console.log(`[GlobalState] Topic custom retiré: ${diagnostic.key}`);
      }
    }
    session.declare({
      key: topic,
      topic,
      onEvent: (event) => {
        // Le superviseur a déjà retiré la déclaration d'une session close ;
        // cette garde couvre la livraison déjà en file : elle ne doit pas
        // écrire pour un compte sorti (ADR 0011 — superviseur unique).
        if (this.#endingSession || this.identity.userId !== userId) return;
        // Le superviseur n'attend pas les handlers : les effets (resync,
        // rafraîchissement) portent leurs propres gardes.
        void this.#handleUserTopicEvent(event);
      },
    });
    console.log(`[GlobalState] Topic custom déclaré: ${topic}`);
  }

  async #handleUserTopicEvent(e: unknown): Promise<void> {
    const data = typeof e === "string" ? JSON.parse(e) : e;
    const action = data?.action || data?.record?.action;

    if (
      action === "team_joined" ||
      action === "team_left" ||
      action === "team_updated"
    ) {
      console.log(
        `[GlobalState] Realtime custom: ${action} — team ${data.teamName || data.teamId}`,
      );
      if (action === "team_joined" || action === "team_left") {
        // Élargissement (join) OU rétrécissement (left) de périmètre :
        // dans les deux cas le delta est aveugle — les records dont le
        // grant change gardent leur `updated`. Reset des curseurs AVANT
        // resync : le fetch exhaustif qui suit déclenche le filet
        // `reconcile()` de la lib, qui purge les rows hors nouveau
        // périmètre (team_left) ou rattrape les records nouvellement
        // autorisés (team_joined). Requête registre : tout participant
        // déclarant `resetCursorAndSync` (inclut materiel_loan via le
        // participant du même store). allSettled : un échec de resync
        // n'empêche pas les autres collections de réparer leur curseur.
        const results = await Promise.allSettled(
          syncRegistry
            .withCapability("resetCursorAndSync")
            .map((p) => p.resetCursorAndSync!()),
        );
        for (const result of results) {
          if (result.status === "rejected") {
            console.error(
              `[GlobalState] ${action} — resync post-${action === "team_joined" ? "join" : "left"} échoué:`,
              result.reason,
            );
          }
        }
      } else {
        // team_updated (renommage) : pas d'impact visibilité, le delta
        // suffit.
        await this.#onTeamUpdate?.();
      }
    }
  }
}

export const sessionCoordinator = new SessionCoordinator(authIdentity, authUI);

export const sessionOrchestrator = sessionCoordinator.sessionOrchestrator;

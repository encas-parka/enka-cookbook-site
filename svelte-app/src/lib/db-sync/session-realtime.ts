/**
 * db-sync — foyer de l'instance temps réel de session.
 *
 * Le noyau (`realtime-supervisor.ts`) n'a **aucun état de module** : c'est le
 * câblage qui crée l'instance. Ce module est ce câblage unique et nommé :
 * il assemble l'adaptateur SDK (`realtime-transport.ts`) et le superviseur
 * (`realtime-supervisor.ts`) sur le client PocketBase de l'application,
 * expose l'instance de session et les points d'entrée que l'orchestrateur
 * utilise (`reconcile`, `reset`, `diagnostics`).
 *
 * Le superviseur est créé **paresseusement**, au premier usage (déclaration,
 * réconciliation ou lecture). Le constructeur du noyau enregistre `onConnect`,
 * donc créer le superviseur arme aussitôt le signal `PB_CONNECT` de
 * l'adaptateur : la paresse porte sur l'instance, pas sur le signal.
 *
 * Observation des issues de lot : `onSettled` expose, au câblage seul, le
 * résultat d'un envoi (déclarations + issue, ou `null` sur échec de
 * transport). Les collections s'en servent pour leur `ref.established` et le
 * classement d'un `403` — l'état affiché reste dérivé de `diagnostics()`,
 * jamais instrumenté en parallèle. Un `403` de protocole est aussi désigné à
 * l'orchestrateur (`onSessionRealtimeAuthMismatch`) : c'est lui qui possède
 * le reset d'identité, ce module ne fait que le brancher.
 *
 * `sessionRealtimeLive` rend la vivacité du superviseur sans créer la
 * session ; `onSessionStableDisconnect` enregistre un auditeur de perte SSE
 * durable avant même que l'instance existe (le câblage app l'appelle au
 * chargement du module).
 *
 * @module db-sync/session-realtime
 */

import { pb } from "./pb";
import { isForbiddenRealtimeError } from "./realtime-auth-mismatch";
import {
  createRealtimeTransport,
  type PocketBaseRealtimeTransport,
  type RealtimeSdkClient,
} from "./realtime-transport";
import {
  RealtimeSupervisor,
  type RealtimeDeclaration,
  type RealtimeDeclarationDiagnostic,
  type RealtimeResetReason,
  type RealtimeSubmissionOutcome,
  type RealtimeTransportPort,
} from "./realtime-supervisor";

/**
 * Un `403` d'auth realtime observé sur l'issue d'un lot. Le seul consommateur
 * est l'orchestrateur de session (le reset d'identité lui appartient) ; un
 * dernier abonné gagne, comme le canal historique, pour qu'une instance de
 * test remplace proprement la précédente.
 */
type SessionAuthMismatchListener = (error: unknown) => void;

let authMismatchListener: SessionAuthMismatchListener | null = null;

/** Installe (ou retire avec `null`) le consommateur du `403` observé. */
export function onSessionRealtimeAuthMismatch(
  listener: SessionAuthMismatchListener | null,
): void {
  authMismatchListener = listener;
}

/**
 * Auditeurs de déconnexion stable enregistrés avant que la session existe
 * (câblage au chargement du module), avec le désabonnement rendu par
 * l'adaptateur une fois l'abonnement effectif. L'adaptateur prend possession
 * de `pb.realtime.onDisconnect` à leur premier abonnement — après l'armement
 * historique de la session, dont il mémorise alors le hook.
 */
const stableDisconnectListeners = new Map<() => void, () => void>();

/**
 * Observe la déconnexion stable du superviseur de session. Ne crée rien :
 * l'abonnement est porté à la création de l'instance si elle n'existe pas
 * encore. Le retour désabonne des deux côtés — l'auditeur du module ET celui
 * du transport (sinon un fantôme empêcherait la propriété de `onDisconnect`
 * d'être rendue au dernier auditeur).
 */
export function onSessionStableDisconnect(listener: () => void): () => void {
  if (!stableDisconnectListeners.has(listener)) {
    const detach = session?.transport.onStableDisconnect(listener);
    stableDisconnectListeners.set(listener, detach ?? (() => {}));
  }
  return () => {
    const detach = stableDisconnectListeners.get(listener);
    if (!detach) return;
    stableDisconnectListeners.delete(listener);
    detach();
  };
}

/**
 * Auditeur d'une issue de lot. Reçoit les déclarations réellement soumises et
 * l'issue du transport. Un échec de transport (`submit` rejette) appelle
 * aussi l'auditeur, avec `outcome === null` et la cause : une déclaration dont
 * l'envoi n'a pas abouti n'est pas `established`, même si le superviseur la
 * garde en vol pour un rejeu.
 */
export type RealtimeSettlementListener = (
  declarations: readonly RealtimeDeclaration[],
  outcome: RealtimeSubmissionOutcome | null,
  failure?: unknown,
) => void;

export interface SessionRealtime {
  readonly supervisor: RealtimeSupervisor;
  readonly transport: PocketBaseRealtimeTransport;
  /** Déclare et planifie une réconciliation coalescée (un lot par tick). */
  declare(declaration: RealtimeDeclaration): void;
  /** Observe les issues de lot ; le retour désabonne. */
  onSettled(listener: RealtimeSettlementListener): () => void;
  /** Vrai si la clé est déclarée (état, pas vivacité). */
  has(key: string): boolean;
  /** Retire une déclaration de l'ensemble et du transport. */
  undeclare(key: string): Promise<void>;
  reconcile(): Promise<void>;
  reset(reason: RealtimeResetReason): Promise<void>;
  diagnostics(): RealtimeDeclarationDiagnostic[];
}

/**
 * Fabrique injectable — un superviseur par client. Les tests l'utilisent avec
 * un faux SDK ; la production passe par l'instance de session ci-dessous.
 */
export function createSessionRealtime(
  client: RealtimeSdkClient,
): SessionRealtime {
  const transport = createRealtimeTransport(client);
  const settlers = new Set<RealtimeSettlementListener>();

  /**
   * Un auditeur qui jette ne doit pas transformer une issue de lot en échec :
   * il est isolé et seulement journalisé.
   */
  function notify(
    declarations: readonly RealtimeDeclaration[],
    outcome: RealtimeSubmissionOutcome | null,
    failure?: unknown,
  ): void {
    for (const listener of [...settlers]) {
      try {
        listener(declarations, outcome, failure);
      } catch (error) {
        console.debug("[session-realtime] auditeur d'issue en échec:", error);
      }
    }
  }

  // Le port réel du noyau reste à quatre membres. L'observation des issues
  // vit ici, au câblage : le noyau n'a pas de callback d'état.
  const port: RealtimeTransportPort = {
    get connected() {
      return transport.connected;
    },
    submit(declarations) {
      return transport.submit(declarations).then(
        (outcome) => {
          notify(declarations, outcome);
          // Un refus de protocole `403` est le désaccord d'identité : le
          // consommateur possède le reset, ce câblage ne fait que le désigner.
          if (
            outcome.status === "rejected" &&
            isForbiddenRealtimeError(outcome.error)
          ) {
            authMismatchListener?.(outcome.error);
          }
          return outcome;
        },
        (error: unknown) => {
          // Échec de transport : le noyau garde ses déclarations en vol, le
          // câblage en tire un `established === false`.
          notify(declarations, null, error);
          throw error;
        },
      );
    },
    withdraw(keys) {
      return transport.withdraw(keys);
    },
    onConnect(listener) {
      return transport.onConnect(listener);
    },
  };

  const supervisor = new RealtimeSupervisor(port);

  // Une déclaration ajoutée hors d'une boucle de session (ouverture d'un
  // event, page de données) doit partir sans attendre le prochain resync :
  // le câblage réconcilie dès la déclaration. Le superviseur coalesce les
  // appels concurrents et n'ajoute aucun lot inutile.
  return {
    supervisor,
    transport,
    declare(declaration) {
      supervisor.declare(declaration);
      void supervisor.reconcile();
    },
    onSettled(listener) {
      settlers.add(listener);
      return () => {
        settlers.delete(listener);
      };
    },
    has: (key) => supervisor.has(key),
    undeclare: (key) => supervisor.undeclare(key),
    reconcile: () => supervisor.reconcile(),
    reset: async (reason) => {
      // Fin de session : plus aucune issue de lot à observer. Le rejeu
      // `auth-mismatch` conserve ses auditeurs (les déclarations reviennent).
      if (reason !== "auth-mismatch") settlers.clear();
      await supervisor.reset(reason);
    },
    diagnostics: () => supervisor.diagnostics(),
  };
}

let session: SessionRealtime | null = null;

/**
 * Instance de session, créée au premier usage sur le client applicatif.
 * Aucun singleton de superviseur dans le noyau : seul ce foyer en tient un.
 */
export function getSessionRealtime(): SessionRealtime {
  if (session === null) {
    session = createSessionRealtime(pb as unknown as RealtimeSdkClient);
    // Les auditeurs de déconnexion stable enregistrés avant la création
    // prennent la propriété de `onDisconnect` ici (premier auditeur).
    for (const [listener, detach] of stableDisconnectListeners) {
      const attached = session.transport.onStableDisconnect(listener);
      stableDisconnectListeners.set(listener, () => {
        detach();
        attached();
      });
    }
  }
  return session;
}

/**
 * Instance de session **si elle existe déjà** : ne crée rien. Les lectures
 * d'état (registre, diagnostics d'un participant) doivent pouvoir constater
 * l'absence de session sans armer le transport comme effet de bord.
 */
export function peekSessionRealtime(): SessionRealtime | null {
  return session;
}

/**
 * Réconcilie l'ensemble des déclarations si une session temps réel existe.
 * Ne crée rien : un orchestrateur sans aucune déclaration n'arme pas le
 * transport.
 */
export function reconcileSessionRealtime(): Promise<void> {
  return session === null ? Promise.resolve() : session.supervisor.reconcile();
}

/**
 * Vivacité du direct de session : règle du superviseur (socket haute, toutes
 * les déclarations accusées ou en vol). Ne crée pas la session — un appelant
 * qui n'a rien déclaré n'a rien à contredire et seule la socket parle.
 */
export function sessionRealtimeLive(): boolean {
  const current = session;
  if (current === null) return pb.realtime.isConnected;
  return current.supervisor.live;
}

/**
 * Retire toutes les déclarations du transport (`logout` / `identity` /
 * `auth-mismatch`). No-op tant qu'aucune session temps réel n'a été créée.
 */
export function resetSessionRealtime(
  reason: RealtimeResetReason,
): Promise<void> {
  return session === null ? Promise.resolve() : session.reset(reason);
}

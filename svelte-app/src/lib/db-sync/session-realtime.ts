/**
 * db-sync — foyer de l'instance temps réel de session.
 *
 * Le noyau (`realtime-supervisor.ts`) n'a **aucun état de module** : c'est le
 * câblage qui crée l'instance. Ce module est ce câblage unique et nommé :
 * il assemble l'adaptateur SDK (`realtime-transport.ts`) et le superviseur
 * (`realtime-supervisor.ts`) sur le client PocketBase de l'application,
 * expose l'instance de session et les points d'entrée que l'orchestrateur
 * utilisera (ticket 09 : `reconcile`, `reset`, `diagnostics`).
 *
 * Le superviseur est créé **paresseusement**, à la première déclaration : un
 * boot sans souscription n'arme pas le signal `PB_CONNECT` de l'adaptateur.
 *
 * Observation des issues de lot : `onSettled` expose, au câblage seul, le
 * résultat d'un envoi (déclarations + issue). Les collections s'en servent
 * pour leur `ref.established` et le classement d'un `403` — l'état affiché
 * reste dérivé de `diagnostics()`, jamais instrumenté en parallèle.
 *
 * @module db-sync/session-realtime
 */

import { pb } from "./pb";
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
 * Auditeur d'une issue de lot. Reçoit les déclarations réellement soumises et
 * l'issue du transport. Un échec de transport (`submit` rejette) n'appelle
 * pas l'auditeur : les déclarations restent en vol, « en attente n'est pas
 * morte ».
 */
export type RealtimeSettlementListener = (
  declarations: readonly RealtimeDeclaration[],
  outcome: RealtimeSubmissionOutcome,
) => void;

export interface SessionRealtime {
  readonly supervisor: RealtimeSupervisor;
  readonly transport: PocketBaseRealtimeTransport;
  /** Observe les issues de lot ; le retour désabonne. */
  onSettled(listener: RealtimeSettlementListener): () => void;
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

  // Le port réel du noyau reste à quatre membres. L'observation des issues
  // vit ici, au câblage : le noyau n'a pas de callback d'état.
  const port: RealtimeTransportPort = {
    get connected() {
      return transport.connected;
    },
    submit(declarations) {
      return transport.submit(declarations).then((outcome) => {
        for (const listener of [...settlers]) listener(declarations, outcome);
        return outcome;
      });
    },
    withdraw(keys) {
      return transport.withdraw(keys);
    },
    onConnect(listener) {
      return transport.onConnect(listener);
    },
  };

  const supervisor = new RealtimeSupervisor(port);

  return {
    supervisor,
    transport,
    onSettled(listener) {
      settlers.add(listener);
      return () => {
        settlers.delete(listener);
      };
    },
    reconcile: () => supervisor.reconcile(),
    reset: (reason) => supervisor.reset(reason),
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
  }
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
 * Retire toutes les déclarations du transport (`logout` / `identity` /
 * `auth-mismatch`). No-op tant qu'aucune session temps réel n'a été créée.
 */
export function resetSessionRealtime(
  reason: RealtimeResetReason,
): Promise<void> {
  return session === null
    ? Promise.resolve()
    : session.supervisor.reset(reason);
}

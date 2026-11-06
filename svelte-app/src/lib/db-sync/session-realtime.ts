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
 * jamais instrumenté en parallèle.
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
 * Retire toutes les déclarations du transport (`logout` / `identity` /
 * `auth-mismatch`). No-op tant qu'aucune session temps réel n'a été créée.
 */
export function resetSessionRealtime(
  reason: RealtimeResetReason,
): Promise<void> {
  return session === null ? Promise.resolve() : session.reset(reason);
}

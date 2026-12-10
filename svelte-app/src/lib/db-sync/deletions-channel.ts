/**
 * db-sync — Canal `deletions` (tombstones deletes serveur)
 *
 * Participant lib-internal, auth-scopé (ADR 0006). Les hard
 * deletes serveur n'ont aucun tracking natif PocketBase : la collection
 * `deletions` reçoit une tombstone par delete (hooks serveur), et ce canal
 * purge la ligne cible de sa table Dexie locale à la réception — delta
 * (rattrapage au resync) ou SSE (delete pendant la session).
 *
 * Architecture :
 * - `createSyncCollection` sur `db.deletions` fournit le fetch delta/full, le
 *   curseur `syncMeta` et le miroir de table. Il n'est PAS utilisé pour le
 *   SSE : le handler générique se contente de miroiter la tombstone, sans
 *   purger la cible. Le canal **déclare** donc sa propre cible au superviseur
 *   de session (topic fixe `deletions/*`, handler = purgeur) : la durée de vie
 *   de la souscription est celle de la session, comme pour les collections.
 *   Il ne détient ni handle SDK ni compteur de génération : un reset de
 *   session retire la déclaration, et la voie de données ci-dessous ferme la
 *   livraison pendant une purge d'identité.
 * - Les tombstones restent en table locale (miroir du serveur, purgées par le
 *   cron serveur à 90 j et par `purgeLocal` aux transitions d'identité) :
 *   vider la table localement ferait repartir le fallback générique « delta
 *   vide + local vide → full fetch » à chaque revalidation. Une tombstone
 *   reçue en direct est mirroirée AVANT de purger sa cible : le moteur de
 *   fetch lit ce miroir dans sa transaction d'écriture, et une réponse
 *   capturée avant le delete ne peut plus réinsérer la ligne.
 * - Un Set de tombstones déjà consommées évite de re-purger à chaque drain
 *   (le drain relit la table entière à chaque cycle) ; il est vidé par
 *   `purgeLocal`. Une tombstone n'y entre qu'après une purge réussie : un
 *   échec Dexie transitoire est rejoué au drain suivant, dans la limite d'un
 *   plafond de tentatives par id (une cible durablement corrompue est
 *   abandonnée, jamais bouclée).
 *
 * Tolérance : une collection cible inconnue ou sans table client
 * (`notifications`) est un no-op journalisé en debug — jamais de throw, le
 * delete serveur est déjà commité. `share_links` est purgée (table
 * `shareLinks` présente, sans usage runtime) : harmless.
 *
 * @module db-sync/deletions-channel
 */

import type PocketBase from "pocketbase";
import { pb } from "./pb";
import { db, type EnkaPB, type DeletionRecord } from "./aw-db";
import {
  captureIdentityMandate,
  isMandateCurrent,
  type IdentityMandate,
} from "./identity-barrier";
import type { PassOutcomeObserver } from "./pass-outcomes";
import { createSyncCollection, localTableFor } from "./pb-collection";
import { syncRegistry, type SyncParticipant } from "./registry";
import { getSessionRealtime, peekSessionRealtime } from "./session-realtime";

/**
 * Consommateur d'issue quand le câblage n'a pas fourni d'observateur : le
 * canal n'a pas de verdict d'UI à poser, mais il trace l'issue réelle de la
 * passe au lieu de la remplacer par une valeur par défaut.
 */
const tracePassOutcome: PassOutcomeObserver = (outcome) => {
  if (outcome !== "complete") {
    console.debug(`[deletions] issue de passe ${outcome}`);
  }
};

/**
 * Participant du canal — expose `drain()` en plus du contrat registre pour
 * les tests et le diagnostic (rejouer les tombstones locales à la demande).
 */
export interface DeletionsChannel extends SyncParticipant {
  /** Purge toutes les tombstones locales non encore consommées. */
  drain(): Promise<void>;
}

/**
 * Fabrique le canal `deletions`. Injecter `pbClient`/`database` rend le
 * module testable hors du singleton applicatif (le module de production
 * instancie la fabrique une fois et s'enregistre au chargement).
 */
export function createDeletionsChannel(
  pbClient: PocketBase = pb,
  database: EnkaPB = db,
  options: { onPassOutcome?: PassOutcomeObserver } = {},
): DeletionsChannel {
  const collection = createSyncCollection<DeletionRecord>(
    pbClient,
    database.deletions,
    "deletions",
    // Session-cursor : un fetch complet à l'ouverture de session (rattrape
    // les tombstones manquées pendant la coupure SSE), delta ensuite.
    // `reconcile: false` : le miroir local des tombstones n'est PAS réconcilié
    // par diff — les tombstones non encore drainées doivent survivre (le canal
    // les consomme pour purger les cibles ; le cron serveur 90 j purge le
    // miroir côté serveur, jamais le fetch client).
    {
      requiresIdentity: true,
      sessionCursor: true,
      reconcile: false,
      onPassOutcome: options.onPassOutcome ?? tracePassOutcome,
    },
  );

  /** Plafond de tentatives de purge par tombstone et par session. */
  const MAX_PURGE_ATTEMPTS = 3;
  /** Tombstones déjà consommées dans cette session (évite les re-purges). */
  const processed = new Set<string>();
  /** Tentatives échouées par id — borne le rejeu d'une cible corrompue. */
  const attempts = new Map<string, number>();
  /**
   * Clé et topic de la déclaration de session : fixes et uniques, ils
   * remplacent le handle et le compteur de génération que le canal portait
   * lui-même. Une redéclaration à cible égale ne change pas l'état au
   * superviseur, un reset de session la retire du transport.
   */
  const DECLARATION_KEY = "deletions";
  const DECLARATION_TOPIC = "deletions/*";
  /**
   * Voie de données : ouverte par `loadCache` (chemin de données de la
   * session), fermée par `purgeLocal`. Une livraison démarre toujours avant la
   * purge (même microtask au plus tôt) ; ce drapeau, lu après chaque attente,
   * garantit qu'aucune ne se poursuit dans le cache de l'identité suivante.
   *
   * Booléen seul insuffisant : `loadCache` le rouvre dès la session
   * suivante, si bien qu'une livraison retenue sur un `await` traverserait le
   * logout et purgerait la cible de la nouvelle identité. L'époque d'identité
   * est le mandat de la barrière unique de la lib — capturé au départ d'une
   * livraison et comparé après chaque attente, sans second mécanisme : le
   * superviseur ne connaît pas l'identité.
   */
  let deliveryAllowed = false;

  /**
   * Purge la cible d'une tombstone dans la table Dexie résolue par
   * `targetCollection` — le mapping vient de `localTableFor`, source unique
   * du moteur. No-op journalisé quand la collection n'a pas de miroir local
   * (`notifications`, cible inconnue) — jamais de throw.
   */
  async function purgeTarget(record: DeletionRecord): Promise<void> {
    const { targetCollection, targetId } = record;
    const target = localTableFor(targetCollection);
    if (!target) {
      console.debug(
        targetCollection === "notifications"
          ? "[deletions] tombstone notifications ignorée (pas de table client)"
          : "[deletions] targetCollection sans miroir local ignorée",
        targetCollection,
        targetId,
      );
      return;
    }
    await target.delete(targetId);
  }

  /**
   * Purge une tombstone et ne la marque consommée qu'en cas de succès :
   * un échec transitoire est rejoué au drain suivant. Au-delà de
   * `MAX_PURGE_ATTEMPTS`, la tombstone est abandonnée pour la session —
   * une cible durablement corrompue ne boucle pas. Un échec ne remonte
   * jamais : le delete serveur est déjà commité.
   */
  async function consumeTombstone(
    record: DeletionRecord,
    label: string,
    mandate: IdentityMandate,
  ): Promise<void> {
    // Purge d'identité intercalée : la tombstone appartient au mandat
    // précédent, sa cible n'est plus celle de la session courante.
    if (!isMandateCurrent(mandate)) return;
    try {
      await purgeTarget(record);
      if (!isMandateCurrent(mandate)) return;
      processed.add(record.id);
      attempts.delete(record.id);
      console.log(
        `[deletions] ${label}purge réussie ${record.targetCollection}/${record.targetId}`,
      );
    } catch (err) {
      const tries = (attempts.get(record.id) ?? 0) + 1;
      if (tries >= MAX_PURGE_ATTEMPTS) {
        processed.add(record.id);
        attempts.delete(record.id);
        console.warn(
          `[deletions] ${label}purge abandonnée après ${tries} tentatives ${record.targetCollection}/${record.targetId}`,
          err,
        );
        return;
      }
      attempts.set(record.id, tries);
      console.debug(
        `[deletions] ${label}purge échouée (tentative ${tries}/${MAX_PURGE_ATTEMPTS}) ${record.targetCollection}/${record.targetId}`,
        err,
      );
    }
  }

  /**
   * La déclaration vit-elle encore au superviseur ? Après un `reset` de
   * session, l'ensemble est vidé avant tout `await` : une livraison déjà
   * commencée le constate et n'écrit plus rien.
   */
  function declarationRegistered(): boolean {
    return peekSessionRealtime()?.has(DECLARATION_KEY) ?? false;
  }

  /**
   * Applique un événement de tombstone. `delete` vient du cron serveur (le
   * miroir local s'aligne, la cible n'est pas touchée) ; toute autre action
   * miroite AVANT de purger la cible (ADR 0008 — précédence de la tombstone),
   * puis vérifie que la livraison appartient toujours à la session et à
   * l'identité courantes.
   */
  async function handleEvent(event: {
    action: string;
    record: DeletionRecord;
  }): Promise<void> {
    if (!deliveryAllowed || !declarationRegistered()) return;
    // Mandat capturé UNE fois, avant le premier await : une purge intercalée
    // invalide la livraison même si la session suivante a rouvert la voie et
    // réinstallé la déclaration (même clé).
    const mandate = captureIdentityMandate();
    const record = event.record;
    if (!isMandateCurrent(mandate)) {
      options.onPassOutcome?.("abandoned");
      return;
    }
    if (event.action === "delete") {
      // Le cron serveur purge une vieille tombstone : nettoyer le miroir
      // local sans toucher à la cible.
      try {
        await database.deletions.delete(record.id);
      } catch (err) {
        console.debug("[deletions] purge miroir échouée", err);
      }
      return;
    }
    // Miroir AVANT la purge : une réponse de fetch en vol qui atterrit après
    // ce point lit la tombstone dans sa transaction et renonce à réinsérer la
    // ligne (ADR 0008 — précédence de la tombstone). Le mandat est revérifié
    // ici pour qu'une tombstone de l'identité sortante ne soit pas miroitée
    // dans le cache de la suivante.
    if (!isMandateCurrent(mandate)) {
      options.onPassOutcome?.("abandoned");
      return;
    }
    try {
      await database.deletions.put(record);
    } catch (err) {
      console.debug("[deletions] miroir SSE échoué", err);
    }
    // Purge intercalée pendant le miroir (époque changée), ou déclaration
    // retirée par un reset de session : la cible de l'identité suivante n'est
    // pas purgée, et une tombstone réinscrite après la purge est retirée.
    if (!isMandateCurrent(mandate)) {
      try {
        await database.deletions.delete(record.id);
      } catch (err) {
        console.debug("[deletions] retrait du miroir périmé échoué", err);
      }
      options.onPassOutcome?.("abandoned");
      return;
    }
    if (!deliveryAllowed || !declarationRegistered()) return;
    await consumeTombstone(record, "SSE ", mandate);
  }

  /**
   * Consomme les tombstones locales : purge chaque cible non encore traitée.
   * Relit la table entière (idempotent, Set de déduplication) — les
   * tombstones ne sont pas retirées de la table (miroir serveur).
   */
  async function drain(): Promise<void> {
    const mandate = captureIdentityMandate();
    let rows: DeletionRecord[];
    try {
      rows = await database.deletions.toArray();
    } catch (err) {
      console.debug("[deletions] lecture de la table deletions échouée", err);
      return;
    }
    for (const row of rows) {
      if (!isMandateCurrent(mandate)) return;
      if (processed.has(row.id)) continue;
      await consumeTombstone(row, "", mandate);
    }
  }

  /**
   * Crée la déclaration de session (clé et topic fixes). Idempotent : une
   * déclaration déjà portée est remplacée, pas empilée ; la voie de données
   * est rouverte à chaque ouverture de portée (login après purge).
   */
  function declareRealtime(): void {
    deliveryAllowed = true;
    if (declarationRegistered()) {
      console.log("[deletions] realtime déjà déclaré");
      return;
    }
    getSessionRealtime().declare({
      key: DECLARATION_KEY,
      topic: DECLARATION_TOPIC,
      onEvent: (event) => {
        // Le superviseur n'attend pas les handlers : la livraison porte ses
        // propres gardes (époque d'identité, voie de données).
        void handleEvent(event as { action: string; record: DeletionRecord });
      },
    });
    console.log("[deletions] déclaration SSE");
  }

  return {
    id: "deletions",
    scope: "auth-scoped",

    /**
     * Rejoue les tombstones locales (boot, après un crash en plein drain) et
     * déclare la portée de session depuis ce chemin de données.
     */
    async loadCache() {
      declareRealtime();
      await drain();
    },

    async syncInitial() {
      await collection.initialFetch();
      await drain();
    },

    async syncRevalidate() {
      await collection.revalidate();
      await drain();
    },

    /**
     * Purge d'identité : ferme la voie de données (une livraison en vol ne
     * s'écrit pas dans le cache suivant), vide le Set de consommation et la
     * table `deletions` + ses curseurs (les tombstones visibles dépendent du
     * grant). La déclaration appartient à la session : son retrait est le
     * fait de `reset`, pas de cette purge. Le prochain login repart d'un
     * fetch complet et `loadCache` rouvre la voie.
     */
    async purgeLocal() {
      deliveryAllowed = false;
      // L'époque d'identité est armée par `collection.clearLocal()` : aucun
      // second compteur dans le canal (barrière unique de la lib).
      processed.clear();
      attempts.clear();
      await collection.clearLocal();
    },

    drain,
  };
}

/**
 * Participant de production — enregistré au chargement du module. Le module
 * d'amorçage des stores (register-sync-stores) l'importe pour que le
 * registre le voie AVANT `startSession` (un participant non enregistré est
 * invisible à l'orchestrateur).
 */
export const deletionsChannel = createDeletionsChannel();
syncRegistry.register(deletionsChannel);

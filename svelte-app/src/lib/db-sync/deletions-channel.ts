/**
 * db-sync — Canal `deletions` (tombstones deletes serveur)
 *
 * Participant lib-internal, auth-scopé (ADR 0006, spec §8.1-§8.2). Les hard
 * deletes serveur n'ont aucun tracking natif PocketBase : la collection
 * `deletions` reçoit une tombstone par delete (hooks serveur), et ce canal
 * purge la ligne cible de sa table Dexie locale à la réception — delta
 * (rattrapage au resync) ou SSE (delete pendant la session).
 *
 * Architecture :
 * - `createSyncCollection` sur `db.deletions` fournit le fetch delta/full, le
 *   curseur `syncMeta` et le miroir de table. Il n'est PAS utilisé pour le
 *   SSE : le handler générique se contente de miroiter la tombstone, sans
 *   purger la cible. Le canal gère donc sa propre souscription SSE (extension
 *   documentée, aucun changement du cœur `runFetch`/SSE générique) pour
 *   consommer chaque tombstone à l'arrivée.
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
import { db, type EnkaDB, type DeletionRecord } from "./aw-db";
import { createSyncCollection } from "./pb-collection";
import { syncRegistry, type SyncParticipant } from "./registry";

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
  database: EnkaDB = db,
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
    { sessionCursor: true, reconcile: false },
  );

  /** Plafond de tentatives de purge par tombstone et par session. */
  const MAX_PURGE_ATTEMPTS = 3;
  /** Tombstones déjà consommées dans cette session (évite les re-purges). */
  const processed = new Set<string>();
  /** Tentatives échouées par id — borne le rejeu d'une cible corrompue. */
  const attempts = new Map<string, number>();
  /**
   * Handle de la souscription SSE du canal — il EST l'état « enregistrée »
   * (le canal ne passe pas par le `subscribe` générique de la collection :
   * son handler purge la cible, pas seulement le miroir).
   */
  let unsubscribeRealtime: (() => Promise<void>) | null = null;
  /**
   * Génération de la souscription : tout reset/teardown l'incrémente. Une
   * `subscribe` qui se résout après une invalidation referme son handle au
   * lieu de le publier — sinon le teardown perdrait le listener vivant et
   * `realtimeActive` mentirait sur un transport mort.
   */
  let realtimeGeneration = 0;

  /**
   * Purge la cible d'une tombstone dans la table Dexie résolue par
   * `targetCollection`. No-op journalisé pour les cibles inconnues ou sans
   * table client — jamais de throw.
   */
  async function purgeTarget(record: DeletionRecord): Promise<void> {
    const { targetCollection, targetId } = record;
    switch (targetCollection) {
      case "events":
        await database.events.delete(targetId);
        break;
      case "materiel":
        await database.materiels.delete(targetId);
        break;
      case "materiel_loan":
        await database.materielLoans.delete(targetId);
        break;
      case "products":
        await database.products.delete(targetId);
        break;
      case "purchases":
        await database.purchases.delete(targetId);
        break;
      case "recipes":
        await database.recipes.delete(targetId);
        break;
      case "teamdocs":
        await database.teamdocs.delete(targetId);
        break;
      case "event_materiel":
        await database.eventMateriels.delete(targetId);
        break;
      case "event_todos":
        await database.eventTodos.delete(targetId);
        break;
      case "ingredients":
        await database.ingredients.delete(targetId);
        break;
      case "categories":
        await database.categories.delete(targetId);
        break;
      case "share_links":
        // Table présente, aucun usage runtime — purge harmless.
        await database.shareLinks.delete(targetId);
        break;
      case "notifications":
        // Aucune table client : le serveur gère les notifications.
        console.debug(
          "[deletions] tombstone notifications ignorée (pas de table client)",
          targetId,
        );
        break;
      default:
        console.debug(
          "[deletions] targetCollection inconnue ignorée",
          targetCollection,
          targetId,
        );
        break;
    }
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
    label = "",
  ): Promise<void> {
    try {
      await purgeTarget(record);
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
   * Consomme les tombstones locales : purge chaque cible non encore traitée.
   * Relit la table entière (idempotent, Set de déduplication) — les
   * tombstones ne sont pas retirées de la table (miroir serveur).
   */
  async function drain(): Promise<void> {
    let rows: DeletionRecord[];
    try {
      rows = await database.deletions.toArray();
    } catch (err) {
      console.debug("[deletions] lecture de la table deletions échouée", err);
      return;
    }
    for (const row of rows) {
      if (processed.has(row.id)) continue;
      await consumeTombstone(row);
    }
  }

  return {
    id: "deletions",
    scope: "auth-scoped",

    /** Rejoue les tombstones locales (boot, après un crash en plein drain). */
    loadCache: () => drain(),

    async syncInitial() {
      await collection.initialFetch();
      await drain();
    },

    async syncRevalidate() {
      await collection.revalidate();
      await drain();
    },

    /**
     * Souscription SSE propre au canal (le subscribe générique ne purge
     * pas la cible). Chaque tombstone reçue est purgée immédiatement et
     * marquée consommée ; les actions `delete` (cron serveur) retirent le
     * miroir local.
     */
    async setupRealtime() {
      if (unsubscribeRealtime) {
        console.log("[deletions] realtime déjà configuré");
        return;
      }
      const generation = ++realtimeGeneration;
      const unsub = await pbClient
        .collection("deletions")
        .subscribe("*", async (event) => {
          // Mandat de livraison : la génération de la souscription qui a
          // livré l'événement, capturée à l'armement (donc avant toute
          // attente). `purgeLocal`/`resetRealtime` l'incrémentent : une
          // livraison tardive — y compris une qui démarre après la purge —
          // voit diverger le token et ne touche ni au miroir ni à une cible.
          const deliveryGeneration = generation;
          if (deliveryGeneration !== realtimeGeneration) return;
          const record = event.record as unknown as DeletionRecord;
          if (event.action === "delete") {
            // Le cron serveur purge une vieille tombstone : nettoyer le
            // miroir local sans toucher à la cible.
            try {
              await database.deletions.delete(record.id);
            } catch (err) {
              console.debug("[deletions] purge miroir échouée", err);
            }
            return;
          }
          // Miroir AVANT la purge : une réponse de fetch en vol qui atterrit
          // après ce point lit la tombstone dans sa transaction et renonce
          // à réinsérer la ligne (ADR 0008 §4).
          try {
            await database.deletions.put(record);
          } catch (err) {
            console.debug("[deletions] miroir SSE échoué", err);
          }
          // Purge intercalée pendant le miroir : ne pas purger une cible de
          // la nouvelle identité avec une tombstone de la sortante.
          if (deliveryGeneration !== realtimeGeneration) return;
          await consumeTombstone(record, "SSE ");
        });
      if (generation !== realtimeGeneration) {
        // Invalidée pendant l'établissement : le handle n'appartient plus à
        // la déclaration courante, on le referme sans l'assigner.
        try {
          await unsub();
        } catch (err) {
          console.debug("[deletions] late-close SSE échoué", err);
        }
        return;
      }
      unsubscribeRealtime = unsub;
      console.log("[deletions] souscription SSE établie");
    },

    /**
     * Purge d'identité : désabonne le SSE, vide le Set de consommation et
     * vide la table `deletions` + ses curseurs (les tombstones visibles
     * dépendent du grant). Le prochain login repart d'un fetch complet.
     */
    async purgeLocal() {
      processed.clear();
      attempts.clear();
      realtimeGeneration++;
      const unsub = unsubscribeRealtime;
      unsubscribeRealtime = null;
      if (unsub) {
        try {
          await unsub();
        } catch (err) {
          console.debug("[deletions] désabonnement SSE échoué", err);
        }
      }
      await collection.clearLocal();
    },

    get realtimeActive() {
      return unsubscribeRealtime !== null;
    },

    resetRealtime(): void {
      // Wipe global du transport : le handle est mort, on l'oublie sans
      // l'appeler. `purgeLocal` garde son rôle (désabonnement + purge).
      realtimeGeneration++;
      unsubscribeRealtime = null;
    },

    get realtimeLive() {
      return unsubscribeRealtime !== null && pbClient.realtime.isConnected;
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

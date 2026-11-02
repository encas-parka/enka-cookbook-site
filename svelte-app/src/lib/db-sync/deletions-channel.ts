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
 *   vide + local vide → full fetch » à chaque revalidation.
 * - Un Set de tombstones déjà consommées évite de re-purger à chaque drain
 *   (le drain relit la table entière à chaque cycle) ; il est vidé par
 *   `purgeLocal`.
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

  /** Tombstones déjà consommées dans cette session (évite les re-purges). */
  const processed = new Set<string>();
  let realtimeInitialized = false;
  let unsubscribeRealtime: (() => Promise<void>) | null = null;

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
      processed.add(row.id);
      try {
        await purgeTarget(row);
        console.log(
          `[deletions] purgé ${row.targetCollection}/${row.targetId}`,
        );
      } catch (err) {
        // Un échec de purge locale ne doit jamais remonter : le delete
        // serveur est déjà commité, le prochain drain réessaiera (le Set
        // n'a pas été avancé pour cette tombstone en cas d'échec ? — si,
        // il l'a été : on la marque consommée pour éviter une boucle sur
        // une ligne corrompue. Le filet `reconcile()` couvre le reste.)
        console.debug(
          `[deletions] purge échouée ${row.targetCollection}/${row.targetId}`,
          err,
        );
      }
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
      if (realtimeInitialized) {
        console.log("[deletions] realtime déjà configuré");
        return;
      }
      const unsub = await pbClient
        .collection("deletions")
        .subscribe("*", async (event) => {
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
          processed.add(record.id);
          try {
            await purgeTarget(record);
            console.log(
              `[deletions] SSE purgé ${record.targetCollection}/${record.targetId}`,
            );
          } catch (err) {
            console.debug(
              `[deletions] SSE purge échouée ${record.targetCollection}/${record.targetId}`,
              err,
            );
          }
        });
      unsubscribeRealtime = unsub;
      realtimeInitialized = true;
      console.log("[deletions] souscription SSE établie");
    },

    /**
     * Purge d'identité : désabonne le SSE, vide le Set de consommation et
     * vide la table `deletions` + ses curseurs (les tombstones visibles
     * dépendent du grant). Le prochain login repart d'un fetch complet.
     */
    async purgeLocal() {
      realtimeInitialized = false;
      processed.clear();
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
      return realtimeInitialized;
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

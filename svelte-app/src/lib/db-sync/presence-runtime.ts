/**
 * presence-runtime — câblage effectif de la présence.
 *
 * Le réducteur (`presence.ts`) est pur : ce module lui apporte les sources
 * d'observation qui vivent dans le navigateur et dans le transport —
 * événements `online`/`offline` et sonde de santé `pb.health.check()`. Il est
 * le seul à pouvoir importer le client ; le réducteur ne l'importe jamais.
 *
 * La sonde ne part que sur une **dégradation serveur observée** (`unreachable`)
 * et dans une session vivante : elle s'arrête dès que l'état redevient sain,
 * ne tourne ni hors ligne ni sans session, et n'émet aucun trafic quand tout
 * va bien. Elle ne sert jamais à `realtime-down` — la reconnexion SSE
 * appartient au SDK.
 *
 * Le retour en session active ne ré-abonne rien : la sonde est ré-évaluée à
 * chaque notification de `presence`, et toute (ré)ouverture de session produit
 * des fetchs d'hydratation (`2xx` ou échec de transport) qui en notifient.
 *
 * Aucun timer n'est créé à l'import : `startPresenceRuntime()` doit être
 * appelé explicitement (entrée de l'app).
 *
 * @module db-sync/presence-runtime
 */

import { pb } from "./pb";
import { presence } from "./presence";

/**
 * Cadence de re-sondage d'un serveur dégradé. Assez lente pour ne pas peser
 * sur un serveur déjà en difficulté, assez rapide pour que le retour soit
 * perçu sans attendre le prochain déclencheur de resync.
 */
export const PRESENCE_PROBE_INTERVAL_MS = 15_000;

export interface PresenceRuntimeOptions {
  /** Session *active* : ni visiteur, ni session expirée — sans elle, aucune sonde ne part. */
  isSessionActive: () => boolean;
  /** Vérification serveur (défaut : `pb.health.check()`). */
  checkHealth?: () => Promise<unknown>;
  /** Cadence de re-sondage (défaut : `PRESENCE_PROBE_INTERVAL_MS`). */
  probeIntervalMs?: number;
}

/** Arrêt du câblage courant — un seul actif par onglet. */
let activeStop: (() => void) | null = null;

/**
 * Branche la présence sur le navigateur et sur la sonde de santé (idempotent :
 * un second appel rend l'arrêt déjà posé). Retourne la fonction d'arrêt, qui
 * retire les écouteurs et coupe la sonde.
 */
export function startPresenceRuntime(
  options: PresenceRuntimeOptions,
): () => void {
  if (activeStop) return activeStop;

  const checkHealth = options.checkHealth ?? (() => pb.health.check());
  const interval = options.probeIntervalMs ?? PRESENCE_PROBE_INTERVAL_MS;

  const handleOffline = (): void => presence.recordNetwork(false);
  const handleOnline = (): void => presence.recordNetwork(true);

  // Sans `window` (SSR, node de test) : il peut manquer — le réducteur reste utilisable.
  const hasWindow = typeof window !== "undefined";
  if (hasWindow) {
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    // Boot hors ligne : l'affichage doit le dire sans attendre un événement.
    if (navigator.onLine === false) presence.recordNetwork(false);
  }

  let timer: ReturnType<typeof setInterval> | null = null;
  let inFlight = false;

  const browserOffline = (): boolean =>
    typeof navigator !== "undefined" && navigator.onLine === false;

  const shouldProbe = (): boolean =>
    presence.needsProbe && options.isSessionActive() && !browserOffline();

  const stopProbe = (): void => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };

  const syncProbe = (): void => {
    if (shouldProbe()) {
      if (timer === null) {
        timer = setInterval(() => {
          void runProbe();
        }, interval);
      }
      return;
    }
    stopProbe();
  };

  const runProbe = async (): Promise<void> => {
    if (inFlight) return;
    if (!shouldProbe()) {
      syncProbe();
      return;
    }
    inFlight = true;
    try {
      await checkHealth();
      presence.recordProbe(true);
    } catch {
      // Échec : on ne sait rien de plus qu'avant, la dégradation reste et la
      // sonde suivante retentera.
      presence.recordProbe(false);
    } finally {
      inFlight = false;
      syncProbe();
    }
  };

  const unsubscribe = presence.subscribe(() => syncProbe());
  syncProbe();

  const stop = (): void => {
    unsubscribe();
    stopProbe();
    if (hasWindow) {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    }
    if (activeStop === stop) activeStop = null;
  };
  activeStop = stop;
  return stop;
}

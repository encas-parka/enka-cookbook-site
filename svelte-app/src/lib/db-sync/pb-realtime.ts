/**
 * pb-realtime — signaux de connexion SSE PocketBase (connect / disconnect).
 *
 * Portage du durcissement Appwrite (a25f3fe8 P1 + 564cfffd + debounce
 * 4c4f4692) adapté au SDK PocketBase, qui reconnecte l'EventSource tout seul
 * (backoff interne ~2 s) :
 *
 *  - `PB_CONNECT` : émis par le SDK à chaque (re)connexion établie. La
 *    première est consommée (`hasConnectedOnce` — c'est la connexion
 *    initiale du login) ; toute suivante signale une reconnexion et notifie
 *    les listeners (le resync delta de l'orchestrateur de session).
 *  - `pb.realtime.onDisconnect` : invoqué par le SDK à CHAQUE tentative de
 *    reconnexion (cycle de backoff) — le debounce 3 s est OBLIGATOIRE, sans
 *    lui la StatusBar clignoterait « Temps réel indisponible » à chaque
 *    micro-coupure. Un reconnect dans la fenêtre de debounce annule
 *    l'affichage (micro-coupure guérie avant d'avoir été montrée).
 *
 * Cycle de vie auth : les signaux appartiennent à la session (ADR 0007 §1).
 * `initRealtimeSignals()` est appelé par `startSession` et par le préambule
 * de `performResync` via le handler `ensureRealtimeSignals` de l'app
 * (idempotent : un boot suivi d'un login ne re-souscrit pas PB_CONNECT ; un
 * init concurrent partage la même tentative). `teardownRealtimeSignals()` par
 * `endSession` et `suspend`. `resetRealtimeSignals()` est réservé au protocole
 * de récupération 403 : le transport a été vidé par un `unsubscribe()` global,
 * le handle est mort, et le prochain connect doit ré-armer les signaux sans
 * écrire de statut.
 *
 * La souscription `PB_CONNECT` vit dans la map de souscriptions du SDK :
 * oubliée au logout, elle maintiendrait l'EventSource ouvert (zombie) et
 * bloquerait l'autoclose. Un échec d'init la retire par topic (le SDK garde
 * le listener d'un `subscribe` rejeté). Les init concurrentes et les handles
 * tardifs sont bornés par une génération interne.
 *
 * La lib signale, l'app décide : l'état du transport sort par le callback
 * `onStatus` passé à l'init — `"up"` à **chaque** `PB_CONNECT` (la première
 * comprise), `"down"` après le debounce de perte, `null` au teardown. L'app
 * en fait une observation de présence (serveur joignable + transport haut) :
 * `"up"` ne veut pas dire « connecté », seulement « le serveur émet sur le
 * flux ». Le libellé « Temps réel indisponible » distingue une perte du direct
 * d'une panne serveur : HTTP peut répondre alors que le SSE est bas
 * (ADR 0007 §6).
 *
 * @module db-sync/pb-realtime
 */

import { pb } from "./pb";

export type RealtimeSignalState = "up" | "down" | null;

export interface RealtimeSignalHandlers {
  /**
   * État du transport SSE, pas un verdict d'affichage : `"up"` à chaque
   * `PB_CONNECT` (preuve : le serveur émet sur le flux), `"down"` après le
   * debounce de perte stable, `null` au teardown. Le retour du SSE n'écrit
   * pas « connecté » ; c'est une observation que l'app projette.
   */
  onStatus: (state: RealtimeSignalState) => void;
}

/**
 * Debounce de l'état « déconnecté ». Doit rester > au backoff interne du SDK
 * (~2 s par cycle de reconnexion) : onDisconnect tire à chaque cycle, un
 * affichage immédiat clignoterait.
 */
const DISCONNECT_DEBOUNCE_MS = 3_000;

let hasConnectedOnce = false;
let disconnectTimer: ReturnType<typeof setTimeout> | null = null;
let pbConnectUnsub: (() => Promise<void>) | null = null;
/**
 * Init en vol (guard de ré-entrée) : `startSession`, un resync et une
 * récupération peuvent appeler l'init dans le même tick. Sans ce guard, deux
 * `subscribe("PB_CONNECT")` empileraient deux listeners dans la map SDK.
 */
let initPromise: Promise<void> | null = null;
/**
 * Génération des signaux : tout reset/teardown l'incrémente. Une init dont
 * l'établissement se résout après un reset referme son handle tardif au lieu
 * de le publier (même classe de course que `pb-collection`).
 */
let signalsGeneration = 0;
const reconnectListeners = new Set<() => void>();
let onStatus: ((state: RealtimeSignalState) => void) | null = null;

function clearDisconnectTimer(): void {
  if (disconnectTimer !== null) {
    clearTimeout(disconnectTimer);
    disconnectTimer = null;
  }
}

/**
 * Active les signaux SSE (idempotent). Appelé au boot avec une session
 * existante et au login, AVANT la souscription des stores : la connexion
 * initiale consomme `hasConnectedOnce` ici, de sorte que tout PB_CONNECT
 * ultérieur soit traité comme une reconnexion (resync). Le câblage `onStatus`
 * est remplacé à chaque init (même câblage app, dernier gagnant).
 *
 * Résilient : un échec de connexion au moment de l'init (serveur
 * momentanément injoignable — le SDK rejette la 1re tentative) est loggé
 * sans casser le flux d'authentification ; les signaux resteront inactifs
 * jusqu'au prochain login, le resync par visibilitychange/online de
 * l'orchestrateur couvre entre-temps.
 */
async function initRealtimeSignals(
  handlers: RealtimeSignalHandlers,
): Promise<void> {
  onStatus = handlers.onStatus;
  if (pbConnectUnsub) return;
  if (initPromise) return initPromise;

  const generation = signalsGeneration;
  const attempt = armRealtimeSignals(generation);
  initPromise = attempt;
  try {
    await attempt;
  } finally {
    if (initPromise === attempt) initPromise = null;
  }
}

/**
 * Corps de l'init, paramétré par la génération courante. Une résolution
 * survenue après un reset/teardown est jetée : le handle est refermé et ne
 * remplace pas l'état des signaux d'une session plus récente.
 */
async function armRealtimeSignals(generation: number): Promise<void> {
  hasConnectedOnce = false;

  pb.realtime.onDisconnect = (activeSubscriptions: string[]) => {
    // Débranchement propre (plus aucun abonné — ex. teardown logout) :
    // ce n'est pas une panne, ne pas afficher « Temps réel indisponible ».
    if (activeSubscriptions.length === 0) return;
    clearDisconnectTimer();
    disconnectTimer = setTimeout(() => {
      disconnectTimer = null;
      console.warn(
        "[pb-realtime] SSE déconnecté de façon stable — temps réel indisponible",
      );
      onStatus?.("down");
    }, DISCONNECT_DEBOUNCE_MS);
  };

  try {
    const unsub = await pb.realtime.subscribe("PB_CONNECT", () => {
      if (generation !== signalsGeneration) return;
      // Reconnecté avant l'expiration du debounce : micro-coupure
      // guérie, jamais affichée.
      clearDisconnectTimer();
      // Preuve positive à CHAQUE connexion, la première comprise : le
      // serveur vient d'émettre sur le flux (serveur joignable + transport
      // haut). Ce n'est pas « connecté » — les souscriptions ont leur
      // propre verdict.
      onStatus?.("up");
      if (!hasConnectedOnce) {
        hasConnectedOnce = true;
        console.log("[pb-realtime] SSE connecté (première connexion)");
        return;
      }
      console.log("[pb-realtime] SSE reconnecté — resync orchestrateur");
      for (const listener of reconnectListeners) listener();
    });
    if (generation !== signalsGeneration) {
      // Reset/teardown passé pendant l'établissement : ce handle appartient
      // à une génération morte, on le referme sans publier.
      try {
        await unsub();
      } catch (err) {
        console.debug("[pb-realtime] late-close PB_CONNECT échoué:", err);
      }
      return;
    }
    pbConnectUnsub = unsub;
  } catch (err) {
    if (generation !== signalsGeneration) return;
    console.error("[pb-realtime] Abonnement PB_CONNECT échoué:", err);
    pb.realtime.onDisconnect = undefined;
    hasConnectedOnce = false;
    // Le SDK conserve le listener d'un `subscribe` rejeté (il le pousse
    // avant la soumission) et ne rend aucun handle : on le retire par topic
    // pour qu'un resync hors-ligne puisse réessayer sans accumuler.
    try {
      await pb.realtime.unsubscribe("PB_CONNECT");
    } catch (cleanupErr) {
      console.debug("[pb-realtime] Nettoyage PB_CONNECT échoué:", cleanupErr);
    }
  }
}

/**
 * Oublie un handle de signaux devenu mort après une remise à zéro du
 * transport (`pb.realtime.unsubscribe()` global). N'appelle PAS le handle
 * (la map SDK est déjà vidée), n'écrit aucun statut : le protocole de
 * récupération ré-arme ensuite via `initRealtimeSignals`, et c'est le resync
 * de constatation qui tranche l'affichage.
 */
function resetRealtimeSignals(): void {
  signalsGeneration++;
  initPromise = null;
  clearDisconnectTimer();
  pbConnectUnsub = null;
  pb.realtime.onDisconnect = undefined;
  hasConnectedOnce = false;
}

/**
 * Enregistre un callback invoqué à chaque reconnexion SSE (après la
 * première). Retourne la fonction de désenregistrement.
 */
function onRealtimeReconnect(listener: () => void): () => void {
  reconnectListeners.add(listener);
  return () => reconnectListeners.delete(listener);
}

/**
 * Désactive les signaux SSE et signale la fin de session (`onStatus(null)`).
 * Appelé au logout AVANT la destruction des stores : la souscription
 * PB_CONNECT est retirée en premier, si bien que l'autoclose final du SDK
 * (dernier unsubscribe des stores) se produit sans abonné résiduel.
 */
async function teardownRealtimeSignals(): Promise<void> {
  // Invalide une init en vol : si elle se résout après ce teardown, elle
  // refermera son handle au lieu de réinstaller un PB_CONNECT zombie.
  signalsGeneration++;
  initPromise = null;
  clearDisconnectTimer();
  if (pbConnectUnsub) {
    await pbConnectUnsub();
    pbConnectUnsub = null;
  }
  pb.realtime.onDisconnect = undefined;
  hasConnectedOnce = false;
  onStatus?.(null);
}

export {
  initRealtimeSignals,
  onRealtimeReconnect,
  resetRealtimeSignals,
  teardownRealtimeSignals,
};

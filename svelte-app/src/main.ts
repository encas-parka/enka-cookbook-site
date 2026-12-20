import { mount } from "svelte";
import "./app.css";
// Amorçage des stores de sync AVANT tout le reste du graphe : c'est lui qui
// déclenche la self-registration au registre (ordre déterministe — voir
// l'entête du module). Le monter après GlobalState/pages laisserait
// l'enregistrement au hasard des lazy-imports.
import "$lib/stores/register-sync-stores";
import App from "./App.svelte";
import {
  globalState,
  sessionOrchestrator,
} from "$lib/stores/GlobalState.svelte";
import { syncFreshnessStore } from "$lib/stores/SyncFreshnessStore.svelte";
import { onSessionRealtimeReconnect } from "$lib/db-sync/session-realtime";
import { presence } from "$lib/db-sync/presence";
import { startPresenceRuntime } from "$lib/db-sync/presence-runtime";
import { onReadObservation } from "$lib/db-sync/read-observations";

// Enregistrer le Service Worker en production uniquement.
// NOTE: bloc volontairement brut (pré-juin) — la robustesse SW/PWA
// (modal de mise à jour, chunk guard) est l'Étape 9 du portage, différée.
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    // La SPA est servie à la racine (fin du sous-chemin /app/ de l'ère Hugo).
    // Un SW ancien au scope /app/ resterait actif sur ces URL : on le
    // désenregistre et on purge ses caches runtime orphelins (idempotent).
    navigator.serviceWorker.getRegistrations().then((regs) => {
      for (const reg of regs) {
        if (new URL(reg.scope).pathname.startsWith("/app/")) {
          void reg.unregister();
        }
      }
    });
    void caches.delete("hugo-api");
    void caches.delete("hugo-recipes");

    navigator.serviceWorker.register("/sw.js").catch((err) => {
      console.warn("[PWA] Échec de l'enregistrement du Service Worker:", err);
    });
  });

  // Notifier l'utilisateur quand une nouvelle version du SW est activée
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    console.log("[PWA] Nouvelle version activée — rechargement de la page");
    window.location.reload();
  });
}

// Resync intra-session (retour d'onglet, retour réseau, reconnexion SSE) :
// la mécanique (debounce, seuils, rejeu unique d'un déclencheur pendant une
// passe, itération registre, verdict de statut) vit dans l'orchestrateur de
// session (ADR 0005) — main.ts ne garde que le câblage des déclencheurs
// DOM/SSE.

// Retour d'onglet après absence prolongée (prod + dev).
document.addEventListener("visibilitychange", () => {
  sessionOrchestrator.notifyVisibilityChange(document.hidden);
});

// Restauration bfcache iOS Safari (bypass de load/visibilitychange) :
// `event.persisted === true` est filtré dans l'orchestrateur.
window.addEventListener("pageshow", (event) => {
  sessionOrchestrator.notifyPageShow(event.persisted);
});

// Reconnexion SSE (pertes réseau pendant onglet visible).
onSessionRealtimeReconnect(() => sessionOrchestrator.notifySseReconnect());

// Retour de connexion réseau (indépendamment du lastHiddenAt : le user peut
// perdre le réseau sans changer d'onglet).
window.addEventListener("online", () => sessionOrchestrator.notifyOnline());

// Présence : écoute `online`/`offline` du navigateur et sonde de santé tant que
// le serveur reste injoignable (jamais hors ligne, jamais sans session active).
// Distinct du déclencheur de resync ci-dessus : l'un observe, l'autre rattrape.
startPresenceRuntime({
  isSessionActive: () => globalState.sessionStatus === "active",
});

// Lectures : un échec de transport constaté par le moteur de fetch est une
// observation datée de présence. Le succès n'est pas rejoué vers la présence —
// `afterSend` observe déjà toute réponse reçue.
onReadObservation(({ outcome }) => {
  if (outcome === "transport-failure") presence.recordTransportFailure();
});

// Fraîcheur : la bannière suit la dernière issue de lecture — un échec de
// transport la lève, une lecture réussie l'éteint. L'horodatage affiché reste
// celui de la dernière passe complète : une lecture de page ne l'avance pas.
onReadObservation(({ outcome }) => {
  void syncFreshnessStore.recordRead(outcome);
});

// Filet de sûreté 24 h (refresh proactif) : best-effort —
// throttlé par le navigateur pour un onglet en arrière-plan, il ne fait que
// déclencher un resync dont le préambule rafraîchit le token si la marge
// (7 j sur 30) est atteinte. Les mécanismes principaux restent les
// préambules de session/resync sur déclencheurs réels.
setInterval(() => sessionOrchestrator.notifyAuthSafety(), 24 * 60 * 60 * 1000);

const app = mount(App, {
  target: document.getElementById("app")!,
});

export default app;

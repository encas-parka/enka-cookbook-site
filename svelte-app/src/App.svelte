<script lang="ts">
  import { onMount } from "svelte";
  import { cleanupLegacyCaches, ensureDbReady } from "$lib/db-sync/pb-sync";
  import { presence } from "$lib/db-sync/presence";
  import ErrorAlert from "./lib/components/ui/ErrorAlert.svelte";
  import HeaderNav from "./lib/components/HeaderNav.svelte";
  import PageActionDock from "./lib/components/ui/PageActionDock.svelte";
  import SyncFreshnessBanner from "./lib/components/ui/SyncFreshnessBanner.svelte";
  import Toast from "./lib/components/ui/Toast.svelte";
  import {
    globalState,
    sessionOrchestrator,
  } from "./lib/stores/GlobalState.svelte";
  import { navBarStore } from "./lib/stores/NavBarStore.svelte";
  import { toastService } from "./lib/services/toast.service.svelte";
  import { describeBootError } from "$lib/utils/sync-error-messages";
  import { Router, navigateTo, preload, route } from "$lib/router";

  type AppState = "BOOTING" | "READY" | "ERROR";
  let appState = $state<AppState>("BOOTING");
  let initError: string | null = $state(null);

  async function initializeApp() {
    try {
      appState = "BOOTING";

      // Nettoyer les anciens caches IDB (migration PocketBase → Dexie)
      await cleanupLegacyCaches();

      // Open défensif Dexie : une base locale incompatible (version supérieure,
      // upgrade cassé) est droppée et recréée — le cache n'est pas source de
      // vérité (PocketBase l'est). Sans cette garde, les liveQuery des bridges
      // échouent en silence et les stores restent vides malgré une sync OK.
      await ensureDbReady();

      await globalState.initializeAuth();

      appState = "READY";

      if (globalState.isAuthenticated) {
        const syncToastId = toastService.loading("Chargement des données...");

        // Le chemin unique du boot et du login (ADR 0005) : phase locale
        // (cache Dexie, miroir du point de coupe du login) puis orchestrateur
        // — phase réseau, realtime TOUJOURS armé (succès ou échec réseau),
        // extensions. L'issue réseau pilote le toast.
        void globalState
          .loadLocalCache()
          .then(() => {
            toastService.update(syncToastId, {
              state: "loading",
              message: "Mise à jour des données en cours...",
            });
            const userId = globalState.userId;
            return sessionOrchestrator.startSession(
              { userId },
              () => globalState.userId !== userId,
            );
          })
          .then((outcome) => {
            // Session expirée : le callback onAuthError a déjà ouvert la
            // modale bloquante — le toast « Mode hors ligne » serait un
            // mensonge (le serveur est joignable, il refuse la session).
            if (globalState.authModal.expired) {
              toastService.update(syncToastId, {
                state: "warning",
                message: "Session expirée",
                autoCloseDelay: 3000,
              });
              return;
            }

            if (outcome === "complete") {
              toastService.update(syncToastId, {
                state: "success",
                message: "Données mises à jour",
                autoCloseDelay: 2000,
              });
            } else if (outcome === "forbidden") {
              // Permission/introuvable : le serveur répond, ce n'est pas une
              // panne réseau. Le cache reste affiché.
              toastService.update(syncToastId, {
                state: "warning",
                message: "Accès refusé : données mises en cache",
                autoCloseDelay: 5000,
              });
            } else if (outcome === "refused") {
              toastService.update(syncToastId, {
                state: "warning",
                message: "Session expirée",
                autoCloseDelay: 3000,
              });
            } else if (outcome === "incomplete") {
              toastService.update(syncToastId, {
                state: "warning",
                message: "Mode hors ligne : données mises en cache",
                autoCloseDelay: 5000,
              });
            } else {
              // Session remplacée ou suspendue en vol : le toast d'attente
              // n'a plus de sujet, aucun message ne doit s'afficher.
              toastService.dismiss(syncToastId);
            }

            setTimeout(() => {
              preload("/dashboard");
              preload("/recipe");
            }, 3000);
          })
          .catch((err) => {
            console.error("[App] Erreur de session:", err);
          });
      } else {
        // Visiteur : catalogue recettes public seul (REC-2) — pas de realtime.
        void globalState
          .loadLocalCache()
          .then(() =>
            sessionOrchestrator.startSession(
              { userId: null },
              () => globalState.isAuthenticated,
            ),
          )
          .then(() => {
            setTimeout(() => {
              preload("/recipe");
            }, 2000);
          })
          .catch((err) => {
            console.error("[App] Erreur synchro publique:", err);
          });
      }
    } catch (err: unknown) {
      console.error("[App] Erreur fatale d'initialisation:", err);
      // Le boot fatal est le seul canal qui garde un écran d'erreur ; le
      // détail technique reste en console (ADR 0009 — canal par information). Ce chemin n'a pas de
      // cache à annoncer : message de boot dédié.
      initError = describeBootError(err);
      appState = "ERROR";
    }
  }

  onMount(() => {
    initializeApp();
    globalState.initializeScrollDirection();
  });

  // Le chemin courant est poussé avant les `$effect` des pages : la config
  // posée pour la page précédente est périmée dès la navigation, donc la barre
  // n'affiche jamais ses actions (NavBarStore.svelte.ts).
  $effect.pre(() => {
    navBarStore.setCurrentPath(route.pathname);
  });

  async function handleContinueWithoutAccount() {
    globalState.authModal.isOpen = false;
    globalState.authModal.expired = false;
    // Logout propre : clear authStore, purge des caches privés (le participant
    // du registre s'en charge), recettes publiques préservées.
    await globalState.logout();
    navigateTo("/");
  }

  /**
   * Conflit d'identité inter-onglets : « Se déconnecter » quitte le profil
   * (le profil navigateur porte déjà l'identité externe, le logout l'efface
   * aussi pour l'autre onglet). « Recharger » est géré par le modal lui-même.
   */
  async function handleIdentityConflictLogout() {
    globalState.sessionConflict.isOpen = false;
    await globalState.logout();
    navigateTo("/");
  }

  async function handleLoginSuccess() {
    const wasExpired = globalState.authModal.expired;
    const previousUserId = globalState.userId;
    const origin = route.pathname;
    globalState.authModal.isOpen = false;
    globalState.authModal.expired = false;

    // Cible : la page qu'un guard avait refusée, sinon le dashboard.
    const target = globalState.consumePendingPath() ?? "/dashboard";
    // `preload` type ses cibles par littéral ; la cible est un chemin runtime.
    void preload(target as `/${string}`);

    // Point de coupe : purge d'identité + cache Dexie. La synchronisation
    // réseau continue derrière la navigation (les stores sont des
    // singletons, rien ne l'interrompt).
    await globalState.refreshAuthAfterLogin();
    if (!globalState.isAuthenticated) return;

    // La session est de nouveau valide : seule l'évidence d'expiration est
    // effacée. Le statut de connectivité repart de zéro et ce sont les
    // observations suivantes (resync, SSE) qui tranchent.
    presence.recordAuthOk();

    // Ré-auth même compte : rester sur sa page (pas de redirection), resync
    // delta en fond, SSE rétabli. `refreshAuthAfterLogin` relance une
    // hydratation quand aucune n'est en vol ; le déclencheur de sûreté couvre
    // le cas où une passe était déjà en cours pour la même identité.
    if (
      wasExpired &&
      previousUserId !== null &&
      previousUserId === globalState.userId
    ) {
      sessionOrchestrator.notifyAuthSafety();
      return;
    }

    // Feedback différé : la navigation est immédiate, ce toast ne s'affiche
    // qu'une fois les données réellement à jour (ou hors ligne assumé, session
    // morte, accès refusé). Une hydratation remplacée/suspendue n'annonce rien.
    void globalState.hydration.then((outcome) => {
      if (!globalState.isAuthenticated) return;
      if (outcome === "complete") {
        toastService.success("Vos données sont à jour");
      } else if (outcome === "forbidden") {
        toastService.warning("Accès refusé : données mises en cache", {
          autoCloseDelay: 5000,
        });
      } else if (outcome === "refused") {
        toastService.warning("Session expirée", { autoCloseDelay: 3000 });
      } else if (outcome === "incomplete") {
        toastService.warning("Mode hors ligne : données mises en cache", {
          autoCloseDelay: 5000,
        });
      }
    });

    // L'utilisateur a repris la main pendant l'hydratation locale : sa
    // navigation prime sur la redirection différée.
    if (route.pathname !== origin) return;
    navigateTo(target);
  }
</script>

<link rel="stylesheet" href="{import.meta.env.BASE_URL}fonts/fredoka.css" />
<link rel="stylesheet" href="{import.meta.env.BASE_URL}fonts/sora.css" />

<div class="flex min-h-dvh flex-col">
  <div class="bg-base-200 flex-1">
    <HeaderNav />
    <SyncFreshnessBanner />
    {#if appState === "ERROR"}
      <div class="flex h-[50vh] items-center justify-center">
        <ErrorAlert message={initError || "Erreur inconnue"} />
      </div>
    {:else if appState === "BOOTING"}
      <div class="flex h-[80vh] flex-col items-center justify-center gap-4">
        <div class="loading loading-lg loading-spinner text-primary"></div>
        <p class="text-base-content/70 animate-pulse font-medium">
          Démarrage...
        </p>
      </div>
    {:else}
      <!-- ✅ sv-router -->
      <Router>
        <!-- Les composants de route sont rendus ici par sv-router -->
        <!-- Ils accèdent aux params via route.params et route.search -->
      </Router>
    {/if}
  </div>
</div>

<!-- Hors du conteneur transformé du header : un descendant `fixed` y serait
     positionné relativement (ticket 03). La barre lit les stores directement. -->
<PageActionDock />

<Toast />

{#await import("./lib/components/ui/ScrollToTopButton.svelte") then { default: ScrollToTopButton }}
  <ScrollToTopButton />
{/await}

{#await import("./lib/components/ui/StatusBar.svelte") then { default: StatusBar }}
  <StatusBar />
{/await}

{#if globalState.isAuthenticated}
  {#await import("./lib/components/OverrideConflictModal.svelte") then { default: OverrideConflictModal }}
    <OverrideConflictModal />
  {/await}
{/if}

{#await import("./lib/components/IdentityConflictModal.svelte") then { default: IdentityConflictModal }}
  <IdentityConflictModal
    bind:isOpen={globalState.sessionConflict.isOpen}
    externalEmail={globalState.sessionConflict.externalEmail}
    onReload={() => window.location.reload()}
    onLogout={handleIdentityConflictLogout}
  />
{/await}

{#await import("./lib/components/AuthModal.svelte") then { default: AuthModal }}
  <AuthModal
    bind:isOpen={globalState.authModal.isOpen}
    showLogin={globalState.authModal.showLogin}
    defaultEmail={globalState.authModal.prefillEmail ?? ""}
    expired={globalState.authModal.expired}
    dismissible={!globalState.authModal.expired}
    onAuth_success={handleLoginSuccess}
    onContinueWithoutAccount={handleContinueWithoutAccount}
  />
{/await}

/**
 * Configuration des routes pour sv-router
 *
 * Ce fichier définit toutes les routes de l'application avec :
 * - Les routes publiques (sans authentification)
 * - Les routes privées (protégées par eventGuard ou authGuard)
 * - Les routes events (mode agnostic : démo ou normal)
 *
 * Structure des routes :
 * - Les routes avec paramètres dynamiques utilisent la syntaxe :param
 * - Les routes protégées utilisent hooks: { beforeLoad }
 * - Les composants sont chargés en lazy loading avec import()
 *
 * Documentation sv-router :
 * - Routes: https://sv-router.vercel.app/guide/code-based/dynamic-routes
 * - Hooks: https://sv-router.vercel.app/guide/code-based/hooks
 */

import type { Routes } from "sv-router";
import { authGuard, eventGuard } from "./guards";

/**
 * Toutes les routes de l'application
 *
 * Organisation :
 * 1. Routes publiques (/)
 * 2. Routes recettes (/recipe/*)
 * 3. Routes dashboard privées (/dashboard/*)
 * 4. Routes events unifiées (/event/* - mode agnostic)
 * 5. Routes documents (/createdocument/*, /editdocument/*, /documents/*)
 * 6. Routes events (/eventList)
 * 7. Route 404 catch-all
 */
export const routes: Routes = {
  // ============================================
  // ROUTES PUBLIQUES (sans authentification)
  // ============================================

  "/": () => import("$lib/routes/HomePage.svelte"),

  "/verify-email": () => import("$lib/routes/VerifyEmailPage.svelte"),

  // Routes de listing des recettes (publiques et privées)
  "/recipe": () => import("$lib/routes/RecipesListPage.svelte"),

  // Détail d'une recette (publique)
  "/recipe/:uuid": () => import("$lib/routes/RecipeDetailPage.svelte"),

  // Magic link de partage event (public, sans guard)
  "/join/:linkId": () => import("$lib/routes/JoinPage.svelte"),

  // Reset password
  "/reset-password": () => import("$lib/routes/ResetPassword.svelte"),

  // PROTOTYPE (jetable) — barre d'actions au-dessus des listes.
  "/prototype/action-bar": () =>
    import("$lib/routes/PrototypeActionBarPage.svelte"),

  // ============================================
  // ROUTES PRIVÉES (protégées par authGuard)
  // ============================================

  // Dashboard
  "/dashboard": {
    hooks: authGuard,
    "/": () => import("$lib/routes/DashboardPage.svelte"),
    "/user": () => import("$lib/routes/UserPage.svelte"),
    "/teams": () => import("$lib/routes/TeamsManagement.svelte"),
    "/eventCreate": () => import("$lib/routes/EventCreatePage.svelte"),
    "/eventCreate/:teamId": () => import("$lib/routes/EventCreatePage.svelte"),
    "/materiel": () => import("$lib/routes/MaterielPage.svelte"),
    "/materiel/:teamId": () => import("$lib/routes/MaterielPage.svelte"),
    "/loans": () => import("$lib/routes/LoansPage.svelte"),
    "/loans/:teamId": () => import("$lib/routes/LoansPage.svelte"),
    // Fiche retour (url historique) : redirection vers le dossier emprunt.
    "/loans/return/:loanId": () => import("$lib/routes/LoanReturnPage.svelte"),
    // Dossier emprunt : création (`new`) puis édition + fiche de retour.
    "/loans/:teamId/new": () => import("$lib/routes/LoanEditRoute.svelte"),
    "/loans/:teamId/loan/:loanId": () =>
      import("$lib/routes/LoanEditRoute.svelte"),
  },

  // Recettes privées
  "/recipe/my": {
    hooks: authGuard,
    "/": () => import("$lib/routes/RecipesListPage.svelte"),
    "/draft": () => import("$lib/routes/RecipesListPage.svelte"),
  },

  // Création/édition de recettes
  "/recipe/new": {
    hooks: authGuard,
    "/": () => import("$lib/routes/RecipeCreatePage.svelte"),
  },

  "/recipe/:uuid/edit": {
    hooks: authGuard,
    // Wrapper keyé sur l'uuid : la page suppose un montage par recette.
    "/": () => import("$lib/routes/RecipeEditRoute.svelte"),
  },

  "/recipe/:uuid/duplicate": {
    hooks: authGuard,
    "/": () => import("$lib/routes/RecipeCreatePage.svelte"),
  },

  // Liste des événements
  "/eventList": {
    hooks: authGuard,
    "/": () => import("$lib/routes/EventListPage.svelte"),
  },

  // Gestion des documents
  "/createdocument/:teamId/new": {
    hooks: authGuard,
    "/": () => import("$lib/routes/CreateDocumentPage.svelte"),
  },

  "/editdocument/:teamId/:docId": {
    hooks: authGuard,
    // Wrapper keyé sur (team, doc) : la page suppose un montage par document.
    "/": () => import("$lib/routes/EditDocumentRoute.svelte"),
  },

  "/documents/:teamId": {
    hooks: authGuard,
    "/": () => import("$lib/routes/DocumentListPage.svelte"),
  },

  // ============================================
  // ROUTES EVENTS UNIFIÉES (mode agnostic)
  // ============================================
  // Ces routes fonctionnent aussi bien pour les events démo que pour les events normaux
  // Le guard intelligent détecte le mode via l'ID de l'event

  "/event/:id": {
    hooks: eventGuard,
    // Bandeau d'invitation partagé : monté une fois pour toute la branche.
    layout: () => import("$lib/routes/EventLayout.svelte"),
    // Wrapper keyé sur l'id : la page suppose un montage par event (bail,
    // shadow draft, heartbeat). Sans lui, B serait édité sous le verrou de A.
    "/": () => import("$lib/routes/EventEditRoute.svelte"),
    "/recipes": () => import("$lib/routes/EventRecipesPage.svelte"),
    "/products": () => import("$lib/routes/EventProductsPage.svelte"),
    "/materiel": () => import("$lib/routes/EventMaterielPage.svelte"),
    "/posters": () => import("$lib/routes/EventPosterPage.svelte"),
    "/todos": () => import("$lib/routes/EventTodosPage.svelte"),
    "/documents": () => import("$lib/routes/EventDocumentsPage.svelte"),
    "/document/create": () =>
      import("$lib/routes/EventDocumentCreatePage.svelte"),
    // Wrapper keyé sur (event, doc) : la page suppose un montage par document.
    "/document/:docId": () =>
      import("$lib/routes/EventDocumentEditRoute.svelte"),
    "/document/:docId/edit": () =>
      import("$lib/routes/EventDocumentEditRoute.svelte"),
  },

  // ============================================
  // ROUTE 404 CATCH-ALL
  // ============================================

  // DOIT être en dernier - attrape toutes les routes non définies
  "(*)": () => import("$lib/routes/NotFoundPage.svelte"),
};

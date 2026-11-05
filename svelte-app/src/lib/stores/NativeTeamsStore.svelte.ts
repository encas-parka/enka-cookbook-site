import { SvelteMap } from "svelte/reactivity";
import type {
  EnrichedNativeTeam,
  NativeTeamMember,
} from "$lib/types/aw_native_team.d";
import { toastService } from "$lib/services/toast.service.svelte";
import { globalState } from "./GlobalState.svelte";
import { pb, db, syncRegistry } from "$lib/db-sync/pb-sync";
import {
  createWithIntent,
  newPbId,
  type IntentKey,
} from "$lib/db-sync/intent-key";

/**
 * Interface pour les préférences d'une équipe.
 * En PB, ces champs sont directement sur la collection `teams`
 * (description, city, isPublic) — on garde l'interface pour
 * compatibilité avec les composants existants.
 */
export interface TeamPrefs {
  description?: string;
  location?: string;
  city?: string;
  isPublic?: boolean;
}

/**
 * Transforme un record PB team (avec expand.members) en EnrichedNativeTeam.
 */
function enrichTeamFromPB(raw: Record<string, any>): EnrichedNativeTeam {
  const expandedMembers = raw.expand?.members;
  const memberArray = expandedMembers
    ? Array.isArray(expandedMembers)
      ? expandedMembers
      : [expandedMembers]
    : [];

  const roles: Record<string, string> = raw.roles || {};
  const createdBy = raw.createdBy || raw.expand?.createdBy?.id || null;

  return {
    id: raw.id,
    name: raw.name || "",
    total: memberArray.length,
    created: raw.created || "",
    updated: raw.updated || "",
    prefs: {
      description: raw.description || "",
      location: raw.location || "",
      city: raw.city || "",
      isPublic: raw.isPublic || false,
    },
    description: raw.description || "",
    members: memberArray.map((user: Record<string, any>) => ({
      id: user.id,
      userId: user.id,
      name: user.name || "",
      userEmail: user.email || "",
      roles: roles[user.id] ? [roles[user.id]] : ["member"],
      joinedAt: user.created || "",
      confirmed: true,
    })),
  };
}

export class NativeTeamsStore {
  // État réactif
  #teams = new SvelteMap<string, EnrichedNativeTeam>();
  #loading = $state(false);
  #error = $state<string | null>(null);
  #isInitialized = $state(false);
  /** Dernière passe réseau : null avant la première, true si échouée. */
  #syncFailed = $state<boolean | null>(null);
  #realtimeUnsubscribe: (() => Promise<void>) | null = null;
  /**
   * Génération de la déclaration realtime : tout reset/destroy l'incrémente.
   * Une souscription qui se résout après une invalidation referme son handle
   * au lieu de l'assigner — sinon un reset en vol laisserait un listener
   * vivant sur une déclaration crue morte (ADR 0007 §1).
   */
  #realtimeGeneration = 0;

  /**
   * Génération d'identité du cache équipes : `destroy()` l'incrémente
   * SYNCHRONIQUEMENT, avant sa première opération Dexie. Une passe de
   * chargement capture la génération et l'utilisateur avant le réseau, puis
   * les revérifie avant chaque écriture — même barrière que la génération
   * de `pb-collection` (ADR 0008 §2). Une réponse tardive est abandonnée au
   * lieu de repeupler la carte ou la table de l'identité sortante.
   */
  #identityGeneration = 0;

  /**
   * File locale : `teams` est synchronisée à la main (ADR 0008 §8), hors de
   * la file du moteur de fetch. Ce chaînage FIFO conserve la garantie du gate
   * retiré — deux passes concurrentes ne se chevauchent jamais — sans
   * rejoindre : chaque appel exécute son full.
   */
  #revalidateChain: Promise<void> = Promise.resolve();

  constructor() {
    // Déclaration SyncManager (ADR 0005) : participant sans collection
    // déclarée — teams est syncée à la main (getFullList + subscribe), sans
    // createSyncCollection. La purge passe par destroy() : seul teardown que
    // le store expose (désabonnement + vidage table Dexie).
    const store = this;
    syncRegistry.register({
      id: "teams",
      scope: "auth-scoped",
      loadCache: () => store.loadCache(),
      syncInitial: () => store.syncInitial(),
      syncRevalidate: () => store.syncRevalidate(),
      setupRealtime: () => store.setupRealtime(),
      resetRealtime: () => {
        // Le transport a été vidé : le handle est mort, on l'oublie sans
        // l'appeler. `setupRealtime` re-souscrira au ré-armement.
        store.#realtimeGeneration++;
        store.#realtimeUnsubscribe = null;
      },
      purgeLocal: () => store.destroy(),
      // `teams` n'a pas de curseur : la revalidation est déjà un full qui
      // purge les équipes absentes. Le départ d'une équipe (retrait de son
      // `members`, sans bump d'`updated`) est donc vu par ce full, comme les
      // collections à curseur le sont par `resetCursor` + full.
      resetCursorAndSync: () => store.syncRevalidate(),
      get realtimeActive() {
        return store.#realtimeUnsubscribe !== null;
      },
      get realtimeLive() {
        return store.#realtimeUnsubscribe !== null && pb.realtime.isConnected;
      },
    });
  }

  // Getters simples
  get loading() {
    return this.#loading;
  }
  get error() {
    return this.#error;
  }
  get isInitialized() {
    return this.#isInitialized;
  }
  /**
   * Verdict de la dernière passe réseau. Distingue « vide » (false) de
   * « non chargé » (true) et de « pas encore de verdict » (null) sans
   * réutiliser `error`, réservé aux pages non rendables (ADR 0009 §4).
   */
  get syncFailed(): boolean | null {
    return this.#syncFailed;
  }
  get count() {
    return this.#teams.size;
  }

  // Propriétés réactives ($derived)
  #teamsList = $derived(Array.from(this.#teams.values()));
  get teams() {
    return this.#teamsList;
  }

  isUserInAnyTeam(userId: string): boolean {
    return Array.from(this.#teams.values()).some((t) =>
      t.members?.some((m) => m.userId === userId),
    );
  }

  /**
   * Résout des ids de teams en noms pour l'affichage. Fallback sur l'id brut
   * si l'équipe n'est pas dans le cache (équipe hors périmètre utilisateur).
   */
  teamNames(teamIds: string[]): string[] {
    return teamIds.map((id) => this.#teams.get(id)?.name || id);
  }

  // Simplifié : utiliser directement #teamsList
  get myTeams() {
    if (!globalState.userId) return [];
    return this.#teamsList;
  }

  // =============================================================================
  // INITIALISATION
  // =============================================================================

  /**
   * Phase 1 : Charger les équipes depuis le cache IndexedDB
   */
  async loadCache(): Promise<void> {
    if (this.#isInitialized) return;

    const userId = globalState.userId;
    if (!userId) {
      this.#isInitialized = true;
      return;
    }

    const generation = this.#identityGeneration;
    // Lire depuis Dexie
    const cached = await db.nativeTeams.toArray();
    // Purge survenue pendant la lecture : la table appartient désormais à une
    // autre identité — ne pas restaurer l'instantané dans la carte.
    if (
      this.#identityGeneration !== generation ||
      globalState.userId !== userId
    ) {
      return;
    }
    for (const team of cached) {
      this.#teams.set(team.id, team);
    }

    this.#isInitialized = true;
    console.log(`[NativeTeamsStore] Cache chargé : ${cached.length} équipes`);
  }

  /**
   * Phase 2 : Delta sync depuis PocketBase (premier chargement, loading UI).
   * Toggle `this.#loading` autour de la revalidation.
   */
  async syncInitial(): Promise<void> {
    return this.#runWithLoading(() => this.syncRevalidate());
  }

  /**
   * Revalidation silencieuse (delta sync, sans toggle loading — pas de flash
   * UI skeleton). Les appels concurrents sont sérialisés par la file locale :
   * l'appelant attend la fin réelle du fetch, il ne reçoit pas une résolution
   * prématurée. Rethrow pour laisser l'appelant (orchestrateur de resync)
   * décider du signalement.
   * Un changement d'utilisateur en vol (logout) discard le résultat.
   */
  async syncRevalidate(): Promise<void> {
    const run = this.#revalidateChain.then(() => this.#runRevalidation());
    this.#revalidateChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /**
   * Action « Réessayer » d'une page dont les équipes n'ont jamais pu être
   * lues : relance la passe initiale et absorbe le rejet. Le verdict
   * `syncFailed` et la console portent l'échec, pas le bouton.
   */
  async retry(): Promise<void> {
    try {
      await this.syncInitial();
    } catch {
      // L'état et le log de la passe documentent l'échec.
    }
  }

  async #runRevalidation(): Promise<void> {
    this.#error = null;

    try {
      if (!globalState.userId) {
        return;
      }

      const uid = globalState.userId;
      await this.#loadTeams();
      // Logout en vol : ne pas livrer les données de l'utilisateur précédent
      // à la cache du suivant.
      if (globalState.userId !== uid) return;

      this.#error = null;
      this.#syncFailed = false;
      console.log(
        `[NativeTeamsStore] Sync terminé : ${this.#teams.size} équipes`,
      );
    } catch (err) {
      // Échec de transport : StatusBar / bannière, pas l'état de page.
      this.#syncFailed = true;
      console.error("[NativeTeamsStore] SyncRevalidate error:", err);
      throw err;
    }
  }

  async #runWithLoading(work: () => Promise<void>): Promise<void> {
    this.#loading = true;
    try {
      return await work();
    } finally {
      this.#loading = false;
    }
  }

  /**
   * Phase 3 : Configure les abonnements realtime via PB SSE
   */
  async setupRealtime(): Promise<void> {
    if (!globalState.isAuthenticated) {
      return;
    }

    if (this.#realtimeUnsubscribe) {
      console.log("[NativeTeamsStore] Realtime déjà configuré");
      return;
    }

    try {
      await this.#setupRealtimeInternal();
      console.log("[NativeTeamsStore] Realtime configuré");
    } catch (err) {
      // Un échec realtime n'est pas un état de page : StatusBar / bannière.
      console.error("[NativeTeamsStore] SetupRealtime error:", err);
      throw err;
    }
  }

  /**
   * Initialise les 3 phases séquentiellement
   */
  async initialize(): Promise<void> {
    await this.loadCache();
    await this.syncInitial();
    await this.setupRealtime();
  }

  /**
   * Réinitialise complètement le store (vidange + rechargement)
   */
  async hardReset(): Promise<void> {
    console.log("[NativeTeamsStore] Hard reset...");

    this.#teams.clear();
    this.#isInitialized = false;
    this.#syncFailed = null;

    await this.initialize();

    console.log("[NativeTeamsStore] Hard reset terminé");
  }

  // =============================================================================
  // CHARGEMENT DES DONNÉES
  // =============================================================================

  async #loadTeams(): Promise<void> {
    const userId = globalState.userId;
    if (!userId) return;
    // Mandat d'identité : capturé AVANT le réseau et revérifié avant chaque
    // écriture (purge mémoire, purge Dexie, put). `destroy()` incrémente la
    // génération avant toute opération Dexie ; une réponse tardive ne livre
    // donc rien à l'identité suivante.
    const generation = this.#identityGeneration;
    const isCurrent = () =>
      this.#identityGeneration === generation && globalState.userId === userId;

    // Récupérer toutes les teams dont l'utilisateur est membre
    // Note: utilise ~ au lieu de ?= (cassé jusqu'à PB v0.41.1)
    const teams = await pb.collection("teams").getFullList({
      expand: "members,createdBy",
      filter: pb.filter("members ~ {:userId}", { userId }),
    });
    if (!isCurrent()) {
      console.warn(
        "[NativeTeamsStore] full abandonné — identité purgée pendant la passe",
      );
      return;
    }

    // Vider les teams obsolètes — MÉMOIRE ET TABLE. La purge mémoire seule
    // laissait la row Dexie réapparaître au boot suivant (`loadCache` la relit
    // avant le fetch). L'ordre purge-puis-put est porteur : un id fantôme ne
    // doit jamais être réécrit par la boucle d'enrichissement.
    const currentIds = new Set(teams.map((t) => t.id));
    for (const id of this.#teams.keys()) {
      if (!currentIds.has(id)) {
        this.#teams.delete(id);
      }
    }
    const cachedIds = await db.nativeTeams.toCollection().primaryKeys();
    if (!isCurrent()) return;
    const ghostIds = cachedIds.filter((id) => !currentIds.has(id));
    if (ghostIds.length > 0) {
      await db.nativeTeams.bulkDelete(ghostIds);
      if (!isCurrent()) return;
      console.log(
        `[NativeTeamsStore] ${ghostIds.length} équipe(s) fantôme(s) purgée(s)`,
      );
    }

    // Enrichir et stocker
    for (const rawTeam of teams) {
      if (!isCurrent()) return;
      const enriched = enrichTeamFromPB(rawTeam);
      this.#teams.set(rawTeam.id, enriched);
      await db.nativeTeams.put(enriched);
    }
  }

  async #setupRealtimeInternal(): Promise<void> {
    // Garde structurelle : le handle d'abonnement EST l'état « enregistrée ».
    // Nettoyer l'abonnement précédent si nécessaire.
    const generation = ++this.#realtimeGeneration;
    const previous = this.#realtimeUnsubscribe;
    this.#realtimeUnsubscribe = null;
    if (previous) {
      try {
        await previous();
      } catch (err) {
        console.debug(
          "[NativeTeamsStore] Désabonnement précédent échoué:",
          err,
        );
      }
    }
    // Invalidée pendant le teardown de l'ancien handle : ne pas souscrire
    // pour une déclaration qui n'est plus courante.
    if (generation !== this.#realtimeGeneration) return;

    // S'abonner aux changements sur la collection teams
    // PB SSE : les API rules filtrent déjà les teams visibles
    const unsub = await pb.collection("teams").subscribe("*", async (e) => {
      console.log(
        "[NativeTeamsStore] ⚡️ Realtime event:",
        e.action,
        e.record?.id,
      );

      // Refresh complet pour simplifier (les relations members rendent
      // la mise à jour incrémentale risquée)
      await this.#loadTeams();
    });
    if (generation !== this.#realtimeGeneration) {
      // Handle tardif d'une déclaration invalidée : on le referme sans
      // l'assigner, sinon le teardown ne le fermerait plus jamais.
      try {
        await unsub();
      } catch (err) {
        console.debug("[NativeTeamsStore] late-close SSE échoué:", err);
      }
      return;
    }
    this.#realtimeUnsubscribe = unsub;
  }

  // =============================================================================
  // API PUBLIQUE
  // =============================================================================

  getTeamById(teamId: string): EnrichedNativeTeam | undefined {
    return this.#teams.get(teamId);
  }

  /**
   * Retourne la liste des usernames des membres d'une team
   */
  getTeamMemberNames(teamId: string): string[] {
    const team = this.#teams.get(teamId);
    if (!team || !team.members) return [];
    return team.members
      .map((m) => {
        if (m.name) return m.name;
        if (m.userEmail) return m.userEmail.split("@")[0];
        return "Inconnu";
      })
      .filter(Boolean);
  }

  async fetchTeam(teamId: string): Promise<EnrichedNativeTeam | null> {
    try {
      const rawTeam = await pb.collection("teams").getOne(teamId, {
        expand: "members,createdBy",
      });

      const enriched = enrichTeamFromPB(rawTeam);
      this.#teams.set(teamId, enriched);
      await db.nativeTeams.put(enriched);
      return enriched;
    } catch (err) {
      console.error(`[NativeTeamsStore] Error fetching team ${teamId}:`, err);
      return null;
    }
  }

  async createTeam(
    name: string,
    prefs?: TeamPrefs,
    intent?: IntentKey,
  ): Promise<EnrichedNativeTeam> {
    const userId = globalState.userId;
    if (!userId) throw new Error("Utilisateur non connecté");

    const collection = pb.collection("teams");
    const rawTeam = await createWithIntent(
      {
        create: (data) => collection.create(data),
        view: (id) => collection.getOne(id),
      },
      {
        name,
        members: [userId],
        createdBy: userId,
        roles: { [userId]: "owner" },
        description: prefs?.description || "",
        city: prefs?.city || "",
        isPublic: prefs?.isPublic || false,
      },
      intent?.key() ?? newPbId(),
      { accept: (record) => (record.members ?? []).includes(userId) },
    );

    // Re-fetch avec expand pour avoir les membres enrichis
    const enriched = await this.fetchTeam(rawTeam.id);
    if (!enriched) throw new Error("Erreur après création d'équipe");
    return enriched;
  }

  async updateTeam(
    teamId: string,
    name?: string,
    prefs?: TeamPrefs,
  ): Promise<void> {
    const data: Record<string, any> = {};
    if (name) data.name = name;
    if (prefs) {
      if (prefs.description !== undefined) data.description = prefs.description;
      if (prefs.city !== undefined) data.city = prefs.city;
      if (prefs.isPublic !== undefined) data.isPublic = prefs.isPublic;
    }

    if (Object.keys(data).length > 0) {
      await pb.collection("teams").update(teamId, data);
    }

    await this.fetchTeam(teamId);
  }

  async deleteTeam(teamId: string): Promise<void> {
    await pb.collection("teams").delete(teamId);
    this.#teams.delete(teamId);
    await db.nativeTeams.delete(teamId);
  }

  /**
   * Invite des membres par email.
   *
   * NOTE : En PB, l'invitation par email nécessite un hook PB ou un mécanisme
   * externe. Pour l'instant, cette méthode est un stub qui log l'action.
   * L'ajout direct de membres (via userId) fonctionne via addMember().
   * Le système d'invitations complet sera implémenté dans le Lot F-3.
   */
  async inviteTeamMember(
    teamId: string,
    emails: string[],
    _message?: string,
  ): Promise<void> {
    if (emails.length === 0) return;

    const result = await pb.send("/api/enka/invite-to-team", {
      method: "POST",
      body: { teamId, emails },
    });

    // Analyser les résultats
    const added =
      result.results?.filter((r: { action: string }) => r.action === "added")
        .length || 0;
    const invited =
      result.results?.filter((r: { action: string }) => r.action === "invited")
        .length || 0;
    const alreadyMember =
      result.results?.filter(
        (r: { action: string }) => r.action === "already_member",
      ).length || 0;
    const failed =
      result.results?.filter((r: { ok: boolean }) => !r.ok).length || 0;

    // Rafraîchir la team pour refléter les nouveaux membres
    await this.fetchTeam(teamId);

    // Toast de feedback
    const parts: string[] = [];
    if (added > 0) parts.push(`${added} membre(s) ajouté(s)`);
    if (invited > 0)
      parts.push(`${invited} invitation(s) envoyée(s) par email`);
    if (alreadyMember > 0) parts.push(`${alreadyMember} déjà membre(s)`);

    if (failed > 0) {
      console.warn(
        `[NativeTeamsStore] Invitation partielle : ${failed} échec(s) sur ${emails.length}`,
      );
      toastService.warning(
        `Invitations : ${parts.join(", ")} — ${failed} échec(s)`,
      );
    } else if (parts.length > 0) {
      toastService.success(`Invitations : ${parts.join(", ")}`);
    }

    console.log(
      `[NativeTeamsStore] inviteTeamMember: ${emails.length} email(s) → team ${teamId}`,
    );
  }

  /**
   * Retire un membre d'une team.
   * En PB, le paramètre est le userId (pas un membershipId).
   * L'interface utilise encore le nom `membershipId` pour compatibilité.
   */
  async removeMember(teamId: string, membershipId: string): Promise<void> {
    // membershipId = userId en PB
    const rawTeam = await pb.collection("teams").getOne(teamId);
    const currentMembers: string[] = rawTeam.members || [];
    const updatedMembers = currentMembers.filter((id) => id !== membershipId);

    // Retirer aussi du roles
    const roles: Record<string, string> = rawTeam.roles || {};
    delete roles[membershipId];

    await pb.collection("teams").update(teamId, {
      members: updatedMembers,
      roles,
    });

    await this.fetchTeam(teamId);
  }

  /**
   * Met à jour le rôle d'un membre.
   * En PB, le paramètre membershipId est le userId.
   * Le rôle est stocké dans le champ JSON `roles` de la team.
   */
  async updateMemberRole(
    teamId: string,
    membershipId: string,
    role: "owner" | "member",
  ): Promise<void> {
    const rawTeam = await pb.collection("teams").getOne(teamId);
    const roles: Record<string, string> = rawTeam.roles || {};
    roles[membershipId] = role;

    await pb.collection("teams").update(teamId, { roles });
    await this.fetchTeam(teamId);
  }

  async reload(): Promise<void> {
    this.#loading = true;
    try {
      this.#teams.clear();
      await this.#loadTeams();
    } finally {
      this.#loading = false;
    }
  }

  async destroy(): Promise<void> {
    // Invalide les passes de chargement en vol AVANT toute opération Dexie :
    // une réponse tardive ne doit ni repeupler la carte ni la table de
    // l'identité sortante.
    this.#identityGeneration++;
    // Invalide une souscription en vol : un handle tardif se refermera au
    // lieu de repeupler la déclaration après la purge.
    this.#realtimeGeneration++;
    const unsub = this.#realtimeUnsubscribe;
    this.#realtimeUnsubscribe = null;
    if (unsub) {
      await unsub();
    }
    this.#teams.clear();
    await db.nativeTeams.clear();
    this.#isInitialized = false;
    this.#syncFailed = null;
  }
}

export const nativeTeamsStore = new NativeTeamsStore();

import { SvelteMap } from "svelte/reactivity";
import type {
  EnrichedNativeTeam,
  NativeTeamMember,
} from "$lib/types/aw_native_team.d";
import { toastService } from "$lib/services/toast.service.svelte";
import { globalState } from "./GlobalState.svelte";
import { pb, db, syncRegistry } from "$lib/db-sync/pb-sync";
import {
  getSessionRealtime,
  peekSessionRealtime,
} from "$lib/db-sync/session-realtime";
import {
  createWithIntent,
  newPbId,
  type IntentKey,
} from "$lib/db-sync/intent-key";

/**
 * Clé et topic de la déclaration de session du SSE `teams` : fixes et
 * uniques, ils remplacent le handle et le compteur de génération que le
 * store portait lui-même. La déclaration appartient à la session — un reset
 * la retire, une redéclaration à cible égale la remplace sans l'empiler.
 */
const TEAMS_DECLARATION_KEY = "teams";
const TEAMS_DECLARATION_TOPIC = "teams/*";

/**
 * Interface pour les préférences d'une équipe.
 * En PB, ces champs sont directement sur la collection `teams`
 * (description, city) — on garde l'interface pour compatibilité avec les
 * composants existants.
 */
export interface TeamPrefs {
  description?: string;
  location?: string;
  city?: string;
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

  // `owners` est la seule source d'autorité en PB ; `roles` reste le contrat
  // dérivé attendu par l'UI (guards, composants).
  const owners = new Set<string>(Array.isArray(raw.owners) ? raw.owners : []);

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
    },
    description: raw.description || "",
    members: memberArray.map((user: Record<string, any>) => ({
      id: user.id,
      userId: user.id,
      name: user.name || "",
      userEmail: user.email || "",
      roles: owners.has(user.id) ? ["owner"] : ["member"],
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
    // déclarée — teams est syncée à la main (getFullList + déclaration SSE),
    // sans createSyncCollection. La purge passe par destroy() : seul teardown
    // que le store expose (vidage table Dexie).
    const store = this;
    syncRegistry.register({
      id: "teams",
      scope: "auth-scoped",
      loadCache: () => store.loadCache(),
      syncInitial: () => store.syncInitial(),
      syncRevalidate: () => store.syncRevalidate(),
      purgeLocal: () => store.destroy(),
      // `teams` n'a pas de curseur : la revalidation est déjà un full qui
      // purge les équipes absentes. Le départ d'une équipe (retrait de son
      // `members`, sans bump d'`updated`) est donc vu par ce full, comme les
      // collections à curseur le sont par `resetCursor` + full.
      resetCursorAndSync: () => store.syncRevalidate(),
    });
  }

  /**
   * La déclaration `teams` vit-elle encore au superviseur ? Après un reset de
   * session, l'ensemble est vidé : une livraison déjà en file le constate et
   * n'écrit plus rien dans l'état d'identité suivant.
   */
  #declarationRegistered(): boolean {
    return peekSessionRealtime()?.has(TEAMS_DECLARATION_KEY) ?? false;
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
    // Déclaration de session depuis le chemin de données (boot/login).
    await this.setupRealtime().catch((err) =>
      console.error("[NativeTeamsStore] Déclaration realtime échouée:", err),
    );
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
   * Phase 3 : déclare le SSE `teams` à la session. Le superviseur traduit la
   * déclaration en souscription SDK et la ré-inscrit après un wipe ; le store
   * ne détient ni handle ni compteur de génération. Un changement d'équipe
   * reçu en direct déclenche le même rafraîchissement complet qu'auparavant.
   */
  async setupRealtime(): Promise<void> {
    if (!globalState.isAuthenticated) {
      return;
    }
    const userId = globalState.userId;
    if (!userId) {
      return;
    }

    getSessionRealtime().declare({
      key: TEAMS_DECLARATION_KEY,
      topic: TEAMS_DECLARATION_TOPIC,
      onEvent: (event) => {
        // Reset de session pendant que la livraison était en file : la
        // déclaration est partie avant tout `await`, la passe ne doit pas
        // repeupler l'état de l'identité sortante (ADR 0007 §1).
        if (!this.#declarationRegistered()) return;
        if (globalState.userId !== userId) return;

        const payload = event as {
          action?: string;
          record?: { id?: string };
        };
        console.log(
          "[NativeTeamsStore] ⚡️ Realtime event:",
          payload.action,
          payload.record?.id,
        );

        // Refresh complet pour simplifier (les relations members rendent
        // la mise à jour incrémentale risquée). Un échec reste un état de
        // transport : il ne se propage pas en rejet non géré du handler SSE.
        void this.#loadTeams().catch((err) => {
          console.error("[NativeTeamsStore] Realtime refresh error:", err);
        });
      },
    });
    console.log("[NativeTeamsStore] déclaration SSE");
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
      expand: "members",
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
        expand: "members",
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
        owners: [userId],
        description: prefs?.description || "",
        city: prefs?.city || "",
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
   * Invite des membres dans une équipe.
   *
   * Les utilisateurs déjà connus sont désignés par `userIds` : le serveur
   * résout leur email (users.emailVisibility = false rend celui des autres
   * membres illisible côté client). Les emails saisis à la main restent
   * supportés via `emails`.
   */
  async inviteTeamMember(
    teamId: string,
    targets: {
      userIds?: string[];
      emails?: string[];
      role?: "owner" | "member";
    },
    _message?: string,
  ): Promise<void> {
    const userIds = targets.userIds ?? [];
    const emails = targets.emails ?? [];
    if (userIds.length === 0 && emails.length === 0) return;

    const body: {
      teamId: string;
      userIds?: string[];
      emails?: string[];
      role: "owner" | "member";
    } = {
      teamId,
      role: targets.role ?? "member",
    };
    if (userIds.length > 0) body.userIds = userIds;
    if (emails.length > 0) body.emails = emails;

    const result = await pb.send("/api/enka/invite-to-team", {
      method: "POST",
      body,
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
        `[NativeTeamsStore] Invitation partielle : ${failed} échec(s) sur ${userIds.length + emails.length}`,
      );
      toastService.warning(
        `Invitations : ${parts.join(", ")} — ${failed} échec(s)`,
      );
    } else if (parts.length > 0) {
      toastService.success(`Invitations : ${parts.join(", ")}`);
    }

    console.log(
      `[NativeTeamsStore] inviteTeamMember: ${userIds.length} userId(s), ${emails.length} email(s) → team ${teamId}`,
    );
  }

  /**
   * Retire un membre d'une team — `userId` en PB (pas un membershipId).
   * Si l'utilisateur était owner, il est aussi retiré de `owners`. Le serveur
   * refuse le retrait du dernier owner ; la garde locale évite l'aller-retour
   * et porte le message.
   */
  async removeMember(teamId: string, userId: string): Promise<void> {
    const rawTeam = await pb.collection("teams").getOne(teamId);
    const currentMembers: string[] = rawTeam.members || [];
    const currentOwners: string[] = rawTeam.owners || [];
    const isOwner = currentOwners.includes(userId);

    if (isOwner && currentOwners.length === 1) {
      throw new Error(
        "Impossible de retirer le dernier administrateur de l'équipe. Désignez un autre administrateur avant de poursuivre.",
      );
    }

    const data: Record<string, unknown> = {
      members: currentMembers.filter((id) => id !== userId),
    };
    if (isOwner) {
      data.owners = currentOwners.filter((id) => id !== userId);
    }

    await pb.collection("teams").update(teamId, data);
    await this.fetchTeam(teamId);
  }

  /**
   * Met à jour le rôle d'un membre : `owners` est la seule source d'autorité.
   * Refuse localement de retirer le dernier owner (le serveur le refuse aussi).
   */
  async updateMemberRole(
    teamId: string,
    userId: string,
    role: "owner" | "member",
  ): Promise<void> {
    const rawTeam = await pb.collection("teams").getOne(teamId);
    const currentOwners: string[] = rawTeam.owners || [];
    const isOwner = currentOwners.includes(userId);

    let updatedOwners: string[];
    if (role === "owner") {
      updatedOwners = isOwner ? currentOwners : [...currentOwners, userId];
    } else {
      if (isOwner && currentOwners.length === 1) {
        throw new Error(
          "Impossible de rétrograder le dernier administrateur de l'équipe. Désignez un autre administrateur avant de poursuivre.",
        );
      }
      updatedOwners = currentOwners.filter((id) => id !== userId);
    }

    await pb.collection("teams").update(teamId, { owners: updatedOwners });
    await this.fetchTeam(teamId);
  }

  /**
   * Départ volontaire : la règle d'update owner-only ne le permet pas, la
   * route serveur `leave-team` porte la vérification (appartenance, dernier
   * owner). L'équipe quittée est retirée du cache local puis l'état est
   * revalidé — si la revalidation échoue, la purge locale reste acquise.
   */
  async leaveTeam(teamId: string): Promise<void> {
    await pb.send("/api/enka/leave-team", {
      method: "POST",
      body: { teamId },
    });

    this.#teams.delete(teamId);
    await db.nativeTeams.delete(teamId);

    try {
      await this.syncRevalidate();
    } catch (err) {
      console.error(
        "[NativeTeamsStore] Revalidation après départ échouée:",
        err,
      );
    }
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
    // La déclaration SSE appartient à la session : son retrait est le fait
    // de `resetSessionRealtime`, pas de cette purge. La garde d'identité
    // ci-dessus couvre une livraison qui aurait déjà passé celle du handler.
    this.#teams.clear();
    await db.nativeTeams.clear();
    this.#isInitialized = false;
    this.#syncFailed = null;
  }
}

export const nativeTeamsStore = new NativeTeamsStore();

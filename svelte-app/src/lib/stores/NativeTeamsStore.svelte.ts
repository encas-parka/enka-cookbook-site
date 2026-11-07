import type { EnrichedNativeTeam } from "$lib/types/aw_native_team.d";
import type { TeamsRow } from "$lib/db-sync/aw-db";
import { toastService } from "$lib/services/toast.service.svelte";
import { globalState } from "./GlobalState.svelte";
import {
  pb,
  db,
  syncRegistry,
  createSyncCollection,
  bridgeToMap,
} from "$lib/db-sync/pb-sync";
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
 * Options de fetch du périmètre équipes : uniquement les équipes dont
 * l'utilisateur est membre, membres résolus pour l'affichage. Le filtre est
 * la clé du périmètre de réconciliation (un full purge les équipes quittées).
 */
function fetchOptions(userId: string) {
  return {
    filter: pb.filter("members ~ {:userId}", { userId }),
    expand: "members",
  };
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
  /**
   * Participant ordinaire du moteur (ADR 0008) : `teams` vit dans une table
   * brute Dexie, le delta et la purge de réconciliation sont fournis par
   * `createSyncCollection`. `sessionCursor` : full de session + filet TTL.
   */
  #collection = createSyncCollection<TeamsRow>(pb, db.teams, "teams", {
    sessionCursor: true,
  });

  /** Vue brute observée — le bridge liveQuery reste branché hors destroy. */
  #bridge = bridgeToMap<TeamsRow>(() => db.teams.toArray());
  #rows = this.#bridge.map;

  // État réactif
  #loading = $state(false);
  #error = $state<string | null>(null);
  #isInitialized = $state(false);
  /** Dernière passe réseau : null avant la première, true si échouée. */
  #syncFailed = $state<boolean | null>(null);

  #rowsList = $derived(Array.from(this.#rows.values()));
  #teamsList = $derived(this.#rowsList.map((row) => enrichTeamFromPB(row)));
  #teamsById = $derived(
    new Map(this.#teamsList.map((team) => [team.id, team])),
  );

  constructor() {
    // Déclaration SyncManager (ADR 0005) : wrapping des méthodes existantes,
    // idempotent par id. La purge d'identité est NON destructive (le bridge
    // liveQuery reste branché) ; `destroy` est le teardown de test/instance.
    const store = this;
    syncRegistry.register({
      id: "teams",
      scope: "auth-scoped",
      loadCache: () => store.loadCache(),
      syncInitial: () => store.syncInitial(),
      syncRevalidate: () => store.syncRevalidate(),
      purgeLocal: () => store.purgeLocal(),
      resetCursorAndSync: () => store.resetCursorAndSync(),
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
    return this.#rows.size;
  }

  // Vue dérivée — forme `EnrichedNativeTeam` inchangée (nettoyage ultérieur).
  get teams() {
    return this.#teamsList;
  }

  getTeamById(teamId: string): EnrichedNativeTeam | undefined {
    return this.#teamsById.get(teamId);
  }

  isUserInAnyTeam(userId: string): boolean {
    return this.#teamsList.some((team) =>
      team.members?.some((member) => member.userId === userId),
    );
  }

  /**
   * Résout des ids de teams en noms pour l'affichage. Fallback sur l'id brut
   * si l'équipe n'est pas dans le cache (équipe hors périmètre utilisateur).
   */
  teamNames(teamIds: string[]): string[] {
    return teamIds.map((id) => this.#teamsById.get(id)?.name || id);
  }

  get myTeams() {
    if (!globalState.userId) return [];
    return this.#teamsList;
  }

  /**
   * Retourne la liste des usernames des membres d'une team
   */
  getTeamMemberNames(teamId: string): string[] {
    const team = this.#teamsById.get(teamId);
    if (!team || !team.members) return [];
    return team.members
      .map((member) => {
        if (member.name) return member.name;
        if (member.userEmail) return member.userEmail.split("@")[0];
        return "Inconnu";
      })
      .filter(Boolean);
  }

  // =============================================================================
  // INITIALISATION
  // =============================================================================

  /**
   * Phase 1 : déclarer le SSE puis marquer le cache observé. Aucune lecture
   * Dexie : le bridge liveQuery est déjà la source de la vue.
   */
  async loadCache(): Promise<void> {
    // Déclaration de session depuis le chemin de données (boot/login).
    await this.setupRealtime().catch((err) =>
      console.error("[NativeTeamsStore] Déclaration realtime échouée:", err),
    );
    if (this.#isInitialized) return;

    this.#isInitialized = true;
    console.log(
      `[NativeTeamsStore] Cache observé : ${this.#rows.size} équipes`,
    );
  }

  /**
   * Phase 2 : full de session (premier chargement, loading UI).
   */
  async syncInitial(): Promise<void> {
    return this.#runWithLoading(() => this.syncRevalidate(true));
  }

  /**
   * Revalidation silencieuse : delta, avec filet full au TTL ou quand aucun
   * full de session n'a encore réussi. Les appels concurrents sont sérialisés
   * par la file du moteur (collection) : chacun exécute son fetch, dans
   * l'ordre. Rethrow pour laisser l'appelant décider du signalement.
   */
  async syncRevalidate(forceFull = false): Promise<void> {
    return this.#runRevalidation(forceFull);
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

  async #runRevalidation(forceFull: boolean): Promise<void> {
    const userId = globalState.userId;
    if (!userId) return;

    this.#error = null;

    try {
      await this.#collection.revalidate(fetchOptions(userId), forceFull);
      // Logout en vol : ne pas livrer les données de l'utilisateur précédent
      // à la cache du suivant.
      if (globalState.userId !== userId) return;

      this.#error = null;
      this.#syncFailed = false;
      console.log(
        `[NativeTeamsStore] Sync terminé : ${this.#rows.size} équipes`,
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
   * Invalide le curseur puis resynchronise : le fetch exhaustif déclenche la
   * purge de réconciliation (équipes quittées, retrait de `members` sans bump
   * d'`updated`). Aucune fenêtre d'état vide : la table n'est pas vidée.
   */
  async resetCursorAndSync(): Promise<void> {
    await this.#collection.resetCursor();
    await this.syncRevalidate();
  }

  /**
   * Phase 3 : déclare le SSE `teams` à la session. Le superviseur traduit la
   * déclaration en souscription SDK et la ré-inscrit après un wipe ; le store
   * ne détient ni handle ni compteur de génération. Le SSE est un signal de
   * refetch — il ne porte pas `expand.members`, donc il n'est jamais appliqué
   * tel quel. Un `delete` est autoritaire : la ligne locale disparaît avant
   * le delta (qui ne verrait jamais la suppression).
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

        void this.#applyRealtimeEvent(
          payload.action,
          payload.record?.id,
          userId,
        ).catch((err) => {
          console.error("[NativeTeamsStore] Realtime refresh error:", err);
        });
      },
    });
    console.log("[NativeTeamsStore] déclaration SSE");
  }

  async #applyRealtimeEvent(
    action: string | undefined,
    recordId: string | undefined,
    userId: string,
  ): Promise<void> {
    if (action === "delete" && recordId) {
      await db.teams.delete(recordId);
    }
    // create/update : refetch avec expand (noms des nouveaux membres). delete :
    // le delta ne ramène rien, la purge locale ci-dessus fait foi.
    await this.#collection.revalidate(fetchOptions(userId));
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
   * Réinitialise complètement le store (vidange + rechargement), sans
   * désabonner le bridge : le singleton reste utilisable.
   */
  async hardReset(): Promise<void> {
    console.log("[NativeTeamsStore] Hard reset...");

    await this.softReset();
    await this.initialize();

    console.log("[NativeTeamsStore] Hard reset terminé");
  }

  // =============================================================================
  // API PUBLIQUE — LECTURES
  // =============================================================================

  async fetchTeam(teamId: string): Promise<EnrichedNativeTeam | null> {
    try {
      const userId = globalState.userId;
      if (!userId) return null;
      await this.#collection.revalidate(fetchOptions(userId), true);
      return this.getTeamById(teamId) ?? null;
    } catch (err) {
      console.error(`[NativeTeamsStore] Error fetching team ${teamId}:`, err);
      return null;
    }
  }

  // =============================================================================
  // API PUBLIQUE — ÉCRITURES (moteur)
  // =============================================================================

  async createTeam(
    name: string,
    prefs?: TeamPrefs,
    intent?: IntentKey,
  ): Promise<EnrichedNativeTeam> {
    const userId = globalState.userId;
    if (!userId) throw new Error("Utilisateur non connecté");

    const rawTeam = await createWithIntent(
      this.#collection,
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

    // Le `put` confirmé perd `expand` ; le full borné (une poignée d'équipes)
    // le restaure, puis la vue par id est retournée.
    await this.#revalidateTeams(true);
    const enriched = this.getTeamById(rawTeam.id);
    if (!enriched) throw new Error("Erreur après création d'équipe");
    return enriched;
  }

  async updateTeam(
    teamId: string,
    name?: string,
    prefs?: TeamPrefs,
  ): Promise<void> {
    const data: Partial<TeamsRow> = {};
    if (name) data.name = name;
    if (prefs) {
      if (prefs.description !== undefined) data.description = prefs.description;
      if (prefs.city !== undefined) data.city = prefs.city;
    }

    if (Object.keys(data).length > 0) {
      await this.#collection.update(teamId, data);
    }

    await this.#revalidateTeams(true);
  }

  async deleteTeam(teamId: string): Promise<void> {
    await this.#collection.remove(teamId);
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

    // Rafraîchir la team pour refléter les nouveaux membres (full : la
    // collection est bornée et `expand` est la seule source des noms).
    await this.#revalidateTeams(true);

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
   * et porte le message. La row brute locale remplace la lecture serveur
   * ciblée de fraîcheur : une course avec un autre owner est tranchée par le
   * serveur.
   */
  async removeMember(teamId: string, userId: string): Promise<void> {
    const rawTeam = await db.teams.get(teamId);
    if (!rawTeam) throw new Error("Équipe introuvable dans le cache local");

    const currentMembers: string[] = rawTeam.members || [];
    const currentOwners: string[] = rawTeam.owners || [];
    const isOwner = currentOwners.includes(userId);

    if (isOwner && currentOwners.length === 1) {
      throw new Error(
        "Impossible de retirer le dernier administrateur de l'équipe. Désignez un autre administrateur avant de poursuivre.",
      );
    }

    const data: Partial<TeamsRow> = {
      members: currentMembers.filter((id) => id !== userId),
    };
    if (isOwner) {
      data.owners = currentOwners.filter((id) => id !== userId);
    }

    // `merge: false` : une union par clé ne sait pas exprimer un retrait.
    await this.#collection.update(teamId, data, { merge: false });
    await this.#revalidateTeams(true);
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
    const rawTeam = await db.teams.get(teamId);
    if (!rawTeam) throw new Error("Équipe introuvable dans le cache local");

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

    await this.#collection.update(
      teamId,
      { owners: updatedOwners },
      { merge: false },
    );
    await this.#revalidateTeams(true);
  }

  /**
   * Départ volontaire : la règle d'update owner-only ne le permet pas, la
   * route serveur `leave-team` porte la vérification (appartenance, dernier
   * owner). L'équipe quittée est retirée du cache local puis le curseur est
   * réinitialisé — si la resynchronisation échoue, la purge locale reste
   * acquise.
   */
  async leaveTeam(teamId: string): Promise<void> {
    await pb.send("/api/enka/leave-team", {
      method: "POST",
      body: { teamId },
    });

    await db.teams.delete(teamId);

    try {
      await this.resetCursorAndSync();
    } catch (err) {
      console.error(
        "[NativeTeamsStore] Revalidation après départ échouée:",
        err,
      );
    }
  }

  async reload(): Promise<void> {
    await this.syncInitial();
  }

  // =============================================================================
  // CLEANUP
  // =============================================================================

  /**
   * Reset non destructif (tests / resync locale) : purge l'état mémoire et la
   * table Dexie SANS désabonner le bridge liveQuery — une fois désabonné
   * (destroy), le singleton ne peut plus être repeuplé. Le store reste
   * utilisable immédiatement après.
   */
  async softReset(): Promise<void> {
    this.#loading = false;
    this.#error = null;
    this.#isInitialized = false;
    this.#syncFailed = null;
    await this.#collection.clearLocal();
  }

  /**
   * Purge d'identité (ADR 0007) : vide table et curseurs SANS désabonner le
   * bridge — re-scope d'identité. Le prochain fetch repart d'un full.
   */
  async purgeLocal(): Promise<void> {
    this.#loading = false;
    this.#error = null;
    this.#isInitialized = false;
    this.#syncFailed = null;
    await this.#collection.unsubscribeAll();
    await this.#collection.clearLocal();
  }

  async destroy(): Promise<void> {
    // Unsubscribe bridge en premier pour arrêter le liveQuery Dexie ; la map
    // est vidée par nous (le bridge ne recevra plus la purge de la table).
    this.#bridge.subscription.unsubscribe();
    await this.#collection.unsubscribeAll();
    await this.#collection.clearLocal();
    this.#rows.clear();
    this.#isInitialized = false;
    this.#loading = false;
    this.#error = null;
    this.#syncFailed = null;
    console.log("[NativeTeamsStore] Store détruit");
  }

  /** Refetch full borné du périmètre équipes après une écriture. */
  async #revalidateTeams(forceFull: boolean): Promise<void> {
    const userId = globalState.userId;
    if (!userId) return;
    await this.#collection.revalidate(fetchOptions(userId), forceFull);
  }
}

export const nativeTeamsStore = new NativeTeamsStore();

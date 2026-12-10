import type { EnrichedNativeTeam } from "$lib/types/aw_native_team.d";
import type { TeamsRow } from "$lib/db-sync/aw-db";
import { SvelteMap } from "svelte/reactivity";
import { toastService } from "$lib/services/toast.service.svelte";
import {
  pb,
  db,
  captureIdentityMandate,
  deleteGuarded,
  isMandateCurrent,
  passVerdict,
  syncRegistry,
  createSyncCollection,
  bridgeToMap,
  type BridgeResult,
  type IdentityMandate,
  type PassOutcome,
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
 * Préférences d'une équipe. En PB, ces champs sont directement sur la
 * collection `teams` ; l'interface reste le contrat des payloads de création
 * et de mise à jour.
 */
export interface TeamPrefs {
  description?: string;
  city?: string;
}

/**
 * Options de fetch des équipes : seuls les noms des membres sont résolus pour
 * l'affichage. Le périmètre de lignes appartient à la règle PocketBase — le
 * filtre `members ~ {:userId}` recopié côté client n'était qu'une seconde
 * autorité, capable seulement de restreindre ce que le serveur autorise.
 */
function fetchOptions() {
  return { expand: "members" };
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
    description: raw.description || "",
    city: raw.city || "",
    created: raw.created || "",
    updated: raw.updated || "",
    members: memberArray.map((user: Record<string, any>) => ({
      id: user.id,
      userId: user.id,
      name: user.name || "",
      userEmail: user.email || "",
      roles: owners.has(user.id) ? ["owner"] : ["member"],
    })),
  };
}

/**
 * Version d'affichage d'une row `teams` : `updated` et `_rev` ne bougent pas
 * quand `expand.members` arrive (create confirmé, puis premier full) ni quand
 * un utilisateur renomme son compte. La vue dépend des noms expandus — le pont
 * doit les voir changer.
 */
function teamsRowVersion(row: TeamsRow): string {
  const members = row.expand?.members ?? [];
  return `${row.updated}|${row._rev ?? 0}|${members
    .map((member) => `${member.id}:${member.name}`)
    .join(",")}`;
}

/** Vue vide tant que `loadCache()` n'a pas armé l'observation Dexie. */
const EMPTY_TEAMS = new SvelteMap<string, TeamsRow>();

export class TeamsStore {
  /**
   * Participant ordinaire du moteur (ADR 0008) : `teams` vit dans une table
   * brute Dexie, le delta et la purge de réconciliation sont fournis par
   * `createSyncCollection`. `sessionCursor` : full de session + filet TTL.
   */
  #collection = createSyncCollection<TeamsRow>(pb, db.teams, "teams", {
    requiresIdentity: true,
    sessionCursor: true,
    // Le verdict suit l'issue de CETTE passe : abandon et skip n'écrivent
    // aucun succès ni échec pour l'identité qui les observe.
    onPassOutcome: (outcome) => this.#recordPassOutcome(outcome),
  });

  /** Vue brute observée — armée par `loadCache()`, jamais au constructeur. */
  #bridge: BridgeResult<TeamsRow> | null = $state.raw(null);
  #rows = $derived(this.#bridge?.map ?? EMPTY_TEAMS);

  // État réactif
  #loading = $state(false);
  #error = $state<string | null>(null);
  #isInitialized = $state(false);
  /** Dernière passe réseau : null avant la première, true si échouée. */
  #syncFailed = $state<boolean | null>(null);

  /** Identité reçue de la façade : le store ne lit pas la source d'identité. */
  #identityUserId: string | null = $state(null);

  #rowsList = $derived(Array.from(this.#rows.values()));
  #teamsList = $derived(this.#rowsList.map((row) => enrichTeamFromPB(row)));
  #teamsById = $derived(
    new Map(this.#teamsList.map((team) => [team.id, team])),
  );

  /** Identité courante : la garde évite de réveiller les dérivés pour rien. */
  setIdentity(userId: string | null): void {
    if (userId === this.#identityUserId) return;
    this.#identityUserId = userId;
  }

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

  /** Verdict attribué à la passe qui a émis l'issue, pas à l'identité courante. */
  #recordPassOutcome(outcome: PassOutcome): void {
    const verdict = passVerdict(outcome);
    if (verdict === "success") {
      this.#error = null;
      this.#syncFailed = false;
    } else if (verdict === "failure") {
      this.#syncFailed = true;
    }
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
   * réutiliser `error`, réservé aux pages non rendables (ADR 0009 — canal par information).
   */
  get syncFailed(): boolean | null {
    return this.#syncFailed;
  }
  get count() {
    return this.#rows.size;
  }

  // Vue dérivée de la table brute.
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
    if (!this.#identityUserId) return [];
    return this.#teamsList;
  }

  /**
   * Noms des membres d'une team pour l'affichage. Seul `name` est lisible :
   * `users.emailVisibility = false` masque l'email des autres membres.
   */
  getTeamMemberNames(teamId: string): string[] {
    const team = this.#teamsById.get(teamId);
    if (!team) return [];
    return team.members.map((member) => member.name).filter(Boolean);
  }

  // =============================================================================
  // INITIALISATION
  // =============================================================================

  /**
   * Phase 1 : armer l'observation Dexie puis déclarer le SSE. Idempotent :
   * une seconde entrée ne recrée pas le pont ; `destroy()` le rend de nouveau
   * armable. Aucun accès réseau ici.
   */
  async loadCache(): Promise<void> {
    this.#observeCache();
    // Déclaration de session depuis le chemin de données (boot/login).
    await this.setupRealtime().catch((err) =>
      console.error("[TeamsStore] Déclaration realtime échouée:", err),
    );
    if (this.#isInitialized) return;

    this.#isInitialized = true;
    console.log("[TeamsStore] Observation du cache armée");
  }

  /**
   * Arme le pont liveQuery (Dexie → SvelteMap). La version inclut les noms
   * expandus : un `expand` arrivé après le create, ou un renommage côté
   * `users`, doit rafraîchir la vue sans bump d'`updated`.
   */
  #observeCache(): void {
    if (this.#bridge) return;
    this.#bridge = bridgeToMap<TeamsRow>(() => db.teams.toArray(), {
      version: teamsRowVersion,
    });
  }

  /**
   * Phase 2 : full de session (premier chargement, loading UI).
   */
  async syncInitial(): Promise<void> {
    return this.#runWithLoading(() => this.#runRevalidation(true));
  }

  /**
   * Revalidation silencieuse : delta, avec filet full au TTL ou quand aucun
   * full de session n'a encore réussi. Les appels concurrents sont sérialisés
   * par la file du moteur (collection) : chacun exécute son fetch, dans
   * l'ordre. Rethrow pour laisser l'appelant décider du signalement.
   */
  async syncRevalidate(): Promise<void> {
    return this.#runRevalidation(false);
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
    // Hors périmètre (visiteur) : passe `skipped`, sans erreur ni verdict.
    if (!this.#identityUserId) return;

    this.#error = null;

    try {
      await this.#collection.revalidate(fetchOptions(), forceFull);
    } catch (err) {
      // L'issue `failed` porte le verdict de la passe ; aucun verdict posé ici
      // au nom de l'identité qui lit ce catch.
      console.error("[TeamsStore] SyncRevalidate error:", err);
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
    if (!this.#identityUserId) {
      return;
    }
    // Mandat de la déclaration : une livraison en file porte celui de son
    // entrée. La transition d'identité l'a armé à neuf avant publication.
    const declarationMandate = captureIdentityMandate();

    getSessionRealtime().declare({
      key: TEAMS_DECLARATION_KEY,
      topic: TEAMS_DECLARATION_TOPIC,
      onEvent: (event) => {
        // Garde de LIVRAISON de cette déclaration custom (ADR 0011) : le
        // superviseur peut encore la porter dans la fenêtre entre la
        // publication d'une autre identité et son reset. C'est le mandat
        // opaque de la barrière, pas une comparaison d'identité : une passe
        // sortante ne déclenche ni écriture ni verdict dans l'état entrant.
        if (!this.#declarationRegistered()) return;
        if (!isMandateCurrent(declarationMandate)) return;

        const payload = event as {
          action?: string;
          record?: { id?: string };
        };
        console.log(
          "[TeamsStore] ⚡️ Realtime event:",
          payload.action,
          payload.record?.id,
        );

        void this.#applyRealtimeEvent(
          payload.action,
          payload.record?.id,
          declarationMandate,
        ).catch((err) => {
          console.error("[TeamsStore] Realtime refresh error:", err);
        });
      },
    });
    console.log("[TeamsStore] déclaration SSE");
  }

  async #applyRealtimeEvent(
    action: string | undefined,
    recordId: string | undefined,
    mandate: IdentityMandate,
  ): Promise<void> {
    if (action === "delete" && recordId) {
      // Suppression locale barrée : le mandat de la livraison est revérifié
      // par la lib juste avant le delete, sans verdict d'échec.
      await deleteGuarded(db.teams, recordId, { mandate });
    }
    // create/update : refetch avec expand (noms des nouveaux membres). delete :
    // le delta ne ramène rien, la purge locale ci-dessus fait foi.
    await this.#collection.revalidate(fetchOptions());
  }

  /**
   * Initialise les 3 phases séquentiellement
   */
  async initialize(): Promise<void> {
    await this.loadCache();
    await this.syncInitial();
  }

  /**
   * Réinitialise complètement le store (vidange + rechargement), sans
   * désabonner le bridge : le singleton reste utilisable.
   */
  async hardReset(): Promise<void> {
    console.log("[TeamsStore] Hard reset...");

    await this.softReset();
    await this.initialize();

    console.log("[TeamsStore] Hard reset terminé");
  }

  // =============================================================================
  // API PUBLIQUE — LECTURES
  // =============================================================================

  async fetchTeam(teamId: string): Promise<EnrichedNativeTeam | null> {
    try {
      if (!this.#identityUserId) return null;
      await this.#collection.revalidate(fetchOptions(), true);
      return this.getTeamById(teamId) ?? null;
    } catch (err) {
      console.error(`[TeamsStore] Error fetching team ${teamId}:`, err);
      return null;
    }
  }

  /**
   * Candidats à la succession d'une équipe : ses membres moins
   * `excludeUserId`, lus dans le cache enrichi puis revalidés si l'équipe n'y
   * est pas. Une liste vide est un résultat valide (équipe mono-membre) :
   * l'appelant ne la mémorise pas comme une résolution aboutie.
   */
  async getSuccessorCandidates(
    teamId: string,
    excludeUserId: string,
  ): Promise<Array<{ userId: string; name: string }>> {
    if (!this.getTeamById(teamId)) {
      await this.fetchTeam(teamId);
    }
    // Le bridge liveQuery alimente la vue de façon asynchrone : juste après
    // `fetchTeam`, la row est en Dexie mais la vue peut encore être vide. On
    // enrichit alors la row brute, déjà écrite par la revalidation.
    const team =
      this.getTeamById(teamId) ?? (await this.#enrichFromRow(teamId));
    if (!team) return [];
    return team.members
      .filter((member) => member.userId !== excludeUserId)
      .map((member) => ({
        userId: member.userId,
        name: member.name || member.userEmail,
      }));
  }

  /** Vue enrichie depuis la row brute Dexie, sans attendre le bridge. */
  async #enrichFromRow(teamId: string): Promise<EnrichedNativeTeam | null> {
    const row = await db.teams.get(teamId);
    return row ? enrichTeamFromPB(row) : null;
  }

  // =============================================================================
  // API PUBLIQUE — ÉCRITURES (moteur)
  // =============================================================================

  async createTeam(
    name: string,
    prefs?: TeamPrefs,
    intent?: IntentKey,
  ): Promise<EnrichedNativeTeam> {
    const userId = this.#identityUserId;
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
    await this.#revalidateTeams();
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

    await this.#revalidateTeams();
  }

  /**
   * Désigne le successeur d'une équipe dont le compte est le dernier owner.
   * No-op silencieux dans les autres cas : l'audit de suppression est
   * refetché juste après et fait foi.
   */
  async transferOwnership(teamId: string, successorId: string): Promise<void> {
    const userId = this.#identityUserId;
    if (!userId) return;

    let team = await db.teams.get(teamId);
    if (!team) {
      await this.fetchTeam(teamId);
      team = await db.teams.get(teamId);
    }
    const owners = team?.owners ?? [];
    if (owners.length !== 1 || owners[0] !== userId) return;

    await this.#collection.update(teamId, { owners: [successorId] });
    await this.#revalidateTeams();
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
    await this.#revalidateTeams();

    // Toast de feedback
    const parts: string[] = [];
    if (added > 0) parts.push(`${added} membre(s) ajouté(s)`);
    if (invited > 0)
      parts.push(`${invited} invitation(s) envoyée(s) par email`);
    if (alreadyMember > 0) parts.push(`${alreadyMember} déjà membre(s)`);

    if (failed > 0) {
      console.warn(
        `[TeamsStore] Invitation partielle : ${failed} échec(s) sur ${userIds.length + emails.length}`,
      );
      toastService.warning(
        `Invitations : ${parts.join(", ")} — ${failed} échec(s)`,
      );
    } else if (parts.length > 0) {
      toastService.success(`Invitations : ${parts.join(", ")}`);
    }

    console.log(
      `[TeamsStore] inviteTeamMember: ${userIds.length} userId(s), ${emails.length} email(s) → team ${teamId}`,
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
    await this.#writeMembers(teamId, (rawTeam) => {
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
      return data;
    });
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
    await this.#writeMembers(teamId, (rawTeam) => {
      const currentOwners: string[] = rawTeam.owners || [];
      const isOwner = currentOwners.includes(userId);

      if (role === "owner") {
        return { owners: isOwner ? currentOwners : [...currentOwners, userId] };
      }
      if (isOwner && currentOwners.length === 1) {
        throw new Error(
          "Impossible de rétrograder le dernier administrateur de l'équipe. Désignez un autre administrateur avant de poursuivre.",
        );
      }
      return { owners: currentOwners.filter((id) => id !== userId) };
    });
  }

  /**
   * Écrit `members`/`owners` depuis la row brute locale, puis restaure
   * `expand`. `merge: false` : une union par clé ne sait pas exprimer un
   * retrait. Toute garde invalidante est levée par `build` avant l'écriture.
   */
  async #writeMembers(
    teamId: string,
    build: (rawTeam: TeamsRow) => Partial<TeamsRow>,
  ): Promise<void> {
    const rawTeam = await db.teams.get(teamId);
    if (!rawTeam) throw new Error("Équipe introuvable dans le cache local");

    await this.#collection.update(teamId, build(rawTeam), { merge: false });
    await this.#revalidateTeams();
  }

  /**
   * Départ volontaire : la règle d'update owner-only ne le permet pas, la
   * route serveur `leave-team` porte la vérification (appartenance, dernier
   * owner). L'équipe quittée est retirée du cache local puis le curseur est
   * réinitialisé — si la resynchronisation échoue, la purge locale reste
   * acquise.
   */
  async leaveTeam(teamId: string): Promise<void> {
    await deleteGuarded(db.teams, teamId, {
      // Le mandat est capturé avant la route serveur : une transition
      // d'identité pendant l'aller-retour abandonne la purge locale.
      before: async () => {
        await pb.send("/api/enka/leave-team", {
          method: "POST",
          body: { teamId },
        });
      },
    });

    try {
      await this.resetCursorAndSync();
    } catch (err) {
      console.error("[TeamsStore] Revalidation après départ échouée:", err);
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
    await this.#collection.clearLocal();
  }

  async destroy(): Promise<void> {
    // Unsubscribe bridge en premier pour arrêter le liveQuery Dexie ; la map
    // est abandonnée (le pont ne recevra plus la purge de la table).
    this.#bridge?.subscription.unsubscribe();
    this.#bridge = null;
    await this.#collection.unsubscribeAll();
    await this.#collection.clearLocal();
    this.#isInitialized = false;
    this.#loading = false;
    this.#error = null;
    this.#syncFailed = null;
    console.log("[TeamsStore] Store détruit");
  }

  /** Refetch full borné du périmètre équipes après une écriture. */
  async #revalidateTeams(): Promise<void> {
    if (!this.#identityUserId) return;
    await this.#collection.revalidate(fetchOptions(), true);
  }
}

export const teamsStore = new TeamsStore();

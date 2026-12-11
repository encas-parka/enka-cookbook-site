/**
 * 2-transform-data.ts — Transform Appwrite JSON → PB-ready JSON
 *
 * Reads:  scripts_dev/appwrite-export/*.json
 * Writes: scripts_dev/pb-import/*.json + scripts_dev/migration-map.json
 *
 * Key principles:
 *   - refId format: aw_${appwriteId} (deterministic, globally unique)
 *   - Relation fields contain refIds (resolved during import)
 *   - catalogRef (ADR 0022): catalog slug resolved from the exact
 *     normalized name against the versioned catalog; "" off-catalog —
 *     legacy renamed entries stay unresolved (exact identity, never
 *     fuzzy or alias), the app falls back to normalized-name matching
 *   - JSON fields preserve Appwrite format (app handles both)
 *   - No-product purchases (not expense/deleted) are skipped and reported in
 *     pb-import/skipped-purchases.json; a positive price becomes an autonomous
 *     expense (invoiceId null) with an explicit note
 *   - Validation report with warnings/errors
 *
 * Usage:
 *   bun run scripts_dev/2-transform-data.ts
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { join } from "path";
import { randomBytes } from "crypto";
import { emitVerdicts, VERDICT_CATEGORY } from "./verdicts-file.ts";
import { MATERIEL_CATALOG } from "../svelte-app/src/lib/constants/materiel-catalog.ts";
import {
  buildCatalogIndex,
  resolveCatalogEntryByName,
} from "../svelte-app/src/lib/utils/materiel-catalog-graph.ts";

// --- Config ---
const EXPORT_DIR = join(import.meta.dir, "appwrite-export");
const IMPORT_DIR = join(import.meta.dir, "pb-import");
const MAP_FILE = join(import.meta.dir, "migration-map.json");

// --- Types ---
type UserMap = Record<
  string,
  { refId: string; email: string; name: string; eventLabels: string[] }
>;
type TeamMap = Record<string, { refId: string; name: string }>;
type EventMap = Record<string, { refId: string; name: string }>;
type GenericMap = Record<string, { refId: string; [k: string]: any }>;

// --- Helpers ---
const warnings: string[] = [];
const errors: string[] = [];
const orphanTracker = new Map<
  string,
  { products: number; purchases: number; event_materiel: number }
>();
// Stable warn categories — every warn belongs to one, counted for the recap
// table (the categories are report-only: the verdicts/validate side owns the
// source→PB count gaps).
const warnCategories = new Map<string, number>();

function categorize(category: string, n = 1): void {
  warnCategories.set(category, (warnCategories.get(category) ?? 0) + n);
}

function trackOrphan(
  eventId: string,
  collection: "products" | "purchases" | "event_materiel",
) {
  if (!orphanTracker.has(eventId)) {
    orphanTracker.set(eventId, {
      products: 0,
      purchases: 0,
      event_materiel: 0,
    });
  }
  orphanTracker.get(eventId)![collection]++;
}

function warn(msg: string, category?: string) {
  warnings.push(msg);
  if (category) categorize(category);
  console.log(`   ⚠️  ${msg}`);
}

function error(msg: string) {
  errors.push(msg);
  console.log(`   ❌ ${msg}`);
}

function loadExport(name: string): any {
  const path = join(EXPORT_DIR, `${name}.json`);
  if (!existsSync(path)) {
    throw new Error(
      `Export file not found: ${path}. Run 1-export-appwrite.ts first.`,
    );
  }
  return JSON.parse(readFileSync(path, "utf-8"));
}

function saveImport(name: string, records: any[]): void {
  writeFileSync(
    join(IMPORT_DIR, `${name}.json`),
    JSON.stringify(records, null, 2) + "\n",
  );
}

function generatePassword(): string {
  return randomBytes(32).toString("hex");
}

/** Slug catalogue d'un nom par identité normalisée exacte (ADR 0022) — "" hors catalogue, comme aux stores. */
const catalogIndex = buildCatalogIndex(MATERIEL_CATALOG);
function catalogSlugForName(name: string | null | undefined): string {
  return resolveCatalogEntryByName(name, catalogIndex)?.slug ?? "";
}

/** Extract event IDs from Appwrite labels (20-char hex strings, excluding "owner", "admin") */
function filterEventLabels(labels: string[]): string[] {
  return (labels || []).filter(
    (l: string) => l.length === 20 && /^[0-9a-f]{20}$/.test(l),
  );
}

/** Parse string-encoded JSON array items into actual objects.
 *  Appwrite stores JSON fields as arrays of strings like ["{\"id\":\"x\"}", ...].
 *  PB expects actual objects: [{"id":"x"}, ...].
 *  Returns parsed objects with refId remapping applied. */
function remapContributors(contributors: string[], userMap: UserMap): any[] {
  return (contributors || []).map((cStr) => {
    try {
      const c = typeof cStr === "string" ? JSON.parse(cStr) : cStr;
      if (!c || typeof c !== "object") return c;
      if (c.id && userMap[c.id]) c.id = userMap[c.id].refId;
      // L'email ne sert qu'au matching runtime des invitations en attente
      // (`join-event`) : l'import le retire de toute entrée, rattachée ou
      // non (purge d'identité, ADR 0014).
      if ("email" in c) delete c.email;
      // L'export Appwrite met parfois un email dans `name` plutôt que dans la clé dédiée :
      // résolu en nom d'affichage, sinon retiré (le RSVP reste via `id`).
      if (typeof c.name === "string") {
        const resolved = resolveWhoName(c.name, userMap);
        if (resolved) c.name = resolved;
        else delete c.name;
      }
      return c; // Return object, not string!
    } catch {
      return cStr;
    }
  });
}

/** Parse todos strings → objects, remap assignedTo user IDs */
function remapTodos(todos: string[], userMap: UserMap): any[] {
  return (todos || []).map((tStr) => {
    try {
      const t = typeof tStr === "string" ? JSON.parse(tStr) : tStr;
      if (t.assignedTo && Array.isArray(t.assignedTo)) {
        t.assignedTo = t.assignedTo
          .map((uid: string) => userMap[uid]?.refId || null)
          .filter(Boolean);
      }
      return t; // Return object, not string!
    } catch {
      return tStr;
    }
  });
}

/** taskOn est un enum conceptuel dans le JSON (`beforeEvent`/`onEvent`/
 *  `afterEvent`), pas une date : la collection le déclare désormais en
 *  select. Toute autre valeur archive est ramenée à null (idempotent). */
const TASK_ON_VALUES = new Set(["beforeEvent", "onEvent", "afterEvent"]);
function mapTaskOn(
  value: unknown,
): "beforeEvent" | "onEvent" | "afterEvent" | null {
  return typeof value === "string" && TASK_ON_VALUES.has(value)
    ? (value as "beforeEvent" | "onEvent" | "afterEvent")
    : null;
}

/** Parse string-encoded JSON array items into actual objects */
function parseJsonArray(items: any[]): any[] {
  return (items || []).map((item) => {
    if (typeof item === "string") {
      try {
        return JSON.parse(item);
      } catch {
        return item;
      }
    }
    return item;
  });
}

/** Resolve a relation — returns refId or null */
function resolveRelation(
  appwriteId: string | null | undefined,
  map: Record<string, { refId: string }>,
  fieldName: string,
  required: boolean,
  context: string,
  category?: string,
): string | null {
  if (!appwriteId) return null;
  const mapped = map[appwriteId];
  if (!mapped) {
    const msg = `${context}: ${fieldName}="${appwriteId}" not found in mapping`;
    if (required) error(msg);
    else warn(msg, category);
    return null;
  }
  return mapped.refId;
}

/** Find the userMap entry by email (source index, exact match) */
function findUserRecordByEmail(
  email: string | null | undefined,
  userMap: UserMap,
): UserMap[string] | null {
  if (!email || typeof email !== "string") return null;
  for (const u of Object.values(userMap)) {
    if (u.email === email) return u;
  }
  return null;
}

/** Find user by email */
function findUserByEmail(
  email: string | null | undefined,
  userMap: UserMap,
): string | null {
  const user = findUserRecordByEmail(email, userMap);
  return user ? user.refId : null;
}

/** Resolve an email to the account display name (names survive deletions, emails do not) */
function findUserNameByEmail(
  email: string | null | undefined,
  userMap: UserMap,
): string | null {
  const user = findUserRecordByEmail(email, userMap);
  return user ? user.name || null : null;
}

/** Free-text `who` snapshot: an email becomes the account name (unknown email drops out),
 *  a value that is not an email (already a name) is kept as-is. */
function resolveWhoName(
  value: string | null | undefined,
  userMap: UserMap,
): string | null {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!trimmed.includes("@")) return trimmed;
  return findUserNameByEmail(trimmed, userMap);
}

/** `products.who` array form: resolve every entry, drop unknown emails */
function resolveWhoArray(value: unknown, userMap: UserMap): string[] | null {
  const entries = Array.isArray(value) ? value : [];
  const resolved: string[] = [];
  for (const entry of entries) {
    const name = resolveWhoName(
      typeof entry === "string" ? entry : null,
      userMap,
    );
    if (name) resolved.push(name);
  }
  return resolved.length > 0 ? resolved : null;
}

/** Find user by email, or by display name (case-insensitive) — for free-text author fields (updatedBy) */
function findUserByEmailOrName(
  value: string | null | undefined,
  userMap: UserMap,
): string | null {
  const byEmail = findUserByEmail(value, userMap);
  if (byEmail) return byEmail;
  if (!value || typeof value !== "string") return null;
  const lower = value.trim().toLowerCase();
  if (!lower) return null;
  for (const u of Object.values(userMap)) {
    if (u.name && u.name.toLowerCase() === lower) return u.refId;
  }
  return null;
}

// --- Main ---

function main() {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`🔄 2-transform-data.ts — Transform Appwrite → PB-ready JSON`);
  console.log(`${"=".repeat(60)}\n`);

  mkdirSync(IMPORT_DIR, { recursive: true });

  const migrationMap: {
    _meta: { createdAt: string; source: string };
    users: UserMap;
    teams: TeamMap;
    events: EventMap;
    products: GenericMap;
    purchases: GenericMap;
    materiel: GenericMap;
    event_materiel: GenericMap;
    materiel_loan: GenericMap;
    teamdocs: GenericMap;
    event_todos: GenericMap;
    share_links: GenericMap;
    // NOTE: locks are NOT migrated — users will be disconnected post-migration anyway
  } = {
    _meta: { createdAt: new Date().toISOString(), source: "unknown" },
    users: {},
    teams: {},
    events: {},
    products: {},
    purchases: {},
    materiel: {},
    event_materiel: {},
    materiel_loan: {},
    teamdocs: {},
    event_todos: {},
    share_links: {},
  };

  // NOTE: recipes are NOT transformed here — use migrate-recipes.ts (Hugo markdown source)

  // Load all exports
  const usersExport = loadExport("users");
  const teamsExport = loadExport("teams");
  const eventsExport = loadExport("events");
  const productsExport = loadExport("products");
  const purchasesExport = loadExport("purchases");
  const materielExport = loadExport("materiel");
  const eventMaterielExport = loadExport("event_materiel");
  const materielLoanExport = loadExport("materiel_loan");
  const teamdocsExport = loadExport("teamdocs");
  const eventTodosExport = loadExport("event_todos");
  const shareLinksExport = loadExport("share_links");
  // NOTE: locks export is intentionally NOT loaded — not migrated

  // Set source from export metadata
  if (usersExport._meta?.source)
    migrationMap._meta.source = usersExport._meta.source;

  // =========================================================================
  // 1. USERS
  // =========================================================================
  console.log("🔄 Transforming users...");
  const pbUsers: any[] = [];

  for (const awUser of usersExport.users) {
    const appwriteId = awUser.$id;
    const refId = `aw_${appwriteId}`;

    // Map $createdAt → created, $updatedAt → updated
    const created = awUser.$createdAt || null;
    const updated = awUser.$updatedAt || null;

    const email = awUser.email;
    const name = awUser.name || email.split("@")[0];
    const verified = awUser.emailVerification || false;
    const eventLabels = filterEventLabels(awUser.labels || []);
    const password = generatePassword();

    migrationMap.users[appwriteId] = { refId, email, name, eventLabels };

    pbUsers.push({
      email,
      name,
      password,
      passwordConfirm: password,
      verified,
      // Compte migré : le mot de passe aléatoire ci-dessus est inconnu de
      // l'utilisateur. Le marqueur invite à en définir un (reset) et n'est
      // jamais réécrit par un rejeu `--upsert` (cf. 3-import-pb.ts).
      passwordResetRequired: true,
      created, // Mapped from $createdAt
      updated, // Mapped from $updatedAt
      _refId: refId,
      _appwriteId: appwriteId,
    });
  }
  saveImport("users", pbUsers);
  console.log(`   ✅ ${pbUsers.length} users transformed\n`);

  const userMap = migrationMap.users;

  // =========================================================================
  // 2. TEAMS (native + orphan)
  // =========================================================================
  console.log("🔄 Transforming teams...");
  const pbTeams: any[] = [];

  // Native teams
  for (const team of teamsExport.teams) {
    const appwriteId = team.$id;
    const refId = `aw_${appwriteId}`;

    // Map $createdAt → created, $updatedAt → updated
    const created = team.$createdAt || null;
    const updated = team.$updatedAt || null;

    const members: string[] = [];
    // owners = refIds des membres dont le membership Appwrite porte "owner".
    // Construits dans la même boucle que members, avec le même filtre userMap :
    // owners ⊆ members par construction. Les refIds sont résolus en ids PB par
    // 3-import-pb.ts (RELATION_FIELDS.teams).
    const owners: string[] = [];

    for (const m of team._memberships || []) {
      if (userMap[m.userId]) {
        const memberRef = userMap[m.userId].refId;
        members.push(memberRef);
        if ((m.roles || []).includes("owner")) {
          owners.push(memberRef);
        }
      } else {
        warn(
          `Team "${team.name}": member userId="${m.userId}" not found in user map`,
          "teams.memberUnknown",
        );
      }
    }

    // Une équipe non vide sans owner viole l'invariant d'import (le schéma PB
    // ne l'impose pas) : la source a perdu ses rôles owner, validate-migration
    // refusera l'équipe. Signalé ici pour identifier la source avant import.
    if (members.length > 0 && owners.length === 0) {
      warn(
        `Team "${team.name}": ${members.length} member(s) but no owner after userMap filtering`,
        "teams.ownerless",
      );
    }

    migrationMap.teams[appwriteId] = { refId, name: team.name };
    pbTeams.push({
      name: team.name,
      description: team.prefs?.description || null,
      city: team.prefs?.city || null,
      isPublic: team.prefs?.isPublic === true,
      members: members.length > 0 ? members : null,
      owners: owners.length > 0 ? owners : null,
      created, // Mappé depuis $createdAt
      updated, // Mappé depuis $updatedAt
      _refId: refId,
      _appwriteId: appwriteId,
    });
  }

  // Detect orphan teams from events
  const knownTeamIds = new Set(teamsExport.teams.map((t: any) => t.$id));
  const orphanTeamIds = new Set<string>();

  for (const event of eventsExport.rows) {
    for (const tid of event.teamsId || []) {
      if (!knownTeamIds.has(tid)) orphanTeamIds.add(tid);
    }
  }

  // Resolve orphan names
  const orphanNames: Record<string, string> = {};
  for (const event of eventsExport.rows) {
    const teamsId: string[] = event.teamsId || [];
    const teams: string[] = event.teams || [];
    if (teamsId.length === teams.length) {
      for (let i = 0; i < teamsId.length; i++) {
        if (orphanTeamIds.has(teamsId[i]) && !orphanNames[teamsId[i]]) {
          orphanNames[teamsId[i]] = teams[i];
        }
      }
    }
  }
  // Also check teamdocs
  for (const doc of teamdocsExport.rows) {
    if (
      doc.teamId &&
      orphanTeamIds.has(doc.teamId) &&
      !orphanNames[doc.teamId] &&
      doc.teamName
    ) {
      orphanNames[doc.teamId] = doc.teamName;
    }
  }

  let orphanCount = 0;
  for (const tid of orphanTeamIds) {
    const name = orphanNames[tid] || `orphan_${tid.slice(0, 8)}`;
    const refId = `aw_${tid}`;
    // Orphan teams: no $createdAt/$updatedAt from Appwrite
    const created = null;
    const updated = null;

    migrationMap.teams[tid] = { refId, name };
    pbTeams.push({
      name,
      description: null,
      city: null,
      isPublic: false,
      members: null,
      owners: null, // teams orphelines : aucun membership exporté
      created, // Pas de donnée Appwrite pour les orphans
      updated, // Pas de donnée Appwrite pour les orphans
      _refId: refId,
      _appwriteId: tid,
      _orphan: true,
    });
    orphanCount++;
  }

  saveImport("teams", pbTeams);
  const nativeCount = teamsExport.teams.length;
  console.log(
    `   ✅ ${pbTeams.length} teams (${nativeCount} native + ${orphanCount} orphan)\n`,
  );

  const teamMap = migrationMap.teams;

  // =========================================================================
  // 3. MATERIEL (before events — needed for event_materiel refs)
  // =========================================================================
  console.log("🔄 Transforming materiel...");
  const pbMateriel: any[] = [];
  let matSkipped = 0;
  let matCatalogResolved = 0;

  for (const awMat of materielExport.rows) {
    const appwriteId = awMat.$id;
    const refId = `aw_${appwriteId}`;

    // Map $createdAt → created, $updatedAt → updated
    const created = awMat.$createdAt || null;
    const updated = awMat.$updatedAt || null;

    // Parse owner JSON → extract teamId + ownerUser
    let ownerRaw: any = awMat.owner || null;
    let ownerUser: string | null = null;
    let teamId: string | null = null;

    try {
      const owner =
        typeof ownerRaw === "string" ? JSON.parse(ownerRaw) : ownerRaw;
      if (owner?.teamId) {
        teamId = resolveRelation(
          owner.teamId,
          teamMap,
          "teamId",
          false,
          `Materiel "${awMat.name}"`,
          "materiel.relation.teamId",
        );
      }
      if (owner?.userId) {
        ownerUser = resolveRelation(
          owner.userId,
          userMap,
          "ownerUser",
          false,
          `Materiel "${awMat.name}"`,
          "materiel.relation.ownerUser",
        );
      }
    } catch {
      warn(
        `Materiel "${awMat.name}": owner JSON parse failed`,
        "materiel.ownerJsonParse",
      );
    }

    // shareableWith → remap team IDs
    const shareableWith = (awMat.shareableWith || [])
      .map((tid: string) =>
        resolveRelation(
          tid,
          teamMap,
          "shareableWith",
          false,
          `Materiel "${awMat.name}"`,
          "materiel.relation.shareableWith",
        ),
      )
      .filter(Boolean);

    // storeIn → self-ref (remap materiel ID)
    const storeIn = resolveRelation(
      awMat.storeIn,
      migrationMap.materiel,
      "storeIn",
      false,
      `Materiel "${awMat.name}"`,
      "materiel.relation.storeIn",
    );

    migrationMap.materiel[appwriteId] = { refId, name: awMat.name };

    // Backfill conservateur du modèle de stock (ADR 0003), lu depuis le
    // statut hérité Appwrite : « à réparer » met tout l'item en réparation,
    // « perdu » vide la quantité. Le statut lui-même n'est pas copié — le
    // schéma cible ne le connaît plus.
    const repairQuantity =
      awMat.status === "torepair" ? (awMat.quantity ?? 0) : 0;
    const quantity = awMat.status === "lost" ? 0 : (awMat.quantity ?? null);

    const catalogRef = catalogSlugForName(awMat.name);
    if (catalogRef) matCatalogResolved++;

    pbMateriel.push({
      name: awMat.name,
      catalogRef,
      type: awMat.type || null,
      description: awMat.description || null,
      ownerUser,
      teamId,
      deleted: awMat.deleted || false,
      createdBy: null, // Not in Appwrite
      quantity,
      repairQuantity,
      location: awMat.location || null,
      shareableWith: shareableWith.length > 0 ? shareableWith : null,
      storeIn,
      isStorage: awMat.isStorage || false,
      created, // Mapped from $createdAt
      updated, // Mapped from $updatedAt
      _refId: refId,
      _appwriteId: appwriteId,
    });
  }
  saveImport("materiel", pbMateriel);
  console.log(
    `   ✅ ${pbMateriel.length} materiel items transformed${matSkipped ? `, ${matSkipped} skipped` : ""} (${matCatalogResolved} catalogRef resolved)\n`,
  );

  const materielMap = migrationMap.materiel;

  // =========================================================================
  // 4. EVENTS
  // =========================================================================
  console.log("🔄 Transforming events...");
  const pbEvents: any[] = [];
  const pbEventTodos: any[] = [];
  let eventLabelsExtracted = 0;

  // Build guestEmails lookup: eventId → user emails
  const guestEmailsLookup = new Map<string, string[]>();
  let orphanLabelCount = 0;
  const orphanLabelEventIds = new Set<string>();
  let embeddedTodoParseErrors = 0;
  for (const [_awId, userData] of Object.entries(userMap)) {
    for (const eventId of userData.eventLabels) {
      if (!guestEmailsLookup.has(eventId)) guestEmailsLookup.set(eventId, []);
      guestEmailsLookup.get(eventId)!.push(userData.email);
      // Track orphan labels (eventIds that don't correspond to any exported event)
      if (!eventsExport.rows.some((e: any) => e.$id === eventId)) {
        orphanLabelEventIds.add(eventId);
        orphanLabelCount++;
      }
    }
  }
  if (orphanLabelEventIds.size > 0) {
    warn(
      `Orphan labels: ${orphanLabelCount} user labels reference ${orphanLabelEventIds.size} deleted events: ${[...orphanLabelEventIds].slice(0, 5).join(", ")}${orphanLabelEventIds.size > 5 ? " ..." : ""}`,
    );
    warn(
      `  These labels will be ignored — guestUsers only populated for existing events`,
    );
    categorize("events.orphanLabels", orphanLabelCount);
  }

  for (const awEvent of eventsExport.rows) {
    const appwriteId = awEvent.$id;
    const refId = `aw_${appwriteId}`;
    const guestEmails = guestEmailsLookup.get(appwriteId) || [];
    if (guestEmails.length > 0) eventLabelsExtracted++;

    // Map $createdAt → created, $updatedAt → updated
    const created = awEvent.$createdAt || null;
    const updated = awEvent.$updatedAt || null;

    // teamsId → PB team refIds
    const pbTeamIds = (awEvent.teamsId || [])
      .map((tid: string) =>
        resolveRelation(
          tid,
          teamMap,
          "teamsId",
          false,
          `Event "${awEvent.name}"`,
          "events.relation.teamsId",
        ),
      )
      .filter(Boolean);

    // createdBy
    const createdBy = resolveRelation(
      awEvent.createdBy,
      userMap,
      "createdBy",
      false,
      `Event "${awEvent.name}"`,
      "events.relation.createdBy",
    );

    // contributors (remap user IDs inside JSON strings)
    const contributors = remapContributors(awEvent.contributors || [], userMap);

    // todos (remap user IDs inside JSON strings, keep embedded in event)
    const remappedTodos = remapTodos(awEvent.todos || [], userMap);

    // Build guestUsers: match guest emails extracted from labels → known
    // registered users. Relation resolved during import (IDs only, safe
    // with ~ operator)
    const guestUsers = guestEmails
      .map((email) => findUserByEmail(email, userMap))
      .filter((id): id is string => id !== null);

    migrationMap.events[appwriteId] = { refId, name: awEvent.name };

    pbEvents.push({
      name: awEvent.name,
      status: awEvent.status || "proposition",
      dateStart: awEvent.dateStart || null,
      dateEnd: awEvent.dateEnd || null,
      location: awEvent.location || null,
      createdBy,
      teams: pbTeamIds.length > 0 ? pbTeamIds : null,
      guestUsers: guestUsers.length > 0 ? guestUsers : null,
      contributors: contributors.length > 0 ? contributors : null,
      meals: awEvent.meals ? parseJsonArray(awEvent.meals) : null,
      date: awEvent.allDates || null,
      todos: remappedTodos.length > 0 ? remappedTodos : null,
      created, // Mapped from $createdAt
      updated, // Mapped from $updatedAt
      _refId: refId,
      _appwriteId: appwriteId,
    });

    // Extract embedded todos → event_todos records
    for (const tStr of awEvent.todos || []) {
      try {
        const t = JSON.parse(tStr);
        // assignedTo est une relation multi (maxSelect 99) : conserver tous
        // les assignés résolus, pas seulement le premier.
        const assignedTo: string[] = [];
        if (t.assignedTo && Array.isArray(t.assignedTo)) {
          for (const uid of t.assignedTo) {
            const mapped = userMap[uid]?.refId;
            if (mapped) assignedTo.push(mapped);
          }
        }

        const todoRefId = `aw_todo_emb_${appwriteId}_${pbEventTodos.length}`;
        migrationMap.event_todos[`emb_${appwriteId}_${pbEventTodos.length}`] = {
          refId: todoRefId,
          task: t.taskName,
        };

        pbEventTodos.push({
          eventId: refId,
          task: t.taskName || "Untitled",
          taskDescription: t.taskDescription || null,
          priority: t.priority || "medium",
          status: t.status || "todo",
          assignedTo: assignedTo.length > 0 ? assignedTo : null,
          requiredPeopleNb: t.requiredPeopleNb || null,
          dueDate: t.dueDate || null,
          taskOn: mapTaskOn(t.taskOn),
          locked: false,
          _refId: todoRefId,
          _source: "embedded",
          _sourceEvent: awEvent.name,
        });
      } catch {
        // Malformed todo strings never become records — validate's expected
        // count uses the same parseable-only definition (countParseableTodos).
        embeddedTodoParseErrors++;
      }
    }
  }

  if (embeddedTodoParseErrors > 0) {
    warn(
      `${embeddedTodoParseErrors} embedded todos failed to parse — dropped (validate excludes them from the expected count too)`,
      "events.embeddedTodoParseError",
    );
  }

  saveImport("events", pbEvents);
  console.log(
    `   ✅ ${pbEvents.length} events, guestUsers peuplés pour ${eventLabelsExtracted}/${pbEvents.length}\n`,
  );

  const eventMap = migrationMap.events;

  // =========================================================================
  // 5. PRODUCTS
  // =========================================================================
  console.log("🔄 Transforming products...");
  const pbProducts: any[] = [];
  let prodSkipped = 0;
  let updatedByTotal = 0;
  let updatedByResolved = 0;

  for (const awProd of productsExport.rows) {
    const appwriteId = awProd.$id;
    const refId = `aw_${appwriteId}`;

    // Map $createdAt → created, $updatedAt → updated
    const created = awProd.$createdAt || null;
    const updated = awProd.$updatedAt || null;

    if (!eventMap[awProd.mainId]) {
      trackOrphan(awProd.mainId, "products");
      prodSkipped++;
      continue;
    }
    const eventId = eventMap[awProd.mainId].refId;

    // updatedBy: Appwrite stores emails AND display names here — resolve by email, then by name (case-insensitive)
    const updatedBy = findUserByEmailOrName(awProd.updatedBy, userMap);
    if (awProd.updatedBy) {
      updatedByTotal++;
      if (updatedBy) updatedByResolved++;
      else
        warn(
          `Product "${awProd.productName}": updatedBy "${awProd.updatedBy}" not found in user map (email or name)`,
          "products.updatedByUnknown",
        );
    }

    // mergedInto: product ID → self-ref (will be resolved later)
    // For now, store as null — it's a rare case
    const mergedInto = resolveRelation(
      awProd.mergedInto,
      migrationMap.products,
      "mergedInto",
      false,
      `Product "${awProd.productName}"`,
      "products.relation.mergedInto",
    );

    migrationMap.products[appwriteId] = {
      refId,
      productName: awProd.productName,
    };

    pbProducts.push({
      eventId,
      ingredientRef: awProd.productHugoUuid || null,
      productName: awProd.productName || null,
      productType: awProd.productType || null,
      pF: awProd.pF || false,
      pS: awProd.pS || false,
      store: awProd.store || null,
      specs: awProd.specs || null,
      status: awProd.status || null,
      deleted: awProd.deleted || false,
      stockReel: awProd.stockReel || null,
      who: resolveWhoArray(awProd.who, userMap),
      previousNames: awProd.previousNames || null,
      isMerged: awProd.isMerged || false,
      mergedFrom: awProd.mergedFrom || null,
      mergeDate: awProd.mergeDate || null,
      mergeReason: awProd.mergeReason || null,
      mergedInto,
      isSynced: awProd.isSynced || false,
      totalNeededOverride: awProd.totalNeededOverride || null,
      updatedBy,
      created, // Mapped from $createdAt
      updated, // Mapped from $updatedAt
      _refId: refId,
      _appwriteId: appwriteId,
    });
  }
  // --- Dedup (eventId, productName) ---------------------------------------
  // The unique index on (eventId, productName) rejects duplicates at import,
  // and the export carries historical double creations (manual re-creates,
  // same user, minutes apart). Collapse each duplicate group to ONE survivor
  // row and repoint every dropped row's migration-map entry at it, so purchase
  // relations resolve to the survivor during import — purchases are kept
  // one-for-one, nothing is lost, only the name-bearer row is.
  // Survivor: the row carrying the recipe-linked ingredientRef when exactly
  // one does (the recipe need points at it; a manual twin is pure redundancy
  // and its purchases remap); otherwise the row attached to the most
  // non-deleted purchases; ties go to the oldest row, then the lowest
  // Appwrite id for determinism.
  const livePurchasesByProduct = new Map<string, number>();
  for (const awPurch of purchasesExport.rows) {
    if (awPurch.deleted) continue;
    for (const pid of awPurch.products || []) {
      livePurchasesByProduct.set(
        pid,
        (livePurchasesByProduct.get(pid) ?? 0) + 1,
      );
    }
  }

  const eventNameByRefId = new Map(
    Object.values(eventMap).map((e) => [e.refId, e.name]),
  );
  const dedupGroups = new Map<string, any[]>();
  for (const p of pbProducts) {
    if (!p.productName) continue;
    const key = `${p.eventId}||${p.productName}`;
    const group = dedupGroups.get(key);
    if (group) group.push(p);
    else dedupGroups.set(key, [p]);
  }

  const dedupedProducts: any[] = [];
  let dedupDropped = 0;
  let dedupRemappedPurchases = 0;
  for (const group of dedupGroups.values()) {
    if (group.length === 1) {
      dedupedProducts.push(group[0]);
      continue;
    }
    const withRef = group.filter((p) => p.ingredientRef);
    const survivor =
      withRef.length === 1
        ? withRef[0]
        : [...group].sort(
            (a, b) =>
              (livePurchasesByProduct.get(b._appwriteId) ?? 0) -
                (livePurchasesByProduct.get(a._appwriteId) ?? 0) ||
              String(a.created ?? "").localeCompare(String(b.created ?? "")) ||
              String(a._appwriteId).localeCompare(String(b._appwriteId)),
          )[0];
    dedupedProducts.push(survivor);
    const evName = eventNameByRefId.get(survivor.eventId) ?? survivor.eventId;
    for (const loser of group) {
      if (loser === survivor) continue;
      dedupDropped++;
      const loserPurchases = livePurchasesByProduct.get(loser._appwriteId) ?? 0;
      dedupRemappedPurchases += loserPurchases;
      migrationMap.products[loser._appwriteId] =
        migrationMap.products[survivor._appwriteId];
      warn(
        `Product "${survivor.productName}" (event "${evName}"): duplicate (event, name) — ${loser._appwriteId} dropped, ${survivor._appwriteId} survives (${loserPurchases} purchase(s) remapped)`,
        "products.dedup",
      );
    }
  }

  saveImport("products", dedupedProducts);
  console.log(
    `   ✅ ${dedupedProducts.length} products transformed${prodSkipped ? `, ${prodSkipped} skipped (missing eventId)` : ""}` +
      `${dedupDropped ? `, ${dedupDropped} duplicates (event, name) dropped (${dedupRemappedPurchases} purchase(s) remapped)` : ""}`,
  );
  console.log(
    `   📊 updatedBy resolved: ${updatedByResolved}/${updatedByTotal} non-empty\n`,
  );

  const productMap = migrationMap.products;

  // =========================================================================
  // 6. PURCHASES
  // =========================================================================
  console.log("🔄 Transforming purchases...");
  const pbPurchases: any[] = [];
  let purchSkipped = 0;
  let purchSkippedNoProduct = 0;
  let purchConvertedToExpense = 0;
  const skippedPurchases: any[] = [];

  for (const awPurch of purchasesExport.rows) {
    const appwriteId = awPurch.$id;
    const refId = `aw_${appwriteId}`;

    // Map $createdAt → created, $updatedAt → updated
    const created = awPurch.$createdAt || null;
    const updated = awPurch.$updatedAt || null;

    if (!eventMap[awPurch.mainId]) {
      trackOrphan(awPurch.mainId, "purchases");
      purchSkipped++;
      continue;
    }
    const eventId = eventMap[awPurch.mainId].refId;
    const eventName = eventNameByRefId.get(eventId) ?? null;

    const createdBy = resolveRelation(
      awPurch.createdBy,
      userMap,
      "createdBy",
      false,
      `Purchase ${appwriteId}`,
      "purchases.relation.createdBy",
    );

    // products: array of Appwrite product $id → refIds. Les ids non résolus
    // sont conservés pour le rapport : c'est la seule trace du produit perdu.
    const danglingProducts: string[] = [];
    const products = (awPurch.products || [])
      .map((pid: string) => {
        const resolved = resolveRelation(
          pid,
          productMap,
          "products",
          false,
          `Purchase ${appwriteId}`,
          "purchases.relation.products",
        );
        if (!resolved) danglingProducts.push(pid);
        return resolved;
      })
      .filter(Boolean);

    const status = awPurch.status || null;
    const isProductLine = status !== "expense" && status !== "deleted";
    if (products.length === 0 && isProductLine) {
      const report = {
        action: "skipped",
        reason: "no-resolvable-product",
        appwriteId,
        refId,
        eventId,
        eventName,
        status,
        deleted: awPurch.deleted || false,
        invoiceId: awPurch.invoiceId || null,
        invoiceTotal: awPurch.invoiceTotal ?? null,
        price: awPurch.price ?? null,
        quantity: awPurch.quantity ?? 0,
        unit: awPurch.unit || "",
        who: resolveWhoName(awPurch.who, userMap),
        store: awPurch.store || null,
        notes: awPurch.notes || null,
        orderDate: awPurch.orderDate || null,
        deliveryDate: awPurch.deliveryDate || null,
        createdBy,
        created,
        updated,
        sourceProducts: awPurch.products || [],
        danglingProducts,
      };

      if (Number(awPurch.price ?? 0) > 0) {
        // Un prix positif sans produit : le montant ne doit pas disparaître.
        // Expense autonome (invoiceId null) pour ne pas doubler une facture
        // déjà portée par sa ligne expense.
        purchConvertedToExpense++;
        skippedPurchases.push({
          ...report,
          action: "converted-to-expense",
          reason: "no-resolvable-product-price-defined",
        });
        pbPurchases.push({
          eventId,
          unit: awPurch.unit || "",
          quantity: awPurch.quantity ?? 0,
          notes: awPurch.notes
            ? `${awPurch.notes} — erreur: produit introuvable`
            : "erreur: produit introuvable",
          price: awPurch.price,
          who: resolveWhoName(awPurch.who, userMap),
          createdBy,
          created,
          updated,
          orderDate: awPurch.orderDate || null,
          deliveryDate: awPurch.deliveryDate || null,
          invoiceId: null,
          invoiceTotal: null,
          products: null,
          status: "expense",
          store: awPurch.store || null,
          deleted: awPurch.deleted || false,
          _refId: refId,
          _appwriteId: appwriteId,
        });
        migrationMap.purchases[appwriteId] = { refId };
        continue;
      }

      purchSkippedNoProduct++;
      skippedPurchases.push(report);
      continue;
    }

    migrationMap.purchases[appwriteId] = { refId };

    pbPurchases.push({
      eventId,
      unit: awPurch.unit || "",
      quantity: awPurch.quantity ?? 0,
      notes: awPurch.notes || null,
      price: awPurch.price ?? null,
      who: resolveWhoName(awPurch.who, userMap),
      createdBy,
      created, // Mappé depuis $createdAt
      updated, // Mappé depuis $updatedAt
      orderDate: awPurch.orderDate || null,
      deliveryDate: awPurch.deliveryDate || null,
      invoiceId: awPurch.invoiceId || null,
      invoiceTotal: awPurch.invoiceTotal ?? null,
      products: products.length > 0 ? products : null,
      status,
      store: awPurch.store || null,
      deleted: awPurch.deleted || false,
      _refId: refId,
      _appwriteId: appwriteId,
    });
  }
  saveImport("purchases", pbPurchases);
  saveImport("skipped-purchases", skippedPurchases);
  if (purchSkippedNoProduct > 0) {
    categorize("purchases.skipped-no-product", purchSkippedNoProduct);
  }
  if (purchConvertedToExpense > 0) {
    categorize("purchases.converted-to-expense", purchConvertedToExpense);
  }
  const purchaseSummaryParts = [
    purchSkipped ? `${purchSkipped} skipped (orphan eventId)` : "",
    purchSkippedNoProduct
      ? `${purchSkippedNoProduct} skipped (no product)`
      : "",
    purchConvertedToExpense
      ? `${purchConvertedToExpense} converted to expense (no product, price > 0)`
      : "",
  ].filter(Boolean);
  console.log(
    `   ✅ ${pbPurchases.length} purchases transformed${purchaseSummaryParts.length ? `, ${purchaseSummaryParts.join(", ")}` : ""}\n`,
  );
  if (purchSkippedNoProduct + purchConvertedToExpense > 0) {
    console.log(
      `   📄 ${purchSkippedNoProduct + purchConvertedToExpense} purchase(s) without resolvable product → ${join(IMPORT_DIR, "skipped-purchases.json")}\n`,
    );
  }

  // =========================================================================
  // 7. MATERIEL LOAN (before event_materiel — needed for loanId refs)
  // =========================================================================
  console.log("🔄 Transforming materiel_loan...");
  const pbMaterielLoans: any[] = [];

  for (const awLoan of materielLoanExport.rows) {
    const appwriteId = awLoan.$id;
    const refId = `aw_${appwriteId}`;

    // Map $createdAt → created, $updatedAt → updated
    const created = awLoan.$createdAt || null;
    const updated = awLoan.$updatedAt || null;

    // ownerId = team ID (NOT user ID!)
    const ownerId = resolveRelation(
      awLoan.ownerId,
      teamMap,
      "ownerId",
      false,
      `Loan ${appwriteId}`,
      "materiel_loan.relation.ownerId",
    );
    const responsibleId = resolveRelation(
      awLoan.responsibleId,
      userMap,
      "responsibleId",
      false,
      `Loan ${appwriteId}`,
      "materiel_loan.relation.responsibleId",
    );
    const eventId = resolveRelation(
      awLoan.eventId,
      eventMap,
      "eventId",
      false,
      `Loan ${appwriteId}`,
      "materiel_loan.relation.eventId",
    );
    const createdBy = resolveRelation(
      awLoan.createdBy,
      userMap,
      "createdBy",
      false,
      `Loan ${appwriteId}`,
      "materiel_loan.relation.createdBy",
    );

    // Remap materielIds inside materiels JSON — parse strings → objects
    let materiels = awLoan.materiels || null;
    if (Array.isArray(materiels)) {
      materiels = materiels.map((mStr: string) => {
        try {
          const m = typeof mStr === "string" ? JSON.parse(mStr) : mStr;
          if (m.materielId && materielMap[m.materielId]) {
            m.materielId = materielMap[m.materielId].refId;
          }
          return m; // Return object, not string!
        } catch {
          return mStr;
        }
      });
    }

    migrationMap.materiel_loan[appwriteId] = { refId };

    pbMaterielLoans.push({
      borrowerUser: null,
      eventId,
      startDate: awLoan.startDate || null,
      endDate: awLoan.endDate || null,
      expectedReturnDate: awLoan.expectedReturnDate || null,
      status: awLoan.status || "asked",
      createdBy,
      responsibleId,
      responsibleName: awLoan.responsibleName || null,
      ownerId,
      ownerName: awLoan.ownerName || null,
      materiels,
      notes: awLoan.notes || null,
      completedAt: awLoan.completedAt || null,
      returnedAt: awLoan.returnedAt || null,
      returnNotes: awLoan.returnNotes || null,
      eventName: awLoan.eventName || null,
      created, // Mapped from $createdAt
      updated, // Mapped from $updatedAt
      _refId: refId,
      _appwriteId: appwriteId,
    });
  }
  saveImport("materiel_loan", pbMaterielLoans);
  console.log(`   ✅ ${pbMaterielLoans.length} loans transformed\n`);

  // =========================================================================
  // 8. EVENT MATERIEL (after materiel_loan — needs loanId refs)
  // =========================================================================
  console.log("🔄 Transforming event_materiel...");
  const pbEventMateriel: any[] = [];
  let emSkipped = 0;
  let emCatalogResolved = 0;

  for (const awEm of eventMaterielExport.rows) {
    const appwriteId = awEm.$id;
    const refId = `aw_${appwriteId}`;

    // Map $createdAt → created, $updatedAt → updated
    const created = awEm.$createdAt || null;
    const updated = awEm.$updatedAt || null;

    if (!eventMap[awEm.eventId]) {
      trackOrphan(awEm.eventId, "event_materiel");
      emSkipped++;
      continue;
    }
    const eventId = eventMap[awEm.eventId].refId;
    const sourceMaterielId = resolveRelation(
      awEm.sourceMaterielId,
      materielMap,
      "sourceMaterielId",
      false,
      `EventMateriel ${appwriteId}`,
      "event_materiel.relation.sourceMaterielId",
    );
    const createdBy = resolveRelation(
      awEm.createdBy,
      userMap,
      "createdBy",
      false,
      `EventMateriel ${appwriteId}`,
      "event_materiel.relation.createdBy",
    );
    const loanId = resolveRelation(
      awEm.loanId,
      migrationMap.materiel_loan,
      "loanId",
      false,
      `EventMateriel ${appwriteId}`,
      "event_materiel.relation.loanId",
    );

    // Map status: needed → to_find
    let status = awEm.status || null;
    if (status === "needed") status = "to_find";

    migrationMap.event_materiel[appwriteId] = { refId };

    const emCatalogRef = catalogSlugForName(awEm.name);
    if (emCatalogRef) emCatalogResolved++;

    pbEventMateriel.push({
      eventId,
      type: awEm.type || null,
      status,
      groupId: awEm.groupId || null,
      specs: awEm.specs || null,
      deleted: awEm.deleted || false,
      name: awEm.name || null,
      catalogRef: emCatalogRef,
      quantity: awEm.quantity ?? null,
      who: resolveWhoName(awEm.who, userMap),
      where: awEm.where || null,
      sourceMaterielId,
      loanId,
      notes: awEm.notes || null,
      createdBy,
      fromTeamName: awEm.fromTeamName || null,
      created, // Mapped from $createdAt
      updated, // Mapped from $updatedAt
      _refId: refId,
      _appwriteId: appwriteId,
    });
  }
  // --- Topological sort: headers (groupId=null) before allocations ---
  const emHeaders = pbEventMateriel.filter(
    (r) => !r.groupId || r.groupId === "",
  );
  const emAllocations = pbEventMateriel.filter(
    (r) => r.groupId && r.groupId !== "",
  );

  const emKnownAppwriteIds = new Set(pbEventMateriel.map((r) => r._appwriteId));
  let emOrphans = 0;
  for (const alloc of emAllocations) {
    if (!emKnownAppwriteIds.has(alloc.groupId)) {
      warn(
        `EventMateriel allocation "${alloc.name}" (${alloc._appwriteId}): groupId="${alloc.groupId}" not found in data → cleared`,
        "event_materiel.groupIdCleared",
      );
      alloc.groupId = null;
      emOrphans++;
    }
  }

  // Re-split after orphan cleanup (some allocations became headers)
  const emFinalHeaders = pbEventMateriel.filter(
    (r) => !r.groupId || r.groupId === "",
  );
  const emFinalAllocations = pbEventMateriel.filter(
    (r) => r.groupId && r.groupId !== "",
  );
  const pbEventMaterielSorted = [...emFinalHeaders, ...emFinalAllocations];

  saveImport("event_materiel", pbEventMaterielSorted);
  console.log(
    `   ✅ ${pbEventMaterielSorted.length} event_materiel transformed (${emFinalHeaders.length} headers, ${emFinalAllocations.length} allocations)${emSkipped ? `, ${emSkipped} skipped (orphan eventId)` : ""}${emOrphans ? `, ${emOrphans} orphan groupIds cleared` : ""} (${emCatalogResolved} catalogRef resolved)\n`,
  );

  // =========================================================================
  // 9. TEAMDOCS
  // =========================================================================
  console.log("🔄 Transforming teamdocs...");
  const pbTeamdocs: any[] = [];

  for (const awDoc of teamdocsExport.rows) {
    const appwriteId = awDoc.$id;
    const refId = `aw_${appwriteId}`;

    // Map $createdAt → created, $updatedAt → updated
    const created = awDoc.$createdAt || null;
    const updated = awDoc.$updatedAt || null;

    const teamId = resolveRelation(
      awDoc.teamId,
      teamMap,
      "teamId",
      false,
      `Teamdoc "${awDoc.title}"`,
      "teamdocs.relation.teamId",
    );
    const eventId = resolveRelation(
      awDoc.eventId,
      eventMap,
      "eventId",
      false,
      `Teamdoc "${awDoc.title}"`,
      "teamdocs.relation.eventId",
    );

    migrationMap.teamdocs[appwriteId] = { refId };

    pbTeamdocs.push({
      title: awDoc.title || null,
      content: awDoc.content || null,
      teamId,
      eventId,
      status: awDoc.status || "draft",
      tags: awDoc.tags || null, // Appwrite prod n'a jamais eu l'attribut → null (les futures docs créeront leurs tags via l'UI)
      created, // Mapped from $createdAt
      updated, // Mapped from $updatedAt
      _refId: refId,
      _appwriteId: appwriteId,
    });
  }
  saveImport("teamdocs", pbTeamdocs);
  console.log(`   ✅ ${pbTeamdocs.length} teamdocs transformed\n`);

  // =========================================================================
  // 10. EVENT_TODOS (standalone — embedded already extracted from events)
  // =========================================================================
  console.log("🔄 Transforming standalone event_todos...");
  const standaloneTodoCount = pbEventTodos.length;
  let todosSkipped = 0;

  for (const todo of eventTodosExport.rows) {
    const appwriteId = todo.$id;
    const refId = `aw_${appwriteId}`;

    // Map $createdAt → created, $updatedAt → updated
    const created = todo.$createdAt || null;
    const updated = todo.$updatedAt || null;

    // (no category on the resolveRelation warn — the skip below is the
    // counted event; a category here would double-count the same orphan)
    const eventId = resolveRelation(
      todo.eventId,
      eventMap,
      "eventId",
      false,
      `EventTodo ${appwriteId}`,
    );
    if (!eventId) {
      todosSkipped++;
      warn(
        `EventTodo "${todo.taskName}" (${appwriteId}): eventId="${todo.eventId}" orphan → skip`,
        "event_todos.orphanEventId",
      );
      continue;
    }
    // Relation multi (maxSelect 99) : conserver tous les assignés résolus.
    const assignedTo: string[] = [];
    if (todo.assignedTo && Array.isArray(todo.assignedTo)) {
      for (const uid of todo.assignedTo) {
        const mapped = userMap[uid]?.refId;
        if (mapped) assignedTo.push(mapped);
      }
    }

    migrationMap.event_todos[appwriteId] = { refId, task: todo.taskName };

    pbEventTodos.push({
      eventId,
      task: todo.taskName || "Untitled",
      taskDescription: todo.taskDescription || null,
      priority: todo.priority || "medium",
      status: todo.status || "todo",
      assignedTo: assignedTo.length > 0 ? assignedTo : null,
      requiredPeopleNb: todo.requiredPeopleNb || null,
      dueDate: todo.dueDate || null,
      taskOn: mapTaskOn(todo.taskOn),
      locked: todo.locked || false,
      created, // Mapped from $createdAt
      updated, // Mapped from $updatedAt
      _refId: refId,
      _source: "standalone",
    });
  }

  saveImport("event_todos", pbEventTodos);
  console.log(
    `   ✅ ${pbEventTodos.length} event_todos total (${standaloneTodoCount} embedded + ${pbEventTodos.length - standaloneTodoCount} standalone)${todosSkipped ? `, ${todosSkipped} skipped (orphan eventId)` : ""}\n`,
  );

  // =========================================================================
  // 11. SHARE LINKS
  // =========================================================================
  console.log("🔄 Transforming share_links...");
  const pbShareLinks: any[] = [];

  for (const awLink of shareLinksExport.rows) {
    const appwriteId = awLink.$id;
    const refId = `aw_${appwriteId}`;

    // Map $createdAt → created, $updatedAt → updated
    const created = awLink.$createdAt || null;
    const updated = awLink.$updatedAt || null;

    // target_id: event ID → remap to event refId (stored as text field)
    const targetId = resolveRelation(
      awLink.target_id,
      eventMap,
      "target_id",
      false,
      `ShareLink ${appwriteId}`,
      "share_links.relation.target_id",
    );

    // createdBy: real field on the Appwrite collection — REC-1 list/view rules
    // require it populated, otherwise re-imported links are orphaned for everyone
    const createdBy = resolveRelation(
      awLink.createdBy,
      userMap,
      "createdBy",
      false,
      `ShareLink ${appwriteId}`,
      "share_links.relation.createdBy",
    );

    migrationMap.share_links[appwriteId] = { refId };

    pbShareLinks.push({
      target_id: targetId || awLink.target_id || null,
      createdBy,
      link_type: awLink.link_type || "event",
      isActive: awLink.isActive ?? true,
      token: awLink.token || null,
      access_level: awLink.access_level || null,
      expiresAt: awLink.expiresAt || null,
      maxUses: awLink.maxUses ?? null,
      useCount: awLink.useCount ?? null,
      created, // Mapped from $createdAt
      updated, // Mapped from $updatedAt
      _refId: refId,
      _appwriteId: appwriteId,
    });
  }
  saveImport("share_links", pbShareLinks);
  console.log(`   ✅ ${pbShareLinks.length} share_links transformed\n`);

  // =========================================================================
  // 12. LOCKS — SKIPPED (not migrated)
  // =========================================================================
  // Locks are intentionally NOT migrated. Users will be disconnected post-migration
  // (new passwords required). Any locks would be stale anyway.
  console.log(
    "⏭️  Skipping locks (not migrated — users will reconnect post-migration)\n",
  );

  // =========================================================================
  // Save migration map
  // =========================================================================
  writeFileSync(MAP_FILE, JSON.stringify(migrationMap, null, 2) + "\n");

  // =========================================================================
  // Summary
  // =========================================================================
  console.log(`${"=".repeat(60)}`);
  console.log(`📊 Transform Report\n`);

  const summaries: [string, number, string][] = [
    [
      "users",
      pbUsers.length,
      `${Object.keys(userMap).length} eventLabels extracted`,
    ],
    ["teams", pbTeams.length, `${nativeCount} native + ${orphanCount} orphan`],
    ["materiel", pbMateriel.length, ""],
    [
      "events",
      pbEvents.length,
      `guestUsers: ${eventLabelsExtracted}/${pbEvents.length}${orphanLabelEventIds.size > 0 ? `, ${orphanLabelEventIds.size} orphan labels ignored` : ""}`,
    ],
    [
      "products",
      pbProducts.length,
      prodSkipped ? `${prodSkipped} skipped (orphan eventId)` : "",
    ],
    [
      "purchases",
      pbPurchases.length,
      [
        purchSkipped ? `${purchSkipped} skipped (orphan eventId)` : "",
        purchSkippedNoProduct
          ? `${purchSkippedNoProduct} skipped (no product)`
          : "",
        purchConvertedToExpense
          ? `${purchConvertedToExpense} converted to expense`
          : "",
      ]
        .filter(Boolean)
        .join(", "),
    ],
    ["materiel_loan", pbMaterielLoans.length, ""],
    [
      "event_materiel",
      pbEventMateriel.length,
      emSkipped ? `${emSkipped} skipped (orphan eventId)` : "",
    ],
    ["teamdocs", pbTeamdocs.length, ""],
    [
      "event_todos",
      pbEventTodos.length,
      todosSkipped ? `${todosSkipped} standalone skipped (orphan eventId)` : "",
    ],
    ["share_links", pbShareLinks.length, ""],
    ["locks", 0, "SKIPPED — not migrated"],
    ["recipes", 0, "SKIPPED — use migrate-recipes.ts (Hugo source)"],
  ];

  for (const [name, count, note] of summaries) {
    const label = (name + ":").padEnd(18);
    const num = String(count).padStart(5);
    const extra = note ? `  (${note})` : "";
    console.log(`   ${label} ${num} records${extra}`);
  }

  // =========================================================================
  // Expected verdicts — every source→PB count gap this transform created,
  // emitted for validate-migration (same contract as expected-verdicts.json)
  // =========================================================================
  const verdicts: Parameters<typeof emitVerdicts>[1] = [];
  if (orphanCount > 0) {
    verdicts.push({
      type: "count-delta",
      collection: "teams",
      delta: orphanCount,
      category: VERDICT_CATEGORY.orphanTeamRecreated,
      reason:
        "teams referenced by events/teamdocs but absent from the export — recreated as empty-shell teams",
    });
  }
  // Single verdict per (type, collection) key: the products gap folds the
  // dedup drop into the orphan skip — the reason carries the exact split.
  const productGapParts: string[] = [];
  if (prodSkipped > 0) productGapParts.push(`${prodSkipped} orphans skipped`);
  if (dedupDropped > 0)
    productGapParts.push(
      `${dedupDropped} duplicate (event, name) rows dropped, purchases remapped to survivors`,
    );
  if (productGapParts.length > 0) {
    verdicts.push({
      type: "count-delta",
      collection: "products",
      delta: -(prodSkipped + dedupDropped),
      category:
        dedupDropped > 0
          ? VERDICT_CATEGORY.duplicateProductName
          : VERDICT_CATEGORY.orphanSourceRecord,
      reason: `products: ${productGapParts.join(" + ")}`,
    });
  }
  // Un seul verdict par (type, collection) : le gap purchases fusionne les
  // skips event absent et les lignes sans produit résolu — le reason porte
  // le split exact. Les lignes converties en expense restent migrées, donc
  // hors delta.
  const purchaseGapParts: string[] = [];
  if (purchSkipped > 0) purchaseGapParts.push(`${purchSkipped} orphan eventId`);
  if (purchSkippedNoProduct > 0)
    purchaseGapParts.push(
      `${purchSkippedNoProduct} empty product relation (price <= 0)`,
    );
  if (purchaseGapParts.length > 0) {
    verdicts.push({
      type: "count-delta",
      collection: "purchases",
      delta: -(purchSkipped + purchSkippedNoProduct),
      category:
        purchSkippedNoProduct > 0
          ? VERDICT_CATEGORY.skippedNoProduct
          : VERDICT_CATEGORY.orphanSourceRecord,
      reason: `purchases: ${purchaseGapParts.join(" + ")} — skipped`,
    });
  }
  if (emSkipped > 0) {
    verdicts.push({
      type: "count-delta",
      collection: "event_materiel",
      delta: -emSkipped,
      category: VERDICT_CATEGORY.orphanSourceRecord,
      reason:
        "event_materiel whose eventId references an event absent from the export — skipped (orphan tracker)",
    });
  }
  if (todosSkipped > 0) {
    verdicts.push({
      type: "count-delta",
      collection: "event_todos",
      delta: -todosSkipped,
      category: VERDICT_CATEGORY.orphanSourceRecord,
      reason:
        "standalone event_todos whose eventId references an event absent from the export — skipped",
    });
  }
  emitVerdicts("2-transform-data", verdicts);

  // =========================================================================
  // Warn categories — stable labels + counts for the recap (report-only:
  // these do not move source→PB counts, unlike the verdicts above)
  // =========================================================================
  if (warnCategories.size > 0) {
    console.log(`\n🏷️  Warn categories:`);
    for (const [cat, n] of [...warnCategories.entries()].sort((a, b) =>
      a[0] < b[0] ? -1 : 1,
    )) {
      console.log(`   ${cat.padEnd(38)} ${n}`);
    }
  }

  if (warnings.length > 0) {
    console.log(`\n⚠️  Warnings (${warnings.length}):`);
    for (const w of warnings.slice(0, 20)) console.log(`   - ${w}`);
    if (warnings.length > 20)
      console.log(`   ... and ${warnings.length - 20} more`);
  }

  if (errors.length > 0) {
    console.log(`\n❌ Errors (${errors.length}):`);
    for (const e of errors.slice(0, 10)) console.log(`   - ${e}`);
    if (errors.length > 10)
      console.log(`   ... and ${errors.length - 10} more`);
  }

  if (orphanTracker.size > 0) {
    console.log(`\n📊 Orphan events (eventId not in mapping):`);
    let totalProducts = 0,
      totalPurchases = 0,
      totalEventMateriel = 0;
    const entries = [...orphanTracker.entries()];
    const showCount = Math.min(entries.length, 10);
    for (let i = 0; i < entries.length; i++) {
      const [eventId, counts] = entries[i];
      totalProducts += counts.products;
      totalPurchases += counts.purchases;
      totalEventMateriel += counts.event_materiel;
      if (i < showCount) {
        const parts: string[] = [];
        if (counts.products) parts.push(`${counts.products} products`);
        if (counts.purchases) parts.push(`${counts.purchases} purchases`);
        if (counts.event_materiel)
          parts.push(`${counts.event_materiel} event_materiel`);
        console.log(`   ${eventId} → ${parts.join(", ")} skipped`);
      }
    }
    if (entries.length > showCount) {
      console.log(`   ... ${entries.length - showCount} more events`);
    }
    const total = totalProducts + totalPurchases + totalEventMateriel;
    console.log(
      `Total: ${totalProducts} products, ${totalPurchases} purchases, ${totalEventMateriel} event_materiel skipped (${total} orphan records)`,
    );
  }

  console.log(`\n   Migration map: ${MAP_FILE}`);
  console.log(`   PB-ready files: ${IMPORT_DIR}/`);
  console.log(`\n   NEXT: Run 3-import-pb.ts to import into PocketBase`);
}

if (import.meta.main) {
  main();
}

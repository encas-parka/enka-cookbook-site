/**
 * seed-loan-lifecycle.ts — Données de démonstration du cycle de vie des emprunts.
 *
 * Usage :
 *   bun run seed:loans              # nettoie la démo précédente puis recrée
 *   bun run seed:loans:clean        # nettoie seulement
 *   bun run scripts_dev/seed-loan-lifecycle.ts --dry-run
 *   bun run scripts_dev/seed-loan-lifecycle.ts --allow-remote
 *
 * Les dates sont calculées à partir du jour d'exécution : relancer le script
 * avant une recette pour rafraîchir les phases. Les données vivent dans une
 * équipe dédiée `[Démo] Cycle de vie des emprunts` ; le nettoyage est scopé
 * sur cette équipe (matériels par `teamId`, prêts par `ownerId`, événements
 * par relation `teams` + nom exact) et ne touche aucune autre équipe. Si
 * l'équipe a disparu, seuls les prêts orphelins de nom exact `TEAM_NAME` sont
 * nettoyés : les matériels et événements orphelins restent en place, faute de
 * scope sûr. Cible locale uniquement par défaut.
 *
 * Le script vérifie que `expectedReturnDate` est présent dans le schéma : une
 * erreur ici signifie que la migration doit être appliquée et le serveur PB
 * redémarré.
 */
import { existsSync, readFileSync } from "fs";
import { join } from "path";

// =============================================================================
// CONFIG
// =============================================================================

const ENV_FILE = join(import.meta.dir, ".env.local");

const TEAM_NAME = "[Démo] Cycle de vie des emprunts";
const TEAM_MARKER = "seed:loan-lifecycle";
const TEAM_DESCRIPTION = `${TEAM_MARKER} — données de démonstration générées par scripts_dev/seed-loan-lifecycle.ts ; nettoyage via bun run seed:loans:clean`;
const EVENT_NAME = "[Démo] Fête du village";
const EVENT_DESCRIPTION =
  "Événement de démonstration pour tester les projections de réservation.";

const DEV_EMAILS = {
  ghalb: "dev-ghalb@example.org",
  marion: "dev-marionael@example.org",
  qaldek: "dev-qaldek@example.org",
} as const;

type ResponsibleKey = keyof typeof DEV_EMAILS;

interface MaterialDef {
  name: string;
  type: "other" | "dish" | "cooking" | "gaz";
  quantity: number;
  repairQuantity: number;
  location: string;
}

const MATERIALS: Record<string, MaterialDef> = {
  tente: {
    name: "[Démo] Tente 3×3",
    type: "other",
    quantity: 12,
    repairQuantity: 0,
    location: "Stock démo",
  },
  table: {
    name: "[Démo] Table pliante",
    type: "other",
    quantity: 10,
    repairQuantity: 0,
    location: "Stock démo",
  },
  gamelle: {
    name: "[Démo] Gamelle inox",
    type: "dish",
    quantity: 20,
    repairQuantity: 1,
    location: "Cuisine démo",
  },
  rechaud: {
    name: "[Démo] Réchaud",
    type: "cooking",
    quantity: 4,
    repairQuantity: 1,
    location: "Cuisine démo",
  },
  gaz: {
    name: "[Démo] Bouteille gaz",
    type: "gaz",
    quantity: 4,
    repairQuantity: 0,
    location: "Stock démo",
  },
  glaciere: {
    name: "[Démo] Glacière",
    type: "other",
    quantity: 3,
    repairQuantity: 0,
    location: "Stock démo",
  },
};

interface ScenarioItem {
  materiel: string;
  quantity: number;
  lost?: number;
  broken?: number;
}

interface Scenario {
  key: string;
  label: string;
  status: "asked" | "accepted" | "canceled" | "completed";
  responsible: ResponsibleKey;
  startOffset: number;
  endOffset: number;
  expectedOffset?: number;
  returnedOffset?: number;
  items: ScenarioItem[];
  notes: string;
  returnNotes?: string;
  eventLinked?: boolean;
}

/**
 * Matrice de recette. Les offsets sont en jours par rapport à J (jour
 * d'exécution) ; les libellés portent la phase attendue.
 */
const SCENARIOS: Scenario[] = [
  {
    key: "asked",
    label: "En attente",
    status: "asked",
    responsible: "qaldek",
    startOffset: 3,
    endOffset: 5,
    items: [{ materiel: "tente", quantity: 2 }],
    notes:
      "Demande en attente : doit pouvoir être retirée ou confirmée ; elle bloque sa période.",
  },
  {
    key: "upcoming",
    label: "À venir",
    status: "accepted",
    responsible: "ghalb",
    startOffset: 2,
    endOffset: 4,
    items: [{ materiel: "table", quantity: 4 }],
    notes:
      "Dates et items éditables, annulation possible, retour anticipé disponible.",
  },
  {
    key: "start-day",
    label: "En cours — jour J",
    status: "accepted",
    responsible: "ghalb",
    startOffset: 0,
    endOffset: 2,
    items: [{ materiel: "gamelle", quantity: 10 }],
    notes:
      "Dernier jour pour modifier les items et annuler ; la confirmation doit dire qu'aucun matériel n'a été retiré aujourd'hui.",
  },
  {
    key: "in-progress",
    label: "En cours — après J",
    status: "accepted",
    responsible: "ghalb",
    startOffset: -1,
    endOffset: 2,
    items: [{ materiel: "rechaud", quantity: 1 }],
    notes:
      "Items figés, fin ajustable, fiche de retour principale, « Emprunt non effectué », pas de leftbar.",
  },
  {
    key: "late-unannounced",
    label: "En retard — non annoncé",
    status: "accepted",
    responsible: "ghalb",
    startOffset: -6,
    endOffset: -3,
    items: [{ materiel: "tente", quantity: 3 }],
    notes:
      "Badge « retour non annoncé », occupation unbounded : la disponibilité future est bloquée ; annoncer un retour tardif.",
  },
  {
    key: "late-announced-past",
    label: "En retard — annonce dépassée",
    status: "accepted",
    responsible: "marion",
    startOffset: -10,
    endOffset: -6,
    expectedOffset: -1,
    items: [{ materiel: "gaz", quantity: 2 }],
    notes:
      "Badge « retour annoncé le … », annonce modifiable ; l'occupation reste unbounded.",
  },
  {
    key: "announced-future",
    label: "Annoncé futur",
    status: "accepted",
    responsible: "marion",
    startOffset: -8,
    endOffset: -5,
    expectedOffset: 2,
    items: [{ materiel: "glaciere", quantity: 1 }],
    notes:
      "Phase En cours ; disponibilité bloquée jusqu'à la date annoncée incluse, libérée le lendemain.",
  },
  {
    key: "impacted-accepted",
    label: "Impactée — acceptée",
    status: "accepted",
    responsible: "marion",
    startOffset: 5,
    endOffset: 7,
    items: [{ materiel: "tente", quantity: 2 }],
    notes:
      "Apparaît dans « Réservations impactées » du prêt échu non annoncé, avant la demande.",
  },
  {
    key: "returned-clean",
    label: "Retourné propre",
    status: "completed",
    responsible: "ghalb",
    startOffset: -4,
    endOffset: -2,
    returnedOffset: 0,
    items: [{ materiel: "table", quantity: 2 }],
    notes:
      "Lecture seule, badge « Retourné », matériel libéré le jour du retour.",
    returnNotes: "Retour complet, matériel intact.",
  },
  {
    key: "returned-issues",
    label: "Retourné avec pertes/casses",
    status: "completed",
    responsible: "marion",
    startOffset: -8,
    endOffset: -4,
    returnedOffset: -2,
    items: [{ materiel: "gamelle", quantity: 5, lost: 1, broken: 1 }],
    notes:
      "Filtre « Avec pertes/casses », badges item ; le stock et repairQuantity sont cohérents.",
    returnNotes: "1 gamelle perdue, 1 à réparer.",
  },
  {
    key: "canceled",
    label: "Annulée",
    status: "canceled",
    responsible: "ghalb",
    startOffset: 1,
    endOffset: 3,
    items: [{ materiel: "rechaud", quantity: 1 }],
    notes:
      "Voir la réservation ; Supprimer dans le menu secondaire, pas d'export.",
  },
  {
    key: "event-cancel",
    label: "Événement — à annuler",
    status: "accepted",
    responsible: "ghalb",
    startOffset: 2,
    endOffset: 4,
    items: [{ materiel: "table", quantity: 2 }],
    notes:
      "Badge événement ; annuler le prêt doit retirer sa projection event_materiel.",
    eventLinked: true,
  },
  {
    key: "event-return",
    label: "Événement — à retourner",
    status: "accepted",
    responsible: "ghalb",
    startOffset: -1,
    endOffset: 2,
    items: [{ materiel: "rechaud", quantity: 1 }],
    notes:
      "Retourner le prêt doit maintenir/mettre à jour sa projection event_materiel.",
    eventLinked: true,
  },
];

// =============================================================================
// ENV / HTTP PB
// =============================================================================

function loadEnv(): Record<string, string> {
  if (!existsSync(ENV_FILE)) {
    fail(
      `Fichier ${ENV_FILE} introuvable (PB_ADMIN_EMAIL / PB_ADMIN_PASSWORD).`,
    );
  }
  const content = readFileSync(ENV_FILE, "utf-8");
  const env: Record<string, string> = {};
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return env;
}

let pbBaseUrl = "";
let pbToken = "";

function fail(message: string): never {
  console.error(`\n❌ ${message}\n`);
  process.exit(1);
}

function section(title: string): void {
  console.log(`\n${"=".repeat(72)}\n${title}\n${"=".repeat(72)}`);
}

async function pbAuth(email: string, password: string): Promise<void> {
  const res = await fetch(
    `${pbBaseUrl}/api/collections/_superusers/auth-with-password`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: email, password }),
    },
  );
  if (!res.ok) {
    fail(`Auth superuser échouée (${res.status}) : ${await res.text()}`);
  }
  const data = await res.json();
  pbToken = data.token;
}

async function pbFetch(path: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(`${pbBaseUrl}${path}`, {
    ...init,
    headers: {
      ...(pbToken ? { Authorization: pbToken } : {}),
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...((init.headers as Record<string, string> | undefined) ?? {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `PB ${init.method ?? "GET"} ${path} → ${res.status} : ${text}`,
    );
  }
  return res.status === 204 ? null : res.json();
}

async function pbListAll(collection: string, filter?: string): Promise<any[]> {
  const items: any[] = [];
  let page = 1;
  let totalPages = 1;
  do {
    const params = new URLSearchParams({
      page: String(page),
      perPage: "200",
    });
    if (filter) params.set("filter", filter);
    const data = await pbFetch(
      `/api/collections/${collection}/records?${params.toString()}`,
    );
    items.push(...(data.items ?? []));
    totalPages = data.totalPages ?? 1;
    page++;
  } while (page <= totalPages);
  return items;
}

async function pbCreate(
  collection: string,
  body: Record<string, unknown>,
): Promise<any> {
  return pbFetch(`/api/collections/${collection}/records`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

async function pbDelete(collection: string, id: string): Promise<void> {
  try {
    await pbFetch(`/api/collections/${collection}/records/${id}`, {
      method: "DELETE",
    });
  } catch (err) {
    if (String((err as Error).message).includes("404")) return;
    throw err;
  }
}

// =============================================================================
// DATES
// =============================================================================

function localDay(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function startOfToday(): Date {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
}

const TODAY = startOfToday();

function day(offset: number): string {
  const date = new Date(TODAY);
  date.setDate(date.getDate() + offset);
  return localDay(date);
}

/** Midi UTC : la partie date reste la journée locale visée pour les fuseaux usuels. */
function isoAt(dayString: string): string {
  return `${dayString}T12:00:00.000Z`;
}

// =============================================================================
// USERS / CIBLE
// =============================================================================

interface DevUser {
  id: string;
  name: string;
  email: string;
}

async function loadDevUsers(): Promise<Record<ResponsibleKey, DevUser>> {
  const result = {} as Record<ResponsibleKey, DevUser>;
  for (const [key, email] of Object.entries(DEV_EMAILS) as [
    ResponsibleKey,
    string,
  ][]) {
    const users = await pbListAll("users", `email = "${email}"`);
    const user = users[0];
    if (!user) {
      fail(
        `Compte dev introuvable : ${email}. Vérifie l'import et bun run scripts_dev/reset-dev-passwords.ts.`,
      );
    }
    result[key] = {
      id: user.id,
      name: String(user.name || email.split("@")[0]),
      email,
    };
  }
  return result;
}

function resolveTarget(env: Record<string, string>): void {
  pbBaseUrl = (
    process.env.PB_URL_OVERRIDE ||
    env.PB_URL ||
    "http://127.0.0.1:8090"
  ).replace(/\/+$/, "");
}

function assertLocalTarget(): void {
  const host = new URL(pbBaseUrl).hostname;
  const local = host === "127.0.0.1" || host === "localhost" || host === "::1";
  if (!local && !process.argv.includes("--allow-remote")) {
    fail(
      `Cible non locale (${pbBaseUrl}). Refus par défaut ; utilise --allow-remote si c'est volontaire.`,
    );
  }
}

async function assertExpectedReturnDateField(): Promise<void> {
  const schema = await pbFetch("/api/collections/materiel_loan");
  const fields: Array<{ name?: string }> = schema.fields ?? [];
  if (!fields.some((field) => field.name === "expectedReturnDate")) {
    fail(
      "Le champ expectedReturnDate est absent du schéma materiel_loan. Applique la migration puis redémarre `bun run dev:pb`.",
    );
  }
}

// =============================================================================
// NETTOYAGE
// =============================================================================

interface CleanupPlan {
  team: any | null;
  loans: any[];
  materials: any[];
  events: any[];
  projections: any[];
}

async function findCleanupPlan(): Promise<CleanupPlan> {
  const teams = await pbListAll("teams", `name = "${TEAM_NAME}"`);
  const team = teams.find((candidate) => candidate.name === TEAM_NAME) ?? null;

  if (team && !String(team.description ?? "").includes(TEAM_MARKER)) {
    fail(
      `Une équipe « ${TEAM_NAME} » existe sans le marqueur ${TEAM_MARKER}. Refus de la supprimer : renomme-la ou retire-la à la main.`,
    );
  }

  // Prêts : par équipe, avec un repli par ownerName exact pour les orphelins
  // d'un run interrompu après une suppression manuelle de l'équipe.
  const loans = team
    ? await pbListAll("materiel_loan", `ownerId = "${team.id}"`)
    : await pbListAll("materiel_loan", `ownerName = "${TEAM_NAME}"`);

  // Matériels : uniquement par équipe. Sans équipe, on ne devine pas un scope :
  // un préfixe de nom ne prouve pas l'appartenance à la démo.
  const materials = team
    ? await pbListAll("materiel", `teamId = "${team.id}"`)
    : [];

  // Événements : même nom ET relation `teams` vers l'équipe démo. Le filtre PB
  // `teams ~` est un LIKE sur le JSON de la relation multi ; le contrôle JS
  // rend le scope strict même en cas de collision de sous-chaîne. Sans équipe,
  // aucun événement n'est nettoyé.
  let events: any[] = [];
  if (team) {
    const candidates = await pbListAll(
      "events",
      `name = "${EVENT_NAME}" && teams ~ "${team.id}"`,
    );
    events = candidates.filter(
      (event) =>
        event.name === EVENT_NAME &&
        Array.isArray(event.teams) &&
        event.teams.includes(team.id),
    );
  }

  const projections: any[] = [];
  const seen = new Set<string>();
  for (const event of events) {
    for (const row of await pbListAll(
      "event_materiel",
      `eventId = "${event.id}"`,
    )) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      projections.push(row);
    }
  }
  for (const loan of loans) {
    for (const row of await pbListAll(
      "event_materiel",
      `loanId = "${loan.id}"`,
    )) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      projections.push(row);
    }
  }

  return { team, loans, materials, events, projections };
}

function printCleanupPlan(plan: CleanupPlan): void {
  section("Nettoyage de la démo précédente");
  if (plan.team) {
    console.log(`   Équipe : ${plan.team.name} (${plan.team.id})`);
  } else {
    console.log(
      "   Équipe : absente — seuls les prêts orphelins (ownerName exact) sont nettoyés",
    );
    console.log(
      "            Matériels/événements orphelins ignorés : aucun scope sûr sans équipe",
    );
  }
  console.log(`   Prêts          : ${plan.loans.length}`);
  console.log(`   Matériels      : ${plan.materials.length}`);
  console.log(`   Événements     : ${plan.events.length}`);
  console.log(`   Projections    : ${plan.projections.length}`);
  if (plan.loans.length > 0) {
    console.log(
      `   Statuts des prêts : ${[...new Set(plan.loans.map((loan) => loan.status))].join(", ")}`,
    );
  }
}

async function applyCleanup(plan: CleanupPlan): Promise<void> {
  for (const row of plan.projections) {
    await pbDelete("event_materiel", row.id);
  }
  for (const loan of plan.loans) {
    await pbDelete("materiel_loan", loan.id);
  }
  for (const materiel of plan.materials) {
    // Le hook serveur refuse un matériel encore référencé par un prêt actif ;
    // tous les prêts de la démo sont déjà supprimés à ce stade.
    await pbDelete("materiel", materiel.id);
  }
  for (const event of plan.events) {
    await pbDelete("events", event.id);
  }
  if (plan.team) {
    await pbDelete("teams", plan.team.id);
  }
}

// =============================================================================
// CRÉATION
// =============================================================================

interface SeedResult {
  team: any;
  materials: Record<string, any>;
  event: any;
  loans: Record<string, any>;
}

async function createSeed(
  users: Record<ResponsibleKey, DevUser>,
): Promise<SeedResult> {
  section("Création des données de démonstration");
  const memberIds = [users.ghalb.id, users.marion.id, users.qaldek.id];

  const team = await pbCreate("teams", {
    name: TEAM_NAME,
    description: TEAM_DESCRIPTION,
    city: "Démo",
    members: memberIds,
    owners: [users.ghalb.id, users.marion.id],
  });
  console.log(`   Équipe créée : ${team.name} (${team.id})`);

  const materials: Record<string, any> = {};
  for (const [key, def] of Object.entries(MATERIALS)) {
    materials[key] = await pbCreate("materiel", {
      name: def.name,
      type: def.type,
      description: "Matériel de démonstration (seed cycle de vie).",
      ownerUser: null,
      teamId: team.id,
      deleted: false,
      createdBy: users.ghalb.id,
      quantity: def.quantity,
      repairQuantity: def.repairQuantity,
      location: def.location,
      shareableWith: null,
      isStorage: false,
      storeIn: null,
    });
  }
  console.log(`   Matériels créés : ${Object.keys(materials).length}`);

  const event = await pbCreate("events", {
    name: EVENT_NAME,
    createdBy: users.ghalb.id,
    date: null,
    dateStart: isoAt(day(2)),
    dateEnd: isoAt(day(4)),
    description: EVENT_DESCRIPTION,
    minContrib: null,
    teams: [team.id],
    status: "confirmed",
    guestUsers: null,
    location: "Place du village",
    meals: [],
    contributors: [],
    todos: [],
  });
  console.log(`   Événement créé : ${event.name} (${event.id})`);

  const loans: Record<string, any> = {};
  for (const scenario of SCENARIOS) {
    const responsible = users[scenario.responsible];
    const materiels = scenario.items.map((item) => {
      const materiel = materials[item.materiel];
      return {
        materielId: materiel.id,
        materielName: materiel.name,
        quantity: item.quantity,
        ...(scenario.status === "completed"
          ? {
              lostQuantity: item.lost ?? 0,
              brokenQuantity: item.broken ?? 0,
            }
          : {}),
      };
    });

    const loan = await pbCreate("materiel_loan", {
      startDate: day(scenario.startOffset),
      endDate: day(scenario.endOffset),
      expectedReturnDate:
        scenario.expectedOffset !== undefined
          ? day(scenario.expectedOffset)
          : null,
      responsibleId: responsible.id,
      responsibleName: responsible.name,
      ownerId: team.id,
      ownerName: TEAM_NAME,
      materiels,
      notes: `Démo cycle de vie — ${scenario.notes}`,
      status: scenario.status,
      completedAt: null,
      returnedAt:
        scenario.returnedOffset !== undefined
          ? isoAt(day(scenario.returnedOffset))
          : null,
      returnNotes: scenario.returnNotes ?? null,
      eventId: scenario.eventLinked ? event.id : null,
      eventName: scenario.eventLinked ? EVENT_NAME : null,
      borrowerUser: responsible.id,
      createdBy: responsible.id,
    });
    loans[scenario.key] = loan;

    if (!scenario.eventLinked) continue;

    for (const item of scenario.items) {
      const materiel = materials[item.materiel];
      const header = await pbCreate("event_materiel", {
        eventId: event.id,
        name: materiel.name,
        quantity: item.quantity,
        type: MATERIALS[item.materiel].type,
        status: "to_find",
        groupId: null,
        specs: null,
        deleted: false,
        who: null,
        where: null,
        sourceMaterielId: null,
        notes: null,
        createdBy: users.ghalb.id,
        fromTeamName: null,
        loanId: loan.id,
      });
      await pbCreate("event_materiel", {
        eventId: event.id,
        name: materiel.name,
        quantity: item.quantity,
        type: MATERIALS[item.materiel].type,
        status: "confirmed",
        groupId: header.id,
        specs: null,
        deleted: false,
        who: responsible.name,
        where: materiel.location,
        fromTeamName: TEAM_NAME,
        sourceMaterielId: materiel.id,
        loanId: loan.id,
        notes: null,
        createdBy: users.ghalb.id,
      });
    }
  }
  console.log(`   Prêts créés : ${Object.keys(loans).length}`);

  return { team, materials, event, loans };
}

// =============================================================================
// AFFICHAGE
// =============================================================================

function printMatrix(users: Record<ResponsibleKey, DevUser>): void {
  section(`Matrice de recette — J = ${day(0)}`);
  const rows = SCENARIOS.map((scenario, index) => ({
    "#": index + 1,
    Scénario: scenario.label,
    Statut: scenario.status,
    Période: `${day(scenario.startOffset)} → ${day(scenario.endOffset)}`,
    Annoncé:
      scenario.expectedOffset !== undefined
        ? day(scenario.expectedOffset)
        : "—",
    Retour:
      scenario.returnedOffset !== undefined
        ? day(scenario.returnedOffset)
        : "—",
    Responsable: users[scenario.responsible].name,
    Matériel: scenario.items
      .map(
        (item) =>
          `${MATERIALS[item.materiel].name} ×${item.quantity}${
            item.lost ? ` (perdu ${item.lost})` : ""
          }${item.broken ? ` (cassé ${item.broken})` : ""}`,
      )
      .join(", "),
  }));
  console.table(rows);

  console.log("\nÀ vérifier :");
  SCENARIOS.forEach((scenario, index) => {
    console.log(`   ${index + 1}. ${scenario.label} — ${scenario.notes}`);
  });
}

function printLoginHint(team: any): void {
  section("Pour la recette");
  console.log(`   Équipe à sélectionner : ${team.name}`);
  console.log(
    `   Comptes : ${DEV_EMAILS.ghalb}, ${DEV_EMAILS.marion}, ${DEV_EMAILS.qaldek}`,
  );
  console.log(
    "   Mot de passe : celui des comptes dev (AGENTS.md § Dev), pas celui du superuser.",
  );
  console.log(
    "   Deux navigateurs : ghald + Marion pour les parcours à deux acteurs.",
  );
  console.log(
    "   Relancer `bun run seed:loans` avant la recette si le jour a changé.",
  );
}

// =============================================================================
// MAIN
// =============================================================================

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  const cleanOnly = process.argv.includes("--clean-only");

  section("seed-loan-lifecycle.ts — démo du cycle de vie des emprunts");
  const env = loadEnv();
  resolveTarget(env);
  assertLocalTarget();
  console.log(`   Cible : ${pbBaseUrl}`);
  console.log(
    `   Mode  : ${dryRun ? "dry-run (aucune écriture)" : cleanOnly ? "nettoyage seul" : "nettoyage + création"}`,
  );

  const adminEmail = env.PB_ADMIN_EMAIL;
  const adminPassword = env.PB_ADMIN_PASSWORD;
  if (!adminEmail || !adminPassword) {
    fail("PB_ADMIN_EMAIL ou PB_ADMIN_PASSWORD manquant dans .env.local.");
  }

  await pbAuth(adminEmail, adminPassword);
  console.log("   Superuser authentifié");
  await assertExpectedReturnDateField();
  console.log("   Champ expectedReturnDate présent");

  // Charger les users avant toute suppression : un compte manquant ne doit
  // pas laisser la démo précédente détruite sans remplacement.
  const users = cleanOnly ? null : await loadDevUsers();
  if (users) {
    console.log(
      `   Comptes dev : ${Object.values(users)
        .map((user) => user.email)
        .join(", ")}`,
    );
  }

  const plan = await findCleanupPlan();
  printCleanupPlan(plan);

  if (dryRun) {
    if (users) printMatrix(users);
    console.log("\nDry-run : aucune suppression, aucune création.");
    return;
  }

  await applyCleanup(plan);
  console.log("   Démo précédente supprimée");
  if (cleanOnly) {
    console.log("\nNettoyage terminé.");
    return;
  }

  if (!users) fail("Comptes dev indisponibles pour la création.");
  const created = await createSeed(users);
  printMatrix(users);
  printLoginHint(created.team);
}

if (import.meta.main) {
  main().catch((err) => {
    console.error("\nFatal:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

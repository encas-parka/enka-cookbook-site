/**
 * seed-demo/index.ts — données de démonstration pour le click-through dev.
 *
 * Usage :
 *   bun run seed:demo                  # nettoie la démo puis recrée
 *   bun run seed:demo:clean            # nettoie seulement
 *   bun run scripts_dev/seed-demo/index.ts --dry-run
 *   bun run scripts_dev/seed-demo/index.ts --allow-remote
 *
 * Les dates sont relatives à J (jour d'exécution) : relancer le script avant
 * une recette rafraîchit les phases (événements passé / en cours / à venir,
 * prêts en cours / en retard / rendus). La donnée vit dans une équipe dédiée
 * `Demo-0000` marquée `seed:demo` ; le nettoyage est scopé sur cette équipe et
 * refuse de toucher une équipe homonyme non marquée.
 */

import { join } from "path";
import {
  CONTACT_REQUEST_FIXTURES,
  DEV_EMAIL_ENV,
  DOCUMENT_FIXTURES,
  EVENT_MATERIEL_FIXTURES,
  EVENT_PREFIX,
  EVENT_SCENARIOS,
  LOAN_SCENARIOS,
  PRODUCT_FIXTURES,
  PUBLIC_EVENT_FIXTURE,
  RESPONSIBLE_KEYS,
  TEAM_DESCRIPTION,
  TEAM_MARKER,
  TEAM_NAME,
  TEAM_PAGE_FIXTURE,
  TODO_FIXTURES,
  buildMaterialSpecs,
  type ResponsibleKey,
} from "./config.ts";
import {
  buildContactRequestPayloads,
  buildEventMaterielAllocationPayload,
  buildEventMaterielHeaderPayload,
  buildEventPayloads,
  buildEventPublicPatch,
  buildEventUnpublishPatch,
  buildLoanPayloads,
  buildMaterialPayloads,
  buildProductPayloads,
  buildProjectionHeaderPayload,
  buildProjectionSourcedPayload,
  buildPurchasePayloads,
  buildTeamdocPayloads,
  buildTeamPageCreatePayload,
  buildTeamPagePublishPayload,
  buildTodoPayloads,
  hasPublicEventData,
  isDemoEvent,
  localDay,
  selectRecipesForEvents,
  startOfToday,
  type DevUserLike,
  type EventRecordLike,
  type MaterialRecordLike,
  type RecipeIndexEntry,
  type RecipeSelection,
} from "./plan.ts";
import { PbClient, assertLocalTarget, loadEnv, resolveBaseUrl } from "./pb.ts";

// =============================================================================
// TYPES PB
// =============================================================================

interface TeamRecord {
  id: string;
  name: string;
  description?: string;
}

interface EventRecord {
  id: string;
  name: string;
  teams?: string[];
  listedPublicly?: boolean;
  publicTeams?: Array<{ id: string; name: string }>;
  publicDescription?: string;
  publicDateStart?: string;
  publicDateEnd?: string;
  publicLocation?: string;
}

interface TeamPageRecord {
  id: string;
  slug?: string;
  published?: boolean;
}

interface LoanRecord {
  id: string;
  eventId?: string | null;
}

interface RawUser {
  id: string;
  email: string;
  name?: string;
}

interface RawMaterialRecord {
  id: string;
  name: string;
  type?: string | null;
  location?: string | null;
}

interface CleanupPlan {
  team: TeamRecord | null;
  events: EventRecord[];
  eventsToUnpublish: EventRecord[];
  loans: LoanRecord[];
  materials: MaterialRecordLike[];
  teamdocs: Array<{ id: string }>;
  teamPages: TeamPageRecord[];
  contactRequests: Array<{ id: string }>;
}

interface SeedResult {
  team: TeamRecord;
  materialCount: number;
  eventCount: number;
  mealCount: number;
  productCount: number;
  purchaseCount: number;
  loanCount: number;
  projectionCount: number;
  eventMaterielCount: number;
  todoCount: number;
  documentCount: number;
  teamPageSlug: string;
  contactRequestCount: number;
  publishedEventCount: number;
  selectedTitles: string[];
  missingTypes: string[];
}

// =============================================================================
// AFFICHAGE
// =============================================================================

function fail(message: string): never {
  console.error(`\n[seed:demo] ${message}\n`);
  process.exit(1);
}

/**
 * Résout les emails des responsables depuis scripts_dev/.env.local. Un manque
 * est un échec explicite : le seed ne peut pas rattacher ses données à un
 * compte qui n'a pas été nommé par l'environnement.
 */
function resolveDevEmails(
  env: Record<string, string>,
): Record<ResponsibleKey, string> {
  const emails = {} as Record<ResponsibleKey, string>;
  const missing: string[] = [];
  for (const key of RESPONSIBLE_KEYS) {
    const varName = DEV_EMAIL_ENV[key];
    const email = String(env[varName] ?? "").trim();
    if (!email) {
      missing.push(varName);
      continue;
    }
    emails[key] = email;
  }
  if (missing.length > 0) {
    fail(
      `${missing.join(", ")} manquant(s) dans scripts_dev/.env.local.\n` +
        "   Renseigne l'email du compte dev correspondant (liste : docs/local/comptes-dev.md) :\n" +
        RESPONSIBLE_KEYS.map(
          (key) => `     ${DEV_EMAIL_ENV[key]}=<email ${key}>`,
        ).join("\n"),
    );
  }
  return emails;
}

function section(title: string): void {
  console.log(`\n${"=".repeat(72)}\n${title}\n${"=".repeat(72)}`);
}

function printCleanupPlan(plan: CleanupPlan): void {
  section("Nettoyage de la démo précédente");
  if (plan.team) {
    console.log(`   Équipe     : ${plan.team.name} (${plan.team.id})`);
  } else {
    console.log("   Équipe     : absente");
    if (plan.loans.length > 0) {
      console.log(
        `   Prêts orphelins (ownerName exact) : ${plan.loans.length}`,
      );
      console.log(
        "   Matériels/événements orphelins ignorés : aucun scope sûr sans équipe",
      );
    }
  }
  console.log(`   Événements : ${plan.events.length}`);
  if (plan.eventsToUnpublish.length > 0) {
    console.log(
      `   Événements à retirer du public : ${plan.eventsToUnpublish.length}`,
    );
  }
  console.log(`   Prêts      : ${plan.loans.length}`);
  console.log(`   Matériels  : ${plan.materials.length}`);
  console.log(`   Teamdocs   : ${plan.teamdocs.length}`);
  console.log(`   Pages publ.: ${plan.teamPages.length}`);
  console.log(`   Demandes   : ${plan.contactRequests.length}`);
}

function printRecipeSelection(selection: RecipeSelection): void {
  section("Recettes existantes retenues");
  console.log(`   Publiées dans la base : ${selection.publishedCount}`);
  console.log(`   Retenues pour la démo : ${selection.selectedTitles.length}`);
  for (const title of selection.selectedTitles) {
    console.log(`     - ${title}`);
  }
  if (selection.missingTypes.length > 0) {
    console.log(
      `   Types absents (repli) : ${selection.missingTypes.join(", ")}`,
    );
  }
}

function printSummary(
  result: SeedResult,
  users: Record<ResponsibleKey, DevUserLike>,
  today: Date,
): void {
  section(`Seed terminé — J = ${localDay(today)}`);
  console.log(`   Équipe      : ${result.team.name} (${result.team.id})`);
  console.log(`   Matériels   : ${result.materialCount}`);
  console.log(`   Événements  : ${result.eventCount}`);
  console.log(`   Repas       : ${result.mealCount}`);
  console.log(`   Produits    : ${result.productCount}`);
  console.log(`   Achats      : ${result.purchaseCount}`);
  console.log(`   Prêts       : ${result.loanCount}`);
  console.log(`   Projections : ${result.projectionCount}`);
  console.log(`   Matériel ev : ${result.eventMaterielCount}`);
  console.log(`   Tâches      : ${result.todoCount}`);
  console.log(`   Documents   : ${result.documentCount}`);
  console.log(`   Page publ.  : /cantines/${result.teamPageSlug} (publiée)`);
  console.log(`   Demandes    : ${result.contactRequestCount}`);
  console.log(`   Évén. publ. : ${result.publishedEventCount}`);
  console.log(`   Recettes    : ${result.selectedTitles.length}`);
  if (result.missingTypes.length > 0) {
    console.log(`   Types absents (repli) : ${result.missingTypes.join(", ")}`);
  }
  console.log("\n   Connexion :");
  for (const key of RESPONSIBLE_KEYS) {
    console.log(`     - ${users[key].email}`);
  }
  console.log("     (mot de passe dev : docs/local/comptes-dev.md)");
}

// =============================================================================
// CHARGEMENT
// =============================================================================

async function loadDevUsers(
  pb: PbClient,
  emails: Record<ResponsibleKey, string>,
): Promise<Record<ResponsibleKey, DevUserLike>> {
  const users = {} as Record<ResponsibleKey, DevUserLike>;
  for (const key of RESPONSIBLE_KEYS) {
    const email = emails[key];
    const found = await pb.listAll<RawUser>("users", `email = "${email}"`);
    const user = found[0];
    if (!user) {
      fail(
        `Compte dev introuvable : ${email}. Vérifie l'import et bun run scripts_dev/reset-dev-passwords.ts.`,
      );
    }
    users[key] = {
      id: user.id,
      email,
      name: String(user.name || email.split("@")[0]),
    };
  }
  return users;
}

async function findCleanupPlan(pb: PbClient): Promise<CleanupPlan> {
  const teams = await pb.listAll<TeamRecord>("teams", `name = "${TEAM_NAME}"`);
  const team = teams.find((candidate) => candidate.name === TEAM_NAME) ?? null;

  if (team && !String(team.description ?? "").includes(TEAM_MARKER)) {
    fail(
      `Une équipe « ${TEAM_NAME} » existe sans le marqueur ${TEAM_MARKER}. Refus de la supprimer : renomme-la ou retire-la à la main.`,
    );
  }

  if (!team) {
    // Repli : prêts orphelins d'un run interrompu après suppression de
    // l'équipe. Matériels et événements n'ont pas de scope sûr sans équipe.
    const loans = await pb.listAll<LoanRecord>(
      "materiel_loan",
      `ownerName = "${TEAM_NAME}"`,
    );
    return {
      team: null,
      events: [],
      eventsToUnpublish: [],
      loans,
      materials: [],
      teamdocs: [],
      teamPages: [],
      contactRequests: [],
    };
  }

  const teamEvents = await pb.listAll<EventRecord>(
    "events",
    `teams ~ "${team.id}"`,
  );
  const events = teamEvents.filter((event) =>
    isDemoEvent(event, team.id, EVENT_PREFIX),
  );
  // Un événement démo partagé avec une autre équipe n'est jamais supprimé :
  // on lui retire ses champs publics pour ne plus l'exposer publiquement.
  const eventsToUnpublish = teamEvents.filter(
    (event) =>
      !isDemoEvent(event, team.id, EVENT_PREFIX) && hasPublicEventData(event),
  );

  const loans = await pb.listAll<LoanRecord>(
    "materiel_loan",
    `ownerId = "${team.id}"`,
  );

  const rawMaterials = await pb.listAll<RawMaterialRecord>(
    "materiel",
    `teamId = "${team.id}"`,
  );
  const materials: MaterialRecordLike[] = rawMaterials.map((material) => ({
    id: material.id,
    name: material.name,
    type: material.type ?? "other",
    location: material.location ?? "",
  }));

  const teamdocs = await pb.listAll<{ id: string }>(
    "teamdocs",
    `teamId = "${team.id}"`,
  );
  const teamPages = await pb.listAll<TeamPageRecord>(
    "team_pages",
    `team = "${team.id}"`,
  );
  const contactRequests = await pb.listAll<{ id: string }>(
    "team_contact_requests",
    `team = "${team.id}"`,
  );

  return {
    team,
    events,
    eventsToUnpublish,
    loans,
    materials,
    teamdocs,
    teamPages,
    contactRequests,
  };
}

// =============================================================================
// NETTOYAGE
// =============================================================================

async function applyCleanup(pb: PbClient, plan: CleanupPlan): Promise<void> {
  section("Nettoyage");
  for (const event of plan.events) {
    await pb.remove("events", event.id);
  }
  console.log(`   Événements supprimés : ${plan.events.length}`);

  for (const event of plan.eventsToUnpublish) {
    await pb.update("events", event.id, buildEventUnpublishPatch());
  }
  if (plan.eventsToUnpublish.length > 0) {
    console.log(
      `   Événements retirés du public : ${plan.eventsToUnpublish.length}`,
    );
  }

  for (const loan of plan.loans) {
    await pb.remove("materiel_loan", loan.id);
  }
  console.log(`   Prêts supprimés      : ${plan.loans.length}`);

  // Après les prêts : le hook materiel-delete-guard refuse un matériel
  // encore engagé dans un prêt actif.
  for (const material of plan.materials) {
    await pb.remove("materiel", material.id);
  }
  console.log(`   Matériels supprimés  : ${plan.materials.length}`);

  for (const teamdoc of plan.teamdocs) {
    await pb.remove("teamdocs", teamdoc.id);
  }
  console.log(`   Teamdocs supprimés   : ${plan.teamdocs.length}`);

  for (const request of plan.contactRequests) {
    await pb.remove("team_contact_requests", request.id);
  }
  console.log(`   Demandes supprimées  : ${plan.contactRequests.length}`);

  for (const page of plan.teamPages) {
    await pb.remove("team_pages", page.id);
  }
  console.log(`   Pages publ. supprimées: ${plan.teamPages.length}`);

  if (plan.team) {
    await pb.remove("teams", plan.team.id);
    console.log(`   Équipe supprimée     : ${plan.team.name}`);
  }
  console.log("   Nettoyage terminé.");
}

async function cleanupIfAny(pb: PbClient, plan: CleanupPlan): Promise<void> {
  if (!plan.team && plan.loans.length === 0) {
    section("Nettoyage");
    console.log("   Rien à nettoyer.");
    return;
  }
  await applyCleanup(pb, plan);
}

// =============================================================================
// CRÉATION
// =============================================================================

async function createSeed(
  pb: PbClient,
  users: Record<ResponsibleKey, DevUserLike>,
  selection: RecipeSelection,
  today: Date,
): Promise<SeedResult> {
  section("Création des données de démonstration");

  const team = await pb.create<TeamRecord>("teams", {
    name: TEAM_NAME,
    description: TEAM_DESCRIPTION,
    members: RESPONSIBLE_KEYS.map((key) => users[key].id),
    owners: RESPONSIBLE_KEYS.map((key) => users[key].id),
    isPublic: false,
  });
  console.log(`   Équipe : ${team.name} (${team.id})`);

  // --- Page publique : créer en brouillon (le hook force published=false et
  // génère le slug), puis publier. --------------------------------------------
  const draftPage = await pb.create<TeamPageRecord>(
    "team_pages",
    buildTeamPageCreatePayload(TEAM_PAGE_FIXTURE, team.id),
  );
  const publishedPage = await pb.update<TeamPageRecord>(
    "team_pages",
    draftPage.id,
    buildTeamPagePublishPayload(),
  );
  if (publishedPage.published !== true || !publishedPage.slug) {
    throw new Error(
      `Page publique non publiée ou sans slug (published=${publishedPage.published}, slug=${publishedPage.slug}).`,
    );
  }
  console.log(
    `   Page publique : ${publishedPage.slug} (brouillon ${draftPage.id} → publiée)`,
  );

  // --- Demandes de contact de démonstration ---------------------------------
  const contactPlans = buildContactRequestPayloads(
    CONTACT_REQUEST_FIXTURES,
    team.id,
    users,
    today,
  );
  for (const { payload } of contactPlans) {
    await pb.create("team_contact_requests", payload);
  }
  console.log(`   Demandes de contact : ${contactPlans.length}`);

  // --- Matériel (catalogue de l'app) ---
  const materialPlans = buildMaterialPayloads(
    buildMaterialSpecs(),
    team.id,
    users.ghalb.id,
  );
  const materialsByKey = new Map<string, MaterialRecordLike>();
  for (const { spec, payload } of materialPlans) {
    const record = await pb.create<{ id: string; name?: string }>(
      "materiel",
      payload,
    );
    materialsByKey.set(spec.key, {
      id: record.id,
      name: record.name ?? spec.name,
      type: spec.type,
      location: spec.location,
    });
  }
  console.log(`   Matériels : ${materialPlans.length}`);

  // --- Événements et menus ---
  const eventPlans = buildEventPayloads(selection.plans, team.id, users, today);
  const eventsByKey = new Map<string, EventRecordLike>();
  let mealCount = 0;
  for (const { scenario, payload } of eventPlans) {
    const record = await pb.create<{ id: string; name?: string }>(
      "events",
      payload,
    );
    eventsByKey.set(scenario.key, {
      id: record.id,
      name: record.name ?? scenario.name,
    });
    mealCount += scenario.meals.length;
    console.log(
      `   Événement ${scenario.key} : ${record.name ?? scenario.name} (${record.id})`,
    );
  }

  // --- Événement publié : l'événement confirmé à venir est publié sur la
  // page de l'équipe démo (`publicTeams`, le hook recalcule `listedPublicly`)
  // avec ses quatre champs publics distincts. --------------------------------
  const publicEvent = eventsByKey.get(PUBLIC_EVENT_FIXTURE.eventKey);
  if (!publicEvent) {
    throw new Error(
      `Événement à publier introuvable : ${PUBLIC_EVENT_FIXTURE.eventKey}.`,
    );
  }
  await pb.update(
    "events",
    publicEvent.id,
    buildEventPublicPatch(PUBLIC_EVENT_FIXTURE, today, {
      id: team.id,
      name: team.name,
    }),
  );
  console.log(`   Événement publié : ${publicEvent.name}`);

  // --- Produits et achats (événements passé et en cours seulement) ---
  let productCount = 0;
  let purchaseCount = 0;
  for (const eventKey of ["past", "current"] as const) {
    const event = eventsByKey.get(eventKey);
    if (!event) continue;

    const fixtures = PRODUCT_FIXTURES[eventKey];
    const productPlans = buildProductPayloads(fixtures, event.id, users, today);
    const productIdByName = new Map<string, string>();
    for (const { fixture, payload } of productPlans) {
      const record = await pb.create<{ id: string }>("products", payload);
      productIdByName.set(fixture.productName, record.id);
    }
    productCount += productPlans.length;

    const purchasePlans = buildPurchasePayloads(
      fixtures,
      event.id,
      productIdByName,
      users,
      today,
    );
    for (const { payload } of purchasePlans) {
      await pb.create("purchases", payload);
    }
    purchaseCount += purchasePlans.length;
    console.log(
      `   ${eventKey} : ${productPlans.length} produits, ${purchasePlans.length} achats`,
    );
  }

  // --- Prêts et projections event_materiel ---
  const loanPlans = buildLoanPayloads(
    LOAN_SCENARIOS,
    materialsByKey,
    eventsByKey,
    users,
    { id: team.id, name: team.name ?? TEAM_NAME },
    today,
  );

  let projectionCount = 0;
  for (const { scenario, payload } of loanPlans) {
    const loan = await pb.create<{ id: string; eventId?: string | null }>(
      "materiel_loan",
      payload,
    );
    if (!loan.eventId || !scenario.eventKey) continue;

    const event = eventsByKey.get(scenario.eventKey);
    if (!event) continue;

    const user = users[scenario.responsible];
    for (const item of scenario.items) {
      const material = materialsByKey.get(item.materialKey);
      if (!material) continue;
      const projectionItem = { material, quantity: item.quantity };

      const header = await pb.create<{ id: string }>(
        "event_materiel",
        buildProjectionHeaderPayload(
          projectionItem,
          event.id,
          loan.id,
          user.id,
        ),
      );
      await pb.create(
        "event_materiel",
        buildProjectionSourcedPayload(
          projectionItem,
          event.id,
          loan.id,
          header.id,
          user.name,
          team.name ?? TEAM_NAME,
          user.id,
        ),
      );
      projectionCount += 2;
    }
  }
  console.log(
    `   Prêts : ${loanPlans.length} (projections event_materiel : ${projectionCount})`,
  );

  // --- Matériel event et tâches (événements en cours et à venir) ---
  let eventMaterielCount = 0;
  let todoCount = 0;
  for (const eventKey of ["current", "upcoming"] as const) {
    const event = eventsByKey.get(eventKey);
    if (!event) continue;

    let materielRows = 0;
    for (const fixture of EVENT_MATERIEL_FIXTURES[eventKey]) {
      const header = await pb.create<{ id: string }>(
        "event_materiel",
        buildEventMaterielHeaderPayload(fixture, event.id, users.ghalb.id),
      );
      materielRows++;

      const allocation = buildEventMaterielAllocationPayload(
        fixture,
        event.id,
        header.id,
        users,
        users.ghalb.id,
      );
      if (allocation) {
        await pb.create("event_materiel", allocation);
        materielRows++;
      }
    }
    eventMaterielCount += materielRows;

    const todoPlans = buildTodoPayloads(
      TODO_FIXTURES[eventKey],
      event.id,
      users,
      today,
    );
    for (const { payload } of todoPlans) {
      await pb.create("event_todos", payload);
    }
    todoCount += todoPlans.length;

    console.log(
      `   ${eventKey} : ${materielRows} lignes event_materiel, ${todoPlans.length} tâches`,
    );
  }

  // --- Documents d'équipe et d'événement (teamdocs) ---
  const documentPlans = buildTeamdocPayloads(
    DOCUMENT_FIXTURES,
    team.id,
    eventsByKey,
  );
  for (const { payload } of documentPlans) {
    await pb.create("teamdocs", payload);
  }
  console.log(`   Documents : ${documentPlans.length}`);

  return {
    team,
    materialCount: materialPlans.length,
    eventCount: eventPlans.length,
    mealCount,
    productCount,
    purchaseCount,
    loanCount: loanPlans.length,
    projectionCount,
    eventMaterielCount,
    todoCount,
    documentCount: documentPlans.length,
    teamPageSlug: publishedPage.slug,
    contactRequestCount: contactPlans.length,
    publishedEventCount: 1,
    selectedTitles: selection.selectedTitles,
    missingTypes: selection.missingTypes,
  };
}

// =============================================================================
// MAIN
// =============================================================================

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has("--dry-run");
  const cleanOnly = args.has("--clean-only");
  const allowRemote = args.has("--allow-remote");

  const env = loadEnv(join(import.meta.dir, "..", ".env.local"));
  const baseUrl = resolveBaseUrl(env);
  assertLocalTarget(baseUrl, allowRemote);

  const adminEmail = env.PB_ADMIN_EMAIL;
  const adminPassword = env.PB_ADMIN_PASSWORD;
  if (!adminEmail || !adminPassword) {
    fail(
      "PB_ADMIN_EMAIL / PB_ADMIN_PASSWORD absents de scripts_dev/.env.local.",
    );
  }

  const devEmails = resolveDevEmails(env);

  const today = startOfToday();
  section(`seed:demo — cible ${baseUrl} — J = ${localDay(today)}`);

  const pb = await PbClient.auth(baseUrl, adminEmail, adminPassword);
  console.log("   Superuser authentifié.");

  const users = await loadDevUsers(pb, devEmails);
  console.log(
    `   Comptes : ${RESPONSIBLE_KEYS.map((key) => users[key].email).join(", ")}`,
  );

  const plan = await findCleanupPlan(pb);
  printCleanupPlan(plan);

  if (dryRun) {
    if (!cleanOnly) {
      const recipes = await pb.listAll<RecipeIndexEntry>("recipes");
      printRecipeSelection(
        selectRecipesForEvents(recipes, EVENT_SCENARIOS, today),
      );
    }
    section("Dry run — aucune écriture");
    return;
  }

  if (cleanOnly) {
    await cleanupIfAny(pb, plan);
    section("Clean only — aucune création");
    return;
  }

  // Valider les recettes AVANT de supprimer la démo précédente : un catalogue
  // vide ne doit pas laisser la base sans données de démonstration.
  const recipes = await pb.listAll<RecipeIndexEntry>("recipes");
  const selection = selectRecipesForEvents(recipes, EVENT_SCENARIOS, today);
  if (selection.publishedCount === 0) {
    fail(
      "Aucune recette publiée dans la base : impossible de garnir les menus.",
    );
  }

  await cleanupIfAny(pb, plan);

  const result = await createSeed(pb, users, selection, today);
  printSummary(result, users, today);
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});

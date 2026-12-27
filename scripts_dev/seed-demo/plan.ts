/**
 * plan.ts — calculs purs du seed de démonstration.
 *
 * Aucune dépendance PocketBase : les dates, la sélection des recettes et les
 * payloads sont testés dans `plan.test.ts`. `index.ts` se contente d'envoyer
 * ces payloads à l'API.
 */

import {
  EVENT_PREFIX,
  RESPONSIBLE_KEYS,
  type ContactRequestFixture,
  type DocumentFixture,
  type EventMaterielFixture,
  type EventScenario,
  type LoanScenario,
  type MaterialSpec,
  type ProductFixture,
  type PublicEventFixture,
  type RecipeTypeR,
  type ResponsibleKey,
  type TeamPageFixture,
  type TodoFixture,
} from "./config.ts";

// =============================================================================
// TYPES
// =============================================================================

export interface DevUserLike {
  id: string;
  name: string;
  email: string;
}

export interface MaterialRecordLike {
  id: string;
  name: string;
  type: string;
  location: string;
}

export interface EventRecordLike {
  id: string;
  name: string;
}

export interface RecipeIndexEntry {
  id: string;
  title: string;
  typeR?: string | null;
  draft?: boolean;
  status?: string | null;
}

export interface MealPlanRecipe {
  recipeUuid: string;
  plates: number;
  typeR: RecipeTypeR;
}

export interface MealPlan {
  id: string;
  date: string;
  guests: number;
  recipes: MealPlanRecipe[];
}

export interface EventPlan {
  scenario: EventScenario;
  meals: MealPlan[];
}

export interface RecipeSelection {
  plans: EventPlan[];
  missingTypes: RecipeTypeR[];
  selectedTitles: string[];
  publishedCount: number;
}

export interface ProjectionItem {
  material: MaterialRecordLike;
  quantity: number;
}

type UsersByKey = Record<ResponsibleKey, DevUserLike>;

// =============================================================================
// DATES
// =============================================================================

export function localDay(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function startOfToday(now: Date = new Date()): Date {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  return date;
}

/** Jour local visé, décalé de `offset` jours. */
export function dayFrom(today: Date, offset: number): string {
  const date = new Date(today);
  date.setDate(date.getDate() + offset);
  return localDay(date);
}

/**
 * Instant ISO à `hour` UTC. Midi par défaut : la partie date reste le jour
 * local visé pour les fuseaux usuels.
 */
export function isoAt(dayString: string, hour = 12): string {
  const hh = String(hour).padStart(2, "0");
  return `${dayString}T${hh}:00:00.000Z`;
}

// =============================================================================
// RECETTES / MENUS
// =============================================================================

export function normalizeRecipeType(
  typeR: string | null | undefined,
): RecipeTypeR {
  return typeR === "entree" || typeR === "plat" || typeR === "dessert"
    ? typeR
    : "autre";
}

/**
 * Sélectionne des recettes existantes par type, de façon déterministe (tri
 * par titre puis curseur par type). Les recettes en brouillon ou supprimées
 * sont écartées. Un type absent est signalé, pas fatal.
 */
export function selectRecipesForEvents(
  recipes: RecipeIndexEntry[],
  scenarios: EventScenario[],
  today: Date,
): RecipeSelection {
  const published = recipes.filter(
    (recipe) => recipe.title && !recipe.draft && recipe.status !== "deleted",
  );

  const byType = new Map<RecipeTypeR, RecipeIndexEntry[]>();
  for (const recipe of published) {
    const type = normalizeRecipeType(recipe.typeR);
    const list = byType.get(type) ?? [];
    list.push(recipe);
    byType.set(type, list);
  }
  for (const list of byType.values()) {
    list.sort((a, b) => a.title.localeCompare(b.title));
  }

  const cursors = new Map<RecipeTypeR, number>();
  const missingTypes = new Set<RecipeTypeR>();
  const selectedTitles = new Set<string>();
  const plans: EventPlan[] = [];

  for (const scenario of scenarios) {
    const meals: MealPlan[] = [];
    scenario.meals.forEach((meal, mealIndex) => {
      const mealRecipes: MealPlanRecipe[] = [];

      for (const requested of meal.recipeTypes) {
        const list = byType.get(requested);
        if (!list || list.length === 0) {
          missingTypes.add(requested);
          continue;
        }
        const cursor = cursors.get(requested) ?? 0;
        const recipe = list[cursor % list.length];
        cursors.set(requested, cursor + 1);
        selectedTitles.add(recipe.title);
        mealRecipes.push({
          recipeUuid: recipe.id,
          plates: meal.guests,
          typeR: requested,
        });
      }

      // Un menu vide n'apprend rien au click-through : à défaut du type
      // demandé, on pose la première recette publiée disponible.
      if (mealRecipes.length === 0 && published.length > 0) {
        const fallback = published[0];
        selectedTitles.add(fallback.title);
        mealRecipes.push({
          recipeUuid: fallback.id,
          plates: meal.guests,
          typeR: normalizeRecipeType(fallback.typeR),
        });
      }

      meals.push({
        id: `demo-meal-${scenario.key}-${mealIndex + 1}`,
        date: isoAt(dayFrom(today, meal.offset), meal.hour),
        guests: meal.guests,
        recipes: mealRecipes,
      });
    });

    plans.push({ scenario, meals });
  }

  return {
    plans,
    missingTypes: [...missingTypes],
    selectedTitles: [...selectedTitles].sort((a, b) => a.localeCompare(b)),
    publishedCount: published.length,
  };
}

// =============================================================================
// PAYLOADS
// =============================================================================

export function buildMaterialPayloads(
  specs: MaterialSpec[],
  teamId: string,
  createdBy: string,
): Array<{ spec: MaterialSpec; payload: Record<string, unknown> }> {
  return specs.map((spec) => ({
    spec,
    payload: {
      name: spec.name,
      type: spec.type,
      description: "Matériel de démonstration (seed:demo).",
      ownerUser: null,
      teamId,
      deleted: false,
      createdBy,
      quantity: spec.quantity,
      repairQuantity: spec.repairQuantity,
      location: spec.location,
      shareableWith: null,
      isStorage: false,
      storeIn: null,
    },
  }));
}

export function buildEventPayloads(
  plans: EventPlan[],
  teamId: string,
  users: UsersByKey,
  today: Date,
): Array<{ scenario: EventScenario; payload: Record<string, unknown> }> {
  return plans.map(({ scenario, meals }) => ({
    scenario,
    payload: {
      name: scenario.name,
      createdBy: users[scenario.createdBy].id,
      date: null,
      dateStart: isoAt(dayFrom(today, scenario.startOffset)),
      dateEnd: isoAt(dayFrom(today, scenario.endOffset)),
      description: scenario.description,
      minContrib: scenario.minContrib,
      teams: [teamId],
      status: scenario.status,
      guestUsers: [],
      location: scenario.location,
      meals,
      contributors: RESPONSIBLE_KEYS.map((key) => ({
        id: users[key].id,
        name: users[key].name,
        status: "accepted",
        invitedAt: isoAt(dayFrom(today, scenario.startOffset - 7)),
        respondedAt: isoAt(dayFrom(today, scenario.startOffset - 6)),
        teamId,
        isKTeamMember: true,
      })),
      todos: [],
    },
  }));
}

export function buildProductPayloads(
  fixtures: ProductFixture[],
  eventId: string,
  users: UsersByKey,
  today: Date,
): Array<{ fixture: ProductFixture; payload: Record<string, unknown> }> {
  return fixtures.map((fixture) => {
    const spec = {
      pF: false,
      pS: false,
      quantity: { q: fixture.quantity, u: fixture.unit },
    };
    const stockReel = fixture.stock
      ? JSON.stringify({
          quantity: String(fixture.stock.quantity),
          unit: fixture.stock.unit,
          notes: fixture.stock.notes,
          dateTime: isoAt(dayFrom(today, 0)),
        })
      : null;

    return {
      fixture,
      payload: {
        eventId,
        ingredientRef: null,
        productName: fixture.productName,
        productType: fixture.productType,
        pF: false,
        pS: false,
        store: { storeName: fixture.store },
        who: [users[fixture.who].name],
        status: "active",
        stockReel,
        updatedBy: users[fixture.who].id,
        isSynced: true,
        isMerged: false,
        mergedFrom: null,
        mergeDate: null,
        mergeReason: null,
        mergedInto: null,
        totalNeededOverride: null,
        specs: JSON.stringify(spec),
        deleted: false,
      },
    };
  });
}

export function buildPurchasePayloads(
  fixtures: ProductFixture[],
  eventId: string,
  productIdByName: Map<string, string>,
  users: UsersByKey,
  today: Date,
): Array<{ productName: string; payload: Record<string, unknown> }> {
  const result: Array<{
    productName: string;
    payload: Record<string, unknown>;
  }> = [];

  for (const fixture of fixtures) {
    const productId = productIdByName.get(fixture.productName);
    if (!productId) continue;

    for (const purchase of fixture.purchases) {
      result.push({
        productName: fixture.productName,
        payload: {
          eventId,
          unit: purchase.unit,
          quantity: purchase.quantity,
          notes: "",
          price: purchase.price,
          who: users[purchase.who].name,
          createdBy: users[purchase.who].id,
          orderDate: dayFrom(today, purchase.orderOffset),
          deliveryDate: dayFrom(today, purchase.deliveryOffset),
          invoiceId: null,
          invoiceTotal: null,
          products: [productId],
          status: purchase.status,
          store: purchase.store,
          deleted: false,
        },
      });
    }
  }

  return result;
}

export function buildLoanPayloads(
  scenarios: LoanScenario[],
  materialsByKey: Map<string, MaterialRecordLike>,
  eventsByKey: Map<string, EventRecordLike>,
  users: UsersByKey,
  team: { id: string; name: string },
  today: Date,
): Array<{ scenario: LoanScenario; payload: Record<string, unknown> }> {
  return scenarios.map((scenario) => {
    const user = users[scenario.responsible];

    const materiels = scenario.items.map((item) => {
      const material = materialsByKey.get(item.materialKey);
      if (!material) {
        throw new Error(
          `Matériel inconnu dans le scénario de prêt « ${scenario.key} » : ${item.materialKey}`,
        );
      }
      return {
        materielId: material.id,
        materielName: material.name,
        quantity: item.quantity,
        ...(item.lost !== undefined ? { lostQuantity: item.lost } : {}),
        ...(item.broken !== undefined ? { brokenQuantity: item.broken } : {}),
      };
    });

    const event = scenario.eventKey
      ? eventsByKey.get(scenario.eventKey)
      : undefined;
    const returnedAt =
      scenario.returnedOffset !== undefined
        ? isoAt(dayFrom(today, scenario.returnedOffset))
        : null;

    return {
      scenario,
      payload: {
        startDate: dayFrom(today, scenario.startOffset),
        endDate: dayFrom(today, scenario.endOffset),
        expectedReturnDate:
          scenario.expectedOffset !== undefined
            ? dayFrom(today, scenario.expectedOffset)
            : null,
        responsibleId: user.id,
        responsibleName: user.name,
        ownerId: team.id,
        ownerName: team.name,
        materiels,
        notes: `Démo click-through — ${scenario.notes}`,
        status: scenario.status,
        // `completedAt` n'est pas lu par la phase ; le fait du retour vit
        // dans `returnedAt` (cf. docs/pocketbase-flux-metier.md).
        completedAt: null,
        returnedAt,
        returnNotes: scenario.returnNotes ?? null,
        eventId: event?.id ?? null,
        eventName: event?.name ?? null,
        borrowerUser: user.id,
        createdBy: user.id,
      },
    };
  });
}

// =============================================================================
// DOCUMENTS (teamdocs)
// =============================================================================

/**
 * Payloads `teamdocs` : un document d'équipe porte `teamId`, un document
 * d'événement porte `eventId` (jamais les deux), comme les deux chemins de
 * création de l'app. Le statut `doc` et les tags sont communs.
 */
export function buildTeamdocPayloads(
  fixtures: DocumentFixture[],
  teamId: string,
  eventsByKey: Map<string, EventRecordLike>,
): Array<{ fixture: DocumentFixture; payload: Record<string, unknown> }> {
  return fixtures.map((fixture) => {
    const base = {
      title: fixture.title,
      content: fixture.content,
      status: "doc",
      tags: fixture.tags,
    };

    if (!fixture.eventKey) {
      return { fixture, payload: { ...base, teamId } };
    }

    const event = eventsByKey.get(fixture.eventKey);
    if (!event) {
      throw new Error(
        `Événement inconnu dans le document « ${fixture.title} » : ${fixture.eventKey}`,
      );
    }
    return { fixture, payload: { ...base, eventId: event.id } };
  });
}

// =============================================================================
// MATÉRIEL EVENT (header + allocation) ET TÂCHES
// =============================================================================

/** Besoin : header sans `groupId`, statut `to_find`, aucune allocation. */
export function buildEventMaterielHeaderPayload(
  fixture: EventMaterielFixture,
  eventId: string,
  createdBy: string,
): Record<string, unknown> {
  return {
    eventId,
    name: fixture.name,
    quantity: fixture.quantity,
    type: fixture.type,
    status: "to_find",
    groupId: null,
    specs: null,
    deleted: false,
    who: null,
    where: null,
    sourceMaterielId: null,
    loanId: null,
    notes: null,
    createdBy,
    fromTeamName: null,
  };
}

/**
 * Apport rattaché au header. Invariant du store : une allocation (avec
 * `groupId`) n'est jamais `to_find`. `null` quand le besoin n'est pas couvert.
 */
export function buildEventMaterielAllocationPayload(
  fixture: EventMaterielFixture,
  eventId: string,
  headerId: string,
  users: UsersByKey,
  createdBy: string,
): Record<string, unknown> | null {
  const provided = fixture.provided;
  if (!provided) return null;

  return {
    eventId,
    name: fixture.name,
    quantity: provided.quantity,
    type: fixture.type,
    status: provided.status ?? "confirmed",
    groupId: headerId,
    specs: null,
    deleted: false,
    who: users[provided.who].name,
    where: provided.where,
    sourceMaterielId: null,
    loanId: null,
    notes: null,
    createdBy,
    fromTeamName: null,
  };
}

/** Payloads `event_todos` : même mapping que le store (`toPbPayload`). */
export function buildTodoPayloads(
  fixtures: TodoFixture[],
  eventId: string,
  users: UsersByKey,
  today: Date,
): Array<{ fixture: TodoFixture; payload: Record<string, unknown> }> {
  return fixtures.map((fixture) => ({
    fixture,
    payload: {
      eventId,
      task: fixture.task,
      taskDescription: fixture.description ?? "",
      dueDate:
        fixture.dueOffset !== undefined
          ? dayFrom(today, fixture.dueOffset)
          : null,
      priority: fixture.priority ?? "medium",
      status: fixture.status ?? "todo",
      taskOn: fixture.taskOn,
      requiredPeopleNb: fixture.requiredPeopleNb ?? 1,
      assignedTo: (fixture.assignedTo ?? []).map((key) => users[key].id),
      locked: false,
    },
  }));
}

// =============================================================================
// PROJECTIONS event_materiel D'UN PRÊT
// =============================================================================

export function buildProjectionHeaderPayload(
  item: ProjectionItem,
  eventId: string,
  loanId: string,
  createdBy: string,
): Record<string, unknown> {
  return {
    eventId,
    name: item.material.name,
    quantity: item.quantity,
    type: item.material.type,
    status: "to_find",
    groupId: null,
    specs: null,
    deleted: false,
    who: null,
    where: null,
    sourceMaterielId: null,
    notes: null,
    createdBy,
    fromTeamName: null,
    loanId,
  };
}

export function buildProjectionSourcedPayload(
  item: ProjectionItem,
  eventId: string,
  loanId: string,
  headerId: string,
  responsibleName: string,
  teamName: string,
  createdBy: string,
): Record<string, unknown> {
  return {
    eventId,
    name: item.material.name,
    quantity: item.quantity,
    type: item.material.type,
    status: "confirmed",
    groupId: headerId,
    specs: null,
    deleted: false,
    who: responsibleName,
    where: item.material.location,
    sourceMaterielId: item.material.id,
    notes: null,
    createdBy,
    fromTeamName: teamName,
    loanId,
  };
}

// =============================================================================
// PAGE PUBLIQUE D'ÉQUIPE, DEMANDES DE CONTACT ET ÉVÉNEMENT PUBLIÉ
// =============================================================================

/**
 * Création de la page publique : toujours en brouillon (`published: false`) ;
 * le hook de création force de toute façon `published = false` et génère le
 * slug côté serveur. La publication est un update séparé.
 */
export function buildTeamPageCreatePayload(
  fixture: TeamPageFixture,
  teamId: string,
): Record<string, unknown> {
  return {
    team: teamId,
    name: fixture.name,
    city: fixture.city,
    summary: fixture.summary,
    body: fixture.body,
    contactEmail: fixture.contactEmail,
    contactFormEnabled: fixture.contactFormEnabled,
    region: fixture.region,
    published: false,
  };
}

export function buildTeamPagePublishPayload(): Record<string, unknown> {
  return { published: true };
}

/**
 * Demandes de contact de démonstration : `messages` est posé explicitement
 * (tableau JSON, réponse de démo en `author: "team"` datée relativement à J),
 * avec l'objet et le jeton de conversation fixes de chaque fixture.
 */
export function buildContactRequestPayloads(
  fixtures: ContactRequestFixture[],
  teamId: string,
  users: UsersByKey,
  today: Date,
): Array<{ fixture: ContactRequestFixture; payload: Record<string, unknown> }> {
  return fixtures.map((fixture) => ({
    fixture,
    payload: {
      team: teamId,
      senderName: fixture.senderName,
      senderEmail: fixture.senderEmail,
      subject: fixture.subject,
      message: fixture.message,
      status: fixture.status,
      replyToken: fixture.replyToken,
      messages: fixture.reply
        ? [
            {
              at: isoAt(
                dayFrom(today, fixture.reply.offset),
                fixture.reply.hour,
              ),
              author: "team",
              byName: users[fixture.reply.byName].name,
              body: fixture.reply.body,
              emailOk: true,
            },
          ]
        : [],
    },
  }));
}

/**
 * Opt-in public de l'événement : le snapshot `publicTeams` de l'équipe démo
 * (`listedPublicly` est recalculé par le hook serveur) et les quatre champs
 * publics, dont les dates relatives à J (fin optionnelle → `null`).
 */
export function buildEventPublicPatch(
  fixture: PublicEventFixture,
  today: Date,
  team: { id: string; name: string },
): Record<string, unknown> {
  return {
    publicTeams: [{ id: team.id, name: team.name }],
    publicDescription: fixture.publicDescription,
    publicDateStart: isoAt(dayFrom(today, fixture.publicStartOffset)),
    publicDateEnd:
      fixture.publicEndOffset !== undefined
        ? isoAt(dayFrom(today, fixture.publicEndOffset))
        : null,
    publicLocation: fixture.publicLocation,
  };
}

/** Retire un événement démo partagé du public sans supprimer le record. */
export function buildEventUnpublishPatch(): Record<string, unknown> {
  return {
    publicTeams: [],
    publicDescription: "",
    publicDateStart: null,
    publicDateEnd: null,
    publicLocation: "",
  };
}

/** Vrai si l'événement porte une trace publique à retirer au nettoyage. */
export function hasPublicEventData(event: {
  listedPublicly?: boolean | null;
  publicTeams?: unknown[] | null;
  publicDescription?: string | null;
  publicDateStart?: string | null;
  publicDateEnd?: string | null;
  publicLocation?: string | null;
}): boolean {
  return Boolean(
    event.listedPublicly ||
    (Array.isArray(event.publicTeams) && event.publicTeams.length > 0) ||
    event.publicDescription ||
    event.publicDateStart ||
    event.publicDateEnd ||
    event.publicLocation,
  );
}

// =============================================================================
// NETTOYAGE
// =============================================================================

/** Un event est « à nous » si son nom est préfixé et qu'il ne porte que la
 *  team démo : un event partagé avec une vraie team n'est jamais supprimé. */
export function isDemoEvent(
  event: { name?: string | null; teams?: string[] | null },
  teamId: string,
  prefix: string = EVENT_PREFIX,
): boolean {
  return (
    typeof event.name === "string" &&
    event.name.startsWith(prefix) &&
    Array.isArray(event.teams) &&
    event.teams.length === 1 &&
    event.teams[0] === teamId
  );
}

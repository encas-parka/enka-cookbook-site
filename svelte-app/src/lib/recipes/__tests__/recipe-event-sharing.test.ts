/**
 * @vitest-environment jsdom
 */

/**
 * Partage recette ↔ event — seam stores.
 *
 * Seam : vrais `RecipesStore` / `EventsStore` + vrai pb-sync + transport PB
 * factice, fake-indexeddb pour le vrai Dexie. Les seeds passent par le
 * serveur factice ET Dexie, comme les tests RSVP du store d'events.
 *
 * Contrat épinglé : miroir client de l'updateRule (auteur, permissionWrite,
 * participant d'un event lié), fork idempotent par (racine, event) avec ses
 * champs dérivés, réécriture de menu sous verrou, lien explicite + entrée
 * non datée, retrait (révocation), scan des events vivants référençants.
 */

const session = vi.hoisted(() => ({
  userId: "userghald00001",
  userName: "ghald",
  userEmail: "ghald@enka-dev.local",
  userTeams: ["t12team00000001"],
  isAuthenticated: true,
}));

vi.mock("$lib/services/pb-users", () => ({
  lookupUsersByEmails: vi.fn(),
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: session,
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb, pbDate } from "$lib/stores/__tests__/harness/stub-pb";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { clearDexie } from "$lib/stores/__tests__/harness/seed-dexie";
import {
  makeEvent,
  makeRecipeRecord,
  T0,
  TEST_EVENT_ID,
  TEST_RECIPE_ID,
  TEST_TEAM_ID,
} from "$lib/stores/__tests__/harness/fixtures";
import {
  db,
  pb,
  RecordForbiddenError,
  RecordReferencedError,
  RecordWriteDeniedError,
} from "$lib/db-sync/pb-sync";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { recipesStore } from "$lib/stores/RecipesStore.svelte";
import { ResourceLockedError } from "$lib/services/pb-locks";
import type { EnrichedEvent, EventMeal } from "$lib/types/events.d";
import type { Recettes } from "$lib/types/pb";
import {
  canEditRecipe,
  findEventFork,
  findEventsReferencingRecipe,
  forkRecipeForEvent,
  hasMultiplePotentialEditors,
  linkRecipeToEvent,
  resolveRecipeDeleteError,
  unlinkRecipeFromEvent,
} from "../recipe-event-sharing";

const SESSION_USER = "userghald00001";
const OTHER_USER = "userauthor00001";
const PARTICIPANT_USER = "userparticipan1";
const SECOND_EVENT_ID = "t12event00000002";
const OTHER_RECIPE_ID = "t12recipe000002";
const COLLISION_RECIPE_ID = "t12recipe000099";
const LOCK_RESOURCE_ID = `event_${TEST_EVENT_ID}`;

let seedSeq = 0;
/** `updated` strictement croissant : le bridge ignore un record identique. */
function nextUpdated(): string {
  return pbDate(new Date(T0.getTime() + ++seedSeq * 60_000));
}

function makeMeal(
  recipeUuid: string,
  overrides: Partial<EventMeal> = {},
): EventMeal {
  return {
    id: `meal${++seedSeq}`,
    date: "2026-12-19 12:00:00.000Z",
    guests: 6,
    recipes: [{ recipeUuid, plates: 6, typeR: "dessert" }],
    ...overrides,
  };
}

function linkedEvent(overrides: Partial<EnrichedEvent> = {}): EnrichedEvent {
  return makeEvent({
    id: TEST_EVENT_ID,
    name: "Fête des voisins",
    createdBy: OTHER_USER,
    status: "confirmed",
    guestUsers: [SESSION_USER],
    teams: [],
    dateStart: "2026-12-19",
    dateEnd: "2026-12-19",
    updated: nextUpdated(),
    meals: [makeMeal(TEST_RECIPE_ID)],
    ...overrides,
  });
}

function sourceRecipe(overrides: Partial<Recettes> = {}): Recettes {
  return makeRecipeRecord({
    id: TEST_RECIPE_ID,
    title: "Tarte aux pommes",
    createdBy: OTHER_USER,
    permissionWrite: [],
    eventIds: [TEST_EVENT_ID],
    check: false,
    draft: false,
    typeR: "dessert",
    regime: ["omnivore"],
    saison: ["hiver"],
    ingredients: [
      {
        ref: "pomme",
        name: "Pomme",
        originalQuantity: 1,
        originalUnit: "kg",
        normalizedQuantity: 1,
        normalizedUnit: "kg",
        comment: "",
        allergens: [],
        type: "fruits",
      },
    ],
    updated: nextUpdated(),
    ...overrides,
  });
}

async function seedEvents(records: EnrichedEvent[]): Promise<void> {
  currentFakePb().seed("events", records);
  await db.events.bulkPut(records);
  await waitForCondition(
    () =>
      records.every((record) => eventsStore.getEventById(record.id) !== null),
    "les events sont projetés dans le store",
  );
}

async function seedRecipes(records: Recettes[]): Promise<void> {
  currentFakePb().seed("recipes", records);
  await db.recipes.bulkPut(records);
  await waitForCondition(
    () =>
      records.every(
        (record) => recipesStore.getRecipeIndexByUuid(record.id) !== undefined,
      ),
    "les recettes sont projetées dans l'index",
  );
}

function seedLock(
  userId: string,
  userName: string,
  resourceId: string = LOCK_RESOURCE_ID,
): void {
  currentFakePb().seed("locks", [
    {
      id: resourceId,
      userId,
      userName,
      expiresAt: new Date(Date.now() + 7 * 60_000).toISOString(),
    },
  ]);
}

async function serverEvent(eventId = TEST_EVENT_ID): Promise<EnrichedEvent> {
  const raw = await pb.collection("events").getOne(eventId);
  return raw as unknown as EnrichedEvent;
}

async function serverRecipe(recipeId = TEST_RECIPE_ID): Promise<Recettes> {
  const raw = await pb.collection("recipes").getOne(recipeId);
  return raw as unknown as Recettes;
}

/** Rejette uniquement `update` de la collection avec une 404 (push refusé). */
function rejectUpdates(collection: string): void {
  const fake = currentFakePb();
  const original = fake.collection.bind(fake);
  vi.spyOn(fake, "collection").mockImplementation(((name: string) => {
    const col = original(name);
    if (name !== collection) return col;
    return {
      ...col,
      update: vi.fn().mockRejectedValue(
        Object.assign(new Error("Failed to process record."), {
          status: 404,
        }),
      ),
    };
  }) as typeof fake.collection);
}

beforeEach(async () => {
  currentFakePb().reset();
  await resetSessionRealtime("logout");
  await clearDexie();
  await waitForCondition(
    () => recipesStore.count === 0 && eventsStore.count === 0,
    "les ponts ont vidé le cache de l'identité précédente",
  );
  session.userId = SESSION_USER;
  session.userName = "ghald";
  session.userEmail = "ghald@enka-dev.local";
  session.userTeams = [TEST_TEAM_ID];
  session.isAuthenticated = true;
  await eventsStore.loadCache();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// =============================================================================
// canEdit — miroir de l'updateRule serveur
// =============================================================================

describe("canEditRecipe — miroir de l'updateRule", () => {
  it("l'auteur édite", () => {
    expect(canEditRecipe({ createdBy: SESSION_USER })).toBe(true);
  });

  it("un collaborateur permissionWrite édite", () => {
    expect(
      canEditRecipe({
        createdBy: OTHER_USER,
        permissionWrite: [SESSION_USER],
      }),
    ).toBe(true);
  });

  it("un invité individuel d'un event lié édite", async () => {
    await seedEvents([linkedEvent({ guestUsers: [SESSION_USER] })]);

    expect(
      canEditRecipe({
        createdBy: OTHER_USER,
        permissionWrite: [],
        eventIds: [TEST_EVENT_ID],
      }),
    ).toBe(true);
  });

  it("un membre d'une équipe de l'event lié édite", async () => {
    await seedEvents([linkedEvent({ guestUsers: [], teams: [TEST_TEAM_ID] })]);
    session.userTeams = [TEST_TEAM_ID];

    expect(
      canEditRecipe({
        createdBy: OTHER_USER,
        permissionWrite: [],
        eventIds: [TEST_EVENT_ID],
      }),
    ).toBe(true);
  });

  it("hors des trois canaux, pas d'édition", async () => {
    await seedEvents([
      linkedEvent({
        guestUsers: [OTHER_USER],
        teams: ["otherteam0000001"],
      }),
    ]);
    session.userTeams = [];

    expect(
      canEditRecipe({
        createdBy: OTHER_USER,
        permissionWrite: [],
        eventIds: [TEST_EVENT_ID],
      }),
    ).toBe(false);
  });

  it("la révocation par retrait du lien coupe le droit", async () => {
    await seedEvents([linkedEvent({ guestUsers: [SESSION_USER] })]);
    const rights = {
      createdBy: OTHER_USER,
      permissionWrite: [],
      eventIds: [TEST_EVENT_ID],
    };
    expect(canEditRecipe(rights)).toBe(true);

    expect(canEditRecipe({ ...rights, eventIds: [] })).toBe(false);
  });

  it("la révocation par retrait de l'invité de l'event coupe le droit", async () => {
    const event = linkedEvent({ guestUsers: [SESSION_USER] });
    await seedEvents([event]);
    const rights = {
      createdBy: OTHER_USER,
      permissionWrite: [],
      eventIds: [TEST_EVENT_ID],
    };
    expect(canEditRecipe(rights)).toBe(true);

    const revoked = { ...event, guestUsers: [], updated: nextUpdated() };
    currentFakePb().seed("events", [revoked]);
    await db.events.put(revoked);
    await waitForCondition(
      () => eventsStore.getEventById(TEST_EVENT_ID)?.guestUsers?.length === 0,
      "la révocation de l'invité est projetée",
    );

    expect(canEditRecipe(rights)).toBe(false);
  });

  it("un event lié introuvable localement ne confère rien (fail-closed)", () => {
    expect(
      canEditRecipe({
        createdBy: OTHER_USER,
        permissionWrite: [],
        eventIds: ["missingevent001"],
      }),
    ).toBe(false);
  });

  it("sans session, aucun droit", () => {
    session.userId = null as unknown as string;
    expect(canEditRecipe({ createdBy: SESSION_USER })).toBe(false);
  });
});

// =============================================================================
// Verrou d'édition — smart lock mono-éditeur
// =============================================================================

describe("hasMultiplePotentialEditors — critère du verrou d'édition", () => {
  it("auteur seul (permissionWrite = [auteur]) : smart lock", () => {
    expect(
      hasMultiplePotentialEditors({
        permissionWrite: [SESSION_USER],
        eventIds: [],
      }),
    ).toBe(false);
  });

  it("collaborateur explicite : verrou", () => {
    expect(
      hasMultiplePotentialEditors({
        permissionWrite: [SESSION_USER, OTHER_USER],
        eventIds: [],
      }),
    ).toBe(true);
  });

  it("event lié, même avec permissionWrite = [auteur] : verrou", () => {
    expect(
      hasMultiplePotentialEditors({
        permissionWrite: [SESSION_USER],
        eventIds: [TEST_EVENT_ID],
      }),
    ).toBe(true);
  });

  it("recette importée sans permissionWrite ni event : smart lock (auteur seul)", () => {
    expect(
      hasMultiplePotentialEditors({
        permissionWrite: [],
        eventIds: [],
      }),
    ).toBe(false);
  });
});

// =============================================================================
// Fork d'event
// =============================================================================

describe("forkRecipeForEvent — création idempotente et champs dérivés", () => {
  it("crée le fork, copie le contenu et réécrit le menu", async () => {
    const source = sourceRecipe();
    await seedEvents([linkedEvent()]);
    await seedRecipes([
      source,
      makeRecipeRecord({
        id: OTHER_RECIPE_ID,
        title: "Variante existante",
        createdBy: OTHER_USER,
        rootRecipeId: TEST_RECIPE_ID,
        eventIds: null,
      }),
    ]);

    const result = await forkRecipeForEvent({
      sourceRecipeId: TEST_RECIPE_ID,
      eventId: TEST_EVENT_ID,
      reason: "corriger",
      subReasons: ["quantites"],
      draft: false,
    });

    expect(result.reusedExisting).toBe(false);
    expect(result.fork.createdBy).toBe(SESSION_USER);
    expect(result.fork.eventIds).toEqual([TEST_EVENT_ID]);
    expect(result.fork.rootRecipeId).toBe(TEST_RECIPE_ID);
    // Label dérivé de la raison : « corrigée », les motifs ne le composent pas.
    expect(result.fork.versionLabel).toBe("corrigée");
    expect(result.fork.forkReason).toBe("corriger");
    expect(result.fork.forkSubReasons).toEqual(["quantites"]);
    // Source non testée → brouillon forcé malgré `draft: false`.
    expect(result.fork.check).toBe(false);
    expect(result.fork.draft).toBe(true);
    expect(result.fork.ingredients).toEqual(source.ingredients);
    expect(result.fork.permissionWrite).toEqual([SESSION_USER]);

    // La source reste intacte.
    const untouched = await serverRecipe();
    expect(untouched.title).toBe("Tarte aux pommes");
    expect(untouched.eventIds).toEqual([TEST_EVENT_ID]);

    // Le menu référence le fork, couverts et type conservés.
    const event = await serverEvent();
    expect(event.meals).toHaveLength(1);
    expect(event.meals[0].recipes[0].recipeUuid).toBe(result.fork.id);
    expect(event.meals[0].recipes[0].plates).toBe(6);
    expect(event.meals[0].recipes[0].typeR).toBe("dessert");
  });

  it("deuxième appel : propose l'existant, ne crée pas de doublon", async () => {
    await seedEvents([linkedEvent()]);
    await seedRecipes([sourceRecipe()]);

    const first = await forkRecipeForEvent({
      sourceRecipeId: TEST_RECIPE_ID,
      eventId: TEST_EVENT_ID,
      reason: "corriger",
    });
    const existing = await findEventFork(TEST_RECIPE_ID, TEST_EVENT_ID);
    expect(existing?.id).toBe(first.fork.id);

    const second = await forkRecipeForEvent({
      sourceRecipeId: TEST_RECIPE_ID,
      eventId: TEST_EVENT_ID,
      reason: "adapter",
    });

    expect(second.reusedExisting).toBe(true);
    expect(second.fork.id).toBe(first.fork.id);

    const all = (await pb
      .collection("recipes")
      .getFullList()) as unknown as Recettes[];
    const forks = all.filter(
      (recipe) =>
        recipe.rootRecipeId === TEST_RECIPE_ID &&
        recipe.eventIds?.includes(TEST_EVENT_ID),
    );
    expect(forks).toHaveLength(1);

    const event = await serverEvent();
    expect(
      event.meals.flatMap((meal) =>
        meal.recipes.filter((r) => r.recipeUuid === first.fork.id),
      ),
    ).toHaveLength(1);
  });

  it("raison adapter : régime et saison pré-remplis, source inchangée", async () => {
    await seedEvents([linkedEvent()]);
    await seedRecipes([sourceRecipe()]);

    const { fork } = await forkRecipeForEvent({
      sourceRecipeId: TEST_RECIPE_ID,
      eventId: TEST_EVENT_ID,
      reason: "adapter",
      regime: ["vegetarien"],
      saison: ["ete"],
    });

    expect(fork.regime).toEqual(["vegetarien"]);
    expect(fork.saison).toEqual(["ete"]);
    // Le label dérive le delta des cases cochées : le régime passe avant la saison.
    expect(fork.versionLabel).toBe("végétarienne");

    const untouched = await serverRecipe();
    expect(untouched.regime).toEqual(["omnivore"]);
    expect(untouched.saison).toEqual(["hiver"]);
  });

  it("adapter sans delta : la valeur héritée n'étiquette pas le fork", async () => {
    await seedEvents([linkedEvent()]);
    await seedRecipes([sourceRecipe({ regime: ["vegetarien"] })]);

    const { fork } = await forkRecipeForEvent({
      sourceRecipeId: TEST_RECIPE_ID,
      eventId: TEST_EVENT_ID,
      reason: "adapter",
      regime: ["vegetarien", "sans-gluten"],
    });

    expect(fork.regime).toEqual(["vegetarien", "sans-gluten"]);
    // `vegetarien` vient de la source, `sans-gluten` est le seul delta.
    expect(fork.versionLabel).toBe("sans gluten");
  });

  it("label déjà porté par le même titre : suffixe de collision", async () => {
    await seedEvents([linkedEvent()]);
    await seedRecipes([
      sourceRecipe(),
      makeRecipeRecord({
        id: COLLISION_RECIPE_ID,
        title: "Tarte aux pommes",
        versionLabel: "corrigée",
        createdBy: OTHER_USER,
        rootRecipeId: TEST_RECIPE_ID,
        updated: nextUpdated(),
      }),
    ]);

    const { fork } = await forkRecipeForEvent({
      sourceRecipeId: TEST_RECIPE_ID,
      eventId: TEST_EVENT_ID,
      reason: "corriger",
    });

    expect(fork.versionLabel).toBe("corrigée-2");
  });

  it("raison adapter sans case cochée : les valeurs de la source sont conservées", async () => {
    await seedEvents([linkedEvent()]);
    await seedRecipes([sourceRecipe()]);

    const { fork } = await forkRecipeForEvent({
      sourceRecipeId: TEST_RECIPE_ID,
      eventId: TEST_EVENT_ID,
      reason: "adapter",
    });

    expect(fork.regime).toEqual(["omnivore"]);
    expect(fork.saison).toEqual(["hiver"]);
  });

  it("source testée : le fork peut naître non brouillon", async () => {
    await seedEvents([linkedEvent()]);
    await seedRecipes([sourceRecipe({ check: true })]);

    const { fork } = await forkRecipeForEvent({
      sourceRecipeId: TEST_RECIPE_ID,
      eventId: TEST_EVENT_ID,
      reason: "corriger",
      draft: false,
    });

    expect(fork.check).toBe(true);
    expect(fork.draft).toBe(false);
  });

  it("verrou tiers : refus avant création, menu intact", async () => {
    await seedEvents([linkedEvent()]);
    await seedRecipes([sourceRecipe()]);
    seedLock(OTHER_USER, "Marion");

    await expect(
      forkRecipeForEvent({
        sourceRecipeId: TEST_RECIPE_ID,
        eventId: TEST_EVENT_ID,
        reason: "corriger",
      }),
    ).rejects.toBeInstanceOf(ResourceLockedError);

    const recipes = await pb.collection("recipes").getFullList();
    expect(recipes).toHaveLength(1);
    const event = await serverEvent();
    expect(event.meals[0].recipes[0].recipeUuid).toBe(TEST_RECIPE_ID);
  });

  it("verrou détenu par la session : fork et réécriture autorisés", async () => {
    await seedEvents([linkedEvent()]);
    await seedRecipes([sourceRecipe()]);
    seedLock(SESSION_USER, session.userName);

    const { fork } = await forkRecipeForEvent({
      sourceRecipeId: TEST_RECIPE_ID,
      eventId: TEST_EVENT_ID,
      reason: "corriger",
    });

    const event = await serverEvent();
    expect(event.meals[0].recipes[0].recipeUuid).toBe(fork.id);
  });
});

// =============================================================================
// Réécriture de menu (primitive EventsStore)
// =============================================================================

describe("EventsStore.rewriteMealRecipeReference — RMW sous verrou", () => {
  it("réécrit toutes les références, conserve couverts/type et les autres recettes", async () => {
    await seedEvents([
      linkedEvent({
        meals: [
          makeMeal(TEST_RECIPE_ID),
          makeMeal(TEST_RECIPE_ID, {
            id: "meal-second",
            date: "2026-12-20 19:00:00.000Z",
            recipes: [
              { recipeUuid: TEST_RECIPE_ID, plates: 4, typeR: "entree" },
              { recipeUuid: OTHER_RECIPE_ID, plates: 2, typeR: "plat" },
            ],
          }),
        ],
      }),
    ]);

    const result = await eventsStore.rewriteMealRecipeReference(
      TEST_EVENT_ID,
      TEST_RECIPE_ID,
      "fork00000000001",
    );

    expect(result.replaced).toBe(2);

    const event = await serverEvent();
    const references = event.meals.flatMap((meal) => meal.recipes);
    expect(
      references.filter((r) => r.recipeUuid === TEST_RECIPE_ID),
    ).toHaveLength(0);
    expect(
      references.filter((r) => r.recipeUuid === "fork00000000001"),
    ).toHaveLength(2);
    expect(
      references.find((r) => r.recipeUuid === OTHER_RECIPE_ID)?.plates,
    ).toBe(2);

    const rewritten = references.filter(
      (r) => r.recipeUuid === "fork00000000001",
    );
    expect(rewritten.map((r) => r.plates)).toEqual([6, 4]);
    expect(rewritten.map((r) => r.typeR)).toEqual(["dessert", "entree"]);
  });

  it("aucune référence : aucune écriture", async () => {
    await seedEvents([linkedEvent({ meals: [] })]);
    const before = await serverEvent();

    const result = await eventsStore.rewriteMealRecipeReference(
      TEST_EVENT_ID,
      TEST_RECIPE_ID,
      "fork00000000001",
    );

    expect(result.replaced).toBe(0);
    expect((await serverEvent()).updated).toBe(before.updated);
  });

  it("verrou tiers : refus typé, aucune écriture", async () => {
    await seedEvents([linkedEvent()]);
    seedLock(OTHER_USER, "Marion");

    await expect(
      eventsStore.rewriteMealRecipeReference(
        TEST_EVENT_ID,
        TEST_RECIPE_ID,
        "fork00000000001",
      ),
    ).rejects.toBeInstanceOf(ResourceLockedError);

    const event = await serverEvent();
    expect(event.meals[0].recipes[0].recipeUuid).toBe(TEST_RECIPE_ID);
  });
});

// =============================================================================
// Lien explicite + P1
// =============================================================================

describe("linkRecipeToEvent — consentement et entrée non datée", () => {
  async function seedOwnedRecipe(overrides: Partial<Recettes> = {}) {
    await seedEvents([linkedEvent({ meals: [] })]);
    await seedRecipes([
      sourceRecipe({
        createdBy: SESSION_USER,
        permissionWrite: [SESSION_USER],
        eventIds: null,
        ...overrides,
      }),
    ]);
  }

  it("pose eventIds et ajoute la recette en non datée", async () => {
    await seedOwnedRecipe();

    const result = await linkRecipeToEvent({
      recipeId: TEST_RECIPE_ID,
      eventId: TEST_EVENT_ID,
    });

    expect(result.menuAdded).toBe(true);
    expect(result.recipe.eventIds).toEqual([TEST_EVENT_ID]);

    const recipe = await serverRecipe();
    expect(recipe.eventIds).toEqual([TEST_EVENT_ID]);

    const event = await serverEvent();
    expect(event.meals).toHaveLength(1);
    expect(event.meals[0].date).toBe("");
    expect(event.meals[0].recipes[0].recipeUuid).toBe(TEST_RECIPE_ID);
    expect(event.meals[0].recipes[0].typeR).toBe("dessert");
  });

  it("idempotent : le second appel ne duplique ni le lien ni l'entrée", async () => {
    await seedOwnedRecipe();

    await linkRecipeToEvent({
      recipeId: TEST_RECIPE_ID,
      eventId: TEST_EVENT_ID,
    });
    const second = await linkRecipeToEvent({
      recipeId: TEST_RECIPE_ID,
      eventId: TEST_EVENT_ID,
    });

    expect(second.menuAdded).toBe(false);
    expect(second.recipe.eventIds).toEqual([TEST_EVENT_ID]);

    const event = await serverEvent();
    expect(
      event.meals.flatMap((meal) =>
        meal.recipes.filter((r) => r.recipeUuid === TEST_RECIPE_ID),
      ),
    ).toHaveLength(1);
  });

  it("P1 : la recette naît déjà liée, l'appel ne fait qu'ajouter le menu", async () => {
    await seedOwnedRecipe({ eventIds: [TEST_EVENT_ID] });

    const result = await linkRecipeToEvent({
      recipeId: TEST_RECIPE_ID,
      eventId: TEST_EVENT_ID,
    });

    expect(result.menuAdded).toBe(true);
    expect(result.recipe.eventIds).toEqual([TEST_EVENT_ID]);
    const event = await serverEvent();
    expect(event.meals[0].recipes[0].recipeUuid).toBe(TEST_RECIPE_ID);
  });

  it("refuse un non-auteur sans aucune écriture", async () => {
    await seedEvents([linkedEvent({ meals: [] })]);
    await seedRecipes([
      sourceRecipe({ createdBy: OTHER_USER, eventIds: null }),
    ]);

    await expect(
      linkRecipeToEvent({
        recipeId: TEST_RECIPE_ID,
        eventId: TEST_EVENT_ID,
      }),
    ).rejects.toThrow("Seul l'auteur");

    expect((await serverRecipe()).eventIds).toBeNull();
    expect((await serverEvent()).meals).toEqual([]);
  });

  it("verrou tiers : refus avant toute écriture", async () => {
    await seedOwnedRecipe({ eventIds: null });
    seedLock(OTHER_USER, "Marion");

    await expect(
      linkRecipeToEvent({
        recipeId: TEST_RECIPE_ID,
        eventId: TEST_EVENT_ID,
      }),
    ).rejects.toBeInstanceOf(ResourceLockedError);

    expect((await serverRecipe()).eventIds).toBeNull();
    expect((await serverEvent()).meals).toEqual([]);
  });

  it("verrou de la recette tiers : refus avant l'écriture de eventIds", async () => {
    await seedOwnedRecipe({ eventIds: null });
    seedLock(OTHER_USER, "Marion", `recipe_${TEST_RECIPE_ID}`);

    await expect(
      linkRecipeToEvent({
        recipeId: TEST_RECIPE_ID,
        eventId: TEST_EVENT_ID,
      }),
    ).rejects.toBeInstanceOf(ResourceLockedError);

    expect((await serverRecipe()).eventIds).toBeNull();
    expect((await serverEvent()).meals).toEqual([]);
  });
});

// =============================================================================
// Retrait (révocation)
// =============================================================================

describe("unlinkRecipeFromEvent — révocation immédiate", () => {
  it("retire un event lié, préserve les autres, révoque le participant", async () => {
    await seedEvents([
      linkedEvent({ guestUsers: [PARTICIPANT_USER] }),
      linkedEvent({
        id: SECOND_EVENT_ID,
        name: "Brunch",
        guestUsers: [],
        meals: [],
      }),
    ]);
    await seedRecipes([
      sourceRecipe({
        createdBy: SESSION_USER,
        eventIds: [TEST_EVENT_ID, SECOND_EVENT_ID],
      }),
    ]);

    const rights = {
      createdBy: SESSION_USER,
      permissionWrite: [],
      eventIds: [TEST_EVENT_ID, SECOND_EVENT_ID],
    };
    session.userId = PARTICIPANT_USER;
    session.userTeams = [];
    expect(canEditRecipe(rights)).toBe(true);

    session.userId = SESSION_USER;
    const updated = await unlinkRecipeFromEvent(TEST_RECIPE_ID, TEST_EVENT_ID);
    expect(updated.eventIds).toEqual([SECOND_EVENT_ID]);
    expect((await serverRecipe()).eventIds).toEqual([SECOND_EVENT_ID]);

    session.userId = PARTICIPANT_USER;
    expect(canEditRecipe(updated)).toBe(false);
  });

  it("refuse un non-auteur", async () => {
    await seedEvents([linkedEvent({ guestUsers: [PARTICIPANT_USER] })]);
    await seedRecipes([
      sourceRecipe({
        createdBy: SESSION_USER,
        eventIds: [TEST_EVENT_ID],
      }),
    ]);

    session.userId = PARTICIPANT_USER;
    await expect(
      unlinkRecipeFromEvent(TEST_RECIPE_ID, TEST_EVENT_ID),
    ).rejects.toThrow("Seul l'auteur");
    expect((await serverRecipe()).eventIds).toEqual([TEST_EVENT_ID]);
  });

  it("verrou de la recette tiers : refus du retrait", async () => {
    await seedEvents([linkedEvent()]);
    await seedRecipes([
      sourceRecipe({
        createdBy: SESSION_USER,
        eventIds: [TEST_EVENT_ID],
      }),
    ]);
    seedLock(OTHER_USER, "Marion", `recipe_${TEST_RECIPE_ID}`);

    await expect(
      unlinkRecipeFromEvent(TEST_RECIPE_ID, TEST_EVENT_ID),
    ).rejects.toBeInstanceOf(ResourceLockedError);
    expect((await serverRecipe()).eventIds).toEqual([TEST_EVENT_ID]);
  });

  it("404 de push sur une recette restée lisible : RecordWriteDeniedError, copie conservée", async () => {
    await seedEvents([linkedEvent()]);
    await seedRecipes([
      sourceRecipe({
        createdBy: SESSION_USER,
        eventIds: [TEST_EVENT_ID],
      }),
    ]);
    rejectUpdates("recipes");

    await expect(
      unlinkRecipeFromEvent(TEST_RECIPE_ID, TEST_EVENT_ID),
    ).rejects.toBeInstanceOf(RecordWriteDeniedError);

    // La ligne locale n'est pas traitée comme supprimée ; l'écriture refusée
    // est annulée (rollback au snapshot).
    const local = await db.recipes.get(TEST_RECIPE_ID);
    expect(local).toBeDefined();
    expect(local?.eventIds).toEqual([TEST_EVENT_ID]);
  });
});

// =============================================================================
// Scan des events référençants
// =============================================================================

describe("findEventsReferencingRecipe — avertissement de suppression", () => {
  it("retient proposition/confirmed et apparie les menus", async () => {
    const referencing = (id: string, status: EnrichedEvent["status"]) =>
      makeEvent({
        id,
        name: `Event ${id}`,
        status,
        updated: nextUpdated(),
        meals: [makeMeal(TEST_RECIPE_ID)],
      });

    await seedEvents([
      referencing("t12eventpropos01", "proposition"),
      referencing("t12eventconfir01", "confirmed"),
      referencing("t12eventarchiv01", "archive"),
      referencing("t12eventcancel01", "canceled"),
      makeEvent({
        id: "t12eventother001",
        name: "Autre recette",
        status: "proposition",
        updated: nextUpdated(),
        meals: [makeMeal(OTHER_RECIPE_ID)],
      }),
    ]);

    const result = findEventsReferencingRecipe(TEST_RECIPE_ID);

    expect(result.map((event) => event.id).sort()).toEqual([
      "t12eventconfir01",
      "t12eventpropos01",
    ]);
  });

  it("un event sans référence à la recette est ignoré", async () => {
    await seedEvents([linkedEvent({ meals: [makeMeal(OTHER_RECIPE_ID)] })]);

    expect(findEventsReferencingRecipe(TEST_RECIPE_ID)).toEqual([]);
  });
});

// =============================================================================
// Message de refus de suppression
// =============================================================================

describe("resolveRecipeDeleteError — message possédé par l'app", () => {
  const referenced = () =>
    new RecordReferencedError({
      collectionId: "recipes",
      recordId: TEST_RECIPE_ID,
      status: 400,
    });

  it("nomme l'event unique qui bloque", () => {
    const event = makeEvent({
      name: "Fête des voisins",
      status: "confirmed",
    });

    expect(resolveRecipeDeleteError(referenced(), [event])).toContain(
      "Fête des voisins",
    );
  });

  it("nomme les events qui bloquent", () => {
    const events = [
      makeEvent({ id: "t12event00000001", name: "Fête des voisins" }),
      makeEvent({ id: "t12event00000002", name: "Marché de Noël" }),
    ];

    const message = resolveRecipeDeleteError(referenced(), events);

    expect(message).toContain("Fête des voisins");
    expect(message).toContain("Marché de Noël");
  });

  it("sans event local, garde un message générique", () => {
    expect(resolveRecipeDeleteError(referenced(), [])).toContain(
      "événement en cours ou à venir",
    );
  });

  it("refus de droits et erreurs inconnues", () => {
    const forbidden = new RecordForbiddenError({
      collectionId: "recipes",
      recordId: TEST_RECIPE_ID,
      status: 403,
    });

    expect(resolveRecipeDeleteError(forbidden)).toContain("droits");
    expect(resolveRecipeDeleteError(new Error("boom"))).toBeUndefined();
  });
});

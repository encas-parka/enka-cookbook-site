/**
 * @vitest-environment happy-dom
 */

/**
 * EventsStore — persistance des ajustements d'ingrédients d'un repas
 * (`setMealRecipeAdjustments`).
 *
 * Contrats épinglés : l'écriture pose la liste telle quelle sur
 * l'occurrence (`meal.id` + `recipeUuid`) sans toucher aucune autre clé
 * du meal ni de la recette, l'effacement (liste vide ou absente) retire
 * le champ, une occurrence introuvable n'écrit rien, le verrou d'édition
 * de l'event garde la surface comme les autres gestes du menu. Le
 * `meals` relu côté serveur (PB) et côté Dexie (cache) porte le même
 * résultat — c'est ce qui survit à un rechargement de page.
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

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb, pbDate } from "./harness/stub-pb";
import { waitForTick } from "./harness/wait-for-tick";
import {
  makeEvent,
  T0,
  TEST_EVENT_ID,
  TEST_RECIPE_ID,
} from "./harness/fixtures";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";
import { db, pb } from "$lib/db-sync/pb-sync";
import { ResourceLockedError } from "$lib/services/pb-locks";
import type { EventMeal, MealIngredientAdjustment } from "$lib/types/events";
import type { RecipeIngredient } from "$lib/types/recipes.types";

const MEAL_ID = "t12meal00000001";
const OTHER_RECIPE_ID = "t12recipe000002";
const OTHER_USER = "userother000001";
const LOCK_RESOURCE_ID = `event_${TEST_EVENT_ID}`;

const margarine: RecipeIngredient = {
  ref: "margarine",
  name: "Margarine",
  originalQuantity: 50,
  originalUnit: "gr.",
  normalizedQuantity: 50,
  normalizedUnit: "gr.",
  comment: "",
  allergens: [],
  type: "autres",
};

const ADJUSTMENTS: MealIngredientAdjustment[] = [
  { ref: "beurre", mode: "substituted", replacement: margarine },
  { ref: "lait", mode: "omitted", note: "sans lactose" },
];

function makeMeal(adjustments?: MealIngredientAdjustment[]): EventMeal {
  return {
    id: MEAL_ID,
    date: "2026-12-19T12:00:00.000Z",
    guests: 10,
    recipes: [
      {
        recipeUuid: TEST_RECIPE_ID,
        plates: 10,
        typeR: "plat",
        ...(adjustments ? { adjustments } : {}),
      },
      {
        recipeUuid: OTHER_RECIPE_ID,
        plates: 8,
        typeR: "dessert",
        hasOwnPlatesNb: true,
      },
    ],
  };
}

let seedSeq = 0;

async function seedEvent(meals: EventMeal[]) {
  const record = makeEvent({
    updated: pbDate(new Date(T0.getTime() + ++seedSeq * 60_000)),
    meals,
  });
  currentFakePb().seed("events", [record]);
  await db.events.clear();
  await db.events.put(record);
  await waitForTick(3); // liveQuery → SvelteMap → #enrichedMap
}

function seedLock(userId: string, userName: string) {
  currentFakePb().seed("locks", [
    {
      id: LOCK_RESOURCE_ID,
      userId,
      userName,
      expiresAt: new Date(Date.now() + 7 * 60_000).toISOString(),
    },
  ]);
}

async function serverMeals(): Promise<EventMeal[]> {
  const server = await pb.collection("events").getOne(TEST_EVENT_ID);
  return server.meals as EventMeal[];
}

beforeEach(async () => {
  currentFakePb().reset();
  await resetSessionRealtime("logout");
  eventsStore.setIdentity({
    userId: session.userId,
    getUserTeams: () => session.userTeams,
    userEmail: session.userEmail,
    userName: session.userName,
  });
  await eventsStore.loadCache();
  await seedEvent([makeMeal()]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("eventsStore — setMealRecipeAdjustments", () => {
  it("pose les ajustements sur l'occurrence, aucune autre clé ne bouge (PB et Dexie)", async () => {
    await eventsStore.setMealRecipeAdjustments(
      TEST_EVENT_ID,
      MEAL_ID,
      TEST_RECIPE_ID,
      ADJUSTMENTS,
    );

    const expected = [makeMeal(ADJUSTMENTS)];
    expect(await serverMeals()).toEqual(expected);
    const local = await db.events.get(TEST_EVENT_ID);
    expect(local?.meals).toEqual(expected);
  });

  it("liste vide puis undefined : le champ est retiré, le reste intact", async () => {
    await eventsStore.setMealRecipeAdjustments(
      TEST_EVENT_ID,
      MEAL_ID,
      TEST_RECIPE_ID,
      ADJUSTMENTS,
    );

    await eventsStore.setMealRecipeAdjustments(
      TEST_EVENT_ID,
      MEAL_ID,
      TEST_RECIPE_ID,
      [],
    );
    expect(await serverMeals()).toEqual([makeMeal()]);
    expect(await serverMeals()).toHaveLength(1);
    expect((await serverMeals())[0]?.recipes[0]).not.toHaveProperty(
      "adjustments",
    );

    await eventsStore.setMealRecipeAdjustments(
      TEST_EVENT_ID,
      MEAL_ID,
      TEST_RECIPE_ID,
      ADJUSTMENTS,
    );
    await eventsStore.setMealRecipeAdjustments(
      TEST_EVENT_ID,
      MEAL_ID,
      TEST_RECIPE_ID,
      undefined,
    );
    expect((await serverMeals())[0]?.recipes[0]).not.toHaveProperty(
      "adjustments",
    );
  });

  it("occurrence introuvable (mealKey ou recipeUuid) : aucune écriture", async () => {
    await eventsStore.setMealRecipeAdjustments(
      TEST_EVENT_ID,
      "meal-inconnu",
      TEST_RECIPE_ID,
      ADJUSTMENTS,
    );
    await eventsStore.setMealRecipeAdjustments(
      TEST_EVENT_ID,
      MEAL_ID,
      "recette-inconnue",
      ADJUSTMENTS,
    );

    expect(await serverMeals()).toEqual([makeMeal()]);
  });

  it("event introuvable → erreur, aucune écriture", async () => {
    await expect(
      eventsStore.setMealRecipeAdjustments(
        "event-inconnu",
        MEAL_ID,
        TEST_RECIPE_ID,
        ADJUSTMENTS,
      ),
    ).rejects.toThrow("Événement introuvable");

    expect(await serverMeals()).toEqual([makeMeal()]);
  });

  it("lock détenu par un autre utilisateur → refus typé, aucune écriture", async () => {
    seedLock(OTHER_USER, "Marion");

    await expect(
      eventsStore.setMealRecipeAdjustments(
        TEST_EVENT_ID,
        MEAL_ID,
        TEST_RECIPE_ID,
        ADJUSTMENTS,
      ),
    ).rejects.toBeInstanceOf(ResourceLockedError);

    expect(await serverMeals()).toEqual([makeMeal()]);
  });
});

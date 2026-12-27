import { describe, expect, test } from "bun:test";
import {
  CONTACT_REQUEST_FIXTURES,
  DOCUMENT_FIXTURES,
  EVENT_MATERIEL_FIXTURES,
  EVENT_PREFIX,
  EVENT_SCENARIOS,
  LOAN_SCENARIOS,
  PREDEFINED_TODO_TASKS,
  PRODUCT_FIXTURES,
  PUBLIC_EVENT_FIXTURE,
  TEAM_PAGE_FIXTURE,
  TODO_FIXTURES,
  buildMaterialSpecs,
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
  dayFrom,
  hasPublicEventData,
  isDemoEvent,
  isoAt,
  selectRecipesForEvents,
  startOfToday,
  type DevUserLike,
  type RecipeIndexEntry,
} from "./plan.ts";

const TODAY = startOfToday(new Date(2026, 10, 27, 15, 30)); // 27 nov. 2026

const USERS: Record<"ghalb" | "qaldek", DevUserLike> = {
  ghalb: { id: "user-ghalb", name: "ghalb", email: "ghalb@example.org" },
  qaldek: { id: "user-qaldek", name: "qaldek", email: "qaldek@example.org" },
};

const RECIPES: RecipeIndexEntry[] = [
  { id: "r-entree", title: "Salade verte", typeR: "entree" },
  { id: "r-plat-1", title: "Blanquette", typeR: "plat" },
  { id: "r-plat-2", title: "Bœuf bourguignon", typeR: "plat" },
  { id: "r-dessert", title: "Tarte aux pommes", typeR: "dessert" },
  { id: "r-draft", title: "Brouillon", typeR: "plat", draft: true },
  { id: "r-deleted", title: "Supprimée", typeR: "dessert", status: "deleted" },
];

describe("dates relatives", () => {
  test("dayFrom décale depuis J", () => {
    expect(dayFrom(TODAY, 0)).toBe("2026-11-27");
    expect(dayFrom(TODAY, -14)).toBe("2026-11-13");
    expect(dayFrom(TODAY, 10)).toBe("2026-12-07");
  });

  test("isoAt pose l'heure UTC demandée", () => {
    expect(isoAt("2026-11-13", 20)).toBe("2026-11-13T20:00:00.000Z");
    expect(isoAt("2026-11-13")).toBe("2026-11-13T12:00:00.000Z");
  });
});

describe("matériel", () => {
  test("au moins 30 items, clés uniques, types valides", () => {
    const specs = buildMaterialSpecs();
    expect(specs.length).toBeGreaterThanOrEqual(30);

    const keys = new Set(specs.map((spec) => spec.key));
    expect(keys.size).toBe(specs.length);

    const validTypes = new Set([
      "electronic",
      "manual",
      "other",
      "tools",
      "dish",
      "cooking",
      "gaz",
      "hygiene",
    ]);
    for (const spec of specs) {
      expect(validTypes.has(spec.type)).toBe(true);
      expect(spec.quantity).toBeGreaterThan(0);
      expect(spec.repairQuantity).toBeGreaterThanOrEqual(0);
    }
  });

  test("les quantités et les stocks en réparation varient", () => {
    const specs = buildMaterialSpecs();
    expect(new Set(specs.map((spec) => spec.quantity)).size).toBeGreaterThan(5);
    expect(specs.some((spec) => spec.repairQuantity > 0)).toBe(true);
  });

  test("les payloads portent la team et un créateur", () => {
    const specs = buildMaterialSpecs();
    const plans = buildMaterialPayloads(specs, "team-1", "user-ghalb");
    expect(plans).toHaveLength(specs.length);
    for (const { payload } of plans) {
      expect(payload.teamId).toBe("team-1");
      expect(payload.createdBy).toBe("user-ghalb");
      expect(payload.ownerUser).toBeNull();
    }
  });
});

describe("sélection des recettes", () => {
  test("respecte les types demandés et ignore brouillons/supprimées", () => {
    const selection = selectRecipesForEvents(RECIPES, EVENT_SCENARIOS, TODAY);
    expect(selection.publishedCount).toBe(4);
    expect(selection.plans).toHaveLength(EVENT_SCENARIOS.length);

    const used = new Set(
      selection.plans.flatMap((plan) =>
        plan.meals.flatMap((meal) => meal.recipes.map((r) => r.recipeUuid)),
      ),
    );
    expect(used.has("r-draft")).toBe(false);
    expect(used.has("r-deleted")).toBe(false);
    expect(used.has("r-entree")).toBe(true);
  });

  test("les parts suivent les couverts du repas et la date reste dans l'événement", () => {
    const selection = selectRecipesForEvents(RECIPES, EVENT_SCENARIOS, TODAY);
    const past = selection.plans.find((plan) => plan.scenario.key === "past")!;
    expect(past.meals).toHaveLength(2);
    expect(past.meals[0].date).toBe(isoAt(dayFrom(TODAY, -14), 20));
    for (const meal of past.meals) {
      expect(
        meal.recipes.every((recipe) => recipe.plates === meal.guests),
      ).toBe(true);
    }
  });

  test("un type absent est signalé et un repli garnit le menu", () => {
    const scenario = {
      ...EVENT_SCENARIOS[0],
      meals: [
        {
          offset: 0,
          hour: 12,
          guests: 10,
          recipeTypes: ["autre" as const],
        },
      ],
    };
    const selection = selectRecipesForEvents(RECIPES, [scenario], TODAY);
    expect(selection.missingTypes).toContain("autre");
    expect(selection.plans[0].meals[0].recipes.length).toBe(1);
  });
});

describe("événements", () => {
  test("payload : team, contributeurs acceptés et menus datés", () => {
    const selection = selectRecipesForEvents(RECIPES, EVENT_SCENARIOS, TODAY);
    const events = buildEventPayloads(selection.plans, "team-1", USERS, TODAY);
    expect(events).toHaveLength(3);

    for (const { scenario, payload } of events) {
      expect(payload.teams).toEqual(["team-1"]);
      expect(payload.dateStart).toBe(
        isoAt(dayFrom(TODAY, scenario.startOffset)),
      );
      expect(payload.dateEnd).toBe(isoAt(dayFrom(TODAY, scenario.endOffset)));
      expect(payload.status).toBe("confirmed");

      const contributors = payload.contributors as Array<{ status: string }>;
      expect(contributors.every((c) => c.status === "accepted")).toBe(true);

      const meals = payload.meals as Array<{ recipes: unknown[] }>;
      expect(meals).toHaveLength(scenario.meals.length);
      expect(meals.every((meal) => meal.recipes.length > 0)).toBe(true);
    }
  });

  test("l'événement à venir dure 6 jours, midi et soir chaque jour, petit-déjeuner certains matins", () => {
    const upcoming = EVENT_SCENARIOS.find(
      (scenario) => scenario.key === "upcoming",
    )!;
    const days = upcoming.endOffset - upcoming.startOffset + 1;
    expect(days).toBe(6);

    for (
      let offset = upcoming.startOffset;
      offset <= upcoming.endOffset;
      offset++
    ) {
      const hours = upcoming.meals
        .filter((meal) => meal.offset === offset)
        .map((meal) => meal.hour);
      expect(hours).toContain(12);
      expect(hours).toContain(20);
    }

    const mornings = upcoming.meals.filter((meal) => meal.hour === 8);
    expect(mornings.length).toBeGreaterThan(0);
    expect(mornings.length).toBeLessThan(days);
    // Un matin ne précède jamais l'ouverture (dateStart à midi).
    expect(mornings.every((meal) => meal.offset > upcoming.startOffset)).toBe(
      true,
    );
  });
});

describe("prêts", () => {
  const materialMap = new Map(
    buildMaterialSpecs().map((spec) => [
      spec.key,
      {
        id: `id-${spec.key}`,
        name: spec.name,
        type: spec.type,
        location: spec.location,
      },
    ]),
  );
  const eventsByKey = new Map([
    ["past", { id: "ev-past", name: "Passé" }],
    ["current", { id: "ev-current", name: "En cours" }],
    ["upcoming", { id: "ev-upcoming", name: "À venir" }],
  ]);
  const loans = buildLoanPayloads(
    LOAN_SCENARIOS,
    materialMap,
    eventsByKey,
    USERS,
    { id: "team-1", name: "Demo-0000" },
    TODAY,
  );

  test("aucun statut asked", () => {
    expect(loans.some(({ payload }) => payload.status === "asked")).toBe(false);
  });

  test("couvre accepted, returned, completed, canceled et refused", () => {
    const statuses = new Set(loans.map(({ payload }) => payload.status));
    expect(statuses).toEqual(
      new Set(["accepted", "returned", "completed", "canceled", "refused"]),
    );
  });

  test("le retard annoncé porte une prévision future postérieure à la promesse", () => {
    const overdue = loans.find(
      ({ scenario }) => scenario.key === "accepted-overdue",
    )!;
    expect(overdue.payload.endDate).toBe(dayFrom(TODAY, -2));
    expect(overdue.payload.expectedReturnDate).toBe(dayFrom(TODAY, 2));
  });

  test("les retours posent returnedAt et les pertes/casses restent dans le JSON", () => {
    const returned = loans.find(
      ({ scenario }) => scenario.key === "completed-past-event",
    )!;
    expect(returned.payload.returnedAt).toBe(isoAt(dayFrom(TODAY, -11)));
    expect(returned.payload.completedAt).toBeNull();

    const losses = loans.find(
      ({ scenario }) => scenario.key === "completed-past-event-losses",
    )!;
    const items = losses.payload.materiels as Array<{
      lostQuantity?: number;
      brokenQuantity?: number;
    }>;
    expect(items[0].lostQuantity).toBe(2);
    expect(items[0].brokenQuantity).toBe(3);
    expect(items[1].brokenQuantity).toBe(1);
  });

  test("les prêts liés portent eventId/eventName, les autres non", () => {
    const linked = loans.filter(
      ({ payload }) =>
        payload.eventId !== null && payload.eventId !== undefined,
    );
    expect(linked.length).toBeGreaterThan(0);
    for (const { payload } of linked) {
      expect(payload.eventName).toBeTruthy();
    }
    const unlinked = loans.find(
      ({ scenario }) => scenario.key === "accepted-upcoming",
    )!;
    expect(unlinked.payload.eventId).toBeNull();
  });
});

describe("produits et achats", () => {
  const fixtures = PRODUCT_FIXTURES.past;
  const products = buildProductPayloads(fixtures, "ev-past", USERS, TODAY);

  test("produit : specs JSON et magasin objet", () => {
    const first = products[0];
    const specs = JSON.parse(String(first.payload.specs));
    expect(specs.quantity).toEqual({
      q: fixtures[0].quantity,
      u: fixtures[0].unit,
    });
    expect(first.payload.store).toEqual({ storeName: fixtures[0].store });
    expect(first.payload.eventId).toBe("ev-past");
  });

  test("achat : référence le produit et porte son statut", () => {
    const productIdByName = new Map(
      products.map(({ fixture }) => [
        fixture.productName,
        `id-${fixture.productName}`,
      ]),
    );
    const purchases = buildPurchasePayloads(
      fixtures,
      "ev-past",
      productIdByName,
      USERS,
      TODAY,
    );
    expect(purchases.length).toBe(
      fixtures.reduce((sum, fixture) => sum + fixture.purchases.length, 0),
    );
    expect(purchases[0].payload.products).toEqual([
      `id-${fixtures[0].productName}`,
    ]);
    expect(purchases[0].payload.status).toBe(fixtures[0].purchases[0].status);
  });
});

describe("projections event_materiel", () => {
  const item = {
    material: {
      id: "mat-1",
      name: "Assiette Plate",
      type: "dish",
      location: "Vaisselle",
    },
    quantity: 20,
  };

  test("le header est un besoin à trouver", () => {
    const header = buildProjectionHeaderPayload(item, "ev-1", "loan-1", "u1");
    expect(header.status).toBe("to_find");
    expect(header.groupId).toBeNull();
    expect(header.loanId).toBe("loan-1");
  });

  test("la ligne sourcée est confirmée, groupée et sourcée par le matériel", () => {
    const sourced = buildProjectionSourcedPayload(
      item,
      "ev-1",
      "loan-1",
      "header-1",
      "ghalb",
      "Demo-0000",
      "u1",
    );
    expect(sourced.status).toBe("confirmed");
    expect(sourced.groupId).toBe("header-1");
    expect(sourced.sourceMaterielId).toBe("mat-1");
    expect(sourced.fromTeamName).toBe("Demo-0000");
  });
});

describe("documents", () => {
  const eventsByKey = new Map([
    ["past", { id: "ev-past", name: "Passé" }],
    ["current", { id: "ev-current", name: "En cours" }],
    ["upcoming", { id: "ev-upcoming", name: "À venir" }],
  ]);
  const docs = buildTeamdocPayloads(DOCUMENT_FIXTURES, "team-1", eventsByKey);

  test("chaque document est soit d'équipe, soit d'événement, jamais les deux", () => {
    expect(docs).toHaveLength(DOCUMENT_FIXTURES.length);
    for (const { fixture, payload } of docs) {
      expect(payload.status).toBe("doc");
      expect(payload.tags).toEqual(fixture.tags);
      if (fixture.eventKey) {
        expect(payload.eventId).toBe(`ev-${fixture.eventKey}`);
        expect(payload.teamId).toBeUndefined();
      } else {
        expect(payload.teamId).toBe("team-1");
        expect(payload.eventId).toBeUndefined();
      }
    }
  });

  test("les quatre tags des pages event sont couverts", () => {
    const eventTags = new Set(
      docs
        .filter(({ fixture }) => fixture.eventKey)
        .flatMap(({ fixture }) => fixture.tags),
    );
    expect(eventTags).toEqual(
      new Set(["produit", "recette", "tache", "materiel"]),
    );
  });

  test("chaque événement reçoit au moins un document", () => {
    for (const key of ["past", "current", "upcoming"] as const) {
      expect(docs.some(({ fixture }) => fixture.eventKey === key)).toBe(true);
    }
  });

  test("un événement inconnu lève", () => {
    expect(() =>
      buildTeamdocPayloads(
        [
          {
            title: "Doc orphelin",
            content: "",
            tags: [],
            eventKey: "past",
          },
        ],
        "team-1",
        new Map(),
      ),
    ).toThrow(/Événement inconnu/);
  });
});

describe("matériel event", () => {
  const fixtures = EVENT_MATERIEL_FIXTURES.current;

  test("les deux événements ont couverts, ustensiles, gastro et four", () => {
    for (const key of ["current", "upcoming"] as const) {
      const names = EVENT_MATERIEL_FIXTURES[key].map((f) =>
        f.name.toLowerCase(),
      );
      expect(names.some((n) => n.includes("assiettes"))).toBe(true);
      expect(
        names.some((n) => n.includes("casseroles") || n.includes("marmites")),
      ).toBe(true);
      expect(
        names.some(
          (n) => n.includes("gastronormes") || n.includes("chambre chaude"),
        ),
      ).toBe(true);
      expect(names.some((n) => n.includes("four"))).toBe(true);
    }
  });

  test("header to_find sans groupId ; allocation groupée jamais to_find", () => {
    expect(fixtures.some((f) => f.provided)).toBe(true);
    expect(fixtures.some((f) => !f.provided)).toBe(true);

    for (const fixture of fixtures) {
      const header = buildEventMaterielHeaderPayload(
        fixture,
        "ev-current",
        "user-ghalb",
      );
      expect(header.eventId).toBe("ev-current");
      expect(header.status).toBe("to_find");
      expect(header.groupId).toBeNull();

      const allocation = buildEventMaterielAllocationPayload(
        fixture,
        "ev-current",
        "header-1",
        USERS,
        "user-ghalb",
      );
      if (!fixture.provided) {
        expect(allocation).toBeNull();
        continue;
      }
      expect(allocation!.groupId).toBe("header-1");
      expect(allocation!.status).not.toBe("to_find");
      expect(allocation!.who).toBe(USERS[fixture.provided.who].name);
    }
  });
});

describe("tâches", () => {
  test("l'événement à venir reçoit la liste prédéfinie complète", () => {
    const expected = Object.values(PREDEFINED_TODO_TASKS).flat();
    const actual = TODO_FIXTURES.upcoming.map((todo) => todo.task);
    expect(TODO_FIXTURES.upcoming).toHaveLength(13);
    expect(actual.sort()).toEqual([...expected].sort());
  });

  test("payload : mapping PB (task, taskOn, dueDate relative, assignés)", () => {
    const plans = buildTodoPayloads(
      TODO_FIXTURES.current,
      "ev-current",
      USERS,
      TODAY,
    );
    expect(plans).toHaveLength(TODO_FIXTURES.current.length);

    for (const { fixture, payload } of plans) {
      expect(payload.eventId).toBe("ev-current");
      expect(payload.task).toBe(fixture.task);
      expect(payload.taskOn).toBe(fixture.taskOn);
      expect(payload.status).toBe(fixture.status ?? "todo");
      expect(payload.locked).toBe(false);
      if (fixture.dueOffset !== undefined) {
        expect(payload.dueDate).toBe(dayFrom(TODAY, fixture.dueOffset));
      }
      expect(payload.assignedTo).toEqual(
        (fixture.assignedTo ?? []).map((key) => USERS[key].id),
      );
    }
  });

  test("chaque échéance respecte la fenêtre de son moment", () => {
    for (const key of ["current", "upcoming"] as const) {
      const scenario = EVENT_SCENARIOS.find((s) => s.key === key);
      if (!scenario) throw new Error(`Scénario ${key} introuvable`);
      for (const todo of TODO_FIXTURES[key]) {
        // Sans moment : échéance libre, rien à contraindre.
        if (todo.taskOn === null) continue;
        if (todo.dueOffset === undefined) continue;
        const label = `${key}/${todo.task} (${todo.taskOn}, dueOffset ${todo.dueOffset})`;
        if (todo.taskOn === "beforeEvent") {
          expect(todo.dueOffset, label).toBeLessThanOrEqual(
            scenario.startOffset,
          );
        } else if (todo.taskOn === "onEvent") {
          expect(todo.dueOffset, label).toBeGreaterThanOrEqual(
            scenario.startOffset,
          );
          expect(todo.dueOffset, label).toBeLessThanOrEqual(scenario.endOffset);
        } else {
          expect(todo.dueOffset, label).toBeGreaterThanOrEqual(
            scenario.endOffset,
          );
        }
      }
    }
  });

  test("l'événement en cours couvre des statuts variés", () => {
    const statuses = new Set(
      TODO_FIXTURES.current.map((todo) => todo.status ?? "todo"),
    );
    expect(statuses.size).toBeGreaterThanOrEqual(3);
  });
});

describe("page publique, demandes de contact et événement publié", () => {
  test("la page publique naît en brouillon puis se publie séparément", () => {
    const create = buildTeamPageCreatePayload(TEAM_PAGE_FIXTURE, "team-1");
    expect(create.team).toBe("team-1");
    expect(create.name).toBe(TEAM_PAGE_FIXTURE.name);
    expect(create.city).toBe(TEAM_PAGE_FIXTURE.city);
    expect(create.published).toBe(false);
    expect(create.contactFormEnabled).toBe(true);
    expect(create.region).toBe(TEAM_PAGE_FIXTURE.region);
    expect(create.contactEmail).toBe(TEAM_PAGE_FIXTURE.contactEmail);
    expect(String(create.name).length).toBeLessThanOrEqual(50);
    expect(String(create.city).length).toBeLessThanOrEqual(50);
    expect(String(create.summary).length).toBeLessThanOrEqual(250);
    expect(String(create.body).length).toBeLessThanOrEqual(2000);
    expect(buildTeamPagePublishPayload()).toEqual({ published: true });
  });

  test("la fixture de page porte un nom public, une ville, une région connue et un email valide", () => {
    expect(TEAM_PAGE_FIXTURE.name.length).toBeGreaterThan(0);
    expect(TEAM_PAGE_FIXTURE.name.length).toBeLessThanOrEqual(50);
    expect(TEAM_PAGE_FIXTURE.city.length).toBeGreaterThan(0);
    expect(TEAM_PAGE_FIXTURE.contactFormEnabled).toBe(true);
    expect(
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(TEAM_PAGE_FIXTURE.contactEmail),
    ).toBe(true);
    expect(TEAM_PAGE_FIXTURE.summary.length).toBeGreaterThan(0);
    expect(TEAM_PAGE_FIXTURE.body.length).toBeGreaterThan(0);
  });

  test("deux demandes aux statuts distincts, objet et jeton fixes, réponse datée en messages", () => {
    expect(CONTACT_REQUEST_FIXTURES).toHaveLength(2);
    expect(new Set(CONTACT_REQUEST_FIXTURES.map((f) => f.status))).toEqual(
      new Set(["new", "answered"]),
    );
    for (const fixture of CONTACT_REQUEST_FIXTURES) {
      expect(fixture.subject.length).toBeGreaterThan(0);
      expect(fixture.replyToken).toMatch(/^[A-Za-z0-9]{32}$/);
    }
    expect(
      new Set(CONTACT_REQUEST_FIXTURES.map((f) => f.replyToken)).size,
    ).toBe(2);

    const plans = buildContactRequestPayloads(
      CONTACT_REQUEST_FIXTURES,
      "team-1",
      USERS,
      TODAY,
    );
    expect(plans).toHaveLength(2);

    const fresh = plans.find(({ fixture }) => fixture.key === "new")!;
    expect(fresh.payload.status).toBe("new");
    expect(fresh.payload.subject).toBe("Fête de quartier");
    expect(fresh.payload.replyToken).toBe("DemoContactReplyToken00000000001");
    expect(fresh.payload.messages).toEqual([]);

    const answered = plans.find(({ fixture }) => fixture.key === "answered")!;
    expect(answered.payload.status).toBe("answered");
    expect(answered.payload.subject).toBe("Brunch associatif");
    expect(answered.payload.replyToken).toBe(
      "DemoContactReplyToken00000000002",
    );
    const messages = answered.payload.messages as Array<
      Record<string, unknown>
    >;
    expect(messages).toHaveLength(1);
    expect(messages[0].author).toBe("team");
    expect(messages[0].byName).toBe(USERS.ghalb.name);
    expect(messages[0].emailOk).toBe(true);
    expect(messages[0].at).toBe(isoAt(dayFrom(TODAY, -1), 9));
  });

  test("l'événement publié porte le snapshot d'équipe et les 4 champs publics, dates relatives à J", () => {
    const team = { id: "tDemoteam000001", name: "Équipe démo" };
    const patch = buildEventPublicPatch(PUBLIC_EVENT_FIXTURE, TODAY, team);
    expect(patch.publicTeams).toEqual([team]);
    expect(patch.publicDescription).toBe(
      PUBLIC_EVENT_FIXTURE.publicDescription,
    );
    expect(patch.publicLocation).toBe(PUBLIC_EVENT_FIXTURE.publicLocation);
    expect(patch.publicDateStart).toBe(
      isoAt(dayFrom(TODAY, PUBLIC_EVENT_FIXTURE.publicStartOffset)),
    );
    expect(patch.publicDateEnd).toBe(
      isoAt(dayFrom(TODAY, PUBLIC_EVENT_FIXTURE.publicEndOffset!)),
    );
    const withoutEnd = buildEventPublicPatch(
      { ...PUBLIC_EVENT_FIXTURE, publicEndOffset: undefined },
      TODAY,
      team,
    );
    expect(withoutEnd.publicDateEnd).toBeNull();
  });

  test("le retrait public efface les champs publics sans supprimer l'événement", () => {
    const unpublish = buildEventUnpublishPatch();
    expect(unpublish).toEqual({
      publicTeams: [],
      publicDescription: "",
      publicDateStart: null,
      publicDateEnd: null,
      publicLocation: "",
    });
  });

  test("hasPublicEventData détecte toute trace publique", () => {
    expect(hasPublicEventData({})).toBe(false);
    expect(hasPublicEventData({ listedPublicly: false })).toBe(false);
    expect(hasPublicEventData({ listedPublicly: true })).toBe(true);
    expect(hasPublicEventData({ publicTeams: [] })).toBe(false);
    expect(
      hasPublicEventData({ publicTeams: [{ id: "t1", name: "Équipe" }] }),
    ).toBe(true);
    expect(hasPublicEventData({ publicDescription: "x" })).toBe(true);
    expect(hasPublicEventData({ publicDateStart: "2026-01-01" })).toBe(true);
    expect(hasPublicEventData({ publicDateEnd: "2026-01-02" })).toBe(true);
    expect(hasPublicEventData({ publicLocation: "Lieu" })).toBe(true);
  });
});

describe("nettoyage", () => {
  test("seuls les events préfixés et mono-team sont supprimés", () => {
    expect(
      isDemoEvent(
        { name: `${EVENT_PREFIX} Fête`, teams: ["team-1"] },
        "team-1",
      ),
    ).toBe(true);
    expect(
      isDemoEvent(
        { name: `${EVENT_PREFIX} Fête`, teams: ["team-1", "team-2"] },
        "team-1",
      ),
    ).toBe(false);
    expect(
      isDemoEvent({ name: "Vraie fête", teams: ["team-1"] }, "team-1"),
    ).toBe(false);
  });
});

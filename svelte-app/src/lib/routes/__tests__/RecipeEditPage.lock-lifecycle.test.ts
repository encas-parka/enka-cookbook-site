/**
 * @vitest-environment happy-dom
 */

/**
 * RecipeEditPage — cycle de vie du verrou d'édition (vérification adversariale
 * des gardes de `0fcfabf3`).
 *
 * Contrats épinglés :
 *  - G1 : une libération est définitive pour le montage — un SSE « verrou
 *    libre » après save ne relance pas l'acquisition ;
 *  - G2/G3 : le démontage marque la destruction avant tout cleanup et une
 *    acquisition en vol est rendue au serveur, sans heartbeat orphelin ;
 *  - G4 : une souscription obtenue après le démontage est annulée ;
 *  - G5 : un seul heartbeat par session, y compris après `retryAcquisition` ;
 *  - échec d'acquisition : gate fail-closed, reprise explicite ;
 *  - double release save + destroy : idempotent, un seul appel réseau ;
 *  - lecture initiale tardive : un `getLock` résolu après release ne pose pas
 *    l'état d'un autre détenteur.
 *
 * Seam : page réelle, `locksService` mocké au niveau module avec promesses
 * différées. Les sections du formulaire (hors contrat du verrou) sont
 * remplacées par une sonde qui rend le formulaire dirty ; `recipe-event-sharing`
 * et les stores de contexte sont doublés. Limite assumée : le rendu et la
 * validation du formulaire complet ne sont pas couverts ici (test de payload
 * séparé, click-through pour le visuel).
 *
 * Le contre-exemple Q9 (échec d'acquisition) est couvert depuis T4 : une seule
 * tentative, gate stable, reprise explicite. Les cas d'écriture sous bail
 * (sans jeton, suppression smart lock/réseau, flip smart lock → vrai verrou)
 * complètent la matrice.
 */

const RECIPE_ID = "t16recipe00000001";
const USER_ID = "t16user0000000001";
const OTHER_USER_ID = "t16user0000000002";
const RESOURCE_ID = `recipe_${RECIPE_ID}`;
const LINKED_EVENT_ID = "event000000001";

const routerState = vi.hoisted(() => ({ focus: null as string | null }));

vi.mock("$lib/router", () => ({
  route: { params: { uuid: "t16recipe00000001" } },
  navigate: vi.fn(),
  navigateTo: vi.fn(),
  p: (path: string) => path,
  searchParams: {
    get: (key: string) => (key === "focus" ? routerState.focus : null),
    set: vi.fn(),
  },
  blockNavigation: vi.fn(() => vi.fn()),
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "t16user0000000001",
    userName: "Aline",
    userTeams: [],
    isAuthenticated: true,
    isMobile: true,
  },
}));

const recipeData = {
  id: RECIPE_ID,
  title: "Tarte aux pommes",
  plate: 4,
  ingredients: ["3 pommes"],
  preparation: "Éplucher les pommes.",
  materiel: [],
  preparation24h: "",
  astuces: [],
  categories: [],
  saison: [],
  typeR: "dessert",
  cuisson: false,
  serveHot: true,
  regime: [],
  description: "",
  quantite_desc: "",
  region: "",
  prepAlt: [],
  check: true,
  draft: false,
  auteur: "Aline",
  publishedAt: null,
  createdBy: "t16user0000000001",
  // Deux éditeurs potentiels : le verrou est obligatoire (pas de smart lock).
  permissionWrite: ["t16user0000000001", "t16user0000000002"],
  teams: null,
  status: "public",
  rootRecipeId: null,
  versionLabel: null,
  eventIds: [],
  forkReason: null,
  manuallyAddedVariants: [],
  variantsToRemove: [],
  created: "2026-11-01 10:00:00.000Z",
  updated: "2026-11-01 10:00:00.000Z",
};

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: {
    recipesIndex: [],
    getRecipeByUuid: vi.fn(async () => recipeData),
    getRawRecipeByUuid: vi.fn(async () => recipeData),
    updateRecipe: vi.fn(async () => recipeData),
    deleteRecipe: vi.fn(async () => undefined),
  },
}));

vi.mock("$lib/stores/RecipeDataStore.svelte", () => ({
  recipeDataStore: { materiel: [], categories: [], regimes: [] },
}));

vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: {
    getEventById: vi.fn(() => null),
    getEventByIdFromDb: vi.fn(async () => null),
    events: [],
    canUserEditEvent: () => true,
    assertEventUnlocked: vi.fn(async () => {}),
    addRecipeToEvent: vi.fn(async () => ({})),
  },
}));

vi.mock("$lib/stores/RecipeRevisionsStore.svelte", () => ({
  recipeRevisionsStore: { invalidate: vi.fn() },
}));

vi.mock("$lib/stores/StatusBarStore.svelte", () => ({
  statusBarStore: { setLockStatus: vi.fn(), clearLockStatus: vi.fn() },
}));

vi.mock("$lib/recipes/recipe-event-sharing", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("$lib/recipes/recipe-event-sharing")>();
  return {
    ...actual,
    canEditRecipe: () => true,
    findEventsReferencingRecipe: () => [],
    resolveRecipeDeleteError: () => undefined,
  };
});

vi.mock("$lib/utils/write-guard.svelte", () => ({
  allowWrite: () => true,
  isOnline: () => true,
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("$lib/services/pb-locks", async () => {
  const { mockLocksModule } = await import("./harness/locks-control");
  return mockLocksModule();
});

// Sections du formulaire hors contrat du verrou : sonde d'édition + no-ops.
vi.mock("$lib/components/recipeEdit/RecipeHeaderForm.svelte", async () => ({
  default: (await import("./stubs/RecipeFormProbe.svelte")).default,
}));
vi.mock("$lib/components/recipeEdit/RecipePrepaForm.svelte", async () => ({
  default: (await import("./stubs/NoopSection.svelte")).default,
}));
vi.mock("$lib/components/recipeEdit/RecipeSharingForm.svelte", async () => ({
  default: (await import("./stubs/SharingFormProbe.svelte")).default,
}));
vi.mock("$lib/components/recipes/RecipeVariants.svelte", async () => ({
  default: (await import("./stubs/NoopSection.svelte")).default,
}));
vi.mock("$lib/components/recipes/RecipeMetadata.svelte", async () => ({
  default: (await import("./stubs/NoopSection.svelte")).default,
}));
vi.mock("$lib/components/recipeEdit/RecipeDeleteModal.svelte", async () => ({
  default: (await import("./stubs/DeleteModalProbe.svelte")).default,
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { statusBarStore } from "$lib/stores/StatusBarStore.svelte";
import { recipesStore } from "$lib/stores/RecipesStore.svelte";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { toastStub } from "$lib/test/toast-stub";
import { RecordWriteDeniedError } from "$lib/db-sync/pb-collection";
import { ResourceLockedError } from "$lib/services/pb-locks";
import { navigateTo } from "$lib/router";
import { locksControl, deferred, makeLock } from "./harness/locks-control";
import { mountNavActionsProbe } from "./harness/nav-actions-probe";
import RecipeEditPage from "../RecipeEditPage.svelte";

const mine = () => makeLock(RESOURCE_ID, USER_ID, "Aline");
const other = () => makeLock(RESOURCE_ID, OTHER_USER_ID, "Bruno");
// Recette mono-éditeur : smart lock, aucun appel réseau de verrou.
const singleEditorRecipe = () => ({
  ...recipeData,
  permissionWrite: [USER_ID],
  eventIds: [] as string[],
});

function queryButton(
  target: HTMLElement,
  text: string,
): HTMLButtonElement | null {
  return (
    Array.from(target.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === text,
    ) ?? null
  );
}

function queryProbeButton(target: HTMLElement): HTMLButtonElement | null {
  return target.querySelector<HTMLButtonElement>(
    '[data-testid="recipe-dirty"]',
  );
}

/** Ajoute un event au brouillon via la sonde du formulaire. */
function clickLinkButton(target: HTMLElement): void {
  const button = target.querySelector<HTMLButtonElement>(
    '[data-testid="recipe-link-event"]',
  );
  expect(button).not.toBeNull();
  button!.click();
  flushSync();
}

async function mountReady(): Promise<HTMLElement> {
  const target = mountSvelte(RecipeEditPage);
  await waitForCondition(
    () => {
      const button = queryProbeButton(target);
      return button !== null && !button.disabled;
    },
    "formulaire recette éditable (verrou tenu)",
    300,
    flushSync,
  );
  navActions = mountNavActionsProbe();
  return target;
}

/** Conteneur du snippet d'actions, monté par `mountReady`. */
let navActions: HTMLElement;

/** Clique le bouton de sauvegarde (le formulaire doit déjà être dirty). */
async function clickSave(target: HTMLElement): Promise<void> {
  let saveButton: HTMLButtonElement | null = null;
  await waitForCondition(
    () => {
      saveButton = queryButton(navActions, "Sauvegarder");
      return saveButton !== null && !saveButton.disabled;
    },
    "bouton Sauvegarder actif",
    300,
    flushSync,
  );
  saveButton!.click();
  flushSync();
}

/** Rend le formulaire dirty puis clique le bouton flottant de sauvegarde. */
async function saveThroughUi(target: HTMLElement): Promise<void> {
  const probe = queryProbeButton(target);
  expect(probe).not.toBeNull();
  probe!.click();
  flushSync();

  await clickSave(target);
}

describe("RecipeEditPage — cycle de vie du verrou d'édition", () => {
  beforeEach(() => {
    locksControl.reset();
    toastStub.reset();
    routerState.focus = null;
    locksControl.acquireLock.mockResolvedValue(mine());
    vi.mocked(recipesStore.getRecipeByUuid)
      .mockReset()
      .mockResolvedValue(recipeData);
    vi.mocked(recipesStore.updateRecipe)
      .mockReset()
      .mockResolvedValue(recipeData);
    vi.mocked(recipesStore.deleteRecipe)
      .mockReset()
      .mockResolvedValue(undefined);
    vi.mocked(eventsStore.getEventById).mockReset().mockReturnValue(null);
    vi.mocked(eventsStore.getEventByIdFromDb)
      .mockReset()
      .mockResolvedValue(null);
    vi.mocked(eventsStore.assertEventUnlocked).mockReset().mockResolvedValue();
    vi.mocked(eventsStore.addRecipeToEvent)
      .mockReset()
      .mockResolvedValue({} as never);
    vi.mocked(navigateTo).mockClear();
    vi.mocked(statusBarStore.setLockStatus).mockClear();
    vi.mocked(statusBarStore.clearLockStatus).mockClear();
  });

  afterEach(() => {
    cleanupSvelte();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("G1 — save → release → SSE libre : aucune ré-acquisition", async () => {
    const target = await mountReady();
    await saveThroughUi(target);

    await waitForCondition(
      () => locksControl.releaseLock.mock.calls.length === 1,
      "release après save",
      300,
      flushSync,
    );
    expect(locksControl.acquireLock).toHaveBeenCalledTimes(1);
    expect(locksControl.acquireLock).toHaveBeenNthCalledWith(
      1,
      RESOURCE_ID,
      USER_ID,
      "Aline",
    );

    // SSE : le verrou est désormais libre. Sans latch, l'effet d'acquisition
    // rejoue (régression du symptôme observé à l'écran le 16-11).
    locksControl.emitFree();
    flushSync();
    await waitForTick(5);

    expect(locksControl.acquireLock).toHaveBeenCalledTimes(1);
  });

  it("G3 — acquisition différée puis démontage : release rendue, aucun heartbeat", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const pending = deferred<ReturnType<typeof mine>>();
    locksControl.acquireLock.mockReturnValue(pending.promise);

    mountSvelte(RecipeEditPage);
    await waitForCondition(
      () => locksControl.acquireLock.mock.calls.length === 1,
      "acquisition lancée",
      300,
    );

    cleanupSvelte();
    pending.resolve(mine());

    await waitForCondition(
      () => locksControl.releaseLock.mock.calls.length === 1,
      "release de l'acquisition orpheline",
      300,
      flushSync,
    );
    expect(locksControl.releaseLock).toHaveBeenCalledWith(
      RESOURCE_ID,
      USER_ID,
      expect.any(String),
    );

    // Un heartbeat démarré après le démontage rappellerait acquireLock.
    vi.advanceTimersByTime(240000);
    await waitForTick(5);
    expect(locksControl.acquireLock).toHaveBeenCalledTimes(1);
  });

  it("G4 — souscription différée puis démontage : unsubscribe appelé une fois", async () => {
    const subscribePending = deferred<() => void>();
    const unsubscribe = vi.fn();
    locksControl.subscribeToLock.mockImplementation(
      async (_resourceId: string, callback: (lock: unknown) => void) => {
        locksControl.subscribers.push(callback as never);
        return subscribePending.promise;
      },
    );

    mountSvelte(RecipeEditPage);
    await waitForCondition(
      () => locksControl.subscribeToLock.mock.calls.length === 1,
      "souscription lancée",
      300,
    );

    cleanupSvelte();
    subscribePending.resolve(unsubscribe);
    await waitForTick(5);

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("double release save puis destroy : un seul appel réseau", async () => {
    const target = await mountReady();
    await saveThroughUi(target);
    await waitForCondition(
      () => locksControl.releaseLock.mock.calls.length === 1,
      "release après save",
      300,
      flushSync,
    );

    cleanupSvelte();
    await waitForTick(5);

    expect(locksControl.releaseLock).toHaveBeenCalledTimes(1);
  });

  it("G5 — retryAcquisition : pas de double souscription ni de double heartbeat", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    locksControl.acquireLock
      .mockResolvedValueOnce(other())
      .mockResolvedValue(mine());

    const target = mountSvelte(RecipeEditPage);
    await waitForCondition(
      () => target.textContent?.includes("Édition en cours") === true,
      "gate « verrou d'autrui »",
      300,
      flushSync,
    );

    // Libération distante : le gate propose une reprise explicite.
    locksControl.emitFree();
    let retryButton: HTMLButtonElement | null = null;
    await waitForCondition(
      () => {
        retryButton = queryButton(target, "Éditer");
        return retryButton !== null;
      },
      "bouton Éditer du gate",
      300,
      flushSync,
    );

    retryButton!.click();
    flushSync();

    await waitForCondition(
      () => {
        const button = queryProbeButton(target);
        return (
          locksControl.acquireLock.mock.calls.length === 2 &&
          button !== null &&
          !button.disabled
        );
      },
      "seconde session éditable",
      300,
      flushSync,
    );

    expect(locksControl.subscribeToLock).toHaveBeenCalledTimes(2);
    const firstUnsub = locksControl.unsubscribes[0];
    expect(firstUnsub).toBeDefined();
    expect(firstUnsub).toHaveBeenCalledTimes(1);

    // Un seul heartbeat par session : deux ticks de 4 min → deux refresh,
    // pas quatre (deux intervalles survivants).
    vi.advanceTimersByTime(240000);
    await waitForTick(5);
    expect(locksControl.acquireLock).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(240000);
    await waitForTick(5);
    expect(locksControl.acquireLock).toHaveBeenCalledTimes(4);
  });

  it("échec d'acquisition : gate fail-closed puis reprise explicite", async () => {
    // RED volontaire sur 0fcfabf3 : la page re-tente en boucle (10 tentatives
    // en 10 ticks) au lieu de stabiliser le gate. T4 doit le faire passer.
    // Panne persistante : la page ne doit pas re-tenter en boucle. Le délai
    // simule la latence réseau (sans lui, un rejet immédiat boucle en
    // microtâches et affame la boucle d'événements).
    let failing = true;
    locksControl.acquireLock.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (failing) throw new Error("réseau");
      return mine();
    });
    locksControl.getLock.mockResolvedValue(null);

    const target = mountSvelte(RecipeEditPage);
    // Laisse la tentative échouer puis stabilise l'état.
    await waitForTick(10);
    flushSync();

    // Une panne d'acquisition ne doit pas boucler : une tentative, puis gate.
    expect(locksControl.acquireLock.mock.calls.length).toBe(1);
    expect(target.textContent).toContain("Édition indisponible");

    // Aucun formulaire éditable n'est rendu hors bail (fail-closed).
    expect(queryProbeButton(target)).toBeNull();

    const retryButton = queryButton(target, "Réessayer");
    expect(retryButton).not.toBeNull();
    failing = false;
    retryButton!.click();

    await waitForCondition(
      () => {
        const button = queryProbeButton(target);
        return (
          locksControl.acquireLock.mock.calls.length === 2 &&
          button !== null &&
          !button.disabled
        );
      },
      "reprise après échec",
      300,
      flushSync,
    );
    expect(locksControl.subscribeToLock).toHaveBeenCalledTimes(2);
    expect(locksControl.unsubscribes[0]).toHaveBeenCalledTimes(1);
  });

  it("lecture initiale sérialisée : l'acquisition attend la lecture, aucun bail tué", async () => {
    const getLockPending = deferred<ReturnType<typeof other> | null>();
    locksControl.getLock.mockReturnValue(getLockPending.promise);

    const target = mountSvelte(RecipeEditPage);
    await waitForCondition(
      () => locksControl.getLock.mock.calls.length === 1,
      "lecture initiale lancée",
      300,
    );
    // La lecture initiale est dans la file : l'acquire est enfilé derrière et
    // ne peut pas partir avant elle.
    await waitForTick(5);
    expect(locksControl.acquireLock).not.toHaveBeenCalled();

    getLockPending.resolve(null);
    await waitForCondition(
      () => {
        const button = queryProbeButton(target);
        return (
          locksControl.acquireLock.mock.calls.length === 1 &&
          button !== null &&
          !button.disabled
        );
      },
      "acquisition après la lecture, formulaire éditable",
      300,
      flushSync,
    );
  });

  it("save pendant un takeover : l'écriture acquise navigue, pas de dirty fictif", async () => {
    const pending = deferred<typeof recipeData>();
    vi.mocked(recipesStore.updateRecipe).mockReturnValueOnce(pending.promise);

    const target = await mountReady();
    await saveThroughUi(target);
    await waitForCondition(
      () => vi.mocked(recipesStore.updateRecipe).mock.calls.length === 1,
      "écriture en vol",
      300,
      flushSync,
    );

    // Takeover pendant l'aller-retour : le jeton meurt après l'envoi.
    locksControl.emitLock(other());
    pending.resolve(recipeData);

    await waitForCondition(
      () => vi.mocked(navigateTo).mock.calls.length === 1,
      "navigation malgré le bail perdu",
      300,
      flushSync,
    );
    expect(toastStub.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        state: "success",
        message: "Recette sauvegardée !",
      }),
    );
  });

  it("refus de droits pendant la sauvegarde : le bail est rendu", async () => {
    vi.mocked(recipesStore.updateRecipe).mockRejectedValueOnce(
      new RecordWriteDeniedError(RECIPE_ID, "recipes"),
    );
    const target = await mountReady();
    await saveThroughUi(target);

    await waitForCondition(
      () => locksControl.releaseLock.mock.calls.length === 1,
      "release après refus de droits",
      300,
      flushSync,
    );
    expect(locksControl.acquireLock).toHaveBeenCalledTimes(1);
  });

  it("release en échec : le latch tient, aucune reprise automatique sur SSE libre", async () => {
    locksControl.releaseLock.mockRejectedValueOnce(new Error("réseau"));
    const target = await mountReady();
    await saveThroughUi(target);
    await waitForCondition(
      () => locksControl.releaseLock.mock.calls.length === 1,
      "tentative de release",
      300,
      flushSync,
    );

    locksControl.emitFree();
    flushSync();
    await waitForTick(5);

    expect(locksControl.acquireLock).toHaveBeenCalledTimes(1);
  });

  it("save() sans bail (jeton nul) n'écrit pas", async () => {
    const target = await mountReady();
    const probe = queryProbeButton(target);
    probe!.click();
    flushSync();

    const saveButton = queryButton(navActions, "Sauvegarder");
    expect(saveButton).not.toBeNull();
    expect(saveButton!.disabled).toBe(false);

    // Takeover : le jeton meurt avant le clic, mais le DOM n'a pas encore été
    // repeint (aucun flush) — le handler doit relire le bail, pas le bouton.
    locksControl.emitLock(other());
    saveButton!.click();
    flushSync();

    expect(vi.mocked(recipesStore.updateRecipe)).not.toHaveBeenCalled();
    expect(locksControl.releaseLock).not.toHaveBeenCalled();
  });

  it("suppression avec smart lock : aucun release réseau", async () => {
    vi.mocked(recipesStore.getRecipeByUuid).mockResolvedValueOnce(
      singleEditorRecipe(),
    );
    const target = await mountReady();
    expect(locksControl.acquireLock).not.toHaveBeenCalled();

    queryButton(target, "Supprimer la recette")!.click();
    flushSync();
    const confirm = target.querySelector<HTMLButtonElement>(
      '[data-testid="delete-confirm"]',
    );
    expect(confirm).not.toBeNull();
    confirm!.click();

    await waitForCondition(
      () => vi.mocked(recipesStore.deleteRecipe).mock.calls.length === 1,
      "suppression de la recette",
      300,
      flushSync,
    );
    expect(locksControl.releaseLock).not.toHaveBeenCalled();
  });

  it("suppression sous bail : end() avant le delete", async () => {
    const order: string[] = [];
    locksControl.releaseLock.mockImplementation(async () => {
      order.push("release");
      return { ok: true, freed: true };
    });
    vi.mocked(recipesStore.deleteRecipe).mockImplementation(async () => {
      order.push("delete");
    });

    const target = await mountReady();
    queryButton(target, "Supprimer la recette")!.click();
    flushSync();
    const confirm = target.querySelector<HTMLButtonElement>(
      '[data-testid="delete-confirm"]',
    );
    expect(confirm).not.toBeNull();
    confirm!.click();

    await waitForCondition(
      () => order.includes("delete"),
      "release puis suppression",
      300,
      flushSync,
    );
    expect(order).toEqual(["release", "delete"]);
  });

  it("lien d'event en brouillon : le smart lock est conservé, aucun rekey", async () => {
    vi.mocked(recipesStore.getRecipeByUuid).mockResolvedValueOnce(
      singleEditorRecipe(),
    );
    const target = await mountReady();
    expect(locksControl.acquireLock).not.toHaveBeenCalled();

    clickLinkButton(target);
    // Assertion d'absence bornée : laisse un tour au graphe d'effets.
    await waitForTick(3);

    expect(locksControl.acquireLock).not.toHaveBeenCalled();
    expect(locksControl.releaseLock).not.toHaveBeenCalled();
    expect(queryProbeButton(target)?.disabled).toBe(false);
  });

  it("recette multi-éditeurs au chargement : verrou réseau, pas de rekey sur un lien", async () => {
    const target = await mountReady();
    expect(locksControl.acquireLock).toHaveBeenCalledTimes(1);

    clickLinkButton(target);
    await waitForTick(3);

    expect(locksControl.acquireLock).toHaveBeenCalledTimes(1);
    expect(locksControl.releaseLock).not.toHaveBeenCalled();
  });

  it("une modification d'event seule rend le formulaire dirty (Save actif)", async () => {
    const target = await mountReady();
    const before = queryButton(navActions, "Sauvegarder");
    expect(before).not.toBeNull();
    expect(before!.disabled).toBe(true);

    clickLinkButton(target);

    const save = queryButton(navActions, "Sauvegarder");
    expect(save).not.toBeNull();
    expect(save!.disabled).toBe(false);
  });

  it("save : le menu du nouveau lien est posé avant l'update", async () => {
    const order: string[] = [];
    vi.mocked(eventsStore.addRecipeToEvent).mockImplementation(async () => {
      order.push("menu");
      return {} as never;
    });
    vi.mocked(recipesStore.updateRecipe).mockImplementation(async () => {
      order.push("update");
      return recipeData;
    });

    const target = await mountReady();
    clickLinkButton(target);
    await clickSave(target);

    await waitForCondition(
      () => order.includes("update"),
      "update émis après le menu",
      300,
      flushSync,
    );
    expect(order).toEqual(["menu", "update"]);
    expect(eventsStore.addRecipeToEvent).toHaveBeenCalledWith(
      LINKED_EVENT_ID,
      RECIPE_ID,
      "dessert",
    );
  });

  it("save : un event déjà au menu n'y ajoute rien", async () => {
    const order: string[] = [];
    const linkedEvent = {
      id: LINKED_EVENT_ID,
      meals: [
        {
          id: "meal0000000001",
          date: "",
          guests: 2,
          recipes: [{ recipeUuid: RECIPE_ID, plates: 2, typeR: "dessert" }],
        },
      ],
    } as never;
    vi.mocked(eventsStore.getEventById).mockReturnValue(linkedEvent);
    vi.mocked(eventsStore.getEventByIdFromDb).mockResolvedValue(linkedEvent);
    vi.mocked(recipesStore.updateRecipe).mockImplementation(async () => {
      order.push("update");
      return recipeData;
    });

    const target = await mountReady();
    clickLinkButton(target);
    await clickSave(target);

    await waitForCondition(
      () => order.includes("update"),
      "update émis sans réécriture de menu",
      300,
      flushSync,
    );
    expect(order).toEqual(["update"]);
    expect(eventsStore.addRecipeToEvent).not.toHaveBeenCalled();
  });

  it("save : un event verrouillé annule avant l'update, formulaire intact", async () => {
    vi.mocked(eventsStore.assertEventUnlocked).mockRejectedValueOnce(
      new ResourceLockedError("Camille"),
    );

    const target = await mountReady();
    clickLinkButton(target);
    await clickSave(target);

    await waitForCondition(
      () =>
        toastStub.update.mock.calls.some(
          ([, updates]) => (updates as { state?: string }).state === "error",
        ),
      "toast d'erreur ciblé",
      300,
      flushSync,
    );
    expect(toastStub.update).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        state: "error",
        message: expect.stringContaining("Camille"),
      }),
    );
    expect(recipesStore.updateRecipe).not.toHaveBeenCalled();
    expect(navigateTo).not.toHaveBeenCalled();
    // Le brouillon n'est pas perdu : la sonde reste éditable et le save actif.
    expect(queryProbeButton(target)?.disabled).toBe(false);
    expect(queryButton(navActions, "Sauvegarder")?.disabled).toBe(false);
  });

  it("save : le payload porte eventIds et permissionWrite du brouillon", async () => {
    const target = await mountReady();
    clickLinkButton(target);
    await clickSave(target);

    await waitForCondition(
      () => vi.mocked(recipesStore.updateRecipe).mock.calls.length === 1,
      "update émis avec le partage",
      300,
      flushSync,
    );
    expect(recipesStore.updateRecipe).toHaveBeenCalledWith(
      RECIPE_ID,
      expect.objectContaining({
        permissionWrite: recipeData.permissionWrite,
        eventIds: [LINKED_EVENT_ID],
      }),
    );
  });

  it("?focus=sharing : descend vers #recipe-sharing après le bail, une seule fois", async () => {
    routerState.focus = "sharing";
    const scrollSpy = vi.spyOn(Element.prototype, "scrollIntoView");

    const target = await mountReady();

    await waitForCondition(
      () =>
        scrollSpy.mock.instances.some(
          (instance) => (instance as HTMLElement).id === "recipe-sharing",
        ),
      "défilement vers la gouvernance",
      300,
      flushSync,
    );
    const sharingCalls = scrollSpy.mock.instances.filter(
      (instance) => (instance as HTMLElement).id === "recipe-sharing",
    );
    expect(sharingCalls).toHaveLength(1);
    expect(target.querySelector("#recipe-sharing")).not.toBeNull();
  });
});

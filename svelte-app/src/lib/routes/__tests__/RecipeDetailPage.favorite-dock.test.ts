/**
 * @vitest-environment jsdom
 */

/**
 * Fiche recette — actions de la barre mobile.
 *
 * Le test de page (`RecipeDetailPage.favorites.test.ts`) monte la page seule :
 * l'instance de barre, rendue par la coquille `App`, lui échappe. Ici on monte
 * la page réelle **et** le vrai `PageActionDock` à côté (même `NavBarStore`),
 * sans le poids de `App` — même seam que `mountPageWithDock` du parcours
 * d'édition. Le contrat : favori, partage (lien neutre), export Markdown et
 * impression composent la barre ; sans fiche chargée ou sans compte, aucune
 * action n'est posée.
 */

/**
 * Chargement de la fiche piloté par le test : `"deferred"` laisse la fiche
 * non chargée (état initial), `"immediate"` la résout au montage.
 */
const loadState = vi.hoisted(() => ({
  mode: "immediate" as "deferred" | "immediate",
  resolve: null as null | ((value: unknown) => void),
}));

/** Fiche servie par le store doublé ; muter `createdBy` teste la garde. */
const recipeState = vi.hoisted(() => ({
  recipe: {
    id: "recipe-a",
    title: "Recette A",
    typeR: "autre",
    versionLabel: "v1",
    regime: [],
    categories: [],
    ingredients: [],
    astuces: [],
    createdBy: "user1",
  } as Record<string, unknown>,
}));

/** Contexte event de la route (lu par `readEventContextId`). */
const routerState = vi.hoisted(() => ({ event: "" }));

vi.mock("$lib/router", () => ({
  route: { pathname: "/recipe/recipe-a", params: { uuid: "recipe-a" } },
  searchParams: {
    get: (key: string) =>
      key === "event" && routerState.event ? routerState.event : null,
  },
  navigate: vi.fn(),
  navigateTo: vi.fn(),
  p: (path: string) => path,
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("$lib/stores/GlobalState.svelte", async () => {
  const { favState } =
    await import("$lib/stores/__tests__/harness/favorites-store-stub.svelte");
  return {
    globalState: {
      get isAuthenticated() {
        return favState.authenticated;
      },
      userId: "user1",
      userName: "Test",
      isDesktop: false,
      isMobile: true,
    },
  };
});

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: {
    isInitialized: true,
    recipesIndex: [],
    count: 0,
    getRecipeByUuid: vi.fn(() => {
      if (loadState.mode === "deferred") {
        return new Promise((resolve) => {
          loadState.resolve = resolve;
        });
      }
      return Promise.resolve(recipeState.recipe);
    }),
  },
}));

vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: {
    getEventById: () => null,
  },
}));

vi.mock("$lib/stores/FavoritesStore.svelte", async () => {
  const stub =
    await import("$lib/stores/__tests__/harness/favorites-store-stub.svelte");
  return { favoritesStore: stub.favoritesStore };
});

// Estimations : hors périmètre de ce test, doublées pour rester hermétique.
vi.mock("$lib/recipes/recipe-estimates-store.svelte", () => {
  class RecipeEstimatesStore {
    nutrition = null;
    price = null;
    activeQuality = "conventional";
    loading = false;
    refreshing = false;
    nutritionError = false;
    priceError = false;
    plate = 1;
    hasAny = false;
    visible = false;
    activePrice = null;
    load = () => Promise.resolve();
    totalFor = () => null;
    totalsFor = () => null;
  }
  return { RecipeEstimatesStore };
});

// Composants enfants : le contrat testé est le favori de la barre.
async function stubChild() {
  const { default: Stub } =
    await import("$lib/stores/__tests__/harness/StubComponent.svelte");
  return { default: Stub };
}
vi.mock("$lib/components/recipes/RecipeRegimeBadges.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipeIngredientsList.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipePreparation.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipeAlerts.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipeAlternatives.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipeVariants.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipeSectionNav.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipeMetadata.svelte", stubChild);
vi.mock("$lib/components/reviews/RecipeReviewsSection.svelte", stubChild);
vi.mock("$lib/components/recipeEdit/RecipeSharingSummary.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipeHistorySection.svelte", stubChild);
vi.mock("$lib/components/recipes/EstimateBanner.svelte", stubChild);
vi.mock("$lib/components/recipes/RecipeEstimatesSection.svelte", stubChild);
vi.mock("$lib/components/ui/PageBack.svelte", stubChild);

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import {
  favState,
  toggleMock,
} from "$lib/stores/__tests__/harness/favorites-store-stub.svelte";
import { toastStub } from "$lib/test/toast-stub";
import { navBarStore } from "$lib/stores/NavBarStore.svelte";
import { navigateTo } from "$lib/router";
import PageActionDock from "$lib/components/ui/PageActionDock.svelte";
import RecipeDetailPage from "../RecipeDetailPage.svelte";
import { mountNavActionsProbe } from "./harness/nav-actions-probe";

const mountPage = async (target: HTMLElement) => {
  await waitForCondition(
    () =>
      target.querySelector('[data-role="favorite-toggle"]') !== null ||
      target.textContent?.includes("Recette A") === true,
    "rendu de la fiche",
  );
  flushSync();
};

const mountDock = (): { target: HTMLElement; bar: HTMLElement | null } => {
  const target = mountSvelte(PageActionDock);
  return {
    target,
    bar: target.querySelector<HTMLElement>('[role="toolbar"]'),
  };
};

const favoriteButton = (root: ParentNode) =>
  root.querySelector<HTMLButtonElement>('[data-role="favorite-toggle"]');

/** Ouvre un `<details>` comme le ferait un clic sur son `<summary>`. */
const openDetails = (details: HTMLElement): HTMLElement => {
  (details as HTMLDetailsElement).open = true;
  details.dispatchEvent(new Event("toggle"));
  flushSync();
  return details;
};

const menuItems = (menu: ParentNode) => [
  ...menu.querySelectorAll<HTMLButtonElement>(".dropdown-content button"),
];

const createObjectURL = vi.fn<(blob: Blob) => string>(() => "blob:export");
let anchorClick: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  loadState.mode = "immediate";
  loadState.resolve = null;
  recipeState.recipe.createdBy = "user1";
  delete recipeState.recipe.permissionWrite;
  delete recipeState.recipe.eventIds;
  routerState.event = "";
  favState.isFavorite = false;
  favState.favoriteIds = [];
  favState.authenticated = true;
  toggleMock.mockClear();
  vi.mocked(navigateTo).mockClear();
  toastStub.reset();
  navBarStore.reset();
  window.print = vi.fn();
  createObjectURL.mockClear();
  Object.defineProperty(navigator, "share", {
    configurable: true,
    writable: true,
    value: undefined,
  });
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    writable: true,
    value: undefined,
  });
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    writable: true,
    value: createObjectURL,
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    writable: true,
    value: vi.fn(),
  });
  anchorClick = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
});

afterEach(() => {
  cleanupSvelte();
  anchorClick.mockRestore();
});

describe("RecipeDetailPage — favori dans la barre", () => {
  it("sans fiche chargée, aucune action n'est posée dans la barre", () => {
    loadState.mode = "deferred";
    mountSvelte(RecipeDetailPage);

    expect(navBarStore.actions).toBeUndefined();
    expect(navBarStore.dockActions).toBeUndefined();

    const { bar } = mountDock();
    expect(bar).toBeNull();
  });

  it("un visiteur ne voit pas le favori ni d'action de barre", async () => {
    favState.authenticated = false;
    const target = mountSvelte(RecipeDetailPage);
    await mountPage(target);

    expect(favoriteButton(target)).toBeNull();
    expect(navBarStore.actions).toBeUndefined();
    expect(navBarStore.dockActions).toBeUndefined();

    const { bar } = mountDock();
    expect(bar).toBeNull();
  });

  it("la barre compose [Favori][Partager][Modifier][⋮], sans bouton libellé", async () => {
    const target = mountSvelte(RecipeDetailPage);
    await mountPage(target);

    // L'instance contenu reste montée, masquée sous `lg` par classe (jsdom
    // ne calcule pas les styles : on épingle la classe, pas la visibilité).
    const content = favoriteButton(target);
    expect(content).not.toBeNull();
    expect(content!.classList.contains("max-lg:hidden")).toBe(true);

    const { bar } = mountDock();
    if (!bar) throw new Error("Barre d'actions introuvable");

    // Une seule implémentation, deux points de montage : la barre porte sa
    // propre instance, marquée pour le carré d'icône.
    const dockFavorite = favoriteButton(bar);
    expect(dockFavorite).not.toBeNull();
    expect(dockFavorite).not.toBe(content);
    expect(dockFavorite!.hasAttribute("data-dock-icon")).toBe(true);
    // Icône seule du dock : nom accessible seul, pas de tooltip daisyUI.
    expect(dockFavorite!.getAttribute("aria-label")).toBe(
      "Ajouter aux favoris",
    );
    expect(dockFavorite!.hasAttribute("data-tip")).toBe(false);
    expect(dockFavorite!.hasAttribute("title")).toBe(false);

    const container = bar.querySelector(".page-action-dock__actions");
    if (!container) throw new Error("Conteneur d'actions introuvable");
    const children = [...container.children];
    expect(children).toHaveLength(4);

    // Ordre documenté : [Favori][Partager][Modifier][⋮]. Le primaire marqué
    // absorbe l'espace libre avant lui : il reste collé au burger.
    expect(children[0]).toBe(dockFavorite);
    const share = children[1] as HTMLElement;
    const editMenu = children[2] as HTMLElement;
    const overflow = children[3] as HTMLElement;

    const editSummary = editMenu.querySelector("summary");
    expect(editSummary?.getAttribute("aria-label")).toBe("Modifier");
    expect(editSummary?.hasAttribute("data-dock-icon")).toBe(true);
    // Marqueur de placement : l'espace libre du dock se pose avant ce primaire.
    expect(editSummary?.hasAttribute("data-dock-primary")).toBe(true);
    expect(editSummary?.hasAttribute("data-dock-overflow")).toBe(false);
    expect(editSummary?.hasAttribute("data-tip")).toBe(false);
    // Menu ancré au déclencheur : top layer, marqueur dédié.
    const editContent = editMenu.querySelector("ul.dropdown-content");
    expect(editContent?.getAttribute("popover")).toBe("manual");
    expect(editContent?.getAttribute("data-dock-anchor")).toBe("trigger");

    expect(share.getAttribute("aria-label")).toBe("Partager la recette");
    expect(share.hasAttribute("data-dock-icon")).toBe(true);
    expect(share.hasAttribute("data-tip")).toBe(false);
    expect(share.hasAttribute("title")).toBe(false);

    // Le burger reste le dernier item, la plus ancienne surface d'overflow.
    expect(overflow).toBe(
      bar.querySelector("details.dropdown:has(> summary[data-dock-overflow])"),
    );
    expect(container.lastElementChild).toBe(overflow);
    expect(overflow.querySelector("summary")?.hasAttribute("data-tip")).toBe(
      false,
    );

    // Les anciens boutons libellés ont disparu : la barre ne porte plus que
    // des carrés (favori et partage).
    const barButtons = [
      ...container.querySelectorAll<HTMLButtonElement>(":scope > button"),
    ];
    expect(
      barButtons.map((button) => button.getAttribute("aria-label")),
    ).toEqual(["Ajouter aux favoris", "Partager la recette"]);

    // L'impression est dans l'overflow, pas un bouton de premier plan.
    (overflow as HTMLDetailsElement).open = true;
    overflow.dispatchEvent(new Event("toggle"));
    flushSync();
    const print = [
      ...overflow.querySelectorAll<HTMLButtonElement>(
        ".dropdown-content button",
      ),
    ].find((button) => button.textContent?.trim() === "Imprimer");
    if (!print) throw new Error("Entrée Imprimer introuvable");
    print.click();
    flushSync();
    expect(window.print).toHaveBeenCalledOnce();
  });

  it("le menu Modifier du dock : éditeur → édition de la recette", async () => {
    const target = mountSvelte(RecipeDetailPage);
    await mountPage(target);
    const { bar } = mountDock();
    if (!bar) throw new Error("Barre d'actions introuvable");

    const menu = bar.querySelector<HTMLElement>(
      'details:has(> summary[data-dock-icon][aria-label="Modifier"])',
    );
    if (!menu) throw new Error("Menu Modifier introuvable");
    openDetails(menu);

    const labels = menuItems(menu).map((item) => item.textContent?.trim());
    expect(labels).toEqual([
      "Éditer la recette",
      "Créer une version alternative",
    ]);

    menuItems(menu)[0].click();
    flushSync();
    expect(navigateTo).toHaveBeenCalledWith("/recipe/recipe-a/edit");
  });

  it("le menu Modifier du dock : sans droit, hint puis version alternative", async () => {
    recipeState.recipe.createdBy = "user-2";
    const target = mountSvelte(RecipeDetailPage);
    await mountPage(target);
    const { bar } = mountDock();
    if (!bar) throw new Error("Barre d'actions introuvable");

    const menu = bar.querySelector<HTMLElement>(
      'details:has(> summary[data-dock-icon][aria-label="Modifier"])',
    );
    if (!menu) throw new Error("Menu Modifier introuvable");
    openDetails(menu);

    expect(menu.querySelector(".menu-title")?.textContent?.trim()).toBe(
      "Vous n'avez pas les droits d'édition de cette recette.",
    );
    expect(menuItems(menu).map((item) => item.textContent?.trim())).toEqual([
      "Créer une version alternative",
    ]);

    menuItems(menu)[0].click();
    flushSync();
    expect(navigateTo).toHaveBeenCalledWith("/recipe/recipe-a/duplicate");
  });

  it("le favori de la barre appelle le même store et aria-pressed suit", async () => {
    const target = mountSvelte(RecipeDetailPage);
    await mountPage(target);

    const { bar } = mountDock();
    if (!bar) throw new Error("Barre d'actions introuvable");
    const dockFavorite = favoriteButton(bar);
    if (!dockFavorite) throw new Error("Favori de barre introuvable");

    expect(dockFavorite.getAttribute("aria-label")).toBe("Ajouter aux favoris");
    expect(dockFavorite.getAttribute("aria-pressed")).toBe("false");

    dockFavorite.click();
    flushSync();
    expect(toggleMock).toHaveBeenCalledWith("recipe-a");

    favState.isFavorite = true;
    flushSync();
    expect(favoriteButton(bar)?.getAttribute("aria-pressed")).toBe("true");
    expect(favoriteButton(bar)?.getAttribute("aria-label")).toBe(
      "Retirer des favoris",
    );
  });
});

describe("RecipeDetailPage — header desktop", () => {
  const headerMenu = (probe: HTMLElement): HTMLElement => {
    const menu = probe.querySelector<HTMLElement>("details");
    if (!menu) throw new Error("Menu Modifier introuvable");
    return menu;
  };

  it("export et impression en cercles soft, Modifier seul accent plein", async () => {
    const target = mountSvelte(RecipeDetailPage);
    await mountPage(target);
    const probe = mountNavActionsProbe();

    const exportButton = probe.querySelector<HTMLButtonElement>(
      '[aria-label="Exporter la recette en Markdown"]',
    );
    const printButton = probe.querySelector<HTMLButtonElement>(
      '[aria-label="Imprimer la recette"]',
    );
    const trigger = probe.querySelector("summary");
    if (!exportButton || !printButton || !trigger) {
      throw new Error("Header incomplet");
    }

    for (const button of [exportButton, printButton]) {
      expect(button.classList.contains("btn-circle")).toBe(true);
      expect(button.classList.contains("btn-soft")).toBe(true);
      expect(button.textContent?.trim()).toBe("");
    }
    // Export et impression en secondary soft : « Modifier » reste le seul
    // accent plein du header.
    expect(exportButton.classList.contains("btn-secondary")).toBe(true);
    expect(printButton.classList.contains("btn-secondary")).toBe(true);

    expect(trigger.textContent?.trim()).toBe("Modifier");
    expect(trigger.classList.contains("btn-primary")).toBe(true);
    expect(trigger.classList.contains("btn-soft")).toBe(false);
    // Le déclencheur header ne porte pas de `label` : pas de tooltip.
    expect(trigger.hasAttribute("aria-label")).toBe(false);
    expect(trigger.hasAttribute("data-tip")).toBe(false);

    // Le libellé d'export quitte le header : l'icône et son nom suffisent.
    expect(probe.textContent).not.toContain("Exporter en Markdown");
    for (const button of [exportButton, printButton]) {
      expect(button.hasAttribute("data-tip")).toBe(false);
      expect(button.classList.contains("tooltip")).toBe(false);
      expect(button.hasAttribute("title")).toBe(false);
    }

    printButton.click();
    expect(window.print).toHaveBeenCalledOnce();
  });

  it("le menu Modifier du header : éditeur → édition de la recette", async () => {
    const target = mountSvelte(RecipeDetailPage);
    await mountPage(target);
    const probe = mountNavActionsProbe();
    const menu = headerMenu(probe);

    // Le header garde l'ancrage relatif du `<details>`, hors top layer.
    expect(menu.querySelector("ul")?.hasAttribute("popover")).toBe(false);
    expect(menu.querySelector("ul")?.hasAttribute("data-dock-anchor")).toBe(
      false,
    );

    openDetails(menu);
    expect(menuItems(menu).map((item) => item.textContent?.trim())).toEqual([
      "Éditer la recette",
      "Créer une version alternative",
    ]);

    menuItems(menu)[0].click();
    flushSync();
    expect(navigateTo).toHaveBeenCalledWith("/recipe/recipe-a/edit");
  });

  it("le menu Modifier du header : sans droit, hint puis version alternative", async () => {
    recipeState.recipe.createdBy = "user-2";
    const target = mountSvelte(RecipeDetailPage);
    await mountPage(target);
    const probe = mountNavActionsProbe();
    const menu = headerMenu(probe);

    expect(menu.querySelector("summary")?.textContent?.trim()).toBe("Modifier");
    openDetails(menu);

    expect(menu.querySelector(".menu-title")?.textContent?.trim()).toBe(
      "Vous n'avez pas les droits d'édition de cette recette.",
    );
    expect(menuItems(menu).map((item) => item.textContent?.trim())).toEqual([
      "Créer une version alternative",
    ]);

    menuItems(menu)[0].click();
    flushSync();
    expect(navigateTo).toHaveBeenCalledWith("/recipe/recipe-a/duplicate");
  });
});

describe("RecipeDetailPage — partage et export dans la barre", () => {
  const dockShareButton = (root: ParentNode) =>
    root.querySelector<HTMLButtonElement>('[aria-label="Partager la recette"]');

  const openOverflow = (bar: HTMLElement): HTMLElement => {
    const overflow = bar.querySelector<HTMLElement>(
      "details.dropdown:has(> summary[data-dock-overflow])",
    );
    if (!overflow) throw new Error("Burger introuvable");
    return openDetails(overflow);
  };

  it("le dock expose un carré Partager qui partage le lien neutre", async () => {
    routerState.event = "event-1";
    const share = vi.fn<(data?: ShareData) => Promise<void>>();
    share.mockResolvedValue();
    Object.defineProperty(navigator, "share", {
      configurable: true,
      writable: true,
      value: share,
    });

    const target = mountSvelte(RecipeDetailPage);
    await mountPage(target);
    const { bar } = mountDock();
    if (!bar) throw new Error("Barre d'actions introuvable");

    const button = dockShareButton(bar);
    if (!button) throw new Error("Carré Partager introuvable");
    expect(button.hasAttribute("data-dock-icon")).toBe(true);
    expect(button.textContent?.trim()).toBe("");

    button.click();
    await waitForCondition(
      () => share.mock.calls.length > 0,
      "partage natif",
      100,
      flushSync,
    );

    const url = share.mock.calls[0][0]?.url ?? "";
    expect(url).toBe(new URL("/recipe/recipe-a", window.location.href).href);
    expect(url).not.toContain("event=");
  });

  it("sans partage natif, le carré Partager copie le lien et le dit", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>();
    writeText.mockResolvedValue();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      writable: true,
      value: { writeText },
    });

    const target = mountSvelte(RecipeDetailPage);
    await mountPage(target);
    const { bar } = mountDock();
    if (!bar) throw new Error("Barre d'actions introuvable");

    const button = dockShareButton(bar);
    if (!button) throw new Error("Carré Partager introuvable");
    button.click();
    await waitForCondition(
      () => writeText.mock.calls.length > 0,
      "copie du lien",
      100,
      flushSync,
    );

    expect(writeText).toHaveBeenCalledWith(
      new URL("/recipe/recipe-a", window.location.href).href,
    );
    expect(toastStub.success).toHaveBeenCalledWith(
      "Lien copié dans le presse-papier !",
    );
  });

  it("le burger expose l'export Markdown avant l'impression et l'exécute", async () => {
    const target = mountSvelte(RecipeDetailPage);
    await mountPage(target);
    const { bar } = mountDock();
    if (!bar) throw new Error("Barre d'actions introuvable");

    const overflow = openOverflow(bar);
    expect(menuItems(overflow).map((item) => item.textContent?.trim())).toEqual(
      ["Exporter en Markdown", "Imprimer"],
    );

    const exportItem = menuItems(overflow).find(
      (item) => item.textContent?.trim() === "Exporter en Markdown",
    );
    if (!exportItem) throw new Error("Entrée Exporter introuvable");
    exportItem.click();
    await waitForCondition(
      () => toastStub.success.mock.calls.length > 0,
      "toast d'export",
      100,
      flushSync,
    );

    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(toastStub.success).toHaveBeenCalledWith(
      "Fichier « recette-a.md » téléchargé",
    );
  });
});

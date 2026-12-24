/**
 * @vitest-environment happy-dom
 */
import { describe, it, expect, afterEach, vi } from "vitest";

const globalStateMock = vi.hoisted(() => ({
  isAuthenticated: true,
  isDesktop: false,
  userId: "user1",
  user: { name: "Test", email: "test@example.org" },
  userTeams: [] as string[],
  logout: vi.fn(),
  openAuthModal: vi.fn(),
}));

const navBarStoreMock = vi.hoisted(() => ({
  title: "Dashboard",
  actions: undefined as unknown,
}));

const recipesStoreMock = vi.hoisted(() => ({
  forceReloadAllRecipes: vi.fn(() => Promise.resolve()),
}));

const eventsStoreMock = vi.hoisted(() => ({
  getEventById: vi.fn(() => null),
  getUpcomingEventsForUser: vi.fn(() => []),
}));

const teamsStoreMock = vi.hoisted(() => ({
  myTeams: [] as unknown[],
  getTeamById: vi.fn(() => null),
}));

vi.mock("$lib/router", () => ({
  p: (path: string) => path,
  navigate: vi.fn(),
  route: { pathname: "/dashboard", params: {} },
}));
vi.mock("$lib/utils/storesReload", () => ({ refreshAllStores: vi.fn() }));
vi.mock("$lib/services/toast.service.svelte", () => ({
  toastService: { error: vi.fn() },
}));
vi.mock("$lib/utils/report-read-error", () => ({ reportReadError: vi.fn() }));
vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: globalStateMock,
}));
vi.mock("$lib/stores/NavBarStore.svelte", () => ({
  navBarStore: navBarStoreMock,
}));
vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: recipesStoreMock,
}));
vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: eventsStoreMock,
}));
vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: teamsStoreMock,
}));

import HeaderNav from "../HeaderNav.svelte";
import { flushSync } from "svelte";
import { route } from "$lib/router";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";

function userMenu(target: HTMLElement): HTMLDetailsElement {
  const details = target.querySelector<HTMLDetailsElement>(
    "details.dropdown-end",
  );
  if (!details) throw new Error("Menu utilisateur introuvable");
  return details;
}

/** happy-dom ne déclenche pas `toggle` au clic : on pose l'état puis on notifie. */
function openMenu(details: HTMLDetailsElement): void {
  details.open = true;
  details.dispatchEvent(new Event("toggle"));
  flushSync();
}

afterEach(() => {
  cleanupSvelte();
  route.pathname = "/dashboard";
  route.params = {};
  globalStateMock.isDesktop = false;
  eventsStoreMock.getEventById.mockReturnValue(null);
  teamsStoreMock.getTeamById.mockReturnValue(null);
});

describe("HeaderNav", () => {
  it("n'expose plus role=button ni tabindex sur les déclencheurs", () => {
    const target = mountSvelte(HeaderNav, {});

    expect(target.querySelector('[role="button"]')).toBeNull();
    expect(target.querySelector('[tabindex="0"]')).toBeNull();
    expect(target.querySelectorAll("summary").length).toBeGreaterThan(0);
  });

  it("ferme le menu utilisateur sur Échap et rend le focus", () => {
    const target = mountSvelte(HeaderNav, {});
    const details = userMenu(target);
    openMenu(details);
    const summary = details.querySelector("summary");

    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    flushSync();

    expect(details.open).toBe(false);
    expect(document.activeElement).toBe(summary);
  });

  it("ferme le menu utilisateur sur un clic extérieur", () => {
    const target = mountSvelte(HeaderNav, {});
    const details = userMenu(target);
    openMenu(details);

    document.body.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true }),
    );
    flushSync();

    expect(details.open).toBe(false);
  });

  it("referme le menu après une action de navigation", () => {
    const target = mountSvelte(HeaderNav, {});
    target.addEventListener("click", (event) => event.preventDefault(), true);
    const details = userMenu(target);
    openMenu(details);

    const link = details.querySelector<HTMLAnchorElement>(
      'a[href="/dashboard/user"]',
    );
    expect(link).not.toBeNull();

    link!.click();
    flushSync();

    expect(details.open).toBe(false);
  });

  it("expose la zone d'actions du header sous un sélecteur stable", () => {
    const target = mountSvelte(HeaderNav, {});
    const actionsZone = target.querySelector<HTMLElement>(
      ".navbar-end > [data-nav-actions]",
    );

    expect(actionsZone).not.toBeNull();
  });

  it("le sélecteur event expose l'onglet actif et les autres sections", () => {
    route.pathname = "/event/e1/recipes";
    route.params = { id: "e1" };
    globalStateMock.isDesktop = true;
    eventsStoreMock.getEventById.mockReturnValue({
      id: "e1",
      name: "Un événement au nom très long",
    });

    const target = mountSvelte(HeaderNav, {});
    const details = target.querySelector<HTMLDetailsElement>(
      ".navbar-center details",
    );
    const summary = details?.querySelector("summary");
    if (!details || !summary) throw new Error("Sélecteur event introuvable");

    // Le nom complet reste accessible au survol, même si l'affichage le tronque.
    const title = summary.querySelector<HTMLElement>("span[title]");
    expect(title?.getAttribute("title")).toBe("Un événement au nom très long");
    expect(title?.textContent?.trim()).toBe("Un événement au nom très long");
    expect(summary.textContent).toContain("Recettes");

    details.open = true;
    details.dispatchEvent(new Event("toggle"));
    flushSync();

    const hrefs = Array.from(details.querySelectorAll("a")).map((a) =>
      a.getAttribute("href"),
    );
    expect(hrefs).toContain("/event/e1/products");
    expect(hrefs).toContain("/event/e1/documents");
    expect(hrefs).not.toContain("/event/e1/recipes");
  });

  it("le lien Cantines est une navigation document, hors routeur SPA", () => {
    const target = mountSvelte(HeaderNav, {});
    const link = target.querySelector<HTMLAnchorElement>('a[href="/cantines"]');

    expect(link).not.toBeNull();
    // sv-router intercepte toute ancre même origine sans `target`
    // (onGlobalClick) : sans l'attribut, le clic fait une navigation SPA
    // sans route (404) au lieu d'atteindre la page rendue par PocketBase.
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("le sélecteur matériel expose Inventaire et le lien Réservations", () => {
    route.pathname = "/dashboard/materiel/t1";
    route.params = { teamId: "t1" };
    globalStateMock.isDesktop = true;
    teamsStoreMock.getTeamById.mockReturnValue({
      id: "t1",
      name: "Équipe test",
    });

    const target = mountSvelte(HeaderNav, {});
    const details = target.querySelector<HTMLDetailsElement>(
      ".navbar-center details",
    );
    const summary = details?.querySelector("summary");
    if (!details || !summary) throw new Error("Sélecteur matériel introuvable");

    expect(summary.textContent).toContain("Inventaire");
    const title = summary.querySelector<HTMLElement>("span[title]");
    expect(title?.getAttribute("title")).toBe("Équipe test");

    details.open = true;
    details.dispatchEvent(new Event("toggle"));
    flushSync();

    const reservations = Array.from(details.querySelectorAll("a")).find(
      (a) => a.textContent?.trim() === "Réservations",
    );
    expect(reservations?.getAttribute("href")).toBe("/dashboard/loans/t1");
  });
});

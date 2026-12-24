/**
 * @vitest-environment happy-dom
 */

/**
 * DocumentListPage — chip de filtres actifs (docs/svelte-app-testing.md).
 *
 * Contrat : les tags cochés alimentent le chip flottant ; son reset efface les
 * tags ; une recherche active (2 caractères) masque le chip sans toucher aux
 * filtres, qui réapparaît au retour sous le seuil.
 *
 * Seam : vraie page, store de documents doublé, routeur et session doublés.
 */

vi.mock("$lib/router", () => ({
  route: {
    params: { teamId: "t13teamdocs00001" },
    pathname: "/documents/t13teamdocs00001",
  },
  navigate: vi.fn(),
  p: (path: string) => path,
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "t13user0000000001",
    userName: "Camille",
    isAuthenticated: true,
    isDesktop: true,
    isMobile: false,
  },
}));

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: {
    myTeams: [{ id: "t13teamdocs00001", name: "Équipe test" }],
  },
}));

vi.mock("$lib/stores/NavBarStore.svelte", () => ({
  navBarStore: { setConfig: vi.fn() },
}));

vi.mock("$lib/stores/TeamdocsStore.svelte", () => ({
  teamdocsStore: {
    isInitialized: true,
    syncFailed: null,
    loading: false,
    retry: vi.fn(),
    initialize: vi.fn(async () => {}),
    getTeamDocuments: () => [
      {
        id: "t13doc00000000001",
        teamId: "t13teamdocs00001",
        title: "Compte-rendu",
        content: "Notes de réunion",
        tags: ["recette", "inventaire"],
        created: "2026-01-01 10:00:00.000Z",
        updated: "2026-01-01 10:00:00.000Z",
      },
    ],
    getTeamTags: () => ["recette", "inventaire"],
  },
}));

import { describe, it, expect, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import userEvent from "@testing-library/user-event";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
} from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import DocumentListPage from "../DocumentListPage.svelte";

function indicator(target: HTMLElement): HTMLElement | null {
  return target.querySelector('[data-role="active-filters-indicator"]');
}

function tagCheckbox(target: HTMLElement, tag: string): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    `input[data-value="${tag}"]`,
  );
  if (!input) throw new Error(`Case du tag « ${tag} » introuvable`);
  return input;
}

async function mountPage(): Promise<HTMLElement> {
  const target = mountSvelte(DocumentListPage);
  await waitForCondition(
    () => target.querySelector("input[data-value]") !== null,
    "la ligne de tags est rendue",
    200,
    flushSync,
  );
  return target;
}

afterEach(() => cleanupSvelte());

describe("DocumentListPage — chip de filtres actifs", () => {
  it("un tag coché alimente le chip ; son reset l'efface", async () => {
    const target = await mountPage();
    expect(indicator(target)).toBeNull();

    tagCheckbox(target, "recette").click();
    flushSync();

    expect(indicator(target)?.textContent).toContain("recette");
    expect(tagCheckbox(target, "recette").checked).toBe(true);

    await userEvent.click(
      indicator(target)!.querySelector<HTMLButtonElement>(
        'button[aria-label="Effacer tous les filtres"]',
      )!,
    );
    await waitForTick(2);
    flushSync();

    expect(indicator(target)).toBeNull();
    expect(tagCheckbox(target, "recette").checked).toBe(false);
  });

  it("la recherche sans accent trouve un document dont le contenu est accentué", async () => {
    const target = await mountPage();
    expect(target.textContent).toContain("Compte-rendu");

    const search = target.querySelector<HTMLInputElement>(
      'input[aria-label="Rechercher dans les documents"]',
    )!;
    setInputValue(search, "reunion");
    flushSync();
    await waitForTick(2);
    flushSync();

    expect(target.textContent).toContain("Compte-rendu");
    expect(target.textContent).not.toContain(
      "Aucun document ne correspond aux critères",
    );
  });

  it("une recherche active masque le chip, le retour sous le seuil le restaure", async () => {
    const target = await mountPage();
    tagCheckbox(target, "recette").click();
    flushSync();
    expect(indicator(target)?.textContent).toContain("recette");

    const search = target.querySelector<HTMLInputElement>(
      'input[aria-label="Rechercher dans les documents"]',
    )!;
    setInputValue(search, "ab");
    flushSync();
    await waitForTick(2);
    flushSync();
    expect(indicator(target)).toBeNull();

    setInputValue(search, "a");
    flushSync();
    expect(indicator(target)?.textContent).toContain("recette");
    expect(tagCheckbox(target, "recette").checked).toBe(true);
  });
});

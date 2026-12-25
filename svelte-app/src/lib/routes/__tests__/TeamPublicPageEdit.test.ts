/**
 * @vitest-environment happy-dom
 */

/**
 * TeamPublicPageEdit — configuration de la page publique d'une équipe
 * (page drill-in, owners seuls).
 *
 * Seam : vraie page, vrai `teamPageStore` + service sur `FakePocketBase` (hors
 * sync), routeur simulé (guard de sortie capturé), `teamsStore` et
 * `globalState` simulés, toasts et presse-papier doublés.
 *
 * Contrats épinglés :
 *  - garde d'accès : non-owner et équipe inconnue affichent un message et ne
 *    déclenchent aucune lecture ;
 *  - chargement, erreur + relance, page absente (formulaire de création) ;
 *  - création brouillon : payload borné aux champs éditables (dont nom, ville,
 *    département, annonces), préfill du nom depuis l'équipe, slug serveur en
 *    lecture seule, lien public et copie ;
 *  - update borné (jamais slug, team ni published) ;
 *  - en-tête : « Voir la page publique » quand publiée, « Voir les autres
 *    cantines » toujours visible en nouvel onglet ;
 *  - Enregistrer actif dès que le formulaire est sale, validation locale
 *    ordonnée au clic (nom puis email si formulaire actif), aucun écrit en cas
 *    d'échec, erreur effacée dès la saisie ;
 *  - publication bloquée avec raison affichée si sale, nom public ou email de
 *    contact manquant/invalide (formulaire actif), région facultative, permise
 *    sans email quand le formulaire est désactivé ;
 *  - bascule Publier/Masquer confirmée et badge ;
 *  - aperçu : fetch authentifié, iframe sandbox sans allow-scripts ;
 *  - garde de sortie si dirty (UnsavedChangesGuard).
 */

const routerMock = vi.hoisted(() => {
  const state: { guard: (() => boolean) | null } = { guard: null };
  const unblock = vi.fn();
  const navigate = vi.fn();
  const route = { params: {} as Record<string, string> };
  const blockNavigation = vi.fn((fn: () => boolean) => {
    state.guard = fn;
    return unblock;
  });
  return { state, unblock, navigate, route, blockNavigation };
});

const teamsStoreMock = vi.hoisted(() => ({
  getTeamById: vi.fn(),
}));

const globalStateMock = vi.hoisted(() => ({
  userId: "t12user00000001" as string | null,
  isTeamOwner: vi.fn(() => true),
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

vi.mock("$lib/router", () => ({
  route: routerMock.route,
  navigate: routerMock.navigate,
  p: (path: string) => path,
  blockNavigation: routerMock.blockNavigation,
}));

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: teamsStoreMock,
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: globalStateMock,
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import { toastStub } from "$lib/test/toast-stub";
import { setAuthRefusalListener } from "$lib/db-sync/auth-refusal";
import {
  currentFakePb,
  pbDate,
  type FakePocketBase,
} from "../../stores/__tests__/harness/stub-pb";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { teamPageStore } from "$lib/stores/TeamPageStore.svelte";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
  setSelectValue,
  getByText,
} from "$lib/test/mount-svelte";
import { mountNavActionsProbe } from "./harness/nav-actions-probe";
import TeamPublicPageEdit from "../TeamPublicPageEdit.svelte";
import {
  makeTeam,
  makeTeamMember,
  TEST_TEAM_ID,
  TEST_USER_ID,
  TEST_MEMBER_ID,
} from "$lib/stores/__tests__/harness/fixtures";
import type { EnrichedNativeTeam } from "$lib/types/aw_native_team.d";

const ME_OWNER = makeTeamMember({
  id: TEST_MEMBER_ID,
  userId: TEST_USER_ID,
  name: "Test User",
  roles: ["owner"],
});
const MARION = makeTeamMember({
  id: "t12member000002",
  userId: "t12user00000002",
  name: "Marion",
  roles: ["member"],
});
const OWNER_TEAM = makeTeam({ members: [ME_OWNER, MARION] });

const PAGE_ID = "t12page00000001";
const EMPTY_TEAM_ID = "t12team0000999";

function pageRecord(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const now = pbDate(new Date(Date.UTC(2026, 11, 24, 9)));
  return {
    id: PAGE_ID,
    created: now,
    updated: now,
    team: TEST_TEAM_ID,
    slug: "cantine-du-port",
    published: false,
    name: "Cantine du Port",
    city: "Brest",
    department: "Finistère",
    annonces: "Ouvert du mardi au samedi.",
    summary: "Résumé enregistré",
    body: "Présentation enregistrée",
    region: "bretagne",
    contactEmail: "equipe@example.test",
    contactFormEnabled: true,
    publicEventsEnabled: true,
    replyViaContactEmail: false,
    ...overrides,
  };
}

function signIn(): void {
  const fake = currentFakePb();
  fake.authStore.token = "test-token";
  fake.authStore.isValid = true;
  fake.authStore.record = { id: TEST_USER_ID } as never;
}

const teamsById = new SvelteMap<string, EnrichedNativeTeam>();

function mountPage(
  team: EnrichedNativeTeam = OWNER_TEAM,
  teamId: string | null = TEST_TEAM_ID,
) {
  teamsById.set(TEST_TEAM_ID, team);
  routerMock.route.params = teamId ? { teamId } : {};
  const target = mountSvelte(TeamPublicPageEdit);
  return target;
}

async function waitForForm(target: HTMLElement): Promise<void> {
  await waitForCondition(
    () => target.querySelector('[data-role="public-page-name"]') !== null,
    "le formulaire de la page publique est rendu",
    100,
    flushSync,
  );
}

function field<T extends HTMLElement>(target: HTMLElement, role: string): T {
  const el = target.querySelector<T>(`[data-role="${role}"]`);
  if (!el) throw new Error(`Champ ${role} introuvable`);
  return el;
}

function departmentInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    '[data-role="public-page-department"] input[type="text"]',
  );
  if (!input) throw new Error("Champ département introuvable");
  return input;
}

function action(target: HTMLElement, name: string): HTMLButtonElement {
  const el = target.querySelector<HTMLButtonElement>(`[data-action="${name}"]`);
  if (!el) throw new Error(`Action ${name} introuvable`);
  return el;
}

function mockFetch(response: Response) {
  return vi.spyOn(globalThis, "fetch").mockResolvedValue(response);
}

const PREVIEW_HTML =
  '<!doctype html><html lang="fr"><head><title>Aperçu enregistré</title></head><body><h1>Résumé enregistré</h1></body></html>';

beforeEach(() => {
  const fake = currentFakePb();
  fake.reset();
  vi.restoreAllMocks();
  toastStub.reset();
  setAuthRefusalListener(null);
  routerMock.state.guard = null;
  routerMock.navigate.mockReset();
  routerMock.blockNavigation.mockClear();
  routerMock.route.params = {};
  globalStateMock.userId = TEST_USER_ID;
  globalStateMock.isTeamOwner.mockReset();
  globalStateMock.isTeamOwner.mockReturnValue(true);
  teamsById.clear();
  teamsStoreMock.getTeamById.mockReset();
  teamsStoreMock.getTeamById.mockImplementation((id: string) =>
    teamsById.get(id),
  );
  signIn();
  teamPageStore.softReset();
  teamPageStore.setIdentity(TEST_USER_ID);

  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
    configurable: true,
  });
});

afterEach(() => {
  setAuthRefusalListener(null);
  vi.restoreAllMocks();
  cleanupSvelte();
});

describe("TeamPublicPageEdit — accès et états de lecture", () => {
  it("non-owner : message explicite, aucun formulaire ni lecture", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    globalStateMock.isTeamOwner.mockReturnValue(false);

    const target = mountPage();
    flushSync();
    await vi.waitFor(() => {
      expect(
        target.querySelector('[data-role="public-page-forbidden"]'),
      ).not.toBeNull();
    });

    expect(target.textContent).toContain("responsables de l'équipe");
    expect(target.querySelector('[data-role="public-page-name"]')).toBeNull();
    expect(fake.fetchCalls("team_pages")).toHaveLength(0);
  });

  it("équipe inconnue : alerte Équipe introuvable et aucune lecture", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);

    const target = mountPage(OWNER_TEAM, EMPTY_TEAM_ID);
    flushSync();

    expect(target.querySelector('[role="alert"]')?.textContent).toContain(
      "Équipe introuvable.",
    );
    expect(target.querySelector('[data-role="public-page-name"]')).toBeNull();
    expect(fake.fetchCalls("team_pages")).toHaveLength(0);
  });

  it("chargement puis page absente : formulaire de création sans lien ni aperçu", async () => {
    const fake = currentFakePb();
    const gate = fake.deferFetch("team_pages");

    const target = mountPage();
    await vi.waitFor(() => {
      expect(
        target.querySelector('[data-role="public-page-loading"]'),
      ).not.toBeNull();
    });
    expect(target.querySelector('[data-role="public-page-name"]')).toBeNull();

    gate.release();
    await waitForForm(target);

    expect(
      target.querySelector('[data-role="public-page-empty"]')?.textContent,
    ).toContain("Pas encore de page publique");
    expect(
      target.querySelector('[data-section="public-page-link"]'),
    ).toBeNull();
    expect(
      target.querySelector('[data-action="public-page-preview"]'),
    ).toBeNull();
    expect(target.querySelector('[data-action="toggle-publish"]')).toBeNull();
    expect(target.querySelector('[data-role="public-page-slug"]')).toBeNull();
    expect(
      field<HTMLInputElement>(target, "public-page-contact-toggle").checked,
    ).toBe(true);
  });

  it("erreur de lecture : RetryNotice puis relance forcee rend le formulaire", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    fake.failNextFetch("team_pages", new TypeError("réseau indisponible"));

    const target = mountPage();
    await vi.waitFor(() => {
      expect(target.textContent).toContain(
        "Impossible de charger la page publique.",
      );
    });
    const retry = getByText(target, "button", "Réessayer");
    retry.click();
    flushSync();

    await waitForForm(target);
    expect(fake.fetchCalls("team_pages").length).toBeGreaterThanOrEqual(2);
    expect(field<HTMLInputElement>(target, "public-page-name").value).toBe(
      "Cantine du Port",
    );
  });
});

describe("TeamPublicPageEdit — création brouillon et lien public", () => {
  it("crée un brouillon avec tous les champs, slug en lecture seule, lien public copiable", async () => {
    const fake = currentFakePb();
    let createPayload: Record<string, unknown> | null = null;
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_pages") return api;
      return {
        ...api,
        create: async (data: Record<string, unknown>) => {
          createPayload = data;
          const created = await api.create(data);
          return { ...created, slug: "mon-equipe", published: false };
        },
      };
    });

    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    setInputValue(
      field<HTMLInputElement>(target, "public-page-name"),
      "Cuisine solidaire",
    );
    setInputValue(field<HTMLInputElement>(target, "public-page-city"), "Brest");
    setInputValue(departmentInput(target), "Finistère");
    setInputValue(
      field<HTMLTextAreaElement>(target, "public-page-annonces"),
      "Ouvert du mardi au samedi.",
    );
    setInputValue(
      field<HTMLTextAreaElement>(target, "public-page-summary"),
      "Cuisine solidaire",
    );
    setSelectValue(
      field<HTMLSelectElement>(target, "public-page-region"),
      "bretagne",
    );
    setInputValue(
      field<HTMLInputElement>(target, "public-page-contact-email"),
      "equipe@example.test",
    );
    flushSync();

    expect(action(actions, "public-page-save").disabled).toBe(false);
    action(actions, "public-page-save").click();

    await vi.waitFor(() => {
      expect(fake.records("team_pages")).toHaveLength(1);
    });
    await vi.waitFor(() => {
      expect(field<HTMLInputElement>(target, "public-page-slug").value).toBe(
        "mon-equipe",
      );
    });
    flushSync();

    expect(createPayload).toEqual({
      team: TEST_TEAM_ID,
      name: "Cuisine solidaire",
      city: "Brest",
      department: "Finistère",
      annonces: "Ouvert du mardi au samedi.",
      summary: "Cuisine solidaire",
      body: "",
      region: "bretagne",
      contactEmail: "equipe@example.test",
      contactFormEnabled: true,
      publicEventsEnabled: true,
      replyViaContactEmail: false,
    });
    expect(action(actions, "public-page-save").disabled).toBe(true);

    const slugInput = field<HTMLInputElement>(target, "public-page-slug");
    expect(slugInput.readOnly).toBe(true);

    const linkBlock = target.querySelector('[data-section="public-page-link"]');
    expect(linkBlock).not.toBeNull();
    const expectedUrl = `${window.location.origin}/cantines/mon-equipe`;
    expect(
      target.querySelector('[data-role="public-page-url"]')?.textContent,
    ).toBe(expectedUrl);
    expect(target.querySelector('[data-action="open-public-page"]')).toBeNull();

    action(target, "copy-public-link").click();
    await vi.waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expectedUrl);
    });
    expect(toastStub.success).toHaveBeenCalledTimes(1);
  });
});

describe("TeamPublicPageEdit — mise à jour bornée", () => {
  it("update envoie seulement les champs éditables et recapture la baseline", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const updates: Array<{ id: string; data: Record<string, unknown> }> = [];
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_pages") return api;
      return {
        ...api,
        update: (id: string, data: Record<string, unknown>) => {
          updates.push({ id, data });
          return api.update(id, data);
        },
      };
    });

    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    expect(action(actions, "public-page-save").disabled).toBe(true);
    setInputValue(
      field<HTMLTextAreaElement>(target, "public-page-annonces"),
      "Nouveau texte\nsur deux lignes",
    );
    setInputValue(
      field<HTMLInputElement>(target, "public-page-city"),
      "Lorient",
    );
    expect(action(actions, "public-page-save").disabled).toBe(false);
    action(actions, "public-page-save").click();

    await vi.waitFor(() => {
      expect(updates).toHaveLength(1);
    });
    expect(updates[0]).toEqual({
      id: PAGE_ID,
      data: {
        name: "Cantine du Port",
        city: "Lorient",
        department: "Finistère",
        annonces: "Nouveau texte\nsur deux lignes",
        summary: "Résumé enregistré",
        body: "Présentation enregistrée",
        region: "bretagne",
        contactEmail: "equipe@example.test",
        contactFormEnabled: true,
        publicEventsEnabled: true,
        replyViaContactEmail: false,
      },
    });
    expect(updates[0]!.data).not.toHaveProperty("slug");
    expect(updates[0]!.data).not.toHaveProperty("team");
    expect(updates[0]!.data).not.toHaveProperty("published");

    const stored = fake.records("team_pages")[0]!;
    expect(stored.slug).toBe("cantine-du-port");
    expect(stored.team).toBe(TEST_TEAM_ID);
    expect(stored.published).toBe(false);
    expect(stored.annonces).toBe("Nouveau texte\nsur deux lignes");
    await vi.waitFor(() => {
      expect(action(actions, "public-page-save").disabled).toBe(true);
    });
  });
});

describe("TeamPublicPageEdit — en-tête et préfill", () => {
  it("préfill le nom public depuis team.name, tronqué à 50", async () => {
    const fake = currentFakePb();
    const longTeam = makeTeam({
      name: "x".repeat(48) + "  abc",
    });
    const target = mountPage(longTeam);
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    const name = field<HTMLInputElement>(target, "public-page-name");
    expect(name.value).toBe("x".repeat(48));
    expect(action(actions, "public-page-save").disabled).toBe(true);
    expect(fake.records("team_pages")).toHaveLength(0);
  });

  it("Voir les autres cantines : toujours visible, nouvel onglet", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ published: false })]);
    const target = mountPage();
    await waitForForm(target);

    const directory = target.querySelector<HTMLAnchorElement>(
      '[data-action="open-directory"]',
    );
    expect(directory?.getAttribute("href")).toBe("/cantines");
    expect(directory?.getAttribute("target")).toBe("_blank");
    expect(directory?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(directory?.textContent).toContain("Voir les autres cantines");
    expect(target.querySelector('[data-action="open-public-page"]')).toBeNull();
  });

  it("Voir la page publique : seulement quand la page est publiée", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ published: true })]);
    const target = mountPage();
    await waitForForm(target);

    const link = target.querySelector<HTMLAnchorElement>(
      '[data-action="open-public-page"]',
    );
    expect(link?.getAttribute("href")).toBe(
      `${window.location.origin}/cantines/cantine-du-port`,
    );
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link?.textContent).toContain("Voir la page publique");
  });
});

describe("TeamPublicPageEdit — enregistrement et validation locale", () => {
  it("Enregistrer actif dès dirty même sans email ; clic invalide puis correction", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [
      pageRecord({ contactEmail: "", contactFormEnabled: true }),
    ]);
    const updates: Array<{ id: string; data: Record<string, unknown> }> = [];
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_pages") return api;
      return {
        ...api,
        update: (id: string, data: Record<string, unknown>) => {
          updates.push({ id, data });
          return api.update(id, data);
        },
      };
    });

    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    expect(action(actions, "public-page-save").disabled).toBe(true);
    setInputValue(
      field<HTMLInputElement>(target, "public-page-city"),
      "Lorient",
    );
    expect(action(actions, "public-page-save").disabled).toBe(false);

    action(actions, "public-page-save").click();
    flushSync();

    const email = field<HTMLInputElement>(target, "public-page-contact-email");
    expect(updates).toHaveLength(0);
    expect(toastStub.error).toHaveBeenCalledTimes(1);
    expect(email.getAttribute("aria-invalid")).toBe("true");
    expect(email.getAttribute("aria-describedby")).toBe(
      "public-page-contact-email-error",
    );
    expect(
      target.querySelector("#public-page-contact-email-error")?.textContent,
    ).toContain("adresse email valide");
    expect(document.activeElement).toBe(email);

    setInputValue(email, "equipe@example.test");
    expect(email.getAttribute("aria-invalid")).toBe("false");
    expect(target.querySelector("#public-page-contact-email-error")).toBeNull();

    action(actions, "public-page-save").click();
    await vi.waitFor(() => {
      expect(updates).toHaveLength(1);
    });
    expect(updates[0]!.data.contactEmail).toBe("equipe@example.test");
    expect(updates[0]!.data.city).toBe("Lorient");
  });

  it("validation ordonnée : nom public avant email", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [
      pageRecord({
        name: "  ",
        contactEmail: "invalide",
        contactFormEnabled: true,
      }),
    ]);
    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    setInputValue(
      field<HTMLInputElement>(target, "public-page-city"),
      "Lorient",
    );
    action(actions, "public-page-save").click();
    flushSync();

    const name = field<HTMLInputElement>(target, "public-page-name");
    const email = field<HTMLInputElement>(target, "public-page-contact-email");
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(email.getAttribute("aria-invalid")).toBe("false");
    expect(document.activeElement).toBe(name);
    expect(
      target.querySelector("#public-page-name-error")?.textContent,
    ).toContain("nom public");
    expect(fake.records("team_pages")[0]?.city).toBe("Brest");
  });

  it("toggle des prochaines cantines envoyé dans le payload", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const updates: Array<{ id: string; data: Record<string, unknown> }> = [];
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_pages") return api;
      return {
        ...api,
        update: (id: string, data: Record<string, unknown>) => {
          updates.push({ id, data });
          return api.update(id, data);
        },
      };
    });

    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    const toggle = field<HTMLInputElement>(target, "public-page-events-toggle");
    expect(toggle.checked).toBe(true);
    toggle.click();
    flushSync();
    expect(action(actions, "public-page-save").disabled).toBe(false);

    action(actions, "public-page-save").click();
    await vi.waitFor(() => {
      expect(updates).toHaveLength(1);
    });
    expect(updates[0]!.data.publicEventsEnabled).toBe(false);
  });

  it("opt-out email : préfillé depuis le record, dirty suit, payload le transmet", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ replyViaContactEmail: true })]);
    const updates: Array<{ id: string; data: Record<string, unknown> }> = [];
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_pages") return api;
      return {
        ...api,
        update: (id: string, data: Record<string, unknown>) => {
          updates.push({ id, data });
          return api.update(id, data);
        },
      };
    });

    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    const toggle = field<HTMLInputElement>(
      target,
      "public-page-reply-via-email-toggle",
    );
    expect(toggle.checked).toBe(true);
    expect(action(actions, "public-page-save").disabled).toBe(true);

    toggle.click();
    flushSync();
    expect(toggle.checked).toBe(false);
    expect(action(actions, "public-page-save").disabled).toBe(false);

    action(actions, "public-page-save").click();
    await vi.waitFor(() => {
      expect(updates).toHaveLength(1);
    });
    expect(updates[0]!.data.replyViaContactEmail).toBe(false);
    await vi.waitFor(() => {
      expect(action(actions, "public-page-save").disabled).toBe(true);
    });
  });
});

describe("TeamPublicPageEdit — blocage de publication", () => {
  function publishBlockReason(target: HTMLElement): string {
    return (
      target.querySelector('[data-role="publish-block-reason"]')?.textContent ??
      ""
    );
  }

  it("dirty : bascule désactivée avec le message d'enregistrement", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const target = mountPage();
    await waitForForm(target);

    setInputValue(
      field<HTMLTextAreaElement>(target, "public-page-summary"),
      "Modifié non enregistré",
    );

    expect(action(target, "toggle-publish").disabled).toBe(true);
    expect(publishBlockReason(target)).toContain(
      "Enregistrez vos modifications avant de publier",
    );
  });

  it("région vide : la publication reste permise", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ region: "" })]);
    const target = mountPage();
    await waitForForm(target);

    expect(action(target, "toggle-publish").disabled).toBe(false);
    expect(publishBlockReason(target)).toBe("");
  });

  it("nom public manquant : bascule désactivée et message nom public", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ name: "  " })]);
    const target = mountPage();
    await waitForForm(target);

    expect(action(target, "toggle-publish").disabled).toBe(true);
    expect(publishBlockReason(target)).toContain(
      "Renseignez un nom public pour publier la page.",
    );
  });

  it("email de contact invalide quand le formulaire est actif", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [
      pageRecord({ contactFormEnabled: true, contactEmail: "invalide" }),
    ]);
    const target = mountPage();
    await waitForForm(target);

    expect(action(target, "toggle-publish").disabled).toBe(true);
    expect(publishBlockReason(target)).toContain("adresse email valide");
  });

  it("formulaire désactivé : publication permise même sans email", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [
      pageRecord({ contactFormEnabled: false, contactEmail: "" }),
    ]);
    const target = mountPage();
    await waitForForm(target);

    expect(action(target, "toggle-publish").disabled).toBe(false);
  });
});

describe("TeamPublicPageEdit — bascule Publier/Masquer", () => {
  it("publier puis masquer : confirmation, badge et lien Voir la page publique", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ published: false })]);
    const target = mountPage();
    await waitForForm(target);

    expect(
      target.querySelector('[data-role="public-page-status"]')?.textContent,
    ).toContain("Brouillon");
    expect(target.querySelector('[data-action="open-public-page"]')).toBeNull();

    const toggle = action(target, "toggle-publish");
    expect(toggle.textContent).toContain("Publier la page");
    toggle.click();
    flushSync();
    getByText(target, "button", "Publier").click();

    await vi.waitFor(() => {
      expect(fake.records("team_pages")[0]?.published).toBe(true);
    });
    await vi.waitFor(() => {
      expect(
        target.querySelector('[data-role="public-page-status"]')?.textContent,
      ).toContain("Publiée");
    });
    flushSync();

    const link = target.querySelector<HTMLAnchorElement>(
      '[data-action="open-public-page"]',
    );
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link?.getAttribute("href")).toBe(
      `${window.location.origin}/cantines/cantine-du-port`,
    );

    const hide = action(target, "toggle-publish");
    expect(hide.textContent).toContain("Masquer la page");
    hide.click();
    flushSync();
    getByText(target, "button", "Masquer").click();

    await vi.waitFor(() => {
      expect(fake.records("team_pages")[0]?.published).toBe(false);
    });
    await vi.waitFor(() => {
      expect(
        target.querySelector('[data-action="open-public-page"]'),
      ).toBeNull();
    });
  });
});

describe("TeamPublicPageEdit — aperçu", () => {
  it("fetch authentifié, iframe sandbox sans allow-scripts, état enregistré", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ summary: "Résumé enregistré" })]);
    const fetchSpy = mockFetch(new Response(PREVIEW_HTML, { status: 200 }));

    const target = mountPage();
    await waitForForm(target);

    setInputValue(
      field<HTMLTextAreaElement>(target, "public-page-summary"),
      "Brouillon local non enregistré",
    );

    action(target, "public-page-preview").click();
    flushSync();

    await vi.waitFor(() => {
      expect(
        target.querySelector('[data-role="preview-frame"]'),
      ).not.toBeNull();
    });
    flushSync();

    const iframe = target.querySelector<HTMLIFrameElement>(
      '[data-role="preview-frame"]',
    )!;
    const sandbox = iframe.getAttribute("sandbox") ?? "";
    expect(sandbox).toContain("allow-same-origin");
    expect(sandbox).not.toContain("allow-scripts");
    const srcdoc = iframe.getAttribute("srcdoc") ?? iframe.srcdoc;
    expect(srcdoc).toBe(PREVIEW_HTML);
    expect(srcdoc).not.toContain("Brouillon local non enregistré");

    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(String(url)).toContain(
      "/api/enka/team-page-preview/cantine-du-port",
    );
    expect(init?.headers).toEqual({ Authorization: "test-token" });
  });

  it("403 : message dans la modale, aucun srcdoc", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    mockFetch(new Response("{}", { status: 403 }));

    const target = mountPage();
    await waitForForm(target);
    action(target, "public-page-preview").click();
    flushSync();

    await vi.waitFor(() => {
      expect(
        target.querySelector('[data-role="preview-error"]'),
      ).not.toBeNull();
    });
    expect(target.querySelector('[data-role="preview-frame"]')).toBeNull();
  });
});

describe("TeamPublicPageEdit — garde de sortie", () => {
  it("dirty : shouldProtect vrai et confirm natif refusé bloque ; propre : libre", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);

    const target = mountPage();
    await waitForForm(target);

    const guard = routerMock.state.guard;
    expect(guard).toBeTypeOf("function");

    // Propre : navigation autorisée sans confirmation.
    expect(guard!()).toBe(true);
    expect(confirmSpy).not.toHaveBeenCalled();

    setInputValue(
      field<HTMLTextAreaElement>(target, "public-page-summary"),
      "Saisie non enregistrée",
    );

    expect(guard!()).toBe(false);
    expect(confirmSpy).toHaveBeenCalledTimes(1);

    confirmSpy.mockReturnValue(true);
    expect(guard!()).toBe(true);
  });
});

/**
 * @vitest-environment happy-dom
 */

/**
 * TeamPublicPageEdit — configuration de la page publique d'une équipe
 * (page drill-in).
 *
 * Seam : vraie page, vrai `teamPageStore` + service sur `FakePocketBase` (hors
 * sync), routeur simulé (guard de sortie capturé), `teamsStore` et
 * `globalState` simulés, toasts et presse-papier doublés.
 *
 * Contrats épinglés :
 *  - garde d'accès : membre non owner lit l'écran en lecture seule ; non-membre
 *    garde le bandeau et ne déclenche aucune lecture ; équipe inconnue alerte ;
 *  - chargement, erreur + relance, page absente (formulaire de création) ;
 *  - création au premier enregistrement : payload borné aux champs éditables
 *    (published compris), préfill du nom depuis l'équipe, slug serveur en
 *    lecture seule, lien public et copie ;
 *  - update borné (jamais slug ni team) ;
 *  - en-tête : « Voir la page publique » quand publiée, « Voir les autres
 *    cantines » toujours visible en nouvel onglet ;
 *  - Enregistrer actif dès que le formulaire est sale, validation locale
 *    ordonnée au clic, aucun écrit en cas d'échec ;
 *  - bascule « Page visible publiquement » = champ du formulaire : jamais
 *    bloquée par le brouillon ni par la validation, publication confirmée à
 *    l'enregistrement (brouillon → publiée), masquer direct, badge ;
 *  - deux onglets Contenu/Apparence, validation réactive + bascule d'onglet ;
 *  - médias : sélection, retrait, relecture serveur, revoke, refus type/taille,
 *    échec serveur au champ ;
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

function publishSwitch(target: HTMLElement): HTMLInputElement {
  const el = target.querySelector<HTMLInputElement>(
    '[data-action="toggle-publish"]',
  );
  if (!el) throw new Error("Switch de publication introuvable");
  return el;
}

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
  it("non-membre : message explicite, aucun formulaire ni lecture", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    globalStateMock.isTeamOwner.mockReturnValue(false);

    const nonMemberTeam = makeTeam({ members: [MARION] });
    const target = mountPage(nonMemberTeam);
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
    expect(target.querySelector('[data-role="public-page-url"]')).toBeNull();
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
      published: false,
      name: "Cuisine solidaire",
      city: "Brest",
      department: "Finistère",
      annonces: "Ouvert du mardi au samedi.",
      summary: "Cuisine solidaire",
      body: "",
      region: "bretagne",
      contactEmail: "",
      contactFormEnabled: true,
      publicEventsEnabled: true,
      replyViaContactEmail: false,
      theme: "enka",
      headingSize: "normal",
      headingUnderline: true,
      headingCapitalize: false,
      sectionAboutTitle: "À propos",
      sectionAnnoncesTitle: "Annonces",
      sectionCantinesTitle: "Nos prochaines cantines",
      sectionContactTitle: "Nous contacter",
      contactFormIntro:
        "Vous souhaitez proposer à cette équipe de cuisiner pour un événement ? Écrivez-lui via ce formulaire.",
    });
    expect(action(actions, "public-page-save").disabled).toBe(true);

    const slugInput = field<HTMLInputElement>(target, "public-page-slug");
    expect(slugInput.readOnly).toBe(true);

    // Adresse et lien public vivent dans la carte Identité publique.
    const identity = target.querySelector('[data-section="public-identity"]');
    expect(identity?.contains(slugInput)).toBe(true);
    const expectedUrl = `${window.location.origin}/cantines/mon-equipe`;
    expect(
      target.querySelector('[data-role="public-page-url"]')?.textContent,
    ).toBe(expectedUrl);
    expect(target.querySelector('[data-action="open-public-page"]')).toBeNull();

    action(target, "copy-public-link").click();
    await vi.waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expectedUrl);
    });
    expect(toastStub.success).toHaveBeenCalledTimes(2);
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
        published: false,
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
        theme: "enka",
        headingSize: "normal",
        headingUnderline: true,
        headingCapitalize: false,
        sectionAboutTitle: "À propos",
        sectionAnnoncesTitle: "Annonces",
        sectionCantinesTitle: "Nos prochaines cantines",
        sectionContactTitle: "Nous contacter",
        contactFormIntro:
          "Vous souhaitez proposer à cette équipe de cuisiner pour un événement ? Écrivez-lui via ce formulaire.",
      },
    });
    expect(updates[0]!.data).not.toHaveProperty("slug");
    expect(updates[0]!.data).not.toHaveProperty("team");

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
  it("brouillon avec réponses par email sans adresse : enregistrement permis ; publier exige l'adresse", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [
      pageRecord({
        contactEmail: "",
        contactFormEnabled: true,
        replyViaContactEmail: true,
      }),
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

    // Brouillon : aucune adresse exigée, l'email ne sert qu'aux réponses par
    // email d'une page publiée.
    action(actions, "public-page-save").click();
    await vi.waitFor(() => {
      expect(updates).toHaveLength(1);
    });
    expect(updates[0]!.data.published).toBe(false);
    expect(updates[0]!.data.city).toBe("Lorient");
    await vi.waitFor(() => {
      expect(action(actions, "public-page-save").disabled).toBe(true);
      expect(publishSwitch(target).disabled).toBe(false);
    });

    // Publiée : la validation refuse l'email manquant, au champ.
    publishSwitch(target).click();
    flushSync();
    action(actions, "public-page-save").click();
    flushSync();

    const email = field<HTMLInputElement>(target, "public-page-contact-email");
    expect(updates).toHaveLength(1);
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
    flushSync();
    // Publier passe par la confirmation.
    getByText(target, "button", "Publier").click();
    await vi.waitFor(() => {
      expect(updates).toHaveLength(2);
    });
    expect(updates[1]!.data.contactEmail).toBe("equipe@example.test");
    expect(updates[1]!.data.published).toBe(true);
  });

  it("validation ordonnée : nom public avant email", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [
      pageRecord({
        published: true,
        name: "  ",
        contactEmail: "invalide",
        contactFormEnabled: true,
        replyViaContactEmail: true,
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

describe("TeamPublicPageEdit — publication, champ du formulaire", () => {
  function publishDisabledReason(target: HTMLElement): string {
    return (
      target.querySelector('[data-role="publish-disabled-reason"]')
        ?.textContent ?? ""
    );
  }

  it("brouillon sale : la bascule reste active, sans raison de blocage", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    setInputValue(
      field<HTMLTextAreaElement>(target, "public-page-summary"),
      "Modifié non enregistré",
    );
    publishSwitch(target).click();
    flushSync();

    expect(publishSwitch(target).checked).toBe(true);
    expect(publishSwitch(target).disabled).toBe(false);
    expect(publishDisabledReason(target)).toBe("");
    expect(action(actions, "public-page-save").disabled).toBe(false);
  });

  it("publier sans nom public : refus à l'enregistrement, au champ, aucun écrit", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ name: "  " })]);
    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    publishSwitch(target).click();
    flushSync();
    action(actions, "public-page-save").click();
    flushSync();

    const name = field<HTMLInputElement>(target, "public-page-name");
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(name);
    expect(fake.records("team_pages")[0]?.published).toBe(false);
    expect(toastStub.error).toHaveBeenCalledTimes(1);
  });

  it("publier avec des réponses par email sans adresse valide : refus à l'enregistrement", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [
      pageRecord({
        contactFormEnabled: true,
        replyViaContactEmail: true,
        contactEmail: "invalide",
      }),
    ]);
    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    publishSwitch(target).click();
    flushSync();
    action(actions, "public-page-save").click();
    flushSync();

    const email = field<HTMLInputElement>(target, "public-page-contact-email");
    expect(email.getAttribute("aria-invalid")).toBe("true");
    expect(fake.records("team_pages")[0]?.published).toBe(false);
  });

  it("masquer une page publiée au formulaire invalide : jamais bloqué, sans confirmation", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [
      pageRecord({
        published: true,
        name: "  ",
        contactFormEnabled: true,
        replyViaContactEmail: true,
        contactEmail: "invalide",
      }),
    ]);
    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    publishSwitch(target).click();
    flushSync();
    action(actions, "public-page-save").click();
    flushSync();

    expect(target.querySelector('[role="dialog"]')).toBeNull();
    await vi.waitFor(() => {
      expect(fake.records("team_pages")[0]?.published).toBe(false);
    });
    expect(toastStub.error).not.toHaveBeenCalled();
  });

  it("publier avec formulaire actif sans réponses par email : aucune adresse exigée", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [
      pageRecord({
        contactFormEnabled: true,
        replyViaContactEmail: false,
        contactEmail: "",
        published: false,
      }),
    ]);
    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    publishSwitch(target).click();
    flushSync();
    action(actions, "public-page-save").click();
    flushSync();
    getByText(target, "button", "Publier").click();

    await vi.waitFor(() => {
      expect(fake.records("team_pages")[0]?.published).toBe(true);
    });
  });

  it("publier avec formulaire désactivé et région vide : passe sans adresse", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [
      pageRecord({ contactFormEnabled: false, contactEmail: "", region: "" }),
    ]);
    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    publishSwitch(target).click();
    flushSync();
    action(actions, "public-page-save").click();
    flushSync();
    getByText(target, "button", "Publier").click();

    await vi.waitFor(() => {
      expect(fake.records("team_pages")[0]?.published).toBe(true);
    });
  });
});

describe("TeamPublicPageEdit — bascule Publier/Masquer", () => {
  it("publier (confirmé à l'enregistrement) puis masquer (direct) : badge et lien", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ published: false })]);
    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    expect(
      target.querySelector('[data-role="public-page-status"]')?.textContent,
    ).toContain("Brouillon");
    expect(target.querySelector('[data-action="open-public-page"]')).toBeNull();
    expect(
      target.querySelector('[data-role="public-page-publish-toggle"]')
        ?.textContent,
    ).toContain("Page visible publiquement");

    expect(publishSwitch(target).checked).toBe(false);
    publishSwitch(target).click();
    flushSync();
    // La bascule est un champ : rien n'est écrit avant Enregistrer.
    expect(publishSwitch(target).checked).toBe(true);
    expect(fake.records("team_pages")[0]?.published).toBe(false);

    action(actions, "public-page-save").click();
    flushSync();
    // Confirmation annulée : aucun écrit, le formulaire reste sale.
    getByText(target, "button", "Annuler").click();
    flushSync();
    expect(fake.records("team_pages")[0]?.published).toBe(false);
    expect(publishSwitch(target).checked).toBe(true);
    expect(action(actions, "public-page-save").disabled).toBe(false);

    action(actions, "public-page-save").click();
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
    await vi.waitFor(() => {
      expect(action(actions, "public-page-save").disabled).toBe(true);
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
    expect(publishSwitch(target).checked).toBe(true);

    // Masquer : direct à l'enregistrement, sans confirmation.
    publishSwitch(target).click();
    flushSync();
    action(actions, "public-page-save").click();
    flushSync();
    expect(target.querySelector('[role="dialog"]')).toBeNull();

    await vi.waitFor(() => {
      expect(fake.records("team_pages")[0]?.published).toBe(false);
    });
    await vi.waitFor(() => {
      expect(publishSwitch(target).checked).toBe(false);
    });
    await vi.waitFor(() => {
      expect(
        target.querySelector('[data-action="open-public-page"]'),
      ).toBeNull();
    });
    expect(
      target.querySelector('[data-role="public-page-status"]')?.textContent,
    ).toContain("Brouillon");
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

describe("TeamPublicPageEdit — cadre, accès, onglets, validation", () => {
  it("owner sans page : bascule actionnable, enregistrer crée la page publiée", async () => {
    const fake = currentFakePb();
    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    const toggle = publishSwitch(target);
    expect(toggle.disabled).toBe(false);
    expect(toggle.checked).toBe(false);

    toggle.click();
    flushSync();
    setInputValue(
      field<HTMLInputElement>(target, "public-page-city"),
      "Lorient",
    );
    flushSync();
    expect(action(actions, "public-page-save").disabled).toBe(false);
    action(actions, "public-page-save").click();
    flushSync();
    // Pas de page : publier passe par la confirmation puis crée publiée.
    getByText(target, "button", "Publier").click();

    await vi.waitFor(() => {
      expect(fake.records("team_pages")).toHaveLength(1);
    });
    expect(fake.records("team_pages")[0]?.published).toBe(true);
    expect(publishSwitch(target).checked).toBe(true);
    await vi.waitFor(() => {
      expect(
        target.querySelector('[data-role="public-page-status"]')?.textContent,
      ).toContain("Publiée");
    });
  });

  it("membre non owner : écran lisible, contrôles désactivés, hint affiché, aucune écriture", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    globalStateMock.isTeamOwner.mockReturnValue(false);

    const target = mountPage(OWNER_TEAM);
    await waitForForm(target);

    expect(
      target.querySelector('[data-role="public-page-readonly-hint"]')
        ?.textContent ?? "",
    ).toContain(
      "Seuls les responsables de l'équipe peuvent modifier la page publique.",
    );
    expect(
      target.querySelector('[data-role="public-page-name"]'),
    ).not.toBeNull();
    expect(action(target, "toggle-publish").disabled).toBe(true);
    expect(field<HTMLInputElement>(target, "public-page-name").disabled).toBe(
      true,
    );
    expect(
      field<HTMLInputElement>(target, "public-page-reply-via-email-toggle")
        .disabled,
    ).toBe(true);
    expect(
      field<HTMLTextAreaElement>(target, "public-page-summary").disabled,
    ).toBe(true);
    expect(target.querySelector('[data-action="public-page-save"]')).toBeNull();
    expect(fake.records("team_pages")).toHaveLength(1);
  });

  it("onglets : navigation clavier, Enregistrer unique, garde de sortie dans l'autre onglet", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const target = mountPage();
    await waitForForm(target);

    const contenuTab = target.querySelector<HTMLElement>(
      '[data-tab="contenu"]',
    )!;
    const apparenceTab = target.querySelector<HTMLElement>(
      '[data-tab="apparence"]',
    )!;

    expect(contenuTab.getAttribute("aria-selected")).toBe("true");
    expect(target.querySelector('[data-tabpanel="apparence"]')).toBeNull();

    contenuTab.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    flushSync();
    await vi.waitFor(
      () => apparenceTab.getAttribute("aria-selected") === "true",
    );
    expect(target.querySelector('[data-tabpanel="apparence"]')).not.toBeNull();
    expect(target.querySelector('[data-tabpanel="contenu"]')).toBeNull();

    apparenceTab.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
    );
    flushSync();
    await vi.waitFor(() => contenuTab.getAttribute("aria-selected") === "true");

    contenuTab.dispatchEvent(
      new KeyboardEvent("keydown", { key: "End", bubbles: true }),
    );
    flushSync();
    await vi.waitFor(
      () => apparenceTab.getAttribute("aria-selected") === "true",
    );

    apparenceTab.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Home", bubbles: true }),
    );
    flushSync();
    await vi.waitFor(() => contenuTab.getAttribute("aria-selected") === "true");

    setInputValue(
      field<HTMLTextAreaElement>(target, "public-page-summary"),
      "Modifié dans l'autre onglet",
    );
    flushSync();
    contenuTab.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    flushSync();
    await vi.waitFor(
      () => apparenceTab.getAttribute("aria-selected") === "true",
    );
    const guard = routerMock.state.guard;
    expect(guard).toBeTypeOf("function");
    expect(guard!()).toBe(false);
  });

  it("validation réactive : aucune erreur au chargement, erreur après interaction", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ name: "  ", published: true })]);
    const target = mountPage();
    await waitForForm(target);

    const nameInput = field<HTMLInputElement>(target, "public-page-name");
    expect(nameInput.getAttribute("aria-invalid")).toBe("false");
    expect(target.querySelector("#public-page-name-error")).toBeNull();

    nameInput.dispatchEvent(new FocusEvent("blur", { bubbles: true }));
    flushSync();
    expect(nameInput.getAttribute("aria-invalid")).toBe("true");
    expect(
      target.querySelector("#public-page-name-error")?.textContent,
    ).toContain("nom public");
  });

  it("validation : bascule d'onglet et focus sur le champ invalide de l'autre onglet", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ name: "  ", published: true })]);
    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    setInputValue(
      field<HTMLInputElement>(target, "public-page-city"),
      "Lorient",
    );
    flushSync();
    expect(action(actions, "public-page-save").disabled).toBe(false);

    const apparenceTab = target.querySelector<HTMLButtonElement>(
      '[data-tab="apparence"]',
    )!;
    apparenceTab.click();
    flushSync();
    await vi.waitFor(
      () => apparenceTab.getAttribute("aria-selected") === "true",
    );

    action(actions, "public-page-save").click();
    await vi.waitFor(
      () =>
        document.activeElement ===
        field<HTMLInputElement>(target, "public-page-name"),
    );
    flushSync();
    expect(
      target
        .querySelector('[data-tab="contenu"]')
        ?.getAttribute("aria-selected"),
    ).toBe("true");
    expect(target.querySelector('[data-tabpanel="contenu"]')).not.toBeNull();
  });

  it("hint et toast suivent l'état de publication : brouillon puis d'ici 5 minutes", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    const hint = () =>
      target.querySelector('[data-role="publish-hint"]')?.textContent ?? "";
    expect(hint()).toContain("brouillon");
    expect(hint()).not.toContain("5 minutes");

    // Brouillon : le toast ne promet pas de visibilité publique.
    setInputValue(
      field<HTMLInputElement>(target, "public-page-city"),
      "Lorient",
    );
    flushSync();
    action(actions, "public-page-save").click();
    await vi.waitFor(() => {
      expect(toastStub.success).toHaveBeenCalled();
    });
    expect(String(toastStub.success.mock.calls[0]?.[0])).not.toContain(
      "5 minutes",
    );
    expect(String(toastStub.success.mock.calls[0]?.[0])).toContain("brouillon");

    // Publiée : le hint annonce le délai, le toast aussi.
    publishSwitch(target).click();
    flushSync();
    expect(hint()).toContain("d'ici 5 minutes");
    action(actions, "public-page-save").click();
    flushSync();
    getByText(target, "button", "Publier").click();
    await vi.waitFor(() =>
      toastStub.success.mock.calls.some((call) =>
        String(call[0]).includes("5 minutes"),
      ),
    );
  });
});

describe("TeamPublicPageEdit — champs textes, thème, titres", () => {
  it("champs textes pré-remplis avec le défaut et lien public dans Apparence si slug", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const target = mountPage();
    await waitForForm(target);

    // Champs textes pré-remplis avec le défaut (pageRecord n'a pas ces champs).
    expect(
      field<HTMLInputElement>(target, "public-page-section-about-title").value,
    ).toBe("À propos");
    expect(
      field<HTMLInputElement>(target, "public-page-section-annonces-title")
        .value,
    ).toBe("Annonces");

    // Bascule vers Apparence.
    const apparenceTab = target.querySelector<HTMLButtonElement>(
      '[data-tab="apparence"]',
    )!;
    apparenceTab.click();
    flushSync();
    await vi.waitFor(
      () => apparenceTab.getAttribute("aria-selected") === "true",
    );

    // Neuf vignettes radio.
    const radios = target.querySelectorAll<HTMLInputElement>(
      'input[name="public-page-theme"]',
    );
    expect(radios.length).toBe(9);

    // Réglages de titre présents.
    expect(
      target.querySelector('[data-role="public-page-heading-size"]'),
    ).not.toBeNull();
    expect(
      target.querySelector('[data-role="public-page-heading-underline"]'),
    ).not.toBeNull();
    expect(
      target.querySelector('[data-role="public-page-heading-capitalize"]'),
    ).not.toBeNull();
  });

  it("les neuf vignettes radio sont sélectionnables", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const target = mountPage();
    await waitForForm(target);

    const apparenceTab = target.querySelector<HTMLButtonElement>(
      '[data-tab="apparence"]',
    )!;
    apparenceTab.click();
    flushSync();
    await vi.waitFor(
      () => apparenceTab.getAttribute("aria-selected") === "true",
    );

    const radio = target.querySelector<HTMLInputElement>(
      '[data-role="public-page-theme-radio-ocean"]',
    )!;
    radio.click();
    flushSync();
    expect(radio.checked).toBe(true);
  });
});

describe("TeamPublicPageEdit — dirty dérivé (canon)", () => {
  it("focus puis blur sans saisie : formulaire propre", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    const nameInput = field<HTMLInputElement>(target, "public-page-name");
    nameInput.focus();
    nameInput.dispatchEvent(new FocusEvent("blur", { bubbles: true }));
    flushSync();

    expect(action(actions, "public-page-save").disabled).toBe(true);
    expect(action(target, "toggle-publish").disabled).toBe(false);
    const guard = routerMock.state.guard;
    expect(guard).toBeTypeOf("function");
    expect(guard!()).toBe(true);
  });

  it("saisie puis retour à la valeur d'origine : formulaire propre", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    const nameInput = field<HTMLInputElement>(target, "public-page-name");
    const original = nameInput.value;
    setInputValue(nameInput, "Valeur temporaire");
    flushSync();
    expect(action(actions, "public-page-save").disabled).toBe(false);

    setInputValue(nameInput, original);
    flushSync();
    expect(action(actions, "public-page-save").disabled).toBe(true);
    expect(action(target, "toggle-publish").disabled).toBe(false);
  });
});

describe("TeamPublicPageEdit — images logo et bannière", () => {
  const revokeSpy = vi.fn();
  const createObjectURLSpy = vi.fn(
    (blob: Blob) => `blob:preview-${Math.random()}`,
  );

  beforeEach(() => {
    revokeSpy.mockClear();
    createObjectURLSpy.mockClear();
    Object.defineProperty(URL, "revokeObjectURL", {
      value: revokeSpy,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, "createObjectURL", {
      value: createObjectURLSpy,
      configurable: true,
      writable: true,
    });
  });

  function selectFile(target: HTMLElement, role: string, file: File): void {
    const input = field<HTMLInputElement>(target, role);
    Object.defineProperty(input, "files", {
      value: [file],
      configurable: true,
    });
    input.dispatchEvent(new Event("change", { bubbles: true }));
    flushSync();
  }

  it("choisir une image logo puis bannière : aperçu et formulaire sale", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    const apparenceTab = target.querySelector<HTMLButtonElement>(
      '[data-tab="apparence"]',
    )!;
    apparenceTab.click();
    flushSync();
    await vi.waitFor(
      () => apparenceTab.getAttribute("aria-selected") === "true",
    );

    const logoFile = new File(["x"], "logo.png", { type: "image/png" });
    selectFile(target, "public-page-logo-input", logoFile);
    await vi.waitFor(() => {
      const preview = target.querySelector(
        '[data-role="public-page-logo-preview"]',
      );
      expect(preview?.tagName).toBe("IMG");
    });
    expect(action(actions, "public-page-save").disabled).toBe(false);

    const bannerFile = new File(["y"], "banner.png", { type: "image/png" });
    selectFile(target, "public-page-banner-input", bannerFile);
    await vi.waitFor(() => {
      const preview = target.querySelector(
        '[data-role="public-page-banner-preview"]',
      );
      expect(preview?.tagName).toBe("IMG");
    });
    expect(action(actions, "public-page-save").disabled).toBe(false);
  });

  it("Retirer : aperçu retiré, formulaire sale", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    const apparenceTab = target.querySelector<HTMLButtonElement>(
      '[data-tab="apparence"]',
    )!;
    apparenceTab.click();
    flushSync();
    await vi.waitFor(
      () => apparenceTab.getAttribute("aria-selected") === "true",
    );

    const logoFile = new File(["x"], "logo.png", { type: "image/png" });
    selectFile(target, "public-page-logo-input", logoFile);
    await vi.waitFor(() => {
      const preview = target.querySelector(
        '[data-role="public-page-logo-preview"]',
      );
      expect(preview?.tagName).toBe("IMG");
    });

    const removeBtn = target.querySelector<HTMLButtonElement>(
      '[data-action="remove-logo"]',
    )!;
    removeBtn.click();
    flushSync();

    const preview = target.querySelector(
      '[data-role="public-page-logo-preview"]',
    );
    expect(preview?.tagName).not.toBe("IMG");
    expect(action(actions, "public-page-save").disabled).toBe(false);
  });

  it("après enregistrement : aperçu image du serveur, placeholder d'attente disparu", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const updates: Array<{ id: string; data: unknown }> = [];
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_pages") return api;
      return {
        ...api,
        update: (id: string, data: unknown) => {
          updates.push({ id, data });
          return api.update(id, data).then((r: Record<string, unknown>) => ({
            ...r,
            logo: "logo_serveur.png",
          }));
        },
      };
    });

    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    const apparenceTab = target.querySelector<HTMLButtonElement>(
      '[data-tab="apparence"]',
    )!;
    apparenceTab.click();
    flushSync();
    await vi.waitFor(
      () => apparenceTab.getAttribute("aria-selected") === "true",
    );

    const logoFile = new File(["x"], "logo.png", { type: "image/png" });
    selectFile(target, "public-page-logo-input", logoFile);
    await vi.waitFor(() => {
      const preview = target.querySelector(
        '[data-role="public-page-logo-preview"]',
      );
      expect(preview?.tagName).toBe("IMG");
    });

    action(actions, "public-page-save").click();
    await vi.waitFor(() => expect(updates).toHaveLength(1));
    await vi.waitFor(() => {
      const preview = target.querySelector(
        '[data-role="public-page-logo-preview"]',
      ) as HTMLImageElement | null;
      expect(preview?.tagName).toBe("IMG");
      expect(preview?.getAttribute("src")).toContain("/api/files/team_pages/");
    });
  });

  it("URL.revokeObjectURL appelé au remplacement et au démontage", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const target = mountPage();
    await waitForForm(target);

    const apparenceTab = target.querySelector<HTMLButtonElement>(
      '[data-tab="apparence"]',
    )!;
    apparenceTab.click();
    flushSync();
    await vi.waitFor(
      () => apparenceTab.getAttribute("aria-selected") === "true",
    );

    const f1 = new File(["x"], "a.png", { type: "image/png" });
    selectFile(target, "public-page-logo-input", f1);
    await vi.waitFor(() => {
      const preview = target.querySelector(
        '[data-role="public-page-logo-preview"]',
      );
      expect(preview?.tagName).toBe("IMG");
    });

    const revokeBefore = revokeSpy.mock.calls.length;
    const f2 = new File(["y"], "b.png", { type: "image/png" });
    selectFile(target, "public-page-logo-input", f2);
    await vi.waitFor(() => {
      expect(revokeSpy.mock.calls.length).toBeGreaterThan(revokeBefore);
    });

    const revokeAfterReplace = revokeSpy.mock.calls.length;
    cleanupSvelte();
    expect(revokeSpy.mock.calls.length).toBe(revokeAfterReplace + 1);
  });

  it("type refusé et fichier > 2 Mo : erreur au champ, pas d'aperçu, pas sale", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    const apparenceTab = target.querySelector<HTMLButtonElement>(
      '[data-tab="apparence"]',
    )!;
    apparenceTab.click();
    flushSync();
    await vi.waitFor(
      () => apparenceTab.getAttribute("aria-selected") === "true",
    );

    const svgFile = new File(["<svg/>"], "x.svg", { type: "image/svg+xml" });
    selectFile(target, "public-page-logo-input", svgFile);
    flushSync();
    const errSvg = target.querySelector("#public-page-logo-error");
    expect(errSvg?.textContent).toContain("Format");
    const previewSvg = target.querySelector(
      '[data-role="public-page-logo-preview"]',
    );
    expect(previewSvg?.querySelector("img")).toBeNull();
    expect(action(actions, "public-page-save").disabled).toBe(true);

    const bigFile = new File(
      [new ArrayBuffer(2 * 1024 * 1024 + 1)],
      "big.png",
      { type: "image/png" },
    );
    selectFile(target, "public-page-banner-input", bigFile);
    flushSync();
    const errBig = target.querySelector("#public-page-banner-error");
    expect(errBig?.textContent).toContain("volumineuse");
    const previewBig = target.querySelector(
      '[data-role="public-page-banner-preview"]',
    );
    expect(previewBig?.querySelector("img")).toBeNull();
    expect(action(actions, "public-page-save").disabled).toBe(true);
  });

  it("échec serveur : message au champ, onglet Apparence actif, formulaire sale", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "team_pages") return api;
      return {
        ...api,
        update: (_id: string, _data: unknown) => {
          const err = new Error("bad") as Error & {
            response?: { data?: Record<string, unknown> };
          };
          err.response = { data: { logo: { message: "mime refusé" } } };
          throw err;
        },
      };
    });

    const target = mountPage();
    await waitForForm(target);
    const actions = mountNavActionsProbe();

    const apparenceTab = target.querySelector<HTMLButtonElement>(
      '[data-tab="apparence"]',
    )!;
    apparenceTab.click();
    flushSync();
    await vi.waitFor(
      () => apparenceTab.getAttribute("aria-selected") === "true",
    );

    const logoFile = new File(["x"], "logo.png", { type: "image/png" });
    selectFile(target, "public-page-logo-input", logoFile);
    await vi.waitFor(() => {
      const preview = target.querySelector(
        '[data-role="public-page-logo-preview"]',
      );
      expect(preview?.tagName).toBe("IMG");
    });

    // switch back to contenu to prove tab switch on error
    const contenuTab = target.querySelector<HTMLButtonElement>(
      '[data-tab="contenu"]',
    )!;
    contenuTab.click();
    flushSync();
    await vi.waitFor(() => contenuTab.getAttribute("aria-selected") === "true");

    action(actions, "public-page-save").click();
    await vi.waitFor(() => {
      const err = target.querySelector("#public-page-logo-error");
      expect(err?.textContent).toContain("refusé");
    });
    flushSync();
    expect(
      target
        .querySelector('[data-tab="apparence"]')
        ?.getAttribute("aria-selected"),
    ).toBe("true");
    expect(action(actions, "public-page-save").disabled).toBe(false);
  });
});

describe("TeamPublicPageEdit — personnalisation Apparence et textes", () => {
  it("les cinq textes par défaut sont pré-remplis", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const target = mountPage();
    await waitForForm(target);

    expect(
      field<HTMLInputElement>(target, "public-page-section-about-title").value,
    ).toBe("À propos");
    expect(
      field<HTMLInputElement>(target, "public-page-section-annonces-title")
        .value,
    ).toBe("Annonces");
    expect(
      field<HTMLInputElement>(target, "public-page-section-cantines-title")
        .value,
    ).toBe("Nos prochaines cantines");
    expect(
      field<HTMLInputElement>(target, "public-page-section-contact-title")
        .value,
    ).toBe("Nous contacter");
    const intro = target.querySelector<HTMLTextAreaElement>(
      '[data-role="public-page-contact-form-intro"]',
    );
    expect(intro?.value).toBe(
      "Vous souhaitez proposer à cette équipe de cuisiner pour un événement ? Écrivez-lui via ce formulaire.",
    );
  });

  it("Enregistrer depuis Apparence porte thème, taille, soulignement, majuscules", async () => {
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

    const apparenceTab = target.querySelector<HTMLButtonElement>(
      '[data-tab="apparence"]',
    )!;
    apparenceTab.click();
    flushSync();
    await vi.waitFor(
      () => apparenceTab.getAttribute("aria-selected") === "true",
    );

    // thème
    const oceanRadio = target.querySelector<HTMLInputElement>(
      '[data-role="public-page-theme-radio-ocean"]',
    )!;
    oceanRadio.click();
    flushSync();

    // taille
    const sizeSelect = field<HTMLSelectElement>(
      target,
      "public-page-heading-size",
    );
    sizeSelect.value = "large";
    sizeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    flushSync();

    // soulignement off
    const underlineToggle = field<HTMLInputElement>(
      target,
      "public-page-heading-underline",
    );
    underlineToggle.click();
    flushSync();

    // majuscules on
    const capToggle = field<HTMLInputElement>(
      target,
      "public-page-heading-capitalize",
    );
    capToggle.click();
    flushSync();

    expect(action(actions, "public-page-save").disabled).toBe(false);
    action(actions, "public-page-save").click();
    await vi.waitFor(() => expect(updates).toHaveLength(1));
    expect(updates[0]!.data.theme).toBe("ocean");
    expect(updates[0]!.data.headingSize).toBe("large");
    expect(updates[0]!.data.headingUnderline).toBe(false);
    expect(updates[0]!.data.headingCapitalize).toBe(true);
  });

  it("un champ texte vidé part en chaîne vide", async () => {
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

    const input = field<HTMLInputElement>(
      target,
      "public-page-section-about-title",
    );
    // @ts-expect-error value set
    input.value = "   ";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();
    action(actions, "public-page-save").click();
    await vi.waitFor(() => expect(updates).toHaveLength(1));
    expect(updates[0]!.data.sectionAboutTitle).toBe("");
  });
});

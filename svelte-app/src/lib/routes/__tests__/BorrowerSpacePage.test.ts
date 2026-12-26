/**
 * @vitest-environment happy-dom
 */

/**
 * BorrowerSpacePage — Espace emprunteur (`/emprunter/:teamId`), route
 * publique avec adhésion par `?token=`.
 *
 * Contrats épinglés (comportements observables) :
 *  - `?token=` authentifié : adhésion appelée, jeton retiré de l'URL et du
 *    sessionStorage dès l'issue connue, espace `active` affiché ; une réponse
 *    portant un autre `teamId` fait foi (redirection `/emprunter/{teamId}`
 *    sans query) ;
 *  - visiteur non connecté : jeton mémorisé en clé `sessionStorage` dédiée,
 *    AuthModal ouverte, reprise de l'adhésion après connexion — le jeton
 *    survit même sans le paramètre d'URL et la page converge sur l'espace ;
 *  - accès direct sans jeton : AuthModal puis chargement de l'espace ;
 *  - écrans d'issue : lien invalide, lien désactivé ;
 *  - états : « Accès retiré » (section « Emprunts en cours » limitée aux prêts
 *    renvoyés par la route, renvoi vers `contactUrl` si présent), accès non
 *    accordé (`none`, sans équipe affichée), membre → renvoi vers l'espace
 *    équipe (état `member` et issue `already_member`) ;
 *  - geste d'adhésion refusé hors ligne avant tout appel réseau.
 *
 * Seam : vraie page, vrai service sur `FakePocketBase` (routes
 * `borrower-join`/`borrower-space` interceptées), vraie AuthModal avec
 * `pb-auth` doublé, routeur/GlobalState/NavBar/toasts simulés, `presence`
 * réelle pour la garde hors ligne.
 */

const routerMock = vi.hoisted(() => {
  const state = { token: null as string | null };
  return {
    state,
    route: { params: {} as Record<string, string> },
    searchParams: {
      get: (key: string) => (key === "token" ? state.token : null),
    },
    navigate: vi.fn(),
    p: (path: string) => path,
  };
});

const globalStateMock = vi.hoisted(() => ({
  isAuthenticated: true,
  userId: "t12user00000001" as string | null,
  isMobile: false,
  refreshAuthAfterLogin: vi.fn(async () => true),
}));

const authMock = vi.hoisted(() => ({
  loginWithPassword: vi.fn(),
  register: vi.fn(),
  requestPasswordReset: vi.fn(),
  requestOTP: vi.fn(),
  authWithOTP: vi.fn(),
}));

const navBarMock = vi.hoisted(() => ({ setConfig: vi.fn() }));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

vi.mock("$lib/router", () => routerMock);
vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: globalStateMock,
}));
vi.mock("$lib/stores/NavBarStore.svelte", () => ({
  navBarStore: navBarMock,
}));
vi.mock("$lib/services/pb-auth", () => authMock);
vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import {
  currentFakePb,
  type FakePocketBase,
} from "$lib/stores/__tests__/harness/stub-pb";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
  setSelectValue,
} from "$lib/test/mount-svelte";
import { toastStub } from "$lib/test/toast-stub";
import { presence } from "$lib/db-sync/presence";
import { OFFLINE_WRITE_MESSAGE } from "$lib/utils/write-guard.svelte";
import {
  BORROWER_JOIN_ROUTE,
  BORROWER_LOAN_COLLECTION,
  BORROWER_SPACE_ROUTE,
} from "$lib/services/pb-borrowers-space";
import BorrowerSpacePage from "../BorrowerSpacePage.svelte";

const TEAM_ID = "t123team0000001";
const OTHER_TEAM_ID = "t123team0000002";
const TEAM_NAME = "Cantine du port";
const USER_ID = "t12user00000001";
const TOKEN = "jeton-emprunteur-secret";
const EMAIL = "user@example.org";
const PASSWORD = "motdepasse";

interface RouteHandlers {
  join?: (body: Record<string, unknown>) => unknown;
  space?: (body: Record<string, unknown>) => unknown;
}

function installRoutes(fake: FakePocketBase, handlers: RouteHandlers) {
  const calls: {
    join: Array<Record<string, unknown>>;
    space: Array<Record<string, unknown>>;
  } = { join: [], space: [] };
  vi.spyOn(fake, "send").mockImplementation(async (path, options) => {
    const body = (options?.body ?? {}) as Record<string, unknown>;
    if (path === BORROWER_JOIN_ROUTE) {
      calls.join.push(body);
      if (!handlers.join) throw new Error("route join inattendue");
      return handlers.join(body) as never;
    }
    if (path === BORROWER_SPACE_ROUTE) {
      calls.space.push(body);
      if (!handlers.space) throw new Error("route space inattendue");
      return handlers.space(body) as never;
    }
    throw new Error(`route inattendue : ${path}`);
  });
  return calls;
}

function interceptLoanCreate(fake: FakePocketBase) {
  const calls: Array<{
    collection: string;
    data: Record<string, unknown>;
    options?: unknown;
  }> = [];
  const original = fake.collection.bind(fake);
  vi.spyOn(fake, "collection").mockImplementation((name: string) => {
    const collection = original(name);
    if (name === BORROWER_LOAN_COLLECTION) {
      const originalCreate = collection.create.bind(collection);
      collection.create = (async (
        data: Record<string, unknown>,
        options?: unknown,
      ) => {
        calls.push({ collection: name, data, options });
        return originalCreate(data);
      }) as typeof collection.create;
    }
    return collection;
  });
  return calls;
}

function makeLoan(overrides: Record<string, unknown> = {}) {
  return {
    id: "loan000000001",
    status: "accepted",
    startDate: "2099-01-10 00:00:00.000Z",
    endDate: "2099-01-12 00:00:00.000Z",
    expectedReturnDate: "",
    materiels: [
      {
        materielId: "mat1",
        materielName: "Tente",
        quantity: 2,
        lostQuantity: 0,
        brokenQuantity: 0,
      },
    ],
    notes: "Note",
    returnNotes: "",
    returnedAt: "",
    completedAt: "",
    completedByName: "",
    modifications: [],
    ...overrides,
  };
}

function activeSpace(overrides: Record<string, unknown> = {}) {
  return {
    status: "active",
    team: { id: TEAM_ID, name: TEAM_NAME },
    settings: { allowBorrowerReturn: false },
    loans: [],
    events: [],
    contactUrl: "",
    ...overrides,
  };
}

function signIn(): void {
  const fake = currentFakePb();
  fake.authStore.token = "test-token";
  fake.authStore.isValid = true;
  fake.authStore.record = { id: USER_ID } as never;
  globalStateMock.isAuthenticated = true;
  globalStateMock.userId = USER_ID;
}

function signOut(): void {
  const fake = currentFakePb();
  fake.authStore.token = "";
  fake.authStore.isValid = false;
  fake.authStore.record = null;
  globalStateMock.isAuthenticated = false;
  globalStateMock.userId = null;
}

function mountPage(
  options: { token?: string | null; teamId?: string } = {},
): HTMLElement {
  const token = options.token ?? null;
  const teamId = options.teamId ?? TEAM_ID;
  routerMock.state.token = token;
  routerMock.route.params = { teamId };
  const path = token
    ? `/emprunter/${teamId}?token=${encodeURIComponent(token)}`
    : `/emprunter/${teamId}`;
  window.history.replaceState(null, "", path);
  return mountSvelte(BorrowerSpacePage);
}

async function waitForSelector(target: HTMLElement, selector: string) {
  await waitForCondition(
    () => target.querySelector(selector) !== null,
    `présence de ${selector}`,
    1000,
    flushSync,
  );
}

function storedValues(): Array<{ key: string; value: string }> {
  const entries: Array<{ key: string; value: string }> = [];
  for (let i = 0; i < sessionStorage.length; i++) {
    const key = sessionStorage.key(i);
    if (key === null) continue;
    entries.push({ key, value: sessionStorage.getItem(key) ?? "" });
  }
  return entries;
}

function fillAndSubmitLogin(target: HTMLElement): void {
  const email = target.querySelector<HTMLInputElement>(
    'input[aria-label="Email"]',
  );
  const password = target.querySelector<HTMLInputElement>(
    'input[aria-label="Mot de passe"]',
  );
  const form = target.querySelector<HTMLFormElement>(
    'form[data-section="login-form"]',
  );
  if (!email || !password || !form) {
    throw new Error("Formulaire de connexion de l'AuthModal introuvable");
  }
  setInputValue(email, EMAIL);
  setInputValue(password, PASSWORD);
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  flushSync();
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  const fake = currentFakePb();
  fake.reset();
  vi.restoreAllMocks();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  presence.reset();
  toastStub.reset();
  sessionStorage.clear();
  routerMock.navigate.mockReset();
  routerMock.state.token = null;
  routerMock.route.params = { teamId: TEAM_ID };
  navBarMock.setConfig.mockReset();
  globalStateMock.refreshAuthAfterLogin.mockReset();
  globalStateMock.refreshAuthAfterLogin.mockImplementation(async () => true);
  for (const fn of Object.values(authMock)) fn.mockReset();
  authMock.loginWithPassword.mockImplementation(async () => {
    signIn();
    return { id: USER_ID };
  });
  authMock.register.mockResolvedValue({ id: USER_ID });
  authMock.requestPasswordReset.mockResolvedValue(undefined);
  authMock.requestOTP.mockResolvedValue("otp-1");
  authMock.authWithOTP.mockResolvedValue({ id: USER_ID });
  signIn();
});

afterEach(() => {
  cleanupSvelte();
  presence.reset();
  consoleError.mockRestore();
});

describe("BorrowerSpacePage — adhésion par lien (authentifié)", () => {
  it("joined : appelle borrower-join, nettoie le jeton (URL et storage) puis affiche l'espace actif", async () => {
    const fake = currentFakePb();
    const calls = installRoutes(fake, {
      join: () => ({ result: "joined", teamId: TEAM_ID, teamName: TEAM_NAME }),
      space: () => activeSpace(),
    });

    const target = mountPage({ token: TOKEN });
    await waitForSelector(target, '[data-role="borrower-space-active"]');

    expect(calls.join).toEqual([{ token: TOKEN }]);
    expect(calls.space).toHaveLength(1);
    expect(calls.space[0]?.teamId).toBe(TEAM_ID);
    expect(storedValues().some((entry) => entry.value === TOKEN)).toBe(false);
    expect(new URLSearchParams(window.location.search).has("token")).toBe(
      false,
    );
    expect(target.textContent).toContain(TEAM_NAME);
  });

  it("invalid_token : reste sur l'écran « Lien invalide », sans charger d'espace", async () => {
    const fake = currentFakePb();
    const calls = installRoutes(fake, {
      join: () => ({ result: "invalid_token" }),
      space: () => activeSpace(),
    });

    const target = mountPage({ token: TOKEN });
    await waitForSelector(target, '[data-role="borrower-space-invalid"]');

    expect(calls.join).toEqual([{ token: TOKEN }]);
    expect(calls.space).toHaveLength(0);
    expect(storedValues().some((entry) => entry.value === TOKEN)).toBe(false);
    expect(new URLSearchParams(window.location.search).has("token")).toBe(
      false,
    );
  });

  it("link_disabled : écran dédié avec l'équipe résolue, aucun chargement d'espace", async () => {
    const fake = currentFakePb();
    const calls = installRoutes(fake, {
      join: () => ({
        result: "link_disabled",
        teamId: TEAM_ID,
        teamName: TEAM_NAME,
      }),
      space: () => activeSpace(),
    });

    const target = mountPage({ token: TOKEN });
    await waitForSelector(target, '[data-role="borrower-space-disabled"]');

    expect(calls.space).toHaveLength(0);
    expect(
      target.querySelector('[data-role="borrower-space-disabled"]')
        ?.textContent,
    ).toContain(TEAM_NAME);
    expect(new URLSearchParams(window.location.search).has("token")).toBe(
      false,
    );
  });

  it("une réponse portant un autre teamId fait foi : redirection /emprunter/{teamId} sans query", async () => {
    const fake = currentFakePb();
    const calls = installRoutes(fake, {
      join: () => ({ result: "joined", teamId: TEAM_ID, teamName: TEAM_NAME }),
      space: () => activeSpace(),
    });

    const target = mountPage({ token: TOKEN, teamId: OTHER_TEAM_ID });
    await waitForSelector(target, '[data-role="borrower-space-active"]');

    expect(routerMock.navigate).toHaveBeenCalledWith(`/emprunter/${TEAM_ID}`);
    expect(calls.space).toHaveLength(1);
    expect(calls.space[0]?.teamId).toBe(TEAM_ID);
  });

  it("already_member : renvoi vers l'espace équipe sans charger l'espace emprunteur", async () => {
    const fake = currentFakePb();
    const calls = installRoutes(fake, {
      join: () => ({
        result: "already_member",
        teamId: TEAM_ID,
        teamName: TEAM_NAME,
      }),
      space: () => activeSpace(),
    });

    const target = mountPage({ token: TOKEN });
    await waitForSelector(target, '[data-role="borrower-space-redirect"]');

    expect(routerMock.navigate).toHaveBeenCalledWith(
      `/dashboard/materiel/${TEAM_ID}`,
    );
    expect(calls.space).toHaveLength(0);
  });
});

describe("BorrowerSpacePage — authentification en place", () => {
  it("visiteur avec ?token= : jeton en sessionStorage dédié, AuthModal ouverte, reprise après connexion", async () => {
    signOut();
    const fake = currentFakePb();
    const calls = installRoutes(fake, {
      join: () => ({
        result: "already_borrower",
        teamId: TEAM_ID,
        teamName: TEAM_NAME,
      }),
      space: () => activeSpace(),
    });

    const target = mountPage({ token: TOKEN });
    await waitForSelector(target, '[data-role="borrower-space-auth"]');

    expect(calls.join).toHaveLength(0);
    const stored = storedValues();
    expect(stored.some((entry) => entry.value === TOKEN)).toBe(true);
    expect(
      stored.some(
        (entry) => entry.key === "pending_join_link" && entry.value === TOKEN,
      ),
    ).toBe(false);
    expect(target.querySelector('[role="dialog"]')).not.toBeNull();

    // Le jeton doit survivre à la connexion même sans le paramètre d'URL.
    routerMock.state.token = null;
    window.history.replaceState(null, "", `/emprunter/${TEAM_ID}`);
    fillAndSubmitLogin(target);

    await waitForSelector(target, '[data-role="borrower-space-active"]');
    expect(authMock.loginWithPassword).toHaveBeenCalledWith(EMAIL, PASSWORD);
    expect(globalStateMock.refreshAuthAfterLogin).toHaveBeenCalled();
    expect(calls.join).toEqual([{ token: TOKEN }]);
    expect(calls.space).toHaveLength(1);
    expect(storedValues().some((entry) => entry.value === TOKEN)).toBe(false);
  });

  it("visiteur sans jeton : AuthModal puis chargement de l'espace après connexion", async () => {
    signOut();
    const fake = currentFakePb();
    const calls = installRoutes(fake, {
      space: () => activeSpace(),
    });

    const target = mountPage();
    await waitForSelector(target, '[data-role="borrower-space-auth"]');
    expect(calls.space).toHaveLength(0);

    fillAndSubmitLogin(target);
    await waitForSelector(target, '[data-role="borrower-space-active"]');

    expect(calls.space).toHaveLength(1);
    expect(calls.space[0]?.teamId).toBe(TEAM_ID);
  });
});

describe("BorrowerSpacePage — états de l'espace", () => {
  it("none : écran « Accès non accordé », sans équipe affichée", async () => {
    const fake = currentFakePb();
    installRoutes(fake, {
      space: () => ({ status: "none", contactUrl: "" }),
    });

    const target = mountPage();
    await waitForSelector(target, '[data-role="borrower-space-none"]');

    expect(
      target.querySelector('[data-role="borrower-space-active"]'),
    ).toBeNull();
    expect(
      target.querySelector('[data-role="borrower-space-none"]')?.textContent,
    ).not.toContain(TEAM_NAME);
  });

  it("revoked : « Accès retiré », emprunts limités à la réponse, renvoi contactUrl si présent", async () => {
    const fake = currentFakePb();
    installRoutes(fake, {
      space: () => ({
        status: "revoked",
        team: { id: TEAM_ID, name: TEAM_NAME },
        settings: { allowBorrowerReturn: false },
        loans: [makeLoan({ id: "loan-route-seul" })],
        contactUrl: "/cantines/cantine-du-port",
      }),
    });

    const target = mountPage();
    await waitForSelector(target, '[data-role="borrower-space-revoked"]');

    const loanNodes = Array.from(
      target.querySelectorAll(
        '[data-section="borrower-loans-current"] [data-loan-id]',
      ),
    );
    expect(loanNodes.map((node) => node.getAttribute("data-loan-id"))).toEqual([
      "loan-route-seul",
    ]);
    expect(
      target.querySelector('[data-role="borrower-return-disabled"]'),
    ).not.toBeNull();
    const contact = target.querySelector<HTMLAnchorElement>(
      '[data-action="borrower-space-contact"]',
    );
    expect(contact?.getAttribute("href")).toBe("/cantines/cantine-du-port");
  });

  it("revoked sans contactUrl : aucun renvoi vers la page publique", async () => {
    const fake = currentFakePb();
    installRoutes(fake, {
      space: () => ({
        status: "revoked",
        team: { id: TEAM_ID, name: TEAM_NAME },
        settings: { allowBorrowerReturn: true },
        loans: [],
        contactUrl: "",
      }),
    });

    const target = mountPage();
    await waitForSelector(target, '[data-role="borrower-space-revoked"]');

    expect(
      target.querySelector('[data-action="borrower-space-contact"]'),
    ).toBeNull();
    expect(
      target.querySelector('[data-role="borrower-return-disabled"]'),
    ).toBeNull();
    expect(
      target.querySelector('[data-role="borrower-loans-empty"]'),
    ).not.toBeNull();
  });

  it("member : renvoi vers l'espace équipe", async () => {
    const fake = currentFakePb();
    installRoutes(fake, {
      space: () => ({
        status: "member",
        team: { id: TEAM_ID, name: TEAM_NAME },
        contactUrl: "",
      }),
    });

    const target = mountPage();
    await waitForSelector(target, '[data-role="borrower-space-redirect"]');

    expect(routerMock.navigate).toHaveBeenCalledWith(
      `/dashboard/materiel/${TEAM_ID}`,
    );
  });
});

describe("BorrowerSpacePage — garde d'écriture hors ligne", () => {
  it("le geste d'adhésion est refusé hors ligne avant tout appel réseau", async () => {
    const fake = currentFakePb();
    const calls = installRoutes(fake, {
      join: () => ({ result: "joined", teamId: TEAM_ID, teamName: TEAM_NAME }),
      space: () => activeSpace(),
    });
    presence.recordNetwork(false);
    flushSync();

    const target = mountPage({ token: TOKEN });
    await waitForSelector(target, '[data-role="borrower-space-error"]');

    expect(toastStub.warning).toHaveBeenCalledWith(OFFLINE_WRITE_MESSAGE, {
      autoCloseDelay: 3000,
    });
    expect(calls.join).toHaveLength(0);
    expect(calls.space).toHaveLength(0);
  });
});

describe("BorrowerSpacePage — état actif : catalogue, demande et liste", () => {
  it("période → disponibilité rechargée ; dépôt → liste rafraîchie avec la phase libellée", async () => {
    const fake = currentFakePb();
    // Un prêt présent en base mais jamais renvoyé par la route ne doit pas s'afficher.
    fake.seed("materiel_loan", [
      {
        id: "loan-hors-route",
        status: "asked",
        startDate: "2099-01-10 00:00:00.000Z",
        endDate: "2099-01-12 00:00:00.000Z",
        materiels: [],
        notes: "",
      },
    ]);
    const createdLoan = makeLoan({
      id: "loan-demande-new",
      status: "asked",
      startDate: "2099-01-10 00:00:00.000Z",
      endDate: "2099-01-12 00:00:00.000Z",
      materiels: [
        {
          materielId: "mat1",
          materielName: "Tente",
          quantity: 2,
          lostQuantity: 0,
          brokenQuantity: 0,
        },
      ],
      notes: "Merci",
    });
    let created = false;
    const calls = installRoutes(fake, {
      space: (body) => {
        const hasPeriod = !!body.startDate && !!body.endDate;
        if (created && hasPeriod) {
          return activeSpace({
            catalogue: [{ id: "mat1", name: "Tente", available: 0 }],
            loans: [createdLoan],
          });
        }
        if (hasPeriod) {
          return activeSpace({
            catalogue: [{ id: "mat1", name: "Tente", available: 2 }],
            loans: [],
          });
        }
        return activeSpace();
      },
    });
    const createCalls = interceptLoanCreate(fake);

    const target = mountPage();
    await waitForSelector(target, '[data-role="borrower-space-active"]');

    const startInput = target.querySelector<HTMLInputElement>(
      '[data-role="borrower-request-start"]',
    );
    const endInput = target.querySelector<HTMLInputElement>(
      '[data-role="borrower-request-end"]',
    );
    if (!startInput || !endInput)
      throw new Error("Dates de période introuvables");
    setInputValue(startInput, "2099-01-10");
    setInputValue(endInput, "2099-01-12");

    await waitForSelector(
      target,
      '[data-role="borrower-catalogue-item"][data-materiel-id="mat1"]',
    );
    expect(
      calls.space.some(
        (body) =>
          body.startDate === "2099-01-10" && body.endDate === "2099-01-12",
      ),
    ).toBe(true);

    const quantity = target.querySelector<HTMLInputElement>(
      '[data-role="borrower-catalogue-item"][data-materiel-id="mat1"] [data-role="borrower-catalogue-quantity"]',
    );
    if (!quantity) throw new Error("Champ quantité introuvable");
    setInputValue(quantity, "2");

    created = true;
    const form = target.querySelector<HTMLFormElement>(
      '[data-role="borrower-request-form"]',
    );
    if (!form) throw new Error("Formulaire de demande introuvable");
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    flushSync();

    await waitForSelector(
      target,
      '[data-section="borrower-loans"] [data-loan-id="loan-demande-new"]',
    );

    expect(createCalls).toHaveLength(1);
    expect(createCalls[0]?.data).toEqual({
      ownerId: TEAM_ID,
      status: "asked",
      startDate: "2099-01-10",
      endDate: "2099-01-12",
      materiels: [{ materielId: "mat1", quantity: 2 }],
      notes: "",
    });
    expect(createCalls[0]?.options).toEqual({ requestKey: null });
    expect(JSON.stringify(createCalls[0]?.data)).not.toContain("event");

    const renderedLoans = Array.from(
      target.querySelectorAll('[data-section="borrower-loans"] [data-loan-id]'),
    ).map((node) => node.getAttribute("data-loan-id"));
    expect(renderedLoans).toEqual(["loan-demande-new"]);
    const phase = target.querySelector(
      '[data-section="borrower-loans"] [data-loan-id="loan-demande-new"] [data-role="borrower-loan-phase"]',
    );
    expect(phase?.textContent?.trim()).toBe("En attente");
    // Rafraîchissement post-création sur la période courante.
    expect(
      calls.space.filter(
        (body) =>
          body.startDate === "2099-01-10" && body.endDate === "2099-01-12",
      ).length,
    ).toBeGreaterThanOrEqual(2);
  });

  it("actions par prêt : Modifier/Annuler selon la politique (asked, accepted passé)", async () => {
    const fake = currentFakePb();
    installRoutes(fake, {
      space: () =>
        activeSpace({
          loans: [
            makeLoan({ id: "loan-asked-futur", status: "asked" }),
            makeLoan({
              id: "loan-accepted-passe",
              status: "accepted",
              startDate: "2000-01-01 00:00:00.000Z",
              endDate: "2000-01-03 00:00:00.000Z",
            }),
          ],
        }),
    });

    const target = mountPage();
    await waitForSelector(target, '[data-role="borrower-space-active"]');

    const asked = target.querySelector(
      '[data-section="borrower-loans"] [data-loan-id="loan-asked-futur"]',
    );
    expect(
      asked?.querySelector('[data-action="borrower-loan-edit"]'),
    ).not.toBeNull();
    expect(
      asked?.querySelector('[data-action="borrower-loan-cancel"]'),
    ).not.toBeNull();

    const past = target.querySelector(
      '[data-section="borrower-loans"] [data-loan-id="loan-accepted-passe"]',
    );
    expect(
      past?.querySelector('[data-action="borrower-loan-edit"]'),
    ).toBeNull();
    expect(
      past?.querySelector('[data-action="borrower-loan-cancel"]'),
    ).toBeNull();
  });

  it("revoked : annulation seule pour un accepted futur", async () => {
    const fake = currentFakePb();
    installRoutes(fake, {
      space: () => ({
        status: "revoked",
        team: { id: TEAM_ID, name: TEAM_NAME },
        settings: { allowBorrowerReturn: false },
        loans: [
          makeLoan({
            id: "loan-revoked-futur",
            status: "accepted",
            startDate: "2099-01-10 00:00:00.000Z",
            endDate: "2099-01-12 00:00:00.000Z",
          }),
        ],
        contactUrl: "",
      }),
    });

    const target = mountPage();
    await waitForSelector(target, '[data-role="borrower-space-revoked"]');

    const row = target.querySelector(
      '[data-section="borrower-loans-current"] [data-loan-id="loan-revoked-futur"]',
    );
    expect(row?.querySelector('[data-action="borrower-loan-edit"]')).toBeNull();
    expect(
      row?.querySelector('[data-action="borrower-loan-cancel"]'),
    ).not.toBeNull();
  });
});

describe("BorrowerSpacePage — événement lié des prêts et sélecteur", () => {
  const EVENTS = [
    {
      id: "evt1",
      name: "Nom courant de l'événement",
      dateStart: "2099-01-09 00:00:00.000Z",
      dateEnd: "2099-01-11 00:00:00.000Z",
    },
    {
      id: "evt2",
      name: "Autre événement",
      dateStart: "2099-02-01 00:00:00.000Z",
      dateEnd: "",
    },
  ];

  it("affiche l'événement lié : nom courant via space.events, sinon snapshot loan.eventName, rien sans événement", async () => {
    const fake = currentFakePb();
    installRoutes(fake, {
      space: () =>
        activeSpace({
          events: EVENTS,
          loans: [
            makeLoan({
              id: "loan-courant",
              eventId: "evt1",
              eventName: "Ancien nom",
            }),
            makeLoan({
              id: "loan-snapshot",
              eventId: "evt-hors-liste",
              eventName: "Nom snapshot",
            }),
            makeLoan({ id: "loan-sans-event" }),
          ],
        }),
    });

    const target = mountPage();
    await waitForSelector(target, '[data-role="borrower-space-active"]');

    const eventText = (loanId: string) =>
      target
        .querySelector(
          `[data-section="borrower-loans"] [data-loan-id="${loanId}"] [data-role="borrower-loan-event"]`,
        )
        ?.textContent?.trim() ?? null;

    expect(eventText("loan-courant")).toContain("Nom courant de l'événement");
    expect(eventText("loan-courant")).not.toContain("Ancien nom");
    expect(eventText("loan-snapshot")).toContain("Nom snapshot");
    expect(eventText("loan-sans-event")).toBeNull();
  });

  it("revoked : événement lié affiché depuis le snapshot loan.eventName", async () => {
    const fake = currentFakePb();
    installRoutes(fake, {
      space: () => ({
        status: "revoked",
        team: { id: TEAM_ID, name: TEAM_NAME },
        settings: { allowBorrowerReturn: false },
        loans: [
          makeLoan({
            id: "loan-revoked-event",
            status: "accepted",
            startDate: "2099-01-10 00:00:00.000Z",
            endDate: "2099-01-12 00:00:00.000Z",
            eventId: "evt-passe",
            eventName: "Nom snapshot",
          }),
        ],
        contactUrl: "",
      }),
    });

    const target = mountPage();
    await waitForSelector(target, '[data-role="borrower-space-revoked"]');

    const event = target.querySelector(
      '[data-section="borrower-loans-current"] [data-loan-id="loan-revoked-event"] [data-role="borrower-loan-event"]',
    );
    expect(event?.textContent).toContain("Nom snapshot");
  });

  it("sélecteur du formulaire alimenté par space.events → eventId envoyé à la création", async () => {
    const fake = currentFakePb();
    installRoutes(fake, {
      space: (body) => {
        const hasPeriod = !!body.startDate && !!body.endDate;
        return activeSpace({
          events: EVENTS,
          ...(hasPeriod
            ? { catalogue: [{ id: "mat1", name: "Tente", available: 2 }] }
            : {}),
        });
      },
    });
    const createCalls = interceptLoanCreate(fake);

    const target = mountPage();
    await waitForSelector(target, '[data-role="borrower-space-active"]');

    const select = target.querySelector<HTMLSelectElement>(
      '[data-role="borrower-request-event"]',
    );
    if (!select) throw new Error("Sélecteur d'événement introuvable");
    expect(
      Array.from(select.options).map((option) => option.textContent?.trim()),
    ).toEqual([
      "Aucun événement",
      "Nom courant de l'événement",
      "Autre événement",
    ]);

    const startInput = target.querySelector<HTMLInputElement>(
      '[data-role="borrower-request-start"]',
    );
    const endInput = target.querySelector<HTMLInputElement>(
      '[data-role="borrower-request-end"]',
    );
    if (!startInput || !endInput)
      throw new Error("Dates de période introuvables");
    setInputValue(startInput, "2099-01-10");
    setInputValue(endInput, "2099-01-12");

    await waitForSelector(
      target,
      '[data-role="borrower-catalogue-item"][data-materiel-id="mat1"]',
    );
    const quantity = target.querySelector<HTMLInputElement>(
      '[data-role="borrower-catalogue-item"][data-materiel-id="mat1"] [data-role="borrower-catalogue-quantity"]',
    );
    if (!quantity) throw new Error("Champ quantité introuvable");
    setInputValue(quantity, "1");
    setSelectValue(select, "evt2");

    const form = target.querySelector<HTMLFormElement>(
      '[data-role="borrower-request-form"]',
    );
    if (!form) throw new Error("Formulaire de demande introuvable");
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    flushSync();

    await waitForCondition(
      () => createCalls.length > 0,
      "création de la demande envoyée",
      1000,
      flushSync,
    );
    expect(createCalls[0]?.data).toMatchObject({ eventId: "evt2" });
  });
});

describe("BorrowerSpacePage — déclaration de retour emprunteur", () => {
  it("active, réglage désactivé : action de retour masquée et texte explicatif affiché", async () => {
    const fake = currentFakePb();
    installRoutes(fake, {
      space: () =>
        activeSpace({
          settings: { allowBorrowerReturn: false },
          loans: [
            makeLoan({
              id: "loan-accepted",
              status: "accepted",
              startDate: "2099-01-10 00:00:00.000Z",
              endDate: "2099-01-12 00:00:00.000Z",
            }),
          ],
        }),
    });

    const target = mountPage();
    await waitForSelector(target, '[data-role="borrower-space-active"]');

    const row = target.querySelector(
      '[data-section="borrower-loans"] [data-loan-id="loan-accepted"]',
    );
    expect(
      row?.querySelector('[data-action="borrower-loan-return"]'),
    ).toBeNull();
    const note = target.querySelector('[data-role="borrower-return-disabled"]');
    expect(note).not.toBeNull();
    expect(note?.textContent?.trim().length).toBeGreaterThan(0);
  });

  it("active, réglage actif : action visible pour un accepted seulement, sans note désactivée", async () => {
    const fake = currentFakePb();
    installRoutes(fake, {
      space: () =>
        activeSpace({
          settings: { allowBorrowerReturn: true },
          loans: [
            makeLoan({
              id: "loan-accepted",
              status: "accepted",
              startDate: "2099-01-10 00:00:00.000Z",
              endDate: "2099-01-12 00:00:00.000Z",
            }),
            makeLoan({
              id: "loan-asked",
              status: "asked",
              startDate: "2099-01-10 00:00:00.000Z",
              endDate: "2099-01-12 00:00:00.000Z",
            }),
          ],
        }),
    });

    const target = mountPage();
    await waitForSelector(target, '[data-role="borrower-space-active"]');

    const accepted = target.querySelector(
      '[data-section="borrower-loans"] [data-loan-id="loan-accepted"]',
    );
    expect(
      accepted?.querySelector('[data-action="borrower-loan-return"]'),
    ).not.toBeNull();
    const asked = target.querySelector(
      '[data-section="borrower-loans"] [data-loan-id="loan-asked"]',
    );
    expect(
      asked?.querySelector('[data-action="borrower-loan-return"]'),
    ).toBeNull();
    expect(
      target.querySelector('[data-role="borrower-return-disabled"]'),
    ).toBeNull();
  });

  it("revoked, réglage actif : action visible pour un accepted, sans note désactivée", async () => {
    const fake = currentFakePb();
    installRoutes(fake, {
      space: () => ({
        status: "revoked",
        team: { id: TEAM_ID, name: TEAM_NAME },
        settings: { allowBorrowerReturn: true },
        loans: [
          makeLoan({
            id: "loan-revoked",
            status: "accepted",
            startDate: "2099-01-10 00:00:00.000Z",
            endDate: "2099-01-12 00:00:00.000Z",
          }),
        ],
        contactUrl: "",
      }),
    });

    const target = mountPage();
    await waitForSelector(target, '[data-role="borrower-space-revoked"]');

    const row = target.querySelector(
      '[data-section="borrower-loans-current"] [data-loan-id="loan-revoked"]',
    );
    expect(
      row?.querySelector('[data-action="borrower-loan-return"]'),
    ).not.toBeNull();
    expect(
      target.querySelector('[data-role="borrower-return-disabled"]'),
    ).toBeNull();
  });
});

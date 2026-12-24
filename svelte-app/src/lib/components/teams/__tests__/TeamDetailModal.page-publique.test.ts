/**
 * @vitest-environment happy-dom
 */

/**
 * TeamDetailModal — onglet « Page publique » (owners seuls).
 *
 * Seam : vraie modale montée en happy-dom, `teamsStore` mocké comme dans
 * TeamDetailModal.test.ts, store de page réel sur `FakePocketBase` (hors
 * sync), `fetch` simulé pour l'aperçu. Contrats épinglés :
 *  - onglet owner-only, repli de `initialTab` sur un non-owner ;
 *  - création brouillon (slug généré serveur affiché en lecture seule, lien
 *    public construit depuis l'origine SPA, aucun lien ni aperçu sans record) ;
 *  - dirty/save (save désactivé propre, payload borné aux champs éditables) ;
 *  - bascule Publier/Masquer désactivée si sale ou invalide (région, email
 *    selon l'interrupteur), permise formulaire désactivé sans email ;
 *  - sélecteur Région et interrupteur formulaire posés et persistés ;
 *  - aperçu : fetch authentifié, iframe sandbox sans allow-scripts, état
 *    enregistré servi au `srcdoc`, 403/404/réseau en message sans srcdoc ;
 *  - garde de fermeture unique : l'état sale de la page passe par
 *    `requestClose` → ConfirmModal.
 */

const teamsStoreMock = vi.hoisted(() => ({
  getTeamById: vi.fn(),
  fetchTeam: vi.fn(() => Promise.resolve()),
  inviteTeamMember: vi.fn(() => Promise.resolve()),
  updateTeam: vi.fn(() => Promise.resolve()),
  leaveTeam: vi.fn(() => Promise.resolve()),
  removeMember: vi.fn(() => Promise.resolve()),
}));

const globalStateMock = vi.hoisted(() => ({
  userId: "t12user00000001",
  userName: "Test User",
  isAuthenticated: true,
  isTeamOwner: vi.fn(() => true),
  isMobile: false,
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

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
} from "../../../stores/__tests__/harness/stub-pb";
import { teamPageStore } from "$lib/stores/TeamPageStore.svelte";
import TeamDetailModal from "../TeamDetailModal.svelte";
import { modalDialog } from "$lib/test/__tests__/modal-harness";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
  setSelectValue,
  getByText,
  queryByText,
} from "$lib/test/mount-svelte";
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
const ME_MEMBER = makeTeamMember({
  id: TEST_MEMBER_ID,
  userId: TEST_USER_ID,
  name: "Test User",
  roles: ["member"],
});
const MARION = makeTeamMember({
  id: "t12member000002",
  userId: "t12user00000002",
  name: "Marion",
  roles: ["member"],
});

const OWNER_TEAM = makeTeam({ members: [ME_OWNER, MARION] });
const MEMBER_TEAM = makeTeam({ members: [ME_MEMBER, MARION] });

const PAGE_ID = "t12page00000001";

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
    summary: "Résumé enregistré",
    body: "Présentation enregistrée",
    region: "bretagne",
    contactEmail: "equipe@example.test",
    contactFormEnabled: true,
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

function mountModal(
  team: EnrichedNativeTeam = OWNER_TEAM,
  initialTab?: string,
) {
  teamsById.set(TEST_TEAM_ID, team);
  const onClose = vi.fn();
  const target = mountSvelte(TeamDetailModal, {
    teamId: TEST_TEAM_ID,
    onClose,
    ...(initialTab ? { initialTab } : {}),
  });
  if (!modalDialog(target)) throw new Error("La modale ne s'est pas rendue");
  return { target, onClose };
}

async function openPublicTab(target: HTMLElement): Promise<void> {
  const tab = target.querySelector<HTMLButtonElement>(
    '[data-tab="public-page"]',
  );
  if (!tab) throw new Error("Onglet Page publique introuvable");
  tab.click();
  flushSync();
  await vi.waitFor(() => {
    expect(
      target.querySelector('[data-role="public-page-summary"]'),
    ).not.toBeNull();
  });
  flushSync();
}

function field<T extends HTMLElement>(target: HTMLElement, role: string): T {
  const el = target.querySelector<T>(`[data-role="${role}"]`);
  if (!el) throw new Error(`Champ ${role} introuvable`);
  return el;
}

function action(target: HTMLElement, name: string): HTMLButtonElement {
  const el = target.querySelector<HTMLButtonElement>(`[data-action="${name}"]`);
  if (!el) throw new Error(`Action ${name} introuvable`);
  return el;
}

function signOut(): void {
  const fake = currentFakePb();
  fake.authStore.token = "";
  fake.authStore.isValid = false;
  fake.authStore.record = null;
}

const PREVIEW_HTML =
  '<!doctype html><html lang="fr"><head><title>Aperçu enregistré</title></head><body><h1>Résumé enregistré</h1></body></html>';

beforeEach(() => {
  vi.restoreAllMocks();
  toastStub.reset();
  setAuthRefusalListener(null);
  globalStateMock.isTeamOwner.mockReturnValue(true);
  globalStateMock.userId = TEST_USER_ID;
  teamsById.clear();
  for (const fn of Object.values(teamsStoreMock)) fn.mockReset();
  teamsStoreMock.getTeamById.mockImplementation((id: string) =>
    teamsById.get(id),
  );
  teamsStoreMock.fetchTeam.mockResolvedValue(undefined);
  teamsStoreMock.inviteTeamMember.mockResolvedValue(undefined);
  teamsStoreMock.updateTeam.mockResolvedValue(undefined);
  teamsStoreMock.leaveTeam.mockResolvedValue(undefined);
  teamsStoreMock.removeMember.mockResolvedValue(undefined);

  const fake = currentFakePb();
  fake.reset();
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

describe("TeamDetailModal — visibilité de l'onglet Page publique", () => {
  it("owner voit l'onglet Page publique", () => {
    const { target } = mountModal(OWNER_TEAM);

    const tab = target.querySelector('[data-tab="public-page"]');
    expect(tab).not.toBeNull();
    expect(tab?.textContent).toContain("Page publique");
  });

  it("non-owner : pas d'onglet et repli de initialTab sur Membres", async () => {
    const { target } = mountModal(MEMBER_TEAM, "public-page");

    expect(target.querySelector('[data-tab="public-page"]')).toBeNull();
    expect(
      target.querySelector('[data-role="public-page-summary"]'),
    ).toBeNull();
    const active = target.querySelector<HTMLElement>(
      '[role="tab"][aria-selected="true"]',
    );
    expect(active?.textContent).toContain("Membres");
  });
});

describe("TeamDetailModal — création brouillon et lien public", () => {
  it("sans record : état vide, formulaire de création, aucun lien ni aperçu", async () => {
    const { target } = mountModal(OWNER_TEAM);
    await openPublicTab(target);

    expect(
      queryByText(target, "h4", "Pas encore de page publique"),
    ).not.toBeNull();
    expect(
      target.querySelector('[data-section="public-page-link"]'),
    ).toBeNull();
    expect(
      target.querySelector('[data-action="public-page-preview"]'),
    ).toBeNull();
    expect(target.querySelector('[data-action="toggle-publish"]')).toBeNull();
    expect(action(target, "public-page-save").disabled).toBe(true);
  });

  it("création : slug généré serveur affiché en lecture seule, lien public et copie", async () => {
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

    const { target } = mountModal(OWNER_TEAM);
    await openPublicTab(target);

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

    const save = action(target, "public-page-save");
    expect(save.disabled).toBe(false);
    save.click();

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
      summary: "Cuisine solidaire",
      body: "",
      region: "bretagne",
      contactEmail: "equipe@example.test",
      contactFormEnabled: true,
    });
    expect(save.disabled).toBe(true);

    const slugInput = field<HTMLInputElement>(target, "public-page-slug");
    expect(slugInput.readOnly).toBe(true);

    const linkBlock = target.querySelector('[data-section="public-page-link"]');
    expect(linkBlock).not.toBeNull();
    const expectedUrl = `${window.location.origin}/cantines/mon-equipe`;
    expect(
      target.querySelector('[data-role="public-page-url"]')?.textContent,
    ).toBe(expectedUrl);
    // Brouillon : pas de lien « Ouvrir la page » ; le bouton Aperçu est là.
    expect(target.querySelector('[data-action="open-public-page"]')).toBeNull();
    expect(
      target.querySelector('[data-action="public-page-preview"]'),
    ).not.toBeNull();

    // Copier le lien : copie de l'URL absolue, toast porté une seule fois.
    action(target, "copy-public-link").click();
    await vi.waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expectedUrl);
    });
    expect(toastStub.success).toHaveBeenCalledTimes(1);
  });
});

describe("TeamDetailModal — dirty/save et champs", () => {
  it("Save désactivé si propre, actif si sale ; update borné aux champs éditables", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ summary: "Avant" })]);
    const { target } = mountModal(OWNER_TEAM);
    await openPublicTab(target);

    const save = action(target, "public-page-save");
    expect(save.disabled).toBe(true);

    setInputValue(
      field<HTMLTextAreaElement>(target, "public-page-summary"),
      "Après",
    );
    expect(save.disabled).toBe(false);
    save.click();

    await vi.waitFor(() => {
      expect(currentFakePb().records("team_pages")[0]?.summary).toBe("Après");
    });
    await vi.waitFor(() => {
      expect(save.disabled).toBe(true);
    });

    const stored = currentFakePb().records("team_pages")[0]!;
    expect(stored.slug).toBe("cantine-du-port");
    expect(stored.team).toBe(TEST_TEAM_ID);
    expect(stored.published).toBe(false);
  });

  it("le sélecteur Région se pose et se persiste", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ region: "corse" })]);
    const { target } = mountModal(OWNER_TEAM);
    await openPublicTab(target);

    const select = field<HTMLSelectElement>(target, "public-page-region");
    expect(select.value).toBe("corse");
    expect(
      [...select.querySelectorAll("option")].filter(
        (option) => option.value !== "",
      ),
    ).toHaveLength(18);

    setSelectValue(select, "nouvelle-aquitaine");
    action(target, "public-page-save").click();

    await vi.waitFor(() => {
      expect(currentFakePb().records("team_pages")[0]?.region).toBe(
        "nouvelle-aquitaine",
      );
    });
  });

  it("l'interrupteur Afficher le formulaire de contact se retire et se persiste", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ contactFormEnabled: true })]);
    const { target } = mountModal(OWNER_TEAM);
    await openPublicTab(target);

    const toggle = field<HTMLInputElement>(
      target,
      "public-page-contact-toggle",
    );
    expect(toggle.checked).toBe(true);

    toggle.click();
    flushSync();
    expect(toggle.checked).toBe(false);

    action(target, "public-page-save").click();

    await vi.waitFor(() => {
      expect(currentFakePb().records("team_pages")[0]?.contactFormEnabled).toBe(
        false,
      );
    });
  });

  it("défaut coché : formulaire de contact activé à la création", async () => {
    const { target } = mountModal(OWNER_TEAM);
    await openPublicTab(target);

    expect(
      field<HTMLInputElement>(target, "public-page-contact-toggle").checked,
    ).toBe(true);
  });
});

describe("TeamDetailModal — validation et bascule Publier/Masquer", () => {
  it("bascule désactivée et message précis : région manquante", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ region: "" })]);
    const { target } = mountModal(OWNER_TEAM);
    await openPublicTab(target);

    const toggle = action(target, "toggle-publish");
    expect(toggle.disabled).toBe(true);
    expect(
      target.querySelector('[data-role="publish-block-reason"]')?.textContent,
    ).toContain("région");
  });

  it("bascule désactivée : contactEmail manquant quand le formulaire est activé", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [
      pageRecord({ contactFormEnabled: true, contactEmail: "" }),
    ]);
    const { target } = mountModal(OWNER_TEAM);
    await openPublicTab(target);

    expect(action(target, "toggle-publish").disabled).toBe(true);
    expect(
      target.querySelector('[data-role="publish-block-reason"]')?.textContent,
    ).toContain("email");
  });

  it("bascule permise quand le formulaire est désactivé, même sans email", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [
      pageRecord({ contactFormEnabled: false, contactEmail: "" }),
    ]);
    const { target } = mountModal(OWNER_TEAM);
    await openPublicTab(target);

    expect(action(target, "toggle-publish").disabled).toBe(false);
  });

  it("bascule désactivée si sale : message Enregistrez vos modifications avant de publier", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const { target } = mountModal(OWNER_TEAM);
    await openPublicTab(target);

    setInputValue(
      field<HTMLTextAreaElement>(target, "public-page-summary"),
      "Modifié non enregistré",
    );

    expect(action(target, "toggle-publish").disabled).toBe(true);
    expect(
      target.querySelector('[data-role="publish-block-reason"]')?.textContent,
    ).toContain("Enregistrez vos modifications avant de publier");
  });

  it("publier : ConfirmModal warning, published passe à vrai, Ouvrir la page apparaît", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ published: false })]);
    const { target } = mountModal(OWNER_TEAM);
    await openPublicTab(target);

    const toggle = action(target, "toggle-publish");
    expect(toggle.textContent).toContain("Publier la page");
    expect(target.querySelector('[data-action="open-public-page"]')).toBeNull();

    toggle.click();
    flushSync();
    getByText(target, "button", "Publier").click();

    await vi.waitFor(() => {
      expect(currentFakePb().records("team_pages")[0]?.published).toBe(true);
    });
    await vi.waitFor(() => {
      expect(action(target, "toggle-publish").textContent).toContain(
        "Masquer la page",
      );
    });
    flushSync();

    const link = target.querySelector<HTMLAnchorElement>(
      '[data-action="open-public-page"]',
    );
    expect(link).not.toBeNull();
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("href")).toBe(
      `${window.location.origin}/cantines/cantine-du-port`,
    );
  });

  it("masquer : ConfirmModal, published retombe à faux et Ouvrir la page disparaît", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ published: true })]);
    const { target } = mountModal(OWNER_TEAM);
    await openPublicTab(target);

    const toggle = action(target, "toggle-publish");
    expect(toggle.textContent).toContain("Masquer la page");
    expect(
      target.querySelector('[data-action="open-public-page"]'),
    ).not.toBeNull();

    toggle.click();
    flushSync();
    getByText(target, "button", "Masquer").click();

    await vi.waitFor(() => {
      expect(currentFakePb().records("team_pages")[0]?.published).toBe(false);
    });
    await vi.waitFor(() => {
      expect(
        target.querySelector('[data-action="open-public-page"]'),
      ).toBeNull();
    });
  });

  it("décocher le formulaire rend le save possible sans email", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [
      pageRecord({ contactFormEnabled: true, contactEmail: "" }),
    ]);
    const { target } = mountModal(OWNER_TEAM);
    await openPublicTab(target);

    const save = action(target, "public-page-save");
    expect(save.disabled).toBe(true);

    field<HTMLInputElement>(target, "public-page-contact-toggle").click();
    flushSync();

    expect(save.disabled).toBe(false);
    save.click();

    await vi.waitFor(() => {
      const stored = currentFakePb().records("team_pages")[0];
      expect(stored?.contactFormEnabled).toBe(false);
      expect(stored?.contactEmail).toBe("");
    });
  });
});

describe("TeamDetailModal — aperçu", () => {
  it("fetch authentifié, iframe sandbox allow-same-origin sans allow-scripts, état enregistré", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord({ summary: "Résumé enregistré" })]);
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(PREVIEW_HTML, { status: 200 }));

    const { target } = mountModal(OWNER_TEAM);
    await openPublicTab(target);

    // Saisie locale non enregistrée : l'aperçu lit l'état enregistré serveur.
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
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("{}", { status: 403 }),
    );

    const { target } = mountModal(OWNER_TEAM);
    await openPublicTab(target);
    action(target, "public-page-preview").click();
    flushSync();

    await vi.waitFor(() => {
      expect(
        target.querySelector('[data-role="preview-error"]'),
      ).not.toBeNull();
    });
    expect(target.querySelector('[data-role="preview-frame"]')).toBeNull();
  });

  it("401 : appelé par le canal auth-refusal, message et aucun srcdoc", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const listener = vi.fn();
    setAuthRefusalListener(listener);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("{}", { status: 401 }),
    );

    const { target } = mountModal(OWNER_TEAM);
    await openPublicTab(target);
    action(target, "public-page-preview").click();
    flushSync();

    await vi.waitFor(() => {
      expect(listener).toHaveBeenCalledTimes(1);
    });
    expect(target.querySelector('[data-role="preview-frame"]')).toBeNull();
    expect(target.querySelector('[data-role="preview-error"]')).not.toBeNull();
  });

  it("rejet réseau : message dans la modale, aucun srcdoc", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new TypeError("Failed to fetch"),
    );

    const { target } = mountModal(OWNER_TEAM);
    await openPublicTab(target);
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

describe("TeamDetailModal — garde de fermeture unique", () => {
  it("état sale de la page publique : fermeture demande confirmation puis ferme", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const { target, onClose } = mountModal(OWNER_TEAM);
    await openPublicTab(target);

    setInputValue(
      field<HTMLTextAreaElement>(target, "public-page-summary"),
      "Saisie non enregistrée",
    );

    getByText(target, "button", "Annuler").click();
    flushSync();

    expect(onClose).not.toHaveBeenCalled();
    expect(
      queryByText(target, "button", "Fermer sans enregistrer"),
    ).not.toBeNull();

    getByText(target, "button", "Continuer l'édition").click();
    flushSync();
    expect(onClose).not.toHaveBeenCalled();

    getByText(target, "button", "Annuler").click();
    flushSync();
    getByText(target, "button", "Fermer sans enregistrer").click();
    flushSync();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("page propre : la fermeture est directe", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const { target, onClose } = mountModal(OWNER_TEAM);
    await openPublicTab(target);

    getByText(target, "button", "Annuler").click();
    flushSync();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(queryByText(target, "button", "Fermer sans enregistrer")).toBeNull();
  });

  it("non-owner sans page : signOut ne laisse aucun état de page en cache", async () => {
    const fake = currentFakePb();
    fake.seed("team_pages", [pageRecord()]);
    const { target } = mountModal(OWNER_TEAM);
    await openPublicTab(target);
    expect(teamPageStore.page(TEST_TEAM_ID)).not.toBeNull();

    signOut();
    teamPageStore.clearIdentity();

    expect(teamPageStore.page(TEST_TEAM_ID)).toBeNull();
    expect(teamPageStore.isLoaded(TEST_TEAM_ID)).toBe(false);
    // La modale reste montée sans erreur.
    expect(modalDialog(target)).not.toBeNull();
  });
});

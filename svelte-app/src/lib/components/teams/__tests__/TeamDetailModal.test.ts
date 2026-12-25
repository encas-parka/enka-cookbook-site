/**
 * @vitest-environment happy-dom
 */

/**
 * TeamDetailModal — détail et gestion d'une équipe (docs/svelte-app-testing.md, W/D).
 *
 * Seam : vraie modale (avec TeamMembersList, TeamFormFields et
 * InviteMembersForm réels) montée en happy-dom ; `teamsStore` fournit la
 * team par id et espionne les écritures, `globalState` fixe l'utilisateur
 * courant.
 *
 * Contrats épinglés :
 *  - owner : onglet Invitations visible, sélecteur de rôle remonté jusqu'au
 *    payload `inviteTeamMember` (emails + role)
 *  - non-owner : pas d'onglet Invitations, pas de crayon de gestion, pas de
 *    bouton Enregistrer dans les paramètres
 *  - non-owner ouvert sur `initialTab="invitations"` : l'onglet effectif est
 *    ramené à Membres
 *  - `isPublic` (dormant en base) et `location` (sans champ PB) absents des
 *    paramètres ; `city` n'est plus portée par `teams` ; l'enregistrement
 *    transmet description
 *  - paramètres : dirty dérivé d'une baseline (save → Enregistrer inactif),
 *    une mise à jour distante ne réinitialise pas la saisie ; vider
 *    description l'efface côté serveur
 *  - fermeture : dirty → confirmation (boutons et croix), propre → directe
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

const navigateMock = vi.hoisted(() => vi.fn());

const teamBorrowersStoreMock = vi.hoisted(() => ({
  setIdentity: vi.fn(),
  ensure: vi.fn(),
  loadBorrowers: vi.fn(),
  settings: vi.fn(() => null),
  borrowers: vi.fn(() => []),
  areBorrowersLoaded: vi.fn(() => false),
  isLoadingBorrowers: vi.fn(() => false),
  borrowersReadError: vi.fn(() => null),
  writeError: null,
  update: vi.fn(),
  rotate: vi.fn(),
  invite: vi.fn(),
  revoke: vi.fn(),
}));

vi.mock("$lib/router", () => ({
  navigate: navigateMock,
  p: (path: string) => path,
}));

vi.mock("$lib/stores/TeamBorrowersStore.svelte", () => ({
  teamBorrowersStore: teamBorrowersStoreMock,
}));

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: teamsStoreMock,
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: globalStateMock,
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import { toastStub } from "$lib/test/toast-stub";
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

/** Source réactive des teams : une mise à jour du mock invalide la dérivation. */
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

function tabLabels(target: HTMLElement): string[] {
  return [...target.querySelectorAll<HTMLElement>('[role="tab"]')].map(
    (tab) => tab.textContent?.trim() ?? "",
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  toastStub.reset();
  globalStateMock.isTeamOwner.mockReturnValue(true);
  navigateMock.mockReset();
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
  teamBorrowersStoreMock.setIdentity.mockReset();
  teamBorrowersStoreMock.ensure.mockReset().mockResolvedValue(undefined);
  teamBorrowersStoreMock.loadBorrowers.mockReset().mockResolvedValue(undefined);
  teamBorrowersStoreMock.settings.mockReset().mockReturnValue(null);
  teamBorrowersStoreMock.borrowers.mockReset().mockReturnValue([]);
  teamBorrowersStoreMock.areBorrowersLoaded.mockReset().mockReturnValue(false);
  teamBorrowersStoreMock.isLoadingBorrowers.mockReset().mockReturnValue(false);
  teamBorrowersStoreMock.borrowersReadError.mockReset().mockReturnValue(null);
  teamBorrowersStoreMock.update.mockReset();
  teamBorrowersStoreMock.rotate.mockReset();
  teamBorrowersStoreMock.invite.mockReset();
  teamBorrowersStoreMock.revoke.mockReset();
});
afterEach(() => cleanupSvelte());

describe("TeamDetailModal — gating owner", () => {
  it("owner : onglets Membres, Invitations et Paramètres, crayon de gestion", () => {
    const { target } = mountModal(OWNER_TEAM);

    expect(tabLabels(target).join(" ")).toContain("Invitations");
    expect(tabLabels(target).join(" ")).toContain("Paramètres");
    expect(tabLabels(target).join(" ")).not.toContain("Page publique");
    expect(
      target.querySelectorAll('button[aria-label="Gérer ce membre"]'),
    ).toHaveLength(1);
  });

  it("non-owner : pas d'onglet Invitations, pas de crayon, pas d'Enregistrer", () => {
    const { target } = mountModal(MEMBER_TEAM);

    expect(tabLabels(target).join(" ")).not.toContain("Invitations");
    expect(
      target.querySelectorAll('button[aria-label="Gérer ce membre"]'),
    ).toHaveLength(0);

    getByText(target, "button", "Paramètres").click();
    flushSync();

    expect(queryByText(target, "button", "Enregistrer")).toBeNull();
    expect(target.querySelector('input[type="checkbox"]')).toBeNull();
    expect(target.textContent?.toLowerCase()).not.toContain("public");

    // Les champs restent visibles mais verrouillés pour un non-owner.
    const name = target.querySelector<HTMLInputElement>(
      'input[placeholder="Ex: Équipe Marketing"]',
    );
    const description = target.querySelector<HTMLTextAreaElement>("textarea");
    if (!name || !description) {
      throw new Error("Champs paramètres introuvables");
    }
    expect(name.disabled).toBe(true);
    expect(description.disabled).toBe(true);
    expect(target.querySelector('input[placeholder="Ex: Paris"]')).toBeNull();
    expect(
      target.querySelector('[data-action="configure-public-page"]'),
    ).toBeNull();
  });

  it("non-owner ouvert sur l'onglet Invitations : ramené à Membres", () => {
    const { target } = mountModal(MEMBER_TEAM, "invitations");

    expect(target.textContent).not.toContain("Inviter de nouveaux membres");
    const active = target.querySelector<HTMLElement>('[role="tab"].tab-active');
    expect(active?.textContent).toContain("Membres");
  });

  it("initialTab public-page n'existe plus : repli sur Membres", () => {
    const { target } = mountModal(OWNER_TEAM, "public-page");

    const active = target.querySelector<HTMLElement>('[role="tab"].tab-active');
    expect(active?.textContent).toContain("Membres");
    expect(
      target.querySelector('[data-role="public-page-summary"]'),
    ).toBeNull();
  });
});

describe("TeamDetailModal — paramètres", () => {
  it("enregistre les champs modifiés, sans location ni ville", async () => {
    const team = makeTeam({
      members: [ME_OWNER, MARION],
      description: "La brigade",
    });
    const { target } = mountModal(team);

    getByText(target, "button", "Paramètres").click();
    flushSync();

    const description = target.querySelector<HTMLTextAreaElement>("textarea");
    if (!description) throw new Error("Zone description introuvable");
    setInputValue(description, "Nouvelle brigade");

    expect(target.querySelector('input[placeholder="Ex: Paris"]')).toBeNull();
    expect(target.textContent).not.toContain("Département");

    getByText(target, "button", "Enregistrer").click();

    await vi.waitFor(() => {
      expect(teamsStoreMock.updateTeam).toHaveBeenCalledWith(
        TEST_TEAM_ID,
        undefined,
        { description: "Nouvelle brigade" },
      );
    });
  });

  it("après un save, le bouton Enregistrer redevient inactif", async () => {
    const team = makeTeam({
      members: [ME_OWNER, MARION],
      description: "La brigade",
    });
    teamsStoreMock.updateTeam.mockImplementation(
      async (
        id: string,
        name: string | undefined,
        prefs: { description?: string } | undefined,
      ) => {
        const current = teamsById.get(id);
        if (!current) return;
        teamsById.set(id, {
          ...current,
          name: name ?? current.name,
          description: prefs?.description ?? current.description,
        });
      },
    );
    const { target } = mountModal(team);

    getByText(target, "button", "Paramètres").click();
    flushSync();

    const description = target.querySelector<HTMLTextAreaElement>("textarea");
    if (!description) throw new Error("Zone description introuvable");
    setInputValue(description, "Nouvelle brigade");

    const save = getByText(
      target,
      "button",
      "Enregistrer",
    ) as HTMLButtonElement;
    expect(save.disabled).toBe(false);

    save.click();
    await vi.waitFor(() => {
      expect(teamsStoreMock.updateTeam).toHaveBeenCalled();
    });
    await vi.waitFor(() => {
      expect(target.querySelector(".bg-warning")).toBeNull();
    });

    expect(save.disabled).toBe(true);
  });

  it("n'envoie pas les champs non modifiés (mise à jour distante préservée)", async () => {
    const team = makeTeam({
      members: [ME_OWNER, MARION],
      description: "La brigade",
    });
    const { target } = mountModal(team);

    getByText(target, "button", "Paramètres").click();
    flushSync();

    const description = target.querySelector<HTMLTextAreaElement>("textarea");
    if (!description) throw new Error("Zone description introuvable");

    // B change la description pendant que A édite le nom.
    teamsById.set(
      TEST_TEAM_ID,
      makeTeam({
        members: [ME_OWNER, MARION],
        description: "MAJ distante",
      }),
    );
    flushSync();

    const name = target.querySelector<HTMLInputElement>(
      'input[placeholder="Ex: Équipe Marketing"]',
    );
    if (!name) throw new Error("Champ nom introuvable");
    setInputValue(name, "Nouveau nom");

    getByText(target, "button", "Enregistrer").click();

    await vi.waitFor(() => {
      expect(teamsStoreMock.updateTeam).toHaveBeenCalledWith(
        TEST_TEAM_ID,
        "Nouveau nom",
        {},
      );
    });
    // Les champs non envoyés sont relus depuis l'état persisté : la valeur
    // distante n'a pas été écrasée par la valeur d'ouverture.
    await vi.waitFor(() => {
      expect(description.value).toBe("MAJ distante");
    });
  });

  it("une mise à jour de la team pendant la saisie ne réinitialise pas le formulaire", () => {
    const { target } = mountModal(OWNER_TEAM);

    getByText(target, "button", "Paramètres").click();
    flushSync();

    const description = target.querySelector<HTMLTextAreaElement>("textarea");
    if (!description) throw new Error("Zone description introuvable");
    setInputValue(description, "Saisie en cours");

    // SSE / fetchTeam : la team est remplacée sous le formulaire.
    teamsById.set(
      TEST_TEAM_ID,
      makeTeam({
        members: [ME_OWNER, MARION],
        description: "MAJ distante",
      }),
    );
    flushSync();

    expect(description.value).toBe("Saisie en cours");
    const save = getByText(
      target,
      "button",
      "Enregistrer",
    ) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
  });

  it("vider la description l'efface côté serveur", async () => {
    const team = makeTeam({
      members: [ME_OWNER, MARION],
      description: "La brigade",
    });
    const { target } = mountModal(team);

    getByText(target, "button", "Paramètres").click();
    flushSync();

    const description = target.querySelector<HTMLTextAreaElement>("textarea");
    if (!description) throw new Error("Champ description introuvable");
    setInputValue(description, "");

    getByText(target, "button", "Enregistrer").click();

    await vi.waitFor(() => {
      expect(teamsStoreMock.updateTeam).toHaveBeenCalledWith(
        TEST_TEAM_ID,
        undefined,
        { description: "" },
      );
    });
  });

  it("Configurer la page publique ferme le modal puis navigue", () => {
    const { target, onClose } = mountModal(OWNER_TEAM);

    getByText(target, "button", "Paramètres").click();
    flushSync();

    getByText(target, "button", "Configurer la page publique").click();
    flushSync();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(navigateMock).toHaveBeenCalledWith(
      `/dashboard/teams/${TEST_TEAM_ID}/page-publique`,
    );
  });

  it("Configurer la page publique est désactivé si les paramètres sont sales", () => {
    const { target, onClose } = mountModal(OWNER_TEAM);

    getByText(target, "button", "Paramètres").click();
    flushSync();

    const description = target.querySelector<HTMLTextAreaElement>("textarea");
    if (!description) throw new Error("Zone description introuvable");
    setInputValue(description, "Saisie non enregistrée");

    const button = target.querySelector<HTMLButtonElement>(
      '[data-action="configure-public-page"]',
    );
    if (!button)
      throw new Error("Bouton Configurer la page publique introuvable");
    expect(button.disabled).toBe(true);

    button.click();
    flushSync();

    expect(onClose).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });
});

describe("TeamDetailModal — fermeture", () => {
  it("fermeture propre : ferme sans confirmation", () => {
    const { target, onClose } = mountModal(OWNER_TEAM);

    getByText(target, "button", "Paramètres").click();
    flushSync();

    getByText(target, "button", "Annuler").click();
    flushSync();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(queryByText(target, "button", "Fermer sans enregistrer")).toBeNull();
  });

  it("fermeture avec dirty : confirmation, annulation puis confirmation", () => {
    const { target, onClose } = mountModal(OWNER_TEAM);

    getByText(target, "button", "Paramètres").click();
    flushSync();

    const description = target.querySelector<HTMLTextAreaElement>("textarea");
    if (!description) throw new Error("Zone description introuvable");
    setInputValue(description, "Saisie non enregistrée");

    getByText(target, "button", "Annuler").click();
    flushSync();

    expect(onClose).not.toHaveBeenCalled();
    getByText(target, "button", "Continuer l'édition").click();
    flushSync();
    expect(onClose).not.toHaveBeenCalled();
    expect(queryByText(target, "button", "Fermer sans enregistrer")).toBeNull();

    getByText(target, "button", "Annuler").click();
    flushSync();
    getByText(target, "button", "Fermer sans enregistrer").click();
    flushSync();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("la croix du header passe aussi par le garde", () => {
    const { target, onClose } = mountModal(OWNER_TEAM);

    getByText(target, "button", "Paramètres").click();
    flushSync();

    const description = target.querySelector<HTMLTextAreaElement>("textarea");
    if (!description) throw new Error("Zone description introuvable");
    setInputValue(description, "Saisie non enregistrée");

    const close = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Retour"]',
    );
    if (!close) throw new Error("Croix du header introuvable");
    close.click();
    flushSync();

    expect(onClose).not.toHaveBeenCalled();
    expect(
      queryByText(target, "button", "Fermer sans enregistrer"),
    ).not.toBeNull();
  });
});

describe("TeamDetailModal — onglet Emprunteurs (owner seul)", () => {
  it("owner : onglet Emprunteurs visible et ouvre le panneau avec ensure + liste", async () => {
    const { target } = mountModal(OWNER_TEAM);

    expect(tabLabels(target).join(" ")).toContain("Emprunteurs");

    getByText(target, "button", "Emprunteurs").click();
    flushSync();

    expect(
      target.querySelector('[data-section="team-borrowers"]'),
    ).not.toBeNull();
    expect(
      target.querySelector('[data-action="borrower-invite-submit"]'),
    ).not.toBeNull();
    await vi.waitFor(() => {
      expect(teamBorrowersStoreMock.ensure).toHaveBeenCalledWith(TEST_TEAM_ID);
      expect(teamBorrowersStoreMock.loadBorrowers).toHaveBeenCalledWith(
        TEST_TEAM_ID,
      );
    });
  });

  it("non-owner : pas d'onglet Emprunteurs", () => {
    const { target } = mountModal(MEMBER_TEAM);

    expect(tabLabels(target).join(" ")).not.toContain("Emprunteurs");
  });

  it("non-owner ouvert sur initialTab borrowers : ramené à Membres, panneau absent", () => {
    const { target } = mountModal(MEMBER_TEAM, "borrowers");

    expect(target.querySelector('[data-section="team-borrowers"]')).toBeNull();
    expect(
      target.querySelector('[data-action="borrower-invite-submit"]'),
    ).toBeNull();
    const active = target.querySelector<HTMLElement>('[role="tab"].tab-active');
    expect(active?.textContent).toContain("Membres");
  });
});

describe("TeamDetailModal — invitations", () => {
  it("le rôle choisi est transmis à inviteTeamMember avec les emails", async () => {
    const { target } = mountModal(OWNER_TEAM);

    getByText(target, "button", "Invitations").click();
    flushSync();

    const select = target.querySelector<HTMLSelectElement>("select");
    if (!select) throw new Error("Sélecteur de rôle introuvable");
    setSelectValue(select, "owner");

    const emailInput = target.querySelector<HTMLInputElement>(
      'input[type="email"]',
    );
    if (!emailInput) throw new Error("Champ email introuvable");
    setInputValue(emailInput, "marion@example.test");
    getByText(target, "button", "Ajouter").click();
    flushSync();

    getByText(target, "button", "Envoyer 1 invitation").click();

    await vi.waitFor(() => {
      expect(teamsStoreMock.inviteTeamMember).toHaveBeenCalledWith(
        TEST_TEAM_ID,
        { emails: ["marion@example.test"], role: "owner" },
        undefined,
      );
    });
  });
});

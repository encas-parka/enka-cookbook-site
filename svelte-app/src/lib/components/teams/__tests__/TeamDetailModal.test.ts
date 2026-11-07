/**
 * @vitest-environment jsdom
 */

/**
 * TeamDetailModal — détail et gestion d'une équipe (ADR 0004, W/D).
 *
 * Seam : vraie modale (avec TeamMembersList, TeamFormFields et
 * InviteMembersForm réels) montée en jsdom ; `nativeTeamsStore` fournit la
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
 *    paramètres ; l'enregistrement transmet description/ville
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

vi.mock("$lib/stores/NativeTeamsStore.svelte", () => ({
  nativeTeamsStore: teamsStoreMock,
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

function mountModal(
  team: EnrichedNativeTeam = OWNER_TEAM,
  initialTab?: string,
) {
  teamsStoreMock.getTeamById.mockReturnValue(team);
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
  for (const fn of Object.values(teamsStoreMock)) fn.mockClear();
  teamsStoreMock.getTeamById.mockReturnValue(OWNER_TEAM);
});
afterEach(() => cleanupSvelte());

describe("TeamDetailModal — gating owner", () => {
  it("owner : onglets Membres, Invitations et Paramètres, crayon de gestion", () => {
    const { target } = mountModal(OWNER_TEAM);

    expect(tabLabels(target).join(" ")).toContain("Invitations");
    expect(tabLabels(target).join(" ")).toContain("Paramètres");
    expect(
      target.querySelectorAll('button[title="Gérer ce membre"]'),
    ).toHaveLength(1);
  });

  it("non-owner : pas d'onglet Invitations, pas de crayon, pas d'Enregistrer", () => {
    const { target } = mountModal(MEMBER_TEAM);

    expect(tabLabels(target).join(" ")).not.toContain("Invitations");
    expect(
      target.querySelectorAll('button[title="Gérer ce membre"]'),
    ).toHaveLength(0);

    getByText(target, "button", "Paramètres").click();
    flushSync();

    expect(queryByText(target, "button", "Enregistrer")).toBeNull();
    expect(target.querySelector('input[type="checkbox"]')).toBeNull();
    expect(target.textContent?.toLowerCase()).not.toContain("public");
  });

  it("non-owner ouvert sur l'onglet Invitations : ramené à Membres", () => {
    const { target } = mountModal(MEMBER_TEAM, "invitations");

    expect(target.textContent).not.toContain("Inviter de nouveaux membres");
    const active = target.querySelector<HTMLElement>('[role="tab"].tab-active');
    expect(active?.textContent).toContain("Membres");
  });
});

describe("TeamDetailModal — paramètres", () => {
  it("enregistre description et ville, sans location", async () => {
    const team = makeTeam({
      members: [ME_OWNER, MARION],
      description: "La brigade",
      city: "Lyon",
    });
    const { target } = mountModal(team);

    getByText(target, "button", "Paramètres").click();
    flushSync();

    const description = target.querySelector<HTMLTextAreaElement>("textarea");
    if (!description) throw new Error("Zone description introuvable");
    setInputValue(description, "Nouvelle brigade");

    expect(
      target.querySelector('input[placeholder="Ex: Paris"]'),
    ).not.toBeNull();
    expect(target.textContent).not.toContain("Département");

    getByText(target, "button", "Enregistrer").click();

    await vi.waitFor(() => {
      expect(teamsStoreMock.updateTeam).toHaveBeenCalledWith(
        TEST_TEAM_ID,
        "Team One",
        { description: "Nouvelle brigade", city: "Lyon" },
      );
    });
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

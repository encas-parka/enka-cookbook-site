/**
 * @vitest-environment happy-dom
 */

/**
 * TeamCard — la carte d'une équipe (docs/svelte-app-testing.md, D + W légère).
 *
 * Seam : vrai composant monté en happy-dom sur un team fixture ;
 * `teamsStore` est espionné (retrait de membre) et `globalState`
 * fixe l'utilisateur courant.
 *
 * Contrats épinglés :
 *  - nom, description, compte des membres
 *  - clic carte → onClick(team.id)
 *  - « Quitter » réservé au membre courant non-propriétaire : leaveTeam
 *    appelé sans propager le clic à la carte
 */

const teamsStoreMock = vi.hoisted(() => ({
  leaveTeam: vi.fn(() => Promise.resolve()),
  removeMember: vi.fn(() => Promise.resolve()),
}));

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: teamsStoreMock,
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "t12user00000001",
    userName: "Test User",
    isAuthenticated: true,
    isTeamOwner: vi.fn(() => true),
    isMobile: false,
  },
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import TeamCard from "../TeamCard.svelte";
import { mountSvelte, cleanupSvelte, getByText } from "$lib/test/mount-svelte";
import {
  makeTeam,
  makeTeamMember,
  TEST_TEAM_ID,
  TEST_USER_ID,
  TEST_MEMBER_ID,
} from "$lib/stores/__tests__/harness/fixtures";

const ME = makeTeamMember({
  id: TEST_MEMBER_ID,
  userId: TEST_USER_ID,
  name: "Test User",
  roles: ["member"],
});
const MARION = makeTeamMember({
  id: "t12member000002",
  userId: "t12user00000002",
  name: "Marion",
  userEmail: "marion@example.test",
  roles: ["member"],
});

function mountCard(team = makeTeam({ members: [ME, MARION] })) {
  const onClick = vi.fn();
  const target = mountSvelte(TeamCard, {
    team,
    teamId: TEST_TEAM_ID,
    onClick,
  });
  return { target, onClick };
}

/** Le compteur de membres de la carte, isolé du reste du texte. */
function memberCount(target: HTMLElement): string {
  return (
    target.querySelector('[data-count="members"]')?.textContent?.trim() ?? ""
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  teamsStoreMock.leaveTeam.mockClear();
  teamsStoreMock.removeMember.mockClear();
});
afterEach(() => cleanupSvelte());

describe("TeamCard", () => {
  it("rend nom, description et le compte des membres", () => {
    const { target } = mountCard(
      makeTeam({
        members: [ME, MARION],
        description: "Les marmitons",
      }),
    );

    expect(target.textContent).toContain("Team One");
    expect(target.textContent).toContain("Les marmitons");
    expect(memberCount(target)).toMatch(/^2\b/);
  });

  it("un seul membre : le compte affiche 1", () => {
    const { target } = mountCard(makeTeam({ members: [ME] }));

    expect(memberCount(target)).toMatch(/^1\b/);
  });

  it("le clic carte remonte team.id", () => {
    const { target, onClick } = mountCard();

    target.querySelector<HTMLElement>('[role="button"]')?.click();

    expect(onClick).toHaveBeenCalledWith(TEST_TEAM_ID);
  });

  it("« Quitter » (membre non-propriétaire) part via leaveTeam sans propager le clic", async () => {
    const { target, onClick } = mountCard(makeTeam({ members: [ME, MARION] }));

    const leave = target.querySelector<HTMLButtonElement>(
      'button[title="Quitter l\'équipe"]',
    );
    if (!leave) throw new Error("Bouton Quitter introuvable");
    leave.click();
    await vi.waitFor(() => {
      expect(teamsStoreMock.leaveTeam).toHaveBeenCalledWith(TEST_TEAM_ID);
    });
    expect(teamsStoreMock.removeMember).not.toHaveBeenCalled();
    expect(onClick).not.toHaveBeenCalled();
  });

  it("propriétaire : pas de bouton Quitter", () => {
    const ownerTeam = makeTeam({
      members: [
        makeTeamMember({
          id: TEST_MEMBER_ID,
          userId: TEST_USER_ID,
          roles: ["owner"],
        }),
      ],
    });
    const { target } = mountCard(ownerTeam);

    expect(
      target.querySelector('button[title="Quitter l\'équipe"]'),
    ).toBeNull();
    expect(teamsStoreMock.leaveTeam).not.toHaveBeenCalled();
    expect(teamsStoreMock.removeMember).not.toHaveBeenCalled();
  });
});

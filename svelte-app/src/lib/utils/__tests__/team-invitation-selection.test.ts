import { describe, expect, it } from "vitest";
import {
  getInvitableMembers,
  getPickerTeams,
  isMemberAlreadyInvited,
  isTeamFullySelected,
  teamMemberUserIds,
  type InvitationEvent,
  type InvitationTeam,
  type InvitationTeamMember,
} from "$lib/utils/team-invitation-selection";

const member = (userId: string, userEmail = ""): InvitationTeamMember => ({
  userId,
  userEmail,
});

const makeTeam = (
  id: string,
  members: InvitationTeamMember[],
): InvitationTeam => ({ id, members });

const TEAM_A = makeTeam("team-a", [member("u1"), member("u2")]);
const TEAM_B = makeTeam("team-b", [member("u3")]);
const TEAMS = [TEAM_A, TEAM_B];

const BY_ID = new Map(TEAMS.map((team) => [team.id, team]));
const getTeamById = (teamId: string) => BY_ID.get(teamId);

describe("team-invitation-selection", () => {
  describe("getPickerTeams", () => {
    it("exclut une équipe déjà invitée par id (event.teams porte des ids, pas des noms)", () => {
      const event: InvitationEvent = { teams: ["team-a"] };

      expect(getPickerTeams(TEAMS, event, [], getTeamById).map((t) => t.id)) //
        .toEqual(["team-b"]);
    });

    it("exclut une équipe dont tous les membres sont déjà couverts", () => {
      const event: InvitationEvent = { guestUsers: ["u3"] };

      expect(getPickerTeams(TEAMS, event, [], getTeamById).map((t) => t.id)) //
        .toEqual(["team-a"]);
    });

    it("retourne une liste vide sans événement", () => {
      expect(getPickerTeams(TEAMS, null, [], getTeamById)).toEqual([]);
    });
  });

  describe("isMemberAlreadyInvited", () => {
    it("reconnaît un membre d'une équipe invitée par id", () => {
      const event: InvitationEvent = { teams: ["team-a"] };

      expect(isMemberAlreadyInvited(member("u1"), event, [], getTeamById)).toBe(
        true,
      );
    });

    it("reconnaît un invité individuel dans guestUsers", () => {
      const event: InvitationEvent = { guestUsers: ["u2"] };

      expect(isMemberAlreadyInvited(member("u2"), event, [], getTeamById)).toBe(
        true,
      );
    });

    it("reconnaît un contributeur par id", () => {
      expect(
        isMemberAlreadyInvited(member("u3"), {}, [{ id: "u3" }], getTeamById),
      ).toBe(true);
    });

    it("reconnaît un contributeur legacy par email, insensible à la casse", () => {
      expect(
        isMemberAlreadyInvited(
          member("u4", "marion@example.test"),
          {},
          [{ id: "temp-id", email: "Marion@Example.Test" }],
          getTeamById,
        ),
      ).toBe(true);
    });

    it("ne dépend pas de userEmail pour un membre non couvert", () => {
      expect(
        isMemberAlreadyInvited(member("u9", ""), {}, [], getTeamById),
      ).toBe(false);
    });
  });

  describe("getInvitableMembers", () => {
    it("filtre les membres déjà couverts par un grant", () => {
      const event: InvitationEvent = { guestUsers: ["u1"] };

      expect(
        getInvitableMembers(TEAM_A, event, [], getTeamById).map(
          (m) => m.userId,
        ),
      ).toEqual(["u2"]);
    });
  });

  describe("teamMemberUserIds", () => {
    it("déduplique les membres présents dans plusieurs équipes", () => {
      const shared = makeTeam("team-c", [member("u1"), member("u4")]);
      const byId = new Map([...TEAMS, shared].map((team) => [team.id, team]));

      expect(
        teamMemberUserIds(
          ["team-a", "team-c"],
          (id) => byId.get(id),
          undefined,
        ),
      ).toEqual(["u1", "u2", "u4"]);
    });

    it("exclut l'utilisateur courant", () => {
      expect(teamMemberUserIds(["team-a"], getTeamById, "u2")).toEqual(["u1"]);
    });

    it("ignore une équipe inconnue du store", () => {
      expect(
        teamMemberUserIds(["team-inconnue", "team-b"], getTeamById, null),
      ).toEqual(["u3"]);
    });
  });

  describe("isTeamFullySelected", () => {
    it("raisonne sur les userIds, pas sur les emails", () => {
      const event: InvitationEvent = {};

      expect(isTeamFullySelected(TEAM_A, event, [], ["u1"], getTeamById)).toBe(
        false,
      );
      expect(
        isTeamFullySelected(TEAM_A, event, [], ["u1", "u2"], getTeamById),
      ).toBe(true);
    });
  });
});

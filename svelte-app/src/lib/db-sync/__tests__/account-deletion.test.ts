/**
 * Décision de suppression d'un compte — logique pure partagée avec le JSVM
 * (`pocketbase/pb_hooks/lib/account-deletion.js`).
 *
 * Le test importe le module réel chargé par `require()` dans le handler :
 * pas de copie TS, le test et le serveur tranchent avec le même code.
 * `ACTIVE_STATUSES` est lu dans `lib/materiel-delete-guard.js`, comme le fait
 * le handler : le module de décision ne le charge pas lui-même (un require
 * relatif échoue sous Vitest, projet `type: module`).
 */

import { describe, it, expect } from "vitest";

import * as account from "../../../../../pocketbase/pb_hooks/lib/account-deletion.js";
import * as guard from "../../../../../pocketbase/pb_hooks/lib/materiel-delete-guard.js";

const USER_ID = "usr_deleted_001";
const OTHER_USER_ID = "usr_other_0001";

const ACTIVE_STATUSES = (guard as unknown as { ACTIVE_STATUSES: string[] })
  .ACTIVE_STATUSES;

interface LoanFact {
  id: string;
  status: string | null;
  responsibleId: string;
  borrowerUser: string;
  eventName: string;
  responsibleName: string;
}

interface TeamFact {
  id: string;
  name: string;
  owners: string[];
  members: string[];
}

interface Blocker {
  kind: string;
  id: string;
  label: string;
}

type Decision =
  | { action: "refuse"; blockers: Blocker[]; teamDeletes: string[] }
  | {
      action: "proceed";
      teamDeletes: string[];
      teamUpdates: Array<{ id: string; owners: string[]; members: string[] }>;
    };

/** Décision tranchée avec les statuts actifs réels du serveur. */
function decide(
  loans: LoanFact[] = [],
  teams: TeamFact[] = [],
  options: { activeStatuses?: string[]; userId?: string } = {},
): Decision {
  return (
    account as unknown as {
      decideAccountDeletion: (input: {
        userId: string;
        loans: LoanFact[];
        teams: TeamFact[];
        activeStatuses: string[];
      }) => Decision;
    }
  ).decideAccountDeletion({
    userId: options.userId ?? USER_ID,
    loans,
    teams,
    activeStatuses: options.activeStatuses ?? ACTIVE_STATUSES,
  });
}

function loan(overrides: Partial<LoanFact> = {}): LoanFact {
  return {
    id: "loan00000000001",
    status: "asked",
    responsibleId: USER_ID,
    borrowerUser: "",
    eventName: "Anniversaire de Marion",
    responsibleName: "Ghald",
    ...overrides,
  };
}

function team(overrides: Partial<TeamFact> = {}): TeamFact {
  return {
    id: "team00000000001",
    name: "Les Copains",
    owners: [USER_ID],
    members: [USER_ID, OTHER_USER_ID],
    ...overrides,
  };
}

describe("decideAccountDeletion — prêt actif", () => {
  it("refuse un prêt `asked` dont le compte est responsable", () => {
    expect(decide([loan()])).toEqual({
      action: "refuse",
      teamDeletes: [],
      blockers: [
        {
          kind: "active_loan",
          id: "loan00000000001",
          label: "Anniversaire de Marion",
        },
      ],
    });
  });

  it("refuse aussi quand seul `borrowerUser` porte le compte", () => {
    expect(
      decide([loan({ responsibleId: OTHER_USER_ID, borrowerUser: USER_ID })]),
    ).toEqual({
      action: "refuse",
      teamDeletes: [],
      blockers: [
        {
          kind: "active_loan",
          id: "loan00000000001",
          label: "Anniversaire de Marion",
        },
      ],
    });
  });

  it("refuse un prêt `accepted` hérité où `borrowerUser` est vide", () => {
    // Lignes issues de l'import : seul `responsibleId` porte le compte.
    expect(
      decide([
        loan({
          status: "accepted",
          responsibleId: USER_ID,
          borrowerUser: "",
          eventName: "",
          responsibleName: "Ghald",
        }),
      ]),
    ).toEqual({
      action: "refuse",
      teamDeletes: [],
      blockers: [
        { kind: "active_loan", id: "loan00000000001", label: "Ghald" },
      ],
    });
  });

  it("replie le libellé sur l'id quand ni événement ni responsable n'existent", () => {
    expect(decide([loan({ eventName: "", responsibleName: "" })])).toEqual({
      action: "refuse",
      teamDeletes: [],
      blockers: [
        {
          kind: "active_loan",
          id: "loan00000000001",
          label: "loan00000000001",
        },
      ],
    });
  });

  for (const status of [
    "completed",
    "refused",
    "canceled",
    "returned",
    "archived",
  ] as const) {
    it(`laisse passer un prêt ${status}`, () => {
      expect(decide([loan({ status })])).toEqual({
        action: "proceed",
        teamDeletes: [],
        teamUpdates: [],
      });
    });
  }

  it("ignore un prêt sans statut connu", () => {
    expect(decide([loan({ status: null })]).action).toBe("proceed");
    expect(decide([loan({ status: "unexpected" })]).action).toBe("proceed");
  });

  it("ignore un prêt actif qui ne porte pas le compte", () => {
    expect(
      decide([
        loan({ responsibleId: OTHER_USER_ID, borrowerUser: OTHER_USER_ID }),
      ]).action,
    ).toBe("proceed");
  });

  it("le statut actif vient de ACTIVE_STATUSES, pas d'une valeur en dur", () => {
    // Contrat d'injection : avec un tableau vide, aucun statut ne bloque.
    expect(decide([loan()], [], { activeStatuses: [] }).action).toBe("proceed");
    expect(
      decide([loan({ status: "returned" })], [], {
        activeStatuses: ["returned"],
      }).action,
    ).toBe("refuse");
  });

  it("refuse de trancher sans ACTIVE_STATUSES", () => {
    expect(() =>
      (
        account as unknown as {
          decideAccountDeletion: (input: Record<string, unknown>) => Decision;
        }
      ).decideAccountDeletion({
        userId: USER_ID,
        loans: [],
        teams: [],
      }),
    ).toThrow(/activeStatuses/);
  });
});

describe("decideAccountDeletion — équipes", () => {
  it("refuse un dernier owner sans successeur (autres membres restants)", () => {
    expect(decide([], [team()])).toEqual({
      action: "refuse",
      teamDeletes: [],
      blockers: [
        {
          kind: "team_without_successor",
          id: "team00000000001",
          label: "Les Copains",
        },
      ],
    });
  });

  it("supprime l'équipe dont le compte est le seul membre et seul owner", () => {
    expect(decide([], [team({ members: [USER_ID] })])).toEqual({
      action: "proceed",
      teamDeletes: ["team00000000001"],
      teamUpdates: [],
    });
  });

  it("re-sauve une équipe où le compte n'est qu'un owner parmi d'autres", () => {
    expect(
      decide(
        [],
        [
          team({
            owners: [USER_ID, OTHER_USER_ID],
            members: [USER_ID, OTHER_USER_ID],
          }),
        ],
      ),
    ).toEqual({
      action: "proceed",
      teamDeletes: [],
      teamUpdates: [
        {
          id: "team00000000001",
          owners: [OTHER_USER_ID],
          members: [OTHER_USER_ID],
        },
      ],
    });
  });

  it("re-sauve une équipe où le compte n'est qu'un membre simple", () => {
    expect(
      decide(
        [],
        [
          team({
            owners: [OTHER_USER_ID],
            members: [USER_ID, OTHER_USER_ID],
          }),
        ],
      ),
    ).toEqual({
      action: "proceed",
      teamDeletes: [],
      teamUpdates: [
        {
          id: "team00000000001",
          owners: [OTHER_USER_ID],
          members: [OTHER_USER_ID],
        },
      ],
    });
  });

  it("supprime l'équipe quand le compte est le seul membre non-owner", () => {
    expect(decide([], [team({ owners: [], members: [USER_ID] })])).toEqual({
      action: "proceed",
      teamDeletes: ["team00000000001"],
      teamUpdates: [],
    });
  });

  it("ne touche pas une équipe qui ne porte pas le compte (hook idempotent)", () => {
    expect(
      decide(
        [],
        [
          team({
            owners: [OTHER_USER_ID],
            members: [OTHER_USER_ID],
          }),
        ],
      ),
    ).toEqual({
      action: "proceed",
      teamDeletes: [],
      teamUpdates: [],
    });
  });

  it("ne mute pas les faits reçus", () => {
    const fact = team({
      owners: [USER_ID, OTHER_USER_ID],
      members: [USER_ID, OTHER_USER_ID],
    });
    decide([], [fact]);
    expect(fact.owners).toEqual([USER_ID, OTHER_USER_ID]);
    expect(fact.members).toEqual([USER_ID, OTHER_USER_ID]);
  });
});

describe("decideAccountDeletion — combinaisons", () => {
  it("retourne un compte sans référence : proceed vide", () => {
    expect(decide()).toEqual({
      action: "proceed",
      teamDeletes: [],
      teamUpdates: [],
    });
  });

  it("accumule les bloqueurs (prêts puis équipes) et n'applique rien", () => {
    const decision = decide(
      [loan(), loan({ id: "loan00000000002", eventName: "Marché" })],
      [team({ id: "team00000000002", name: "Les Copains" })],
    );
    expect(decision).toEqual({
      action: "refuse",
      teamDeletes: [],
      blockers: [
        {
          kind: "active_loan",
          id: "loan00000000001",
          label: "Anniversaire de Marion",
        },
        { kind: "active_loan", id: "loan00000000002", label: "Marché" },
        {
          kind: "team_without_successor",
          id: "team00000000002",
          label: "Les Copains",
        },
      ],
    });
  });

  it("un bloqueur d'équipe prime sur les autres suppressions", () => {
    const decision = decide(
      [],
      [
        team({ id: "team00000000001", name: "Bloquante" }),
        team({ id: "team00000000002", name: "Solo", members: [USER_ID] }),
      ],
    );
    expect(decision).toEqual({
      action: "refuse",
      teamDeletes: ["team00000000002"],
      blockers: [
        {
          kind: "team_without_successor",
          id: "team00000000001",
          label: "Bloquante",
        },
      ],
    });
  });
});

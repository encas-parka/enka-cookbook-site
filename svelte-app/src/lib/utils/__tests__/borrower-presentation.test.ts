/**
 * Présentation emprunteur — helpers purs partagés par l'onglet « Emprunteurs »
 * et l'Espace emprunteur.
 */

import { describe, it, expect } from "vitest";
import {
  formatDay,
  lineDates,
  loanItemsLabel,
  loanPhaseLabel,
  lineName,
  outcomeBadgeClass,
  outcomeLabel,
  sourceLabel,
} from "../borrower-presentation";
import type { BorrowerLine } from "$lib/services/pb-borrowers-owner";

function line(overrides: Partial<BorrowerLine> = {}): BorrowerLine {
  return {
    id: "line00000000001",
    team: "team00000000001",
    userName: "",
    user: "user00000000001",
    status: "active",
    source: "link",
    invitedBy: "",
    revokedAt: "",
    revokedBy: "",
    created: "2026-12-24 09:00:00.000Z",
    updated: "2026-12-24 09:00:00.000Z",
    ...overrides,
  };
}

/** Journée de référence locale : 25 décembre 2026, midi. */
const NOW = new Date(2026, 11, 25, 12, 0, 0);

function loan(
  overrides: {
    id?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
    expectedReturnDate?: string;
    returnedAt?: string;
    materiels?: Array<{
      materielId: string;
      materielName: string;
      quantity: number;
      lostQuantity: number;
      brokenQuantity: number;
    }>;
  } = {},
) {
  return {
    id: "loan00000000001",
    status: "accepted",
    startDate: "2026-12-28 00:00:00.000Z",
    endDate: "2026-12-30 00:00:00.000Z",
    expectedReturnDate: "",
    returnedAt: "",
    materiels: [],
    ...overrides,
  };
}

describe("borrower-presentation — lignes et sources", () => {
  it("lineName : nom du compte quand l'expand le fournit, repli sur l'identifiant", () => {
    expect(lineName(line({ userName: "Marion Dupont" }))).toBe("Marion Dupont");
    expect(lineName(line({ userName: "" }))).toBe("user00000000001");
  });

  it("formatDay : date PocketBase avec espace, chaîne libre rendue telle quelle", () => {
    expect(formatDay("2026-12-25 08:00:00.000Z")).toBe("25/12/2026");
    expect(formatDay("2026-12-24T09:00:00.000Z")).toBe("24/12/2026");
    expect(formatDay("inconnue")).toBe("inconnue");
  });

  it("sourceLabel : lien emprunteur, invitation d'un responsable, ligne révoquée comprise", () => {
    expect(sourceLabel(line({ source: "link" }))).toBe("Lien emprunteur");
    expect(sourceLabel(line({ source: "invitation" }))).toBe(
      "Invitation d'un responsable",
    );
    expect(
      sourceLabel(
        line({
          status: "revoked",
          source: "invitation",
          revokedAt: "2026-12-25 08:00:00.000Z",
        }),
      ),
    ).toBe("Invitation d'un responsable");
    expect(
      sourceLabel(
        line({
          status: "revoked",
          source: "link",
          revokedAt: "2026-12-25 08:00:00.000Z",
        }),
      ),
    ).toBe("Lien emprunteur");
  });

  it("outcomeLabel : libellé de chaque issue d'invitation", () => {
    expect(outcomeLabel("not_found")).toBe("Compte introuvable");
    expect(outcomeLabel("already_member")).toBe("Déjà membre");
    expect(outcomeLabel("already_borrower")).toBe("Déjà emprunteur");
    expect(outcomeLabel("reactivated")).toBe("Réactivé");
    expect(outcomeLabel("invited")).toBe("Invité");
  });

  it("lineDates : ligne active sans date de révocation, ligne révoquée avec revokedAt", () => {
    expect(
      lineDates(
        line({
          created: "2026-12-24 09:00:00.000Z",
        }),
      ),
    ).toBe("Depuis le 24/12/2026");
    expect(
      lineDates(
        line({
          status: "revoked",
          created: "2026-12-24 09:00:00.000Z",
          revokedAt: "2026-12-25 08:00:00.000Z",
        }),
      ),
    ).toBe("Depuis le 24/12/2026 — révoqué le 25/12/2026");
  });

  it("outcomeBadgeClass : succès, introuvable, autre issue", () => {
    expect(outcomeBadgeClass("invited")).toBe("badge-success");
    expect(outcomeBadgeClass("reactivated")).toBe("badge-success");
    expect(outcomeBadgeClass("not_found")).toBe("badge-error");
    expect(outcomeBadgeClass("already_member")).toBe("badge-ghost");
    expect(outcomeBadgeClass("already_borrower")).toBe("badge-ghost");
  });
});

describe("borrower-presentation — prêts de l'espace emprunteur", () => {
  it("loanPhaseLabel : demande en attente, prêt accepté à venir, statut vide", () => {
    expect(
      loanPhaseLabel(
        loan({
          status: "asked",
          startDate: "2026-12-20 00:00:00.000Z",
          endDate: "2026-12-22 00:00:00.000Z",
        }),
        NOW,
      ),
    ).toBe("En attente");
    expect(
      loanPhaseLabel(
        loan({
          status: "accepted",
          startDate: "2026-12-28 00:00:00.000Z",
          endDate: "2026-12-30 00:00:00.000Z",
        }),
        NOW,
      ),
    ).toBe("À venir");
    expect(
      loanPhaseLabel(
        loan({
          status: "",
          startDate: "2026-12-20 00:00:00.000Z",
          endDate: "2026-12-22 00:00:00.000Z",
        }),
        NOW,
      ),
    ).toBe("En attente");
  });

  it("loanPhaseLabel : retard lu sur la promesse de fin", () => {
    expect(
      loanPhaseLabel(
        loan({
          status: "accepted",
          startDate: "2026-12-20 00:00:00.000Z",
          endDate: "2026-12-24 00:00:00.000Z",
        }),
        NOW,
      ),
    ).toBe("En retard");
  });

  it("loanItemsLabel : matériels multiples concaténés avec quantité", () => {
    expect(
      loanItemsLabel(
        loan({
          materiels: [
            {
              materielId: "mat1",
              materielName: "Tente",
              quantity: 2,
              lostQuantity: 0,
              brokenQuantity: 0,
            },
            {
              materielId: "mat2",
              materielName: "Table",
              quantity: 1,
              lostQuantity: 0,
              brokenQuantity: 0,
            },
          ],
        }),
      ),
    ).toBe("Tente ×2, Table ×1");
  });

  it("loanItemsLabel : aucun matériel produit une chaîne vide", () => {
    expect(loanItemsLabel(loan({ materiels: [] }))).toBe("");
  });
});

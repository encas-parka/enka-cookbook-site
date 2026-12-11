/**
 * @vitest-environment happy-dom
 */

/**
 * LoanCard — actions contextuelles par phase et carte non cliquable (docs/svelte-app-testing.md).
 *
 * Seam : vrai composant, fixtures d'emprunt enrichi ; le store et le routeur
 * sont doublés (la carte ne lit que les dates, les items et la phase).
 */

vi.mock("$lib/router", () => ({
  navigate: vi.fn(),
}));

vi.mock("$lib/stores/MaterielStore.svelte", () => ({
  materielStore: { exportLoanToMarkdown: vi.fn(() => "") },
}));

vi.mock("$lib/utils/share-utils", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("$lib/utils/share-utils")>();
  return { ...actual, shareOrDownload: vi.fn() };
});

import { describe, it, expect, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import type { EnrichedMaterielLoan } from "$lib/types/materiel.types";
import { addCalendarDays, todayInputDate } from "$lib/utils/date-helpers";
import { materielStore } from "$lib/stores/MaterielStore.svelte";
import { shareOrDownload } from "$lib/utils/share-utils";
import LoanCard from "../LoanCard.svelte";
import {
  mountSvelte,
  cleanupSvelte,
  getByText,
  queryByText,
} from "$lib/test/mount-svelte";

const TODAY = todayInputDate();
const YESTERDAY = addCalendarDays(TODAY, -1);
const TOMORROW = addCalendarDays(TODAY, 1);
const IN_FIVE_DAYS = addCalendarDays(TODAY, 5);
const FIVE_DAYS_AGO = addCalendarDays(TODAY, -5);
const TWO_DAYS_AGO = addCalendarDays(TODAY, -2);

function makeLoan(
  overrides: Partial<EnrichedMaterielLoan> = {},
): EnrichedMaterielLoan {
  return {
    id: "loan-a",
    created: "2026-01-01 10:00:00.000Z",
    updated: "2026-01-01 10:00:00.000Z",
    borrowerUser: null,
    eventId: null,
    eventName: null,
    startDate: YESTERDAY,
    endDate: TOMORROW,
    expectedReturnDate: null,
    status: "accepted",
    createdBy: null,
    responsibleId: "user-1",
    responsibleName: "Alice",
    ownerId: "team-1",
    ownerName: "Team",
    materiels: [],
    materielItems: [{ materielId: "m1", materielName: "Verres", quantity: 2 }],
    notes: null,
    completedAt: null,
    returnedAt: null,
    returnNotes: null,
    ...overrides,
  };
}

function mountCard(
  loan: EnrichedMaterielLoan,
  handlers: Record<string, (id: string) => void> = {},
): HTMLElement {
  return mountSvelte(LoanCard, { loan, ...handlers });
}

function exportButton(target: HTMLElement): HTMLButtonElement | null {
  return target.querySelector<HTMLButtonElement>(
    'button[title="Exporter en Markdown"]',
  );
}

describe("LoanCard — actions par phase", () => {
  afterEach(() => cleanupSvelte());

  it("demande en attente : Confirmer, Retirer et consultation, pas d'export", () => {
    const target = mountCard(
      makeLoan({
        status: "asked",
        startDate: TOMORROW,
        endDate: IN_FIVE_DAYS,
      }),
      { onAccept: vi.fn(), onCancel: vi.fn(), onEdit: vi.fn() },
    );

    expect(getByText(target, ".badge", "En attente")).toBeTruthy();
    expect(getByText(target, "button", "Confirmer")).toBeTruthy();
    expect(getByText(target, "button", "Retirer")).toBeTruthy();
    expect(getByText(target, "button", "Vue détaillée →")).toBeTruthy();
    expect(exportButton(target)).toBeNull();
  });

  it("à venir : Modifier et Annuler", () => {
    const target = mountCard(
      makeLoan({ startDate: TOMORROW, endDate: IN_FIVE_DAYS }),
      { onEdit: vi.fn(), onCancel: vi.fn() },
    );

    expect(getByText(target, ".badge", "À venir")).toBeTruthy();
    expect(getByText(target, "button", "Modifier")).toBeTruthy();
    expect(getByText(target, "button", "Annuler")).toBeTruthy();
    expect(exportButton(target)).toBeTruthy();
  });

  it("jour de début : Modifier, Annuler et Fiche de retour", () => {
    const target = mountCard(
      makeLoan({ startDate: TODAY, endDate: TOMORROW }),
      { onEdit: vi.fn(), onCancel: vi.fn(), onReturn: vi.fn() },
    );

    expect(getByText(target, ".badge", "En cours")).toBeTruthy();
    expect(getByText(target, "button", "Modifier")).toBeTruthy();
    expect(getByText(target, "button", "Annuler")).toBeTruthy();
    expect(getByText(target, "button", "Fiche de retour")).toBeTruthy();
  });

  it("après le début, non échu : fiche de retour, ajustement et clôture sans retrait", () => {
    const target = mountCard(
      makeLoan({ startDate: YESTERDAY, endDate: TOMORROW }),
      { onReturn: vi.fn(), onAdjustReturn: vi.fn(), onCancel: vi.fn() },
    );

    expect(getByText(target, "button", "Fiche de retour")).toBeTruthy();
    expect(
      getByText(target, "button", "Ajuster la date de retour"),
    ).toBeTruthy();
    expect(getByText(target, "button", "Emprunt non effectué")).toBeTruthy();
    expect(queryByText(target, "button", "Annuler")).toBeNull();
    expect(queryByText(target, "button", "Modifier")).toBeNull();
  });

  it("échu sans annonce : badge, geste d'annonce et consultation de la réservation", () => {
    const onViewReservation = vi.fn();
    const target = mountCard(
      makeLoan({ startDate: FIVE_DAYS_AGO, endDate: TWO_DAYS_AGO }),
      { onReturn: vi.fn(), onAnnounceLate: vi.fn(), onViewReservation },
    );

    expect(
      getByText(target, ".badge", "En retard — retour non annoncé"),
    ).toBeTruthy();
    expect(getByText(target, "button", "Fiche de retour")).toBeTruthy();
    expect(getByText(target, "button", "Annoncer un retard")).toBeTruthy();

    getByText(target, "button", "Vue détaillée →").click();
    expect(onViewReservation).toHaveBeenCalledWith("loan-a");
  });

  it("échu avec annonce : le badge porte la date annoncée", () => {
    const target = mountCard(
      makeLoan({
        startDate: FIVE_DAYS_AGO,
        endDate: TWO_DAYS_AGO,
        expectedReturnDate: YESTERDAY,
      }),
    );

    expect(
      getByText(
        target,
        ".badge",
        `En retard — retour annoncé le ${new Date(
          Number(YESTERDAY.slice(0, 4)),
          Number(YESTERDAY.slice(5, 7)) - 1,
          Number(YESTERDAY.slice(8, 10)),
        ).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}`,
      ),
    ).toBeTruthy();
  });

  it("retourné : consultation des deux vues, ni modifier ni supprimer", () => {
    const onEdit = vi.fn();
    const onViewReservation = vi.fn();
    const target = mountCard(
      makeLoan({ status: "completed", returnedAt: `${TODAY}T09:00:00.000Z` }),
      { onReturn: vi.fn(), onEdit, onViewReservation, onDelete: vi.fn() },
    );

    expect(getByText(target, ".badge", "Retourné")).toBeTruthy();
    expect(getByText(target, "button", "Voir la fiche de retour")).toBeTruthy();
    expect(getByText(target, "button", "Vue détaillée →")).toBeTruthy();
    expect(queryByText(target, "button", "Modifier")).toBeNull();
    expect(queryByText(target, "button", "Supprimer")).toBeNull();
    expect(exportButton(target)).toBeTruthy();

    getByText(target, "button", "Vue détaillée →").click();
    expect(onViewReservation).toHaveBeenCalledWith("loan-a");
    expect(onEdit).not.toHaveBeenCalled();
  });

  it("annulée : consultation et suppression dans le menu secondaire, pas d'export", () => {
    const target = mountCard(makeLoan({ status: "canceled" }), {
      onEdit: vi.fn(),
      onDelete: vi.fn(),
    });

    expect(getByText(target, ".badge", "Annulée")).toBeTruthy();
    expect(getByText(target, "button", "Vue détaillée →")).toBeTruthy();
    expect(getByText(target, "button", "Supprimer")).toBeTruthy();
    expect(exportButton(target)).toBeNull();
  });

  it("le menu secondaire se ferme après suppression", () => {
    const onDelete = vi.fn();
    const target = mountCard(makeLoan({ status: "canceled" }), {
      onEdit: vi.fn(),
      onDelete,
    });
    const details = target.querySelector<HTMLDetailsElement>("details");
    if (!details) throw new Error("Menu introuvable");

    details.open = true;
    details.dispatchEvent(new Event("toggle"));
    flushSync();

    getByText(target, "button", "Supprimer").click();
    flushSync();

    expect(onDelete).toHaveBeenCalledWith("loan-a");
    expect(details.open).toBe(false);
  });

  it("sans onViewReservation : « Vue détaillée » retombe sur onEdit", () => {
    const onEdit = vi.fn();
    const target = mountCard(makeLoan({ status: "canceled" }), {
      onEdit,
      onDelete: vi.fn(),
    });

    getByText(target, "button", "Vue détaillée →").click();
    expect(onEdit).toHaveBeenCalledWith("loan-a");
  });

  it("la carte n'est pas cliquable : seules les actions agissent", () => {
    const onEdit = vi.fn();
    const onReturn = vi.fn();
    const target = mountCard(
      makeLoan({ startDate: YESTERDAY, endDate: TOMORROW }),
      { onEdit, onReturn },
    );

    expect(target.querySelector('[role="button"]')).toBeNull();
    expect(
      target.querySelector('button[aria-label^="Ouvrir la réservation"]'),
    ).toBeNull();

    getByText(target, "button", "Fiche de retour").click();
    expect(onReturn).toHaveBeenCalledWith("loan-a");
    expect(onEdit).not.toHaveBeenCalled();
  });

  it("annexes : « Modifié aussi par » — noms tiers uniques, responsable exclu", () => {
    const target = mountCard(
      makeLoan({
        modifications: [
          {
            entryId: "entry-a",
            at: "2026-01-02T10:00:00.000Z",
            actorId: "user-2",
            actorName: "Bob",
            action: "amended",
          },
          {
            entryId: "entry-b",
            at: "2026-01-03T10:00:00.000Z",
            actorId: "user-2",
            actorName: "Bob",
            action: "amended",
          },
          {
            entryId: "entry-c",
            at: "2026-01-04T10:00:00.000Z",
            actorId: "user-1",
            actorName: "Alice",
            action: "amended",
          },
        ],
      }),
    );

    expect(target.textContent).toContain("Modifié aussi par Bob.");
    expect(target.textContent?.match(/Bob/g)).toHaveLength(1);
    expect(target.textContent).not.toContain("Modifié aussi par Alice");
  });

  it("exporte sous un nom de fichier ASCII : les accents du responsable sont dépliés", () => {
    vi.mocked(materielStore.exportLoanToMarkdown).mockReturnValueOnce(
      "# Fiche",
    );
    vi.mocked(shareOrDownload).mockClear();
    const target = mountCard(
      makeLoan({
        responsibleName: "Élodie",
        startDate: TOMORROW,
        endDate: IN_FIVE_DAYS,
      }),
    );

    const button = exportButton(target);
    if (!button) throw new Error("Bouton d'export introuvable");
    button.click();

    expect(shareOrDownload).toHaveBeenCalledWith(
      "# Fiche",
      "elodie-reservation.md",
    );
  });
});

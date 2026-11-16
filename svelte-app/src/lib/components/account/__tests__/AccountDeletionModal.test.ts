/**
 * @vitest-environment jsdom
 */

/**
 * AccountDeletionModal — parcours de suppression de compte en 3 étapes
 * (ADR 0004, ADR 0014 lot 2).
 *
 * Seam : vraie modale montée en jsdom ; le service `pb-account-deletion`,
 * `globalState`, `teamsStore`, le routeur et les toasts sont remplacés par
 * des espions. Le contrat du composant est la machine à états (conséquences
 * → points à régler → confirmation) et les appels service (arguments
 * exacts) — le service lui-même et le refus serveur autoritaire sont du
 * ressort du contrat HTTP, pas de ce test.
 *
 * Preuve « zéro écriture » : tous les writes du composant passent par le
 * service espion (`designateSuccessor`, `deleteAccount`) — les assertions
 * d'absence d'appel sur ces journaux tiennent lieu de preuve, comme le spy
 * `collection()` du pattern docs/svelte-app.md pour les tests store.
 *
 * Contrats épinglés :
 *  - étape 1 : texte de conséquences ; « Continuer » déclenche le fetch
 *    d'audit, sans écriture
 *  - bloqueur `active_loan` : prêt listé, « Continuer » désactivé
 *  - bloqueur `team_without_successor` : select des membres (moins
 *    l'utilisateur) ; « Désigner » appelle designateSuccessor puis refetch
 *    l'audit
 *  - sans bloqueur : « Continuer » mène à la confirmation ; « Supprimer
 *    définitivement » désactivé tant que mot de passe ou mot manque (mot
 *    insensible à la casse)
 *  - deleteAccount 204 : logout AVANT navigation (ordre ADR 0007), toast
 *  - deleteAccount 400 : retour à l'étape 2, audit refetché, message
 *    serveur dans la zone bloqueurs, session intacte
 *  - verifyPassword faux : message inline, zéro write, modale ouverte
 */

const pbAccountDeletionMock = vi.hoisted(() => ({
  fetchDeletionAudit: vi.fn(),
  verifyPassword: vi.fn(),
  designateSuccessor: vi.fn(),
  deleteAccount: vi.fn(),
}));

const globalStateMock = vi.hoisted(() => ({
  userId: "user0000000001",
  userEmail: "ghald@dev.local",
  isMobile: false,
  logout: vi.fn(),
}));

const routerMock = vi.hoisted(() => ({
  navigate: vi.fn(),
}));

const teamsStoreMock = vi.hoisted(() => ({
  getTeamById: vi.fn(),
  fetchTeam: vi.fn(),
}));

vi.mock("$lib/services/pb-account-deletion", () => pbAccountDeletionMock);

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: globalStateMock,
}));

vi.mock("$lib/router", () => routerMock);

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: teamsStoreMock,
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { toastStub } from "$lib/test/toast-stub";
import { modalDialog } from "$lib/test/__tests__/modal-harness";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
  setSelectValue,
  getByText,
} from "$lib/test/mount-svelte";
import AccountDeletionModal from "../AccountDeletionModal.svelte";
import type {
  AuditEntry,
  AuditKind,
  DeletionAudit,
} from "$lib/services/pb-account-deletion";

const USER_ID = "user0000000001";
const MEMBER_ID = "user0000000002";
const MEMBER_NAME = "Marion";
const USER_NAME = "Ghald";
const TEAM_ID = "team000000001";
const TEAM_NAME = "Équipe Crêpes";
const LOAN_LABEL = "Fête du village — perceuse";

function makeEntry(kind: AuditKind, id: string, label: string): AuditEntry {
  return { kind, id, label };
}

function auditWith(
  blockers: AuditEntry[],
  warnings: AuditEntry[] = [],
): DeletionAudit {
  return { blockers, warnings };
}

const CLEAN_AUDIT = auditWith([]);

const LOAN_ENTRY = makeEntry("active_loan", "loan000000001", LOAN_LABEL);
const TEAM_ENTRY = makeEntry("team_without_successor", TEAM_ID, TEAM_NAME);

/** Équipe enrichie telle que `teamsStore.getTeamById` la rend. */
const TEAM_FIXTURE = {
  id: TEAM_ID,
  name: TEAM_NAME,
  description: "",
  city: "",
  created: "2026-01-01 00:00:00.000Z",
  updated: "2026-01-01 00:00:00.000Z",
  members: [
    {
      id: "member000000001",
      userId: USER_ID,
      name: USER_NAME,
      userEmail: "ghald@dev.local",
      roles: ["owner"],
    },
    {
      id: "member000000002",
      userId: MEMBER_ID,
      name: MEMBER_NAME,
      userEmail: "marion@dev.local",
      roles: ["member"],
    },
  ],
};

/** Refus métier du delete, en forme ClientResponseError (status + response). */
function refusal(message: string): unknown {
  return Object.assign(new Error(message), {
    status: 400,
    response: { code: 400, message },
  });
}

function mountModal(): HTMLElement {
  const target = mountSvelte(AccountDeletionModal, {
    isOpen: true,
    onClose: vi.fn(),
  });
  if (!modalDialog(target)) throw new Error("La modale ne s'est pas rendue");
  return target;
}

async function openResolveStep(target: HTMLElement): Promise<void> {
  getByText(target, "button", "Continuer").click();
  flushSync();
  // Attendre l'audit rendu, pas seulement le conteneur d'étape : pendant le
  // fetch la branche affichée est le spinner, aucun bloqueur n'existe encore.
  await waitForCondition(
    () => target.querySelector('[data-section="blockers"]') !== null,
    "l'audit rendu dans l'étape points à régler",
    100,
    flushSync,
  );
}

async function openConfirmStep(target: HTMLElement): Promise<void> {
  await openResolveStep(target);
  getByText(target, "button", "Continuer").click();
  flushSync();
  await waitForCondition(
    () => target.querySelector('[data-step="confirm"]') !== null,
    "le passage à l'étape confirmation",
    100,
    flushSync,
  );
}

function fillPassword(target: HTMLElement, value: string): void {
  const input = target.querySelector<HTMLInputElement>(
    'input[data-role="deletion-password"]',
  );
  if (!input) throw new Error("Champ mot de passe introuvable");
  setInputValue(input, value);
}

function fillConfirmWord(target: HTMLElement, value: string): void {
  const input = target.querySelector<HTMLInputElement>(
    'input[data-role="confirm-word"]',
  );
  if (!input) throw new Error("Champ mot de confirmation introuvable");
  setInputValue(input, value);
}

function deleteButton(target: HTMLElement): HTMLButtonElement {
  return getByText(
    target,
    "button",
    "Supprimer définitivement",
  ) as HTMLButtonElement;
}

function continueButton(target: HTMLElement): HTMLButtonElement {
  return getByText(target, "button", "Continuer") as HTMLButtonElement;
}

beforeEach(() => {
  vi.restoreAllMocks();
  toastStub.reset();
  pbAccountDeletionMock.fetchDeletionAudit.mockResolvedValue(CLEAN_AUDIT);
  pbAccountDeletionMock.verifyPassword.mockResolvedValue(true);
  pbAccountDeletionMock.designateSuccessor.mockResolvedValue(undefined);
  pbAccountDeletionMock.deleteAccount.mockResolvedValue(undefined);
  globalStateMock.logout.mockResolvedValue(undefined);
  routerMock.navigate.mockReset();
  teamsStoreMock.getTeamById.mockReturnValue(TEAM_FIXTURE);
  teamsStoreMock.fetchTeam.mockResolvedValue(null);
});

afterEach(() => cleanupSvelte());

describe("AccountDeletionModal — étape conséquences", () => {
  it("rend le texte de conséquences ; « Continuer » déclenche le fetch d'audit", async () => {
    const target = mountModal();

    expect(target.querySelector('[data-step="consequences"]')).not.toBeNull();
    expect(target.textContent).toContain("Ce qui disparaît");
    expect(target.textContent).toContain("Ce qui reste");

    continueButton(target).click();
    flushSync();

    expect(pbAccountDeletionMock.fetchDeletionAudit).toHaveBeenCalledTimes(1);
    // Le simple passage ne déclenche aucune écriture
    expect(pbAccountDeletionMock.deleteAccount).not.toHaveBeenCalled();
    expect(pbAccountDeletionMock.designateSuccessor).not.toHaveBeenCalled();

    await waitForCondition(
      () => target.querySelector('[data-step="resolve"]') !== null,
      "le passage à l'étape points à régler",
      100,
      flushSync,
    );
  });
});

describe("AccountDeletionModal — étape points à régler", () => {
  it("bloqueur active_loan : « Continuer » désactivé, le prêt est listé", async () => {
    pbAccountDeletionMock.fetchDeletionAudit.mockResolvedValue(
      auditWith([LOAN_ENTRY]),
    );
    const target = mountModal();
    await openResolveStep(target);

    expect(target.textContent).toContain(LOAN_LABEL);
    expect(target.textContent).toContain(
      "Clôturez ce prêt avant de supprimer votre compte",
    );
    expect(continueButton(target).disabled).toBe(true);
    // Un bloqueur affiché n'écrit rien
    expect(pbAccountDeletionMock.deleteAccount).not.toHaveBeenCalled();
    expect(pbAccountDeletionMock.designateSuccessor).not.toHaveBeenCalled();
  });

  it("bloqueur team_without_successor : select des membres ; « Désigner » écrit puis refetch l'audit", async () => {
    pbAccountDeletionMock.fetchDeletionAudit.mockResolvedValue(
      auditWith([TEAM_ENTRY]),
    );
    const target = mountModal();
    await openResolveStep(target);

    // Les membres d'une équipe bloquée sont résolus après l'audit (await
    // interne) : attendre le select plutôt que le seul conteneur d'étape.
    await waitForCondition(
      () =>
        target.querySelector('select[data-role="successor-select"]') !== null,
      "le select de successeur",
      100,
      flushSync,
    );
    const select = target.querySelector<HTMLSelectElement>(
      'select[data-role="successor-select"]',
    );
    if (!select) throw new Error("Select de successeur introuvable");
    const optionLabels = Array.from(select.options).map((option) =>
      option.textContent?.trim(),
    );
    expect(optionLabels).toContain(MEMBER_NAME);
    // Membres moins l'utilisateur
    expect(optionLabels).not.toContain(USER_NAME);

    setSelectValue(select, MEMBER_ID);
    getByText(target, "button", "Désigner").click();

    await vi.waitFor(() => {
      expect(pbAccountDeletionMock.designateSuccessor).toHaveBeenCalledTimes(1);
    });
    expect(pbAccountDeletionMock.designateSuccessor).toHaveBeenCalledWith(
      TEAM_ID,
      MEMBER_ID,
    );
    // Refetch autoritaire de l'audit après la désignation
    await vi.waitFor(() => {
      expect(pbAccountDeletionMock.fetchDeletionAudit).toHaveBeenCalledTimes(2);
    });
  });

  it("sans bloqueur : « Continuer » mène à la confirmation ; « Supprimer définitivement » désactivé tant que mot de passe ou mot manque", async () => {
    const target = mountModal();
    await openResolveStep(target);

    expect(target.textContent).toContain("Aucun point à régler");
    expect(continueButton(target).disabled).toBe(false);
    continueButton(target).click();
    flushSync();

    await waitForCondition(
      () => target.querySelector('[data-step="confirm"]') !== null,
      "le passage à l'étape confirmation",
      100,
      flushSync,
    );

    expect(deleteButton(target).disabled).toBe(true);

    fillPassword(target, "mot-de-passe");
    // Le mot de confirmation manque encore
    expect(deleteButton(target).disabled).toBe(true);

    fillConfirmWord(target, "SUPPRIMER");
    // Comparaison insensible à la casse
    expect(deleteButton(target).disabled).toBe(false);
  });
});

describe("AccountDeletionModal — suppression", () => {
  it("deleteAccount en succès : logout puis navigation, toast de confirmation", async () => {
    const target = mountModal();
    await openConfirmStep(target);
    fillPassword(target, "mot-de-passe");
    fillConfirmWord(target, "supprimer");

    deleteButton(target).click();

    await vi.waitFor(() => {
      expect(globalStateMock.logout).toHaveBeenCalledTimes(1);
    });
    expect(pbAccountDeletionMock.verifyPassword).toHaveBeenCalledWith(
      "mot-de-passe",
    );
    expect(pbAccountDeletionMock.deleteAccount).toHaveBeenCalledTimes(1);
    // Ordre prescrit : purge d'identité (logout) AVANT la navigation
    expect(globalStateMock.logout.mock.invocationCallOrder[0]).toBeLessThan(
      routerMock.navigate.mock.invocationCallOrder[0],
    );
    expect(routerMock.navigate).toHaveBeenCalledWith("/");
    expect(toastStub.success).toHaveBeenCalledWith(
      "Votre compte a été supprimé",
    );
  });

  it("refus métier (400) : retour à l'étape 2, audit refetché, message serveur dans la zone bloqueurs", async () => {
    pbAccountDeletionMock.deleteAccount.mockRejectedValue(
      refusal(
        "Clôturez le prêt perceuse ; désignez un successeur pour Équipe Crêpes",
      ),
    );
    const target = mountModal();
    await openConfirmStep(target);
    fillPassword(target, "mot-de-passe");
    fillConfirmWord(target, "supprimer");

    deleteButton(target).click();

    await vi.waitFor(() => {
      expect(pbAccountDeletionMock.fetchDeletionAudit).toHaveBeenCalledTimes(2);
    });
    await waitForCondition(
      () => target.querySelector('[data-step="resolve"]') !== null,
      "le retour à l'étape points à régler",
      100,
      flushSync,
    );
    expect(target.textContent).toContain(
      "Clôturez le prêt perceuse ; désignez un successeur pour Équipe Crêpes",
    );
    // Un refus ne ferme pas la session
    expect(globalStateMock.logout).not.toHaveBeenCalled();
    expect(routerMock.navigate).not.toHaveBeenCalled();
  });

  it("verifyPassword faux : message inline, zéro write, modale ouverte", async () => {
    pbAccountDeletionMock.verifyPassword.mockResolvedValue(false);
    const target = mountModal();
    await openConfirmStep(target);
    fillPassword(target, "mauvais");
    fillConfirmWord(target, "supprimer");

    deleteButton(target).click();

    await waitForCondition(
      () => target.textContent?.includes("Mot de passe incorrect") === true,
      "le message inline de mot de passe incorrect",
      100,
      flushSync,
    );
    expect(pbAccountDeletionMock.verifyPassword).toHaveBeenCalledWith(
      "mauvais",
    );
    // Preuve zéro écriture : aucun appel au delete ni à la sortie de session
    expect(pbAccountDeletionMock.deleteAccount).not.toHaveBeenCalled();
    expect(globalStateMock.logout).not.toHaveBeenCalled();
    expect(routerMock.navigate).not.toHaveBeenCalled();
    expect(target.querySelector('[data-step="confirm"]')).not.toBeNull();
    expect(modalDialog(target)).not.toBeNull();
  });
});

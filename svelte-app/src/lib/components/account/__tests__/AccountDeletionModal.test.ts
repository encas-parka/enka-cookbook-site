/**
 * @vitest-environment happy-dom
 */

/**
 * AccountDeletionModal — parcours de suppression de compte en 3 étapes
 * (docs/svelte-app-testing.md, ADR 0014 lot 2).
 *
 * Seam : vraie modale montée en happy-dom ; le service `pb-account-deletion`,
 * `globalState`, `teamsStore`, le routeur et les toasts sont remplacés par
 * des espions. Le contrat du composant est la machine à états (conséquences
 * → points à régler → confirmation), les appels service/store (arguments
 * exacts) et les marqueurs structurels (`data-step`, `data-section`,
 * `data-role`, `disabled`). Le refus serveur autoritaire et le contrat HTTP
 * ne sont pas du ressort de ce test.
 *
 * Preuve « zéro écriture » : tous les writes du composant passent par
 * `teamsStore.transferOwnership` et `deleteAccount` — les assertions
 * d'absence d'appel sur ces journaux tiennent lieu de preuve, comme le spy
 * `collection()` du pattern docs/svelte-app.md pour les tests store.
 *
 * Contrats épinglés :
 *  - étape 1 : « Continuer » déclenche le fetch d'audit, sans écriture
 *  - bloqueur `active_loan` : prêt listé, « Continuer » désactivé
 *  - bloqueur `team_without_successor` : select des candidats (moins
 *    l'utilisateur) ; « Désigner » appelle transferOwnership puis refetch
 *  - sans bloqueur : « Continuer » mène à la confirmation ; « Supprimer
 *    définitivement » désactivé tant que mot de passe ou mot manque (mot
 *    insensible à la casse)
 *  - deleteAccount 204 : logout AVANT navigation (ordre ADR 0007), toast
 *  - deleteAccount 404 : traité comme un succès (même sortie)
 *  - deleteAccount 400 : retour à l'étape 2, audit refetché, message
 *    serveur dans la zone bloqueurs, session intacte
 *  - verifyPassword faux : alerte inline, zéro write, modale ouverte
 */

const pbAccountDeletionMock = vi.hoisted(() => ({
  fetchDeletionAudit: vi.fn(),
  verifyPassword: vi.fn(),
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
  getSuccessorCandidates: vi.fn(),
  transferOwnership: vi.fn(),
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
const TEAM_ID = "team000000001";
const DELETED_TEAM_ID = "team000000002";
const LOAN_ID = "loan000000001";
const MATERIEL_ID = "materiel0000001";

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

const LOAN_ENTRY = makeEntry(
  "active_loan",
  LOAN_ID,
  "Fête du village — perceuse",
);
const TEAM_ENTRY = makeEntry(
  "team_without_successor",
  TEAM_ID,
  "Équipe Crêpes",
);

/** Candidat tel que `teamsStore.getSuccessorCandidates` le rend. */
const CANDIDATE = { userId: MEMBER_ID, name: "Marion" };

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
  if (!input) throw new Error("Champ de mot de confirmation introuvable");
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

function refreshButton(target: HTMLElement): HTMLButtonElement {
  return getByText(target, "button", "Réactualiser") as HTMLButtonElement;
}

beforeEach(() => {
  vi.restoreAllMocks();
  toastStub.reset();
  pbAccountDeletionMock.fetchDeletionAudit.mockResolvedValue(CLEAN_AUDIT);
  pbAccountDeletionMock.verifyPassword.mockResolvedValue(true);
  pbAccountDeletionMock.deleteAccount.mockResolvedValue(undefined);
  teamsStoreMock.getSuccessorCandidates.mockResolvedValue([CANDIDATE]);
  teamsStoreMock.transferOwnership.mockResolvedValue(undefined);
  globalStateMock.logout.mockResolvedValue(undefined);
  routerMock.navigate.mockReset();
});

afterEach(() => cleanupSvelte());

describe("AccountDeletionModal — étape conséquences", () => {
  it("« Continuer » déclenche le fetch d'audit, sans écriture", async () => {
    const target = mountModal();

    expect(target.querySelector('[data-step="consequences"]')).not.toBeNull();
    expect(target.querySelector('[data-step="resolve"]')).toBeNull();

    continueButton(target).click();
    flushSync();

    expect(pbAccountDeletionMock.fetchDeletionAudit).toHaveBeenCalledTimes(1);
    // Le simple passage ne déclenche aucune écriture
    expect(pbAccountDeletionMock.deleteAccount).not.toHaveBeenCalled();
    expect(teamsStoreMock.transferOwnership).not.toHaveBeenCalled();

    await waitForCondition(
      () => target.querySelector('[data-step="resolve"]') !== null,
      "le passage à l'étape points à régler",
      100,
      flushSync,
    );
  });
});

describe("AccountDeletionModal — étape points à régler", () => {
  it("bloqueur active_loan : prêt listé, « Continuer » désactivé, zéro écriture", async () => {
    pbAccountDeletionMock.fetchDeletionAudit.mockResolvedValue(
      auditWith([LOAN_ENTRY]),
    );
    const target = mountModal();
    await openResolveStep(target);

    const loanEntry = target.querySelector('[data-role="loan-blocker"]');
    expect(loanEntry?.getAttribute("data-entry-id")).toBe(LOAN_ID);
    expect(target.querySelector('[data-section="team-blocker"]')).toBeNull();
    expect(continueButton(target).disabled).toBe(true);
    // Un bloqueur affiché n'écrit rien
    expect(pbAccountDeletionMock.deleteAccount).not.toHaveBeenCalled();
    expect(teamsStoreMock.transferOwnership).not.toHaveBeenCalled();
  });

  it("bloqueur team_without_successor : select des candidats ; « Désigner » transfère puis refetch l'audit", async () => {
    pbAccountDeletionMock.fetchDeletionAudit.mockResolvedValue(
      auditWith([TEAM_ENTRY]),
    );
    const target = mountModal();
    await openResolveStep(target);

    // Les candidats d'une équipe bloquée sont résolus après l'audit (await
    // interne) : attendre le select plutôt que le seul conteneur d'étape.
    await waitForCondition(
      () =>
        target.querySelector('select[data-role="successor-select"]') !== null,
      "le select de successeur",
      100,
      flushSync,
    );
    expect(teamsStoreMock.getSuccessorCandidates).toHaveBeenCalledWith(
      TEAM_ID,
      USER_ID,
    );

    const select = target.querySelector<HTMLSelectElement>(
      'select[data-role="successor-select"]',
    );
    if (!select) throw new Error("Select de successeur introuvable");
    const optionValues = Array.from(select.options).map(
      (option) => option.value,
    );
    expect(optionValues).toContain(MEMBER_ID);
    // Candidats moins l'utilisateur
    expect(optionValues).not.toContain(USER_ID);

    setSelectValue(select, MEMBER_ID);
    getByText(target, "button", "Désigner").click();

    await vi.waitFor(() => {
      expect(teamsStoreMock.transferOwnership).toHaveBeenCalledTimes(1);
    });
    expect(teamsStoreMock.transferOwnership).toHaveBeenCalledWith(
      TEAM_ID,
      MEMBER_ID,
    );
    // Refetch autoritaire de l'audit après la désignation
    await vi.waitFor(() => {
      expect(pbAccountDeletionMock.fetchDeletionAudit).toHaveBeenCalledTimes(2);
    });
  });

  it("« Réactualiser » après une résolution vide redemande les candidats et rend le select", async () => {
    pbAccountDeletionMock.fetchDeletionAudit.mockResolvedValue(
      auditWith([TEAM_ENTRY]),
    );
    teamsStoreMock.getSuccessorCandidates.mockResolvedValueOnce([]);
    const target = mountModal();
    await openResolveStep(target);

    await vi.waitFor(() => {
      expect(teamsStoreMock.getSuccessorCandidates).toHaveBeenCalledTimes(1);
    });
    // Une liste vide n'est pas mémorisée comme une résolution aboutie.
    expect(
      target.querySelector('select[data-role="successor-select"]'),
    ).toBeNull();

    teamsStoreMock.getSuccessorCandidates.mockResolvedValue([CANDIDATE]);
    refreshButton(target).click();

    await waitForCondition(
      () =>
        target.querySelector('select[data-role="successor-select"]') !== null,
      "le select après réactualisation",
      100,
      flushSync,
    );
    expect(teamsStoreMock.getSuccessorCandidates).toHaveBeenCalledTimes(2);
    expect(pbAccountDeletionMock.fetchDeletionAudit).toHaveBeenCalledTimes(2);
  });

  it("sans bloqueur : « Continuer » mène à la confirmation ; désactivations tant que mot de passe ou mot manque", async () => {
    const target = mountModal();
    await openResolveStep(target);

    expect(target.querySelector('[data-role="no-blockers"]')).not.toBeNull();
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

  it("mot de confirmation seul : « Supprimer définitivement » reste désactivé", async () => {
    const target = mountModal();
    await openConfirmStep(target);

    fillConfirmWord(target, "supprimer");

    expect(deleteButton(target).disabled).toBe(true);
  });

  it("avertissements : zone warnings rendue pour les kinds connus, les autres écartés, zéro écriture", async () => {
    pbAccountDeletionMock.fetchDeletionAudit.mockResolvedValue(
      auditWith(
        [],
        [
          makeEntry("owned_materiel", MATERIEL_ID, "Perceuse"),
          makeEntry("team_deleted", DELETED_TEAM_ID, "Équipe B"),
          makeEntry("active_loan", LOAN_ID, "Prêt mal classé"),
        ],
      ),
    );
    const target = mountModal();
    await openResolveStep(target);

    expect(target.querySelector('[data-section="warnings"]')).not.toBeNull();
    const rendered = Array.from(
      target.querySelectorAll('[data-role="warning"]'),
    ).map((node) => node.getAttribute("data-kind"));
    expect(rendered).toEqual(["owned_materiel", "team_deleted"]);
    expect(pbAccountDeletionMock.deleteAccount).not.toHaveBeenCalled();
    expect(teamsStoreMock.transferOwnership).not.toHaveBeenCalled();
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
    expect(teamsStoreMock.transferOwnership).not.toHaveBeenCalled();
    // Ordre prescrit : purge d'identité (logout) AVANT la navigation
    expect(globalStateMock.logout.mock.invocationCallOrder[0]).toBeLessThan(
      routerMock.navigate.mock.invocationCallOrder[0],
    );
    expect(routerMock.navigate).toHaveBeenCalledWith("/");
    expect(toastStub.success).toHaveBeenCalledTimes(1);
  });

  it("deleteAccount 404 : traité comme un succès (logout puis navigation)", async () => {
    pbAccountDeletionMock.deleteAccount.mockRejectedValue(
      Object.assign(new Error("Not found"), { status: 404 }),
    );
    const target = mountModal();
    await openConfirmStep(target);
    fillPassword(target, "mot-de-passe");
    fillConfirmWord(target, "supprimer");

    deleteButton(target).click();

    await vi.waitFor(() => {
      expect(globalStateMock.logout).toHaveBeenCalledTimes(1);
    });
    expect(routerMock.navigate).toHaveBeenCalledWith("/");
    expect(globalStateMock.logout.mock.invocationCallOrder[0]).toBeLessThan(
      routerMock.navigate.mock.invocationCallOrder[0],
    );
    expect(toastStub.success).toHaveBeenCalledTimes(1);
    expect(target.querySelector('[role="alert"]')).toBeNull();
  });

  it("refus métier (400) : retour à l'étape 2, audit refetché, message serveur dans la zone bloqueurs", async () => {
    const refusalMessage =
      "Clôturez le prêt perceuse ; désignez un successeur pour Équipe Crêpes";
    pbAccountDeletionMock.deleteAccount.mockRejectedValue(
      refusal(refusalMessage),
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
      () =>
        target.querySelector('[data-section="blockers"] [role="alert"]') !==
        null,
      "le message de refus dans la zone bloqueurs",
      100,
      flushSync,
    );
    const alert = target.querySelector(
      '[data-section="blockers"] [role="alert"]',
    );
    expect(alert?.textContent).toContain(refusalMessage);
    // Un refus ne ferme pas la session
    expect(globalStateMock.logout).not.toHaveBeenCalled();
    expect(routerMock.navigate).not.toHaveBeenCalled();
  });

  it("verifyPassword faux : alerte inline dans la confirmation, zéro write, modale ouverte", async () => {
    pbAccountDeletionMock.verifyPassword.mockResolvedValue(false);
    const target = mountModal();
    await openConfirmStep(target);
    fillPassword(target, "mauvais");
    fillConfirmWord(target, "supprimer");

    deleteButton(target).click();

    await waitForCondition(
      () =>
        target.querySelector('[data-step="confirm"] [role="alert"]') !== null,
      "l'alerte inline de mot de passe incorrect",
      100,
      flushSync,
    );
    expect(pbAccountDeletionMock.verifyPassword).toHaveBeenCalledWith(
      "mauvais",
    );
    // Preuve zéro écriture : aucun appel au delete ni à la sortie de session
    expect(pbAccountDeletionMock.deleteAccount).not.toHaveBeenCalled();
    expect(teamsStoreMock.transferOwnership).not.toHaveBeenCalled();
    expect(globalStateMock.logout).not.toHaveBeenCalled();
    expect(routerMock.navigate).not.toHaveBeenCalled();
    expect(target.querySelector('[data-step="confirm"]')).not.toBeNull();
    expect(modalDialog(target)).not.toBeNull();
  });
});

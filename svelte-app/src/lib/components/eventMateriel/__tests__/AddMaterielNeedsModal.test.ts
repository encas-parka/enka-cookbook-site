/**
 * @vitest-environment happy-dom
 */

/**
 * AddMaterielNeedsModal — une liste fusionnée pour créer le besoin et réserver
 * le stock des équipes (docs/svelte-app-testing.md).
 *
 * Seam : vraie modale + vrais EventMaterielStore/MaterielStore + stub-pb.
 * Les contrats épinglés sont les écritures : création to_find, prêt accepted
 * avec sa projection, confirmation avant toute réduction, cascade du 0
 * (suppression du besoin, prêt vidé conservé, réservations étrangères
 * réduites par la route), et plancher des seuls prêts figés.
 */

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userName: "test-user",
    userId: "testuser12345678",
    isAuthenticated: true,
    isDesktop: true,
    isMobile: false,
  },
}));

vi.mock("$lib/stores/EventsStore.svelte", async () => {
  const { mockEventsStoreModule } =
    await import("$lib/stores/__tests__/harness/mock-events-store");
  const { makeEvent } = await import("$lib/stores/__tests__/harness/fixtures");
  return mockEventsStoreModule({
    getEventById: () =>
      makeEvent({
        name: "T12 Harness Event",
        dateStart: "2026-12-19",
        dateEnd: "2026-12-20",
      }),
  });
});

const teamsMock = vi.hoisted(() => ({
  myTeams: [{ id: "t12team00000001", name: "Team One" }] as {
    id: string;
    name: string;
  }[],
}));

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: {
    get myTeams() {
      return teamsMock.myTeams;
    },
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { toastStub } from "$lib/test/toast-stub";
import { currentFakePb, pbDate } from "$lib/stores/__tests__/harness/stub-pb";
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { useFixtureClock } from "$lib/stores/__tests__/harness/fixture-clock";
import {
  makeEventMaterielRecord,
  makeLoanRecord,
  makeMaterielRecord,
  TEST_EM_ALLOC2_ID,
  TEST_EM_ALLOC_ID,
  TEST_EM_HEADER2_ID,
  TEST_EM_HEADER_ID,
  TEST_EVENT_ID,
  TEST_LOAN_ID,
  TEST_MATERIEL_ID,
  TEST_TEAM_ID,
} from "$lib/stores/__tests__/harness/fixtures";
import { eventMaterielStore } from "$lib/stores/EventMaterielStore.svelte";
import { materielStore } from "$lib/stores/MaterielStore.svelte";
import { pb } from "$lib/db-sync/pb-sync";
import AddMaterielNeedsModal from "../AddMaterielNeedsModal.svelte";
import {
  cleanupSvelte,
  getByText,
  mountSvelte,
  queryByText,
  setInputValue,
  setSelectValue,
} from "$lib/test/mount-svelte";
import {
  modalDialog,
  expectModalClosed,
  pressEscape,
} from "$lib/test/__tests__/modal-harness";
import { bindableProps } from "$lib/test/bindable-props.svelte";
import { todayInputDate } from "$lib/utils/date-helpers";
import { foreignTeamFilterKey } from "$lib/utils/materiel-needs-lines";
import * as projectionLib from "../../../../../../pocketbase/pb_hooks/lib/event-materiel-projection.js";

// Budget propre au fichier : sous la suite complète, les premiers tests
// s'exécutent pendant le pic import/transform des autres fichiers et passent
// de ~1,5 s isolés à ~8 s (le montage de la modale coûte ~0,66 s à froid).
// Le watchdog de 5 s coupait la chaîne d'attentes avant la postcondition
// (mesuré 12-2026).
vi.setConfig({ testTimeout: 12_000 });

const MATERIEL_NAME = "Gastro 1/1 (10cm)";
const USER_ID = "testuser12345678";

beforeEach(() => {
  useFixtureClock();
});

afterEach(() => {
  vi.useRealTimers();
});

async function resetState() {
  await resetTestState({ stores: [materielStore, eventMaterielStore] });
}

interface ProjectionPlan {
  creates: Array<Record<string, unknown>>;
  updates: Array<{ id: string; fields: Record<string, unknown> }>;
  deleteIds: string[];
}

type LoanWriteOp = { kind: "create" | "update" | "delete"; id: string };

/**
 * Simule le hook serveur de projection (`materiel-loan-projection.pb.js`) sur
 * le transport factice : le stub n'exécute aucun hook. Après chaque écriture
 * commitée de `materiel_loan`, la projection `event_materiel` est planifiée par
 * la lib réelle du serveur, appliquée au serveur factice puis poussée par
 * realtime — la réponse serveur telle que le client la reçoit.
 */
function installLoanProjectionHook(): void {
  const fake = currentFakePb();
  const plan = (
    projectionLib as {
      planProjection: (input: Record<string, unknown>) => ProjectionPlan;
    }
  ).planProjection;

  const applyPlan = (input: Record<string, unknown>): void => {
    const result = plan(input);
    for (const create of result.creates) {
      const record = {
        ...create,
        id: String(create.id || ""),
        created: pbDate(new Date()),
        updated: pbDate(new Date()),
      };
      fake.putRecord("event_materiel", record);
      fake.emit("event_materiel", "create", record);
    }
    for (const update of result.updates) {
      const existing = fake
        .records("event_materiel")
        .find((record) => record.id === update.id);
      if (!existing) continue;
      const record = {
        ...existing,
        ...update.fields,
        updated: pbDate(new Date()),
      };
      fake.putRecord("event_materiel", record);
      fake.emit("event_materiel", "update", record);
    }
    for (const deleteId of result.deleteIds) {
      const records = fake.records("event_materiel");
      const index = records.findIndex((record) => record.id === deleteId);
      if (index < 0) continue;
      const [removed] = records.splice(index, 1);
      fake.emit("event_materiel", "delete", { ...removed });
    }
  };

  const touchedRows = (loanId: string): Array<Record<string, unknown>> => {
    const all = fake.records("event_materiel") as Array<
      Record<string, unknown>
    >;
    const eventIds = new Set(
      all.filter((row) => row.loanId === loanId).map((row) => row.eventId),
    );
    return all.filter((row) => eventIds.has(row.eventId));
  };

  const applyForLoanOps = (ops: LoanWriteOp[]): void => {
    for (const op of ops) {
      if (!op.id) continue;
      if (op.kind === "delete") {
        applyPlan({
          mode: "remove",
          rows: touchedRows(op.id),
          loanIds: [op.id],
        });
        continue;
      }
      const loan = fake
        .records("materiel_loan")
        .find((record) => record.id === op.id);
      if (!loan) continue;
      const eventId = String(loan.eventId || "");
      if (!eventId) {
        applyPlan({
          mode: "remove",
          rows: touchedRows(op.id),
          loanIds: [op.id],
        });
        continue;
      }
      const catalogue = fake
        .records("materiel")
        .filter((material) => material.teamId === loan.ownerId)
        .map((material) => ({
          id: material.id,
          name: material.name || "",
          type: material.type || "",
          location: material.location || "",
          quantity: material.quantity,
          repairQuantity: material.repairQuantity,
        }));
      applyPlan({
        mode: "upsert",
        loan: {
          id: op.id,
          status: String(loan.status || ""),
          eventId,
          eventName: String(loan.eventName || ""),
          ownerName: String(loan.ownerName || ""),
          responsibleName: String(loan.responsibleName || ""),
        },
        actorId: USER_ID,
        materiels: Array.isArray(loan.materiels) ? loan.materiels : [],
        catalogue,
        rows: fake
          .records("event_materiel")
          .filter((row) => row.eventId === eventId),
      });
    }
  };

  const originalCreateBatch = fake.createBatch.bind(fake);
  vi.spyOn(fake, "createBatch").mockImplementation(() => {
    const batch = originalCreateBatch();
    const ops: LoanWriteOp[] = [];
    const originalBatchCollection = batch.collection.bind(batch);
    batch.collection = ((name: string) => {
      const sub = originalBatchCollection(name);
      if (name !== "materiel_loan") return sub;
      return {
        ...sub,
        create: (data: Record<string, unknown> = {}) => {
          ops.push({ kind: "create", id: String(data.id || "") });
          return sub.create(data);
        },
        update: (id: string, data: Record<string, unknown> = {}) => {
          ops.push({ kind: "update", id });
          return sub.update(id, data);
        },
        delete: (id: string) => {
          ops.push({ kind: "delete", id });
          return sub.delete(id);
        },
      };
    }) as typeof batch.collection;
    const originalSend = batch.send.bind(batch);
    batch.send = async () => {
      const result = await originalSend();
      applyForLoanOps(ops);
      return result;
    };
    return batch;
  });

  const originalCollection = fake.collection.bind(fake);
  vi.spyOn(fake, "collection").mockImplementation(((name: string) => {
    const collection = originalCollection(name);
    if (name !== "materiel_loan") return collection;
    return {
      ...collection,
      create: async (data: Record<string, unknown>) => {
        const record = await collection.create(data);
        applyForLoanOps([{ kind: "create", id: String(record.id || "") }]);
        return record;
      },
      update: async (id: string, data: Record<string, unknown>) => {
        const record = await collection.update(id, data);
        applyForLoanOps([{ kind: "update", id }]);
        return record;
      },
      delete: async (id: string) => {
        const removed = await collection.delete(id);
        applyForLoanOps([{ kind: "delete", id }]);
        return removed;
      },
    };
  }) as typeof fake.collection);
}

async function seedAndInit(
  options: {
    quantity?: number;
    loans?: ReturnType<typeof makeLoanRecord>[];
    items?: ReturnType<typeof makeEventMaterielRecord>[];
  } = {},
) {
  currentFakePb().seed("materiel", [
    makeMaterielRecord({
      name: MATERIEL_NAME,
      type: "cooking",
      quantity: options.quantity ?? 8,
    }),
  ]);
  currentFakePb().seed("materiel_loan", options.loans ?? []);
  currentFakePb().seed("event_materiel", options.items ?? []);
  await materielStore.initialize();
  await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
  await waitForTick(5);
}

function mountModal(extraProps: Record<string, unknown> = {}): {
  target: HTMLElement;
  holder: ReturnType<typeof bindableProps>;
} {
  const holder = bindableProps({
    isOpen: true,
    onClose: () => {},
    eventId: TEST_EVENT_ID,
    ...extraProps,
  });
  holder.onClose = () => {
    holder.isOpen = false;
  };
  const target = mountSvelte(AddMaterielNeedsModal, holder as never);
  if (!modalDialog(target)) throw new Error("La modale ne s'est pas rendue");
  return { target, holder };
}

function teamFilterSelect(target: HTMLElement): HTMLSelectElement {
  const select = target.querySelector<HTMLSelectElement>(
    'select[aria-label="Filtrer par équipe"]',
  );
  if (!select) throw new Error("Select équipe introuvable");
  return select;
}

function searchInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    'input[aria-label="Rechercher du matériel"]',
  );
  if (!input) throw new Error("Champ de recherche introuvable");
  return input;
}

function rowFor(target: HTMLElement, name: string): HTMLElement {
  const row = Array.from(
    target.querySelectorAll<HTMLElement>("[data-line-id]"),
  ).find(
    (el) =>
      el.querySelector("span")?.textContent?.trim() === name ||
      el.querySelector<HTMLInputElement>('input[aria-label="Nom du besoin"]')
        ?.value === name,
  );
  if (!row) throw new Error(`Ligne « ${name} » introuvable`);
  return row;
}

function needInput(target: HTMLElement, name: string): HTMLInputElement {
  const input = rowFor(target, name).querySelector<HTMLInputElement>(
    'input[aria-label="Quantité"]',
  );
  if (!input) throw new Error(`Stepper besoin de « ${name} » introuvable`);
  return input;
}

function reserveInput(
  row: HTMLElement,
  teamName = "Team One",
): HTMLInputElement {
  const input = row.querySelector<HTMLInputElement>(
    `input[aria-label="Réservation chez ${teamName}"]`,
  );
  if (!input)
    throw new Error(`Stepper de réservation « ${teamName} » introuvable`);
  return input;
}

/** Checkbox « Besoins déclarés » de la barre de filtres (décochée = tout). */
function declaredToggle(target: HTMLElement): HTMLInputElement {
  const label = Array.from(target.querySelectorAll("label")).find((el) =>
    el.textContent?.includes("Besoins déclarés"),
  );
  const input = label?.querySelector<HTMLInputElement>(
    'input[type="checkbox"]',
  );
  if (!input) throw new Error("Toggle « Besoins déclarés » introuvable");
  return input;
}

function typeSelect(row: HTMLElement): HTMLSelectElement {
  const select = row.querySelector<HTMLSelectElement>(
    'select[aria-label="Type"]',
  );
  if (!select) throw new Error("Select de type introuvable");
  return select;
}

function saveConfirmDialog(target: HTMLElement): HTMLElement {
  const dialogs = Array.from(
    target.querySelectorAll<HTMLElement>('[role="dialog"]'),
  ).filter((el) =>
    Array.from(el.querySelectorAll("button")).some(
      (b) => b.textContent?.trim() === "Confirmer",
    ),
  );
  const dialog = dialogs[dialogs.length - 1];
  if (!dialog)
    throw new Error("La confirmation d'enregistrement ne s'est pas ouverte");
  return dialog;
}

/**
 * Formulations supprimées du message de confirmation : la confirmation
 * explique des conséquences en prose, elle ne vérifie plus le détail des
 * gestes ni ne nomme des mécanismes internes.
 */
const REMOVED_CONFIRM_WORDING = [
  "par la route",
  "Annuler = aucune écriture",
  "vous serez responsable",
  "Vous qui enregistrez",
  "prêt vidé",
  "apport retiré",
  "manque +",
  "apports manuels supprimés",
  "vos réservations ramenées à 0",
  "responsable inchangé",
  "Un prêt existant amendé garde son responsable d'origine",
  "ajustée au nouveau besoin",
  "ajustées au nouveau besoin",
];

function expectNoRemovedWording(dialog: HTMLElement) {
  for (const wording of REMOVED_CONFIRM_WORDING) {
    expect(dialog.textContent).not.toContain(wording);
  }
}

function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

function confirmDialog(target: HTMLElement): HTMLElement {
  return saveConfirmDialog(target);
}

function serverLoanItems(record: Record<string, unknown>): unknown[] {
  const raw = record.materiels;
  if (typeof raw === "string") return JSON.parse(raw) as unknown[];
  return (raw as unknown[]) ?? [];
}

describe("AddMaterielNeedsModal — création de besoin personnalisé", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("Entrée sans correspondance crée une ligne custom, créée en to_find au submit", async () => {
    await seedAndInit();
    const { target } = mountModal();

    const search = searchInput(target);
    setInputValue(search, "Table de Picasso");
    search.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    flushSync();

    expect(needInput(target, "Table de Picasso").value).toBe("1");
    getByText(target, "button", "Enregistrer").click();
    await expectModalClosed(target);

    await waitForCondition(
      () => eventMaterielStore.items.some((i) => i.name === "Table de Picasso"),
      "le besoin personnalisé est écrit",
      100,
      flushSync,
    );
    const item = eventMaterielStore.items.find(
      (i) => i.name === "Table de Picasso",
    );
    expect(item?.quantity).toBe(1);
    expect(item?.status).toBe("to_find");
    expect(item?.type).toBe("other");
  });
});

describe("AddMaterielNeedsModal — recherche", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("le X efface la requête et restaure les lignes filtrées", async () => {
    await seedAndInit({
      items: [
        makeEventMaterielRecord({
          name: "Tables pliantes",
          quantity: 2,
          type: "other",
        }),
        makeEventMaterielRecord({
          id: TEST_EM_HEADER2_ID,
          name: "Casserole spéciale",
          quantity: 1,
          type: "cooking",
        }),
      ],
    });
    const { target } = mountModal();

    setInputValue(searchInput(target), "Casserole");
    flushSync();
    expect(() => rowFor(target, "Tables pliantes")).toThrow();

    const clear = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Effacer la recherche"]',
    );
    if (!clear) throw new Error("Bouton d'effacement introuvable");
    clear.click();
    flushSync();

    expect(searchInput(target).value).toBe("");
    expect(rowFor(target, "Tables pliantes")).toBeTruthy();
    expect(rowFor(target, "Casserole spéciale")).toBeTruthy();
  });
});

describe("AddMaterielNeedsModal — réservation dans la même modale", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("cocher la réservation la place à min(besoin, dispo disponible)", async () => {
    await seedAndInit({ quantity: 8 });
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "12");
    const checkbox = rowFor(
      target,
      MATERIEL_NAME,
    ).querySelector<HTMLInputElement>(
      'input[aria-label="Réserver chez Team One"]',
    )!;
    checkbox.click();
    flushSync();

    expect(reserveInput(rowFor(target, MATERIEL_NAME)).value).toBe("8");
  });

  it("une réservation crée le besoin, un prêt accepted et sa projection", async () => {
    await seedAndInit({ quantity: 8 });
    installLoanProjectionHook();
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "3");
    rowFor(target, MATERIEL_NAME)
      .querySelector<HTMLInputElement>(
        'input[aria-label="Réserver chez Team One"]',
      )!
      .click();
    flushSync();
    getByText(target, "button", "Enregistrer").click();
    flushSync();

    const dialog = saveConfirmDialog(target);
    // Dates du prêt créé : période de l'événement mocké (19→20 déc.) élargie
    // d'un jour de chaque côté, comme le startDate/endDate de createLoan.
    expect(dialog.textContent).toContain(
      "Une nouvelle réservation sera créée chez Team One du 18 déc. au 21 déc.",
    );
    expect(dialog.textContent).toContain(
      "Vous pouvez la retrouver et la modifier depuis la page Matériel > Réservation de l'équipe.",
    );
    expect(dialog.textContent).not.toContain(
      "retiré de la liste du matériel requis",
    );
    expectNoRemovedWording(dialog);
    getByText(dialog, "button", "Confirmer").click();
    await expectModalClosed(target);

    await waitForCondition(
      () =>
        materielStore.loans.length === 1 &&
        eventMaterielStore.items.some(
          (i) => i.loanId === materielStore.loans[0]?.id,
        ),
      "le prêt et sa projection sont écrits",
      100,
      flushSync,
    );
    const loans = await pb.collection("materiel_loan").getFullList();
    expect(loans).toHaveLength(1);
    expect(loans[0].status).toBe("accepted");
    expect(loans[0].eventId).toBe(TEST_EVENT_ID);
    expect(loans[0].responsibleId).toBe(USER_ID);
    expect(loans[0].ownerId).toBe(TEST_TEAM_ID);
    expect(serverLoanItems(loans[0])).toEqual([
      {
        materielId: TEST_MATERIEL_ID,
        materielName: MATERIEL_NAME,
        quantity: 3,
      },
    ]);
    const need = eventMaterielStore.items.find(
      (i) => i.name === MATERIEL_NAME && !i.groupId,
    );
    expect(need?.status).toBe("to_find");
    const allocation = eventMaterielStore.items.find(
      (i) => i.loanId === loans[0].id,
    );
    expect(allocation?.groupId).toBeTruthy();
    expect(
      eventMaterielStore.items.some((i) => i.id === allocation?.groupId),
    ).toBe(true);
  });

  it("une baisse vs un prêt existant ouvre la confirmation ; annuler n'écrit rien", async () => {
    const loan = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      eventName: "T12 Harness Event",
      borrowerUser: USER_ID,
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 3,
        },
      ],
    });
    await seedAndInit({
      loans: [loan],
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 3,
          type: "cooking",
        }),
      ],
    });
    const { target } = mountModal();

    setInputValue(reserveInput(rowFor(target, MATERIEL_NAME)), "1");
    getByText(target, "button", "Enregistrer").click();
    flushSync();

    const dialog = confirmDialog(target);
    expect(dialog.textContent).toContain(
      "La réservation de l'équipe Team One sera modifiée en conséquence.",
    );
    expectNoRemovedWording(dialog);
    getByText(dialog, "button", "Annuler").click();
    flushSync();

    const loans = await pb.collection("materiel_loan").getFullList();
    expect(loans).toHaveLength(1);
    expect(serverLoanItems(loans[0])).toEqual([
      {
        materielId: TEST_MATERIEL_ID,
        materielName: MATERIEL_NAME,
        quantity: 3,
      },
    ]);
    expect(await pb.collection("event_materiel").getFullList()).toHaveLength(1);
    expect(toastStub.success).not.toHaveBeenCalled();
  });

  it("un prêt vidé est conservé (pas d'annulation) après confirmation", async () => {
    const cancelSpy = vi.spyOn(materielStore, "cancelLoan");
    const loan = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      eventName: "T12 Harness Event",
      borrowerUser: USER_ID,
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    await seedAndInit({ loans: [loan] });
    const { target } = mountModal();

    const checkbox = rowFor(
      target,
      MATERIEL_NAME,
    ).querySelector<HTMLInputElement>(
      'input[aria-label="Réserver chez Team One"]',
    )!;
    checkbox.click();
    flushSync();
    getByText(target, "button", "Enregistrer").click();
    flushSync();

    const dialog = confirmDialog(target);
    expect(dialog.textContent).toContain(
      "La réservation de l'équipe Team One sera modifiée en conséquence.",
    );
    expectNoRemovedWording(dialog);
    getByText(dialog, "button", "Confirmer").click();
    await expectModalClosed(target);

    await waitForCondition(
      () => materielStore.getLoanById(loan.id)?.materielItems.length === 0,
      "le prêt vidé est amendé à liste vide",
      100,
      flushSync,
    );
    const server = (await pb
      .collection("materiel_loan")
      .getOne(loan.id)) as unknown as Record<string, unknown>;
    expect(serverLoanItems(server)).toEqual([]);
    expect(server.status).toBe("accepted");
    expect(cancelSpy).not.toHaveBeenCalled();
  });

  it("0 avec apports manuels seuls : hint, confirmation, suppression réelle", async () => {
    await seedAndInit({
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 5,
          type: "cooking",
        }),
        makeEventMaterielRecord({
          id: TEST_EM_ALLOC_ID,
          name: MATERIEL_NAME,
          quantity: 2,
          type: "cooking",
          groupId: TEST_EM_HEADER_ID,
          status: "confirmed",
        }),
      ],
    });
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "0");
    // Les apports manuels ne planchent plus : le 0 est atteignable et hinté.
    expect(
      rowFor(target, MATERIEL_NAME).textContent!.replace(/\s+/g, " "),
    ).toContain(
      "0 supprime ce besoin et ses apports (Ok ×2) à l'enregistrement.",
    );
    getByText(target, "button", "Enregistrer").click();
    flushSync();

    const dialog = confirmDialog(target);
    expect(dialog.textContent).toContain("Supprimer des besoins ?");
    expect(dialog.textContent).toContain(
      "L'élément dont le besoin est passé à 0 sera retiré de la liste du matériel requis pour l'événement.",
    );
    // Aucune réservation n'est emportée ici : aucune conséquence d'équipe.
    expect(dialog.textContent).not.toContain("en conséquence");
    expectNoRemovedWording(dialog);
    getByText(dialog, "button", "Confirmer").click();
    await expectModalClosed(target);

    await waitForCondition(
      () => eventMaterielStore.headers.length === 0,
      "le header et son apport manuel sont supprimés",
      100,
      flushSync,
    );
    expect(await pb.collection("event_materiel").getFullList()).toHaveLength(0);
  });
});

describe("AddMaterielNeedsModal — création explicite et type", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("le bouton de création crée la ligne custom et y focus la quantité", async () => {
    await seedAndInit();
    const { target } = mountModal();

    setInputValue(searchInput(target), "Percolateur");
    getByText(target, "button", "Créer « Percolateur »").click();

    await waitForCondition(
      () =>
        Array.from(target.querySelectorAll<HTMLElement>("[data-line-id]")).some(
          (el) => el.dataset.lineId === "custom:percolateur",
        ),
      "la ligne custom est rendue",
      100,
      flushSync,
    );
    const input = needInput(target, "Percolateur");
    expect(input.value).toBe("1");
    await waitForCondition(
      () => document.activeElement === input,
      "le focus est porté sur la quantité de la nouvelle ligne",
      100,
      flushSync,
    );
  });

  it("le type choisi sur la ligne custom est celui écrit au submit", async () => {
    await seedAndInit();
    const { target } = mountModal();

    setInputValue(searchInput(target), "Passoire géante");
    getByText(target, "button", "Créer « Passoire géante »").click();
    flushSync();

    const row = rowFor(target, "Passoire géante");
    setSelectValue(typeSelect(row), "tools");
    expect(typeSelect(row).value).toBe("tools");

    getByText(target, "button", "Enregistrer").click();
    await expectModalClosed(target);
    await waitForCondition(
      () => eventMaterielStore.items.some((i) => i.name === "Passoire géante"),
      "le besoin typé est écrit",
      100,
      flushSync,
    );
    const item = eventMaterielStore.items.find(
      (i) => i.name === "Passoire géante",
    );
    expect(item?.type).toBe("tools");
    expect(item?.status).toBe("to_find");
  });
});

describe("AddMaterielNeedsModal — groupes et filtres", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("les lignes sont regroupées par type avec des en-têtes", async () => {
    await seedAndInit({
      items: [
        makeEventMaterielRecord({
          name: "Tables pliantes",
          quantity: 2,
          type: "other",
        }),
        makeEventMaterielRecord({
          id: TEST_EM_HEADER2_ID,
          name: "Casserole spéciale",
          quantity: 1,
          type: "cooking",
        }),
      ],
    });
    const { target } = mountModal();

    expect(target.textContent).toContain("Cuisine");
    expect(target.textContent).toContain("Autre");
    expect(rowFor(target, "Tables pliantes")).toBeTruthy();
    expect(rowFor(target, "Casserole spéciale")).toBeTruthy();
  });

  it("le filtre Besoins déclarés et le filtre team masquent les bonnes lignes", async () => {
    await seedAndInit({
      items: [
        makeEventMaterielRecord({
          name: "Besoin déclaré",
          quantity: 2,
          type: "other",
        }),
      ],
    });
    const { target } = mountModal();

    // La ligne catalogue a une source team, mais aucun besoin déclaré.
    expect(rowFor(target, MATERIEL_NAME)).toBeTruthy();
    declaredToggle(target).click();
    flushSync();
    expect(declaredToggle(target).checked).toBe(true);

    expect(rowFor(target, "Besoin déclaré")).toBeTruthy();
    expect(queryByText(target, "span", MATERIEL_NAME)).toBeNull();

    declaredToggle(target).click();
    flushSync();
    expect(declaredToggle(target).checked).toBe(false);
    flushSync();
    const teamSelect = target.querySelector<HTMLSelectElement>(
      'select[aria-label="Filtrer par équipe"]',
    )!;
    setSelectValue(teamSelect, TEST_TEAM_ID);

    expect(rowFor(target, MATERIEL_NAME)).toBeTruthy();
    expect(queryByText(target, "span", "Besoin déclaré")).toBeNull();
  });
});

describe("AddMaterielNeedsModal — besoins génériques", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("section Besoins génériques au-dessus des groupes ; générique persisté catalogRef four, type other", async () => {
    await seedAndInit();
    const { target } = mountModal();

    const genericRow = rowFor(target, "Four");
    const section = genericRow.closest("section");
    expect(section?.textContent).toContain("Besoins génériques");

    const cuisineLabel = Array.from(target.querySelectorAll("span")).find(
      (span) => span.textContent?.trim() === "Cuisine",
    );
    expect(cuisineLabel).toBeTruthy();
    expect(
      section!.compareDocumentPosition(cuisineLabel!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    setInputValue(needInput(target, "Four"), "2");
    flushSync();
    getByText(target, "button", "Enregistrer").click();
    await expectModalClosed(target);

    await waitForCondition(
      () => eventMaterielStore.items.some((i) => i.name === "Four"),
      "le besoin générique est écrit",
      100,
      flushSync,
    );
    const item = eventMaterielStore.items.find((i) => i.name === "Four");
    expect(item?.catalogRef).toBe("four");
    expect(item?.type).toBe("other");
    expect(item?.quantity).toBe(2);
  });

  it("la recherche propose le générique Four sans offrir de création libre", async () => {
    await seedAndInit();
    const { target } = mountModal();

    setInputValue(searchInput(target), "four");
    flushSync();

    expect(rowFor(target, "Four")).toBeTruthy();
    expect(target.querySelector('[data-action="create-custom"]')).toBeNull();
  });
});

describe("AddMaterielNeedsModal — prêts annulés, confirmation et responsable", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("un prêt canceled seul est ignoré : source libre, nouvelle réservation créée", async () => {
    const canceled = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      status: "canceled",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 3,
        },
      ],
    });
    await seedAndInit({ quantity: 8, loans: [canceled] });
    const { target } = mountModal();

    const row = rowFor(target, MATERIEL_NAME);
    expect(row.textContent).not.toContain("Team One: 3");
    // La sous-ligne apparaît dès qu'un besoin est saisi (baseline à 0).
    setInputValue(needInput(target, MATERIEL_NAME), "2");
    const checkbox = rowFor(
      target,
      MATERIEL_NAME,
    ).querySelector<HTMLInputElement>(
      'input[aria-label="Réserver chez Team One"]',
    )!;
    expect(checkbox.disabled).toBe(false);
    expect(checkbox.checked).toBe(false);

    checkbox.click();
    flushSync();
    getByText(target, "button", "Enregistrer").click();
    flushSync();
    getByText(saveConfirmDialog(target), "button", "Confirmer").click();
    await expectModalClosed(target);

    const loans = await pb.collection("materiel_loan").getFullList();
    expect(loans).toHaveLength(2);
    expect(loans.find((loan) => loan.id === canceled.id)?.status).toBe(
      "canceled",
    );
    const created = loans.find((loan) => loan.id !== canceled.id);
    expect(created?.status).toBe("accepted");
    expect(created?.responsibleId).toBe(USER_ID);
  });

  it("un prêt refused seul est également ignoré", async () => {
    const refused = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      status: "refused",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    await seedAndInit({ quantity: 8, loans: [refused] });
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "2");
    const checkbox = rowFor(
      target,
      MATERIEL_NAME,
    ).querySelector<HTMLInputElement>(
      'input[aria-label="Réserver chez Team One"]',
    )!;
    expect(checkbox.disabled).toBe(false);
    expect(checkbox.checked).toBe(false);
  });

  it("canceled + actif : la baseline et l'éditabilité viennent de l'actif", async () => {
    const canceled = makeLoanRecord({
      id: "t12loan00000002",
      eventId: TEST_EVENT_ID,
      status: "canceled",
      startDate: "2026-12-19",
      endDate: "2026-12-20",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 5,
        },
      ],
    });
    const active = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      status: "accepted",
      startDate: "2026-12-19",
      endDate: "2026-12-20",
      responsibleId: "otheruser12345678",
      responsibleName: "Ancien responsable",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    await seedAndInit({
      quantity: 8,
      loans: [canceled, active],
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 2,
          type: "cooking",
        }),
      ],
    });
    const { target } = mountModal();

    expect(rowFor(target, MATERIEL_NAME).textContent).toContain(
      "Responsable : Ancien responsable",
    );
    // La réservation est plafonnée au besoin courant : on l'ouvre d'abord.
    setInputValue(needInput(target, MATERIEL_NAME), "5");
    setInputValue(reserveInput(rowFor(target, MATERIEL_NAME)), "3");
    getByText(target, "button", "Enregistrer").click();
    flushSync();

    const dialog = saveConfirmDialog(target);
    expect(dialog.textContent).toContain(
      "Les réservations existantes chez Team One seront modifiées (responsable de la réservation : Ancien responsable).",
    );
    expect(dialog.textContent).not.toContain(
      "retiré de la liste du matériel requis",
    );
    expectNoRemovedWording(dialog);
    getByText(dialog, "button", "Confirmer").click();
    await expectModalClosed(target);

    const loans = await pb.collection("materiel_loan").getFullList();
    const updated = loans.find((loan) => loan.id === active.id);
    expect(updated?.responsibleId).toBe("otheruser12345678");
    expect(updated?.responsibleName).toBe("Ancien responsable");
    expect(serverLoanItems(updated!).length).toBe(1);
    expect(loans.find((loan) => loan.id === canceled.id)?.status).toBe(
      "canceled",
    );
  });

  it("un prêt retourné figé reste verrouillé (non-régression)", async () => {
    const returned = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      status: "completed",
      returnedAt: "2026-12-18T09:00:00.000Z",
      startDate: "2026-12-19",
      endDate: "2026-12-20",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    await seedAndInit({ quantity: 8, loans: [returned] });
    const { target } = mountModal();

    const checkbox = rowFor(
      target,
      MATERIEL_NAME,
    ).querySelector<HTMLInputElement>(
      'input[aria-label="Réserver chez Team One"]',
    )!;
    expect(checkbox.disabled).toBe(true);
    expect(reserveInput(rowFor(target, MATERIEL_NAME)).value).toBe("2");
  });

  it("source compatible réservée depuis le besoin générique : prêt créé au plafond du besoin générique", async () => {
    currentFakePb().seed("materiel", [
      makeMaterielRecord({
        name: "Gamelle Inox 50L",
        type: "cooking",
        quantity: 4,
      }),
    ]);
    currentFakePb().seed("materiel_loan", []);
    currentFakePb().seed("event_materiel", []);
    await materielStore.initialize();
    await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
    await waitForTick(5);
    installLoanProjectionHook();
    const { target } = mountModal();

    setInputValue(searchInput(target), "gamelle");
    flushSync();
    const row = rowFor(target, "Gamelle");
    setInputValue(needInput(target, "Gamelle"), "2");
    const details = row.querySelector("details");
    if (details) details.open = true;
    const checkbox = row.querySelector<HTMLInputElement>(
      'input[aria-label="Réserver chez Team One"]',
    )!;
    expect(checkbox).not.toBeNull();
    checkbox.click();
    flushSync();
    expect(reserveInput(row).value).toBe("2");

    getByText(target, "button", "Enregistrer").click();
    flushSync();
    getByText(saveConfirmDialog(target), "button", "Confirmer").click();
    await expectModalClosed(target);

    const loans = await pb.collection("materiel_loan").getFullList();
    expect(loans).toHaveLength(1);
    expect(serverLoanItems(loans[0]!)).toEqual([
      expect.objectContaining({
        materielId: TEST_MATERIEL_ID,
        materielName: "Gamelle Inox 50L",
        quantity: 2,
      }),
    ]);
    const items = await pb.collection("event_materiel").getFullList();
    const header = items.find(
      (item) => item.name === "Gamelle" && !item.groupId,
    );
    expect(header?.quantity).toBe(2);
    expect(
      items.some(
        (item) =>
          item.groupId === header?.id &&
          item.sourceMaterielId === TEST_MATERIEL_ID &&
          item.quantity === 2,
      ),
    ).toBe(true);
  });

  it("annuler la confirmation de création ne produit aucune écriture", async () => {
    await seedAndInit({ quantity: 8 });
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "2");
    rowFor(target, MATERIEL_NAME)
      .querySelector<HTMLInputElement>(
        'input[aria-label="Réserver chez Team One"]',
      )!
      .click();
    flushSync();
    getByText(target, "button", "Enregistrer").click();
    flushSync();

    const dialog = saveConfirmDialog(target);
    getByText(dialog, "button", "Annuler").click();
    flushSync();

    expect(await pb.collection("materiel_loan").getFullList()).toHaveLength(0);
    expect(await pb.collection("event_materiel").getFullList()).toHaveLength(0);
    expect(toastStub.success).not.toHaveBeenCalled();
  });

  it("annulation du prêt pendant l'ouverture : la team repart à baseline 0 décochée", async () => {
    const active = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      status: "accepted",
      startDate: "2026-12-19",
      endDate: "2026-12-20",
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    await seedAndInit({ quantity: 8, loans: [active] });
    const { target } = mountModal();

    // Besoin > 0 : la sous-ligne reste visible après l'annulation (baseline 0).
    setInputValue(needInput(target, MATERIEL_NAME), "2");
    setInputValue(reserveInput(rowFor(target, MATERIEL_NAME)), "1");
    await materielStore.cancelLoan(active.id);
    await waitForCondition(
      () =>
        materielStore.getLoanById(active.id)?.status === "canceled" &&
        rowFor(target, MATERIEL_NAME).querySelector<HTMLInputElement>(
          'input[aria-label="Réserver chez Team One"]',
        )?.checked === false,
      "la sélection est réinitialisée après annulation",
      100,
      flushSync,
    );

    const checkbox = rowFor(
      target,
      MATERIEL_NAME,
    ).querySelector<HTMLInputElement>(
      'input[aria-label="Réserver chez Team One"]',
    )!;
    expect(checkbox.disabled).toBe(false);
    expect(rowFor(target, MATERIEL_NAME).textContent).not.toContain(
      "Team One: 2",
    );
  });
});

describe("AddMaterielNeedsModal — apports, hints et Échap", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("badges Ok / À vérifier = totaux tous apports ; Réservé à = détail étranger", async () => {
    const myLoan = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      status: "accepted",
      startDate: "2026-12-19",
      endDate: "2026-12-20",
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    await seedAndInit({
      loans: [myLoan],
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 10,
          type: "cooking",
        }),
        makeEventMaterielRecord({
          id: TEST_EM_ALLOC_ID,
          name: MATERIEL_NAME,
          quantity: 2,
          type: "cooking",
          groupId: TEST_EM_HEADER_ID,
          status: "confirmed",
          who: "Jean",
        }),
        makeEventMaterielRecord({
          id: TEST_EM_ALLOC2_ID,
          name: MATERIEL_NAME,
          quantity: 1,
          type: "cooking",
          groupId: TEST_EM_HEADER_ID,
          status: "to_check",
          who: "Marie",
        }),
        makeEventMaterielRecord({
          id: "t12evem00000006",
          name: MATERIEL_NAME,
          quantity: 3,
          type: "cooking",
          groupId: TEST_EM_HEADER_ID,
          status: "confirmed",
          loanId: "foreignloan00001",
          fromTeamName: "Team Étrangère",
          who: "ghald",
        }),
        makeEventMaterielRecord({
          id: "t12evem00000007",
          name: MATERIEL_NAME,
          quantity: 2,
          type: "cooking",
          groupId: TEST_EM_HEADER_ID,
          status: "confirmed",
          loanId: TEST_LOAN_ID,
          fromTeamName: "Team One",
          who: "test-user",
        }),
      ],
    });
    const { target } = mountModal();
    const row = rowFor(target, MATERIEL_NAME);

    // Même invariant que la card : Ok = tous les confirmés (manuel 2 +
    // étranger 3 + mon prêt 2), À vérifier = tous les to_check.
    expect(row.textContent).toContain("Ok ×7");
    expect(row.textContent).toContain("À vérifier ×1");
    expect(row.textContent).toContain("Réservé à Team Étrangère ×3");
    expect(row.textContent).not.toContain("Réservé à Team One");
    expect(
      row.querySelector('input[aria-label="Réserver chez Team Étrangère"]'),
    ).toBeNull();
    // Mon prêt est éditable : aucun plancher ne subsiste (les apports
    // manuels et étrangers ne planchent plus, la route tranche à l'envoi).
    expect(row.textContent).not.toContain("Minimum");
    setInputValue(needInput(target, MATERIEL_NAME), "0");
    expect(
      rowFor(target, MATERIEL_NAME).textContent!.replace(/\s+/g, " "),
    ).toContain(
      "0 supprime ce besoin et ses apports (Ok ×7 · À vérifier ×1) à l'enregistrement.",
    );
  });

  it("hints de réservation : modifiée avec avant→après, retirée à zéro", async () => {
    const loan = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      status: "accepted",
      startDate: "2026-12-19",
      endDate: "2026-12-20",
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 3,
        },
      ],
    });
    await seedAndInit({
      quantity: 8,
      loans: [loan],
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 3,
          type: "cooking",
        }),
      ],
    });
    const { target } = mountModal();

    setInputValue(reserveInput(rowFor(target, MATERIEL_NAME)), "1");
    expect(rowFor(target, MATERIEL_NAME).textContent).toContain(
      "Réservation modifiée à l'enregistrement (3 → 1)",
    );

    setInputValue(reserveInput(rowFor(target, MATERIEL_NAME)), "0");
    expect(rowFor(target, MATERIEL_NAME).textContent).toContain(
      "Réservation retirée à l'enregistrement",
    );
  });

  it("Échap sur la confirmation ouverte ne ferme qu'elle ; second Échap ferme la modale", async () => {
    await seedAndInit({ quantity: 8 });
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "5");
    rowFor(target, MATERIEL_NAME)
      .querySelector<HTMLInputElement>(
        'input[aria-label="Réserver chez Team One"]',
      )!
      .click();
    flushSync();
    getByText(target, "button", "Enregistrer").click();
    flushSync();
    expect(() => saveConfirmDialog(target)).not.toThrow();

    pressEscape();
    expect(modalDialog(target)?.textContent).toContain("Ajouter du matériel");
    expect(() => saveConfirmDialog(target)).toThrow();
    expect(needInput(target, MATERIEL_NAME).value).toBe("5");

    pressEscape();
    await expectModalClosed(target);
  });
});

describe("AddMaterielNeedsModal — cascade du 0", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  const FOREIGN_LOAN_ID = "foreignloan00001";

  function foreignAllocation() {
    return makeEventMaterielRecord({
      id: TEST_EM_ALLOC_ID,
      name: MATERIEL_NAME,
      quantity: 3,
      type: "cooking",
      groupId: TEST_EM_HEADER_ID,
      status: "confirmed",
      loanId: FOREIGN_LOAN_ID,
      sourceMaterielId: TEST_MATERIEL_ID,
      fromTeamName: "Team Étrangère",
      who: "ghald",
    });
  }

  it("0 + mon prêt modifiable : prêt vidé conservé, header supprimé, jamais cancelLoan", async () => {
    const cancelSpy = vi.spyOn(materielStore, "cancelLoan");
    const loan = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      eventName: "T12 Harness Event",
      borrowerUser: USER_ID,
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    await seedAndInit({
      loans: [loan],
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 5,
          type: "cooking",
        }),
        makeEventMaterielRecord({
          id: TEST_EM_ALLOC_ID,
          name: MATERIEL_NAME,
          quantity: 2,
          type: "cooking",
          groupId: TEST_EM_HEADER_ID,
          status: "confirmed",
          loanId: TEST_LOAN_ID,
          sourceMaterielId: TEST_MATERIEL_ID,
          fromTeamName: "Team One",
          who: "test-user",
        }),
      ],
    });
    installLoanProjectionHook();
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "0");
    getByText(target, "button", "Enregistrer").click();
    flushSync();

    const dialog = confirmDialog(target);
    expect(dialog.textContent).toContain(
      "L'élément dont le besoin est passé à 0 sera retiré de la liste du matériel requis pour l'événement.",
    );
    expect(dialog.textContent).toContain(
      "La réservation de l'équipe Team One sera modifiée en conséquence.",
    );
    expectNoRemovedWording(dialog);
    getByText(dialog, "button", "Confirmer").click();
    await expectModalClosed(target);

    await waitForCondition(
      () => eventMaterielStore.headers.length === 0,
      "le header est supprimé après vidage du prêt",
      100,
      flushSync,
    );
    const server = (await pb
      .collection("materiel_loan")
      .getOne(loan.id)) as unknown as Record<string, unknown>;
    expect(serverLoanItems(server)).toEqual([]);
    expect(server.status).toBe("accepted");
    expect(cancelSpy).not.toHaveBeenCalled();
  });

  it("0 sur un header auto-créé : le serveur le retire, le bilan compte le retrait sans erreur", async () => {
    const loan = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      eventName: "T12 Harness Event",
      borrowerUser: USER_ID,
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    const deleteSpy = vi.spyOn(
      eventMaterielStore,
      "deleteItemAndRemoveFromLoan",
    );
    await seedAndInit({
      loans: [loan],
      items: [
        // Header auto-créé (marqueur loanId) et son allocation de prêt.
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 2,
          type: "cooking",
          loanId: TEST_LOAN_ID,
        }),
        makeEventMaterielRecord({
          id: TEST_EM_ALLOC_ID,
          name: MATERIEL_NAME,
          quantity: 2,
          type: "cooking",
          groupId: TEST_EM_HEADER_ID,
          status: "confirmed",
          loanId: TEST_LOAN_ID,
          sourceMaterielId: TEST_MATERIEL_ID,
          fromTeamName: "Team One",
          who: "test-user",
        }),
      ],
    });
    installLoanProjectionHook();
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "0");
    getByText(target, "button", "Enregistrer").click();
    flushSync();

    const dialog = confirmDialog(target);
    expect(dialog.textContent).toContain(
      "L'élément dont le besoin est passé à 0 sera retiré de la liste du matériel requis pour l'événement.",
    );
    getByText(dialog, "button", "Confirmer").click();
    await expectModalClosed(target);

    await waitForCondition(
      () => eventMaterielStore.count === 0,
      "le header auto-créé est retiré par le planificateur serveur",
      100,
      flushSync,
    );
    expect(deleteSpy).not.toHaveBeenCalled();
    expect(toastStub.error).not.toHaveBeenCalled();
    expect(
      toastStub.success.mock.calls.some((call) =>
        String(call[0]).includes("1 retiré"),
      ),
    ).toBe(true);
  });

  it("0 + mon prêt figé : plancher à la baseline", async () => {
    const loan = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      eventName: "T12 Harness Event",
      status: "accepted",
      startDate: "2026-12-01",
      endDate: "2026-12-20",
      borrowerUser: USER_ID,
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    await seedAndInit({
      loans: [loan],
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 5,
          type: "cooking",
        }),
        makeEventMaterielRecord({
          id: TEST_EM_ALLOC_ID,
          name: MATERIEL_NAME,
          quantity: 2,
          type: "cooking",
          groupId: TEST_EM_HEADER_ID,
          status: "confirmed",
          loanId: TEST_LOAN_ID,
          sourceMaterielId: TEST_MATERIEL_ID,
          fromTeamName: "Team One",
          who: "test-user",
        }),
      ],
    });
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "0");
    expect(needInput(target, MATERIEL_NAME).value).toBe("2");
  });

  it("0 + prêt étranger : route appelée (groupée) avant la suppression du header", async () => {
    await seedAndInit({
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 5,
          type: "cooking",
        }),
        foreignAllocation(),
      ],
    });
    const order: string[] = [];
    const fake = currentFakePb();
    vi.spyOn(fake, "send").mockImplementation((async (
      path: string,
      options?: { body?: { loanId?: string } },
    ) => {
      order.push("route");
      expect(path).toBe("/api/enka/event-loan-reduce");
      expect(options?.body).toEqual({
        eventId: TEST_EVENT_ID,
        loanId: FOREIGN_LOAN_ID,
        items: [{ materielId: TEST_MATERIEL_ID, quantity: 0 }],
        // Le service joint le jour local courant (phase éditable côté route).
        clientToday: todayInputDate(),
      });
      // Effet serveur simulé : la route supprime l'allocation étrangère
      // (delete + événement realtime, comme le vrai serveur après commit).
      const records = fake.records("event_materiel");
      const index = records.findIndex((r) => r.id === TEST_EM_ALLOC_ID);
      if (index >= 0) {
        const [removed] = records.splice(index, 1);
        fake.emit("event_materiel", "delete", { ...removed });
      }
      return { ok: true, loanId: options?.body?.loanId, items: [] };
    }) as never);
    const originalDelete =
      eventMaterielStore.deleteItemAndRemoveFromLoan.bind(eventMaterielStore);
    vi.spyOn(
      eventMaterielStore,
      "deleteItemAndRemoveFromLoan",
    ).mockImplementation((async (itemId: string) => {
      order.push("delete");
      return originalDelete(itemId);
    }) as never);

    const { target } = mountModal();
    setInputValue(needInput(target, MATERIEL_NAME), "0");
    getByText(target, "button", "Enregistrer").click();
    flushSync();

    const dialog = confirmDialog(target);
    expect(dialog.textContent).toContain("Supprimer des besoins ?");
    expect(dialog.textContent).toContain(
      "La réservation de l'équipe Team Étrangère sera modifiée en conséquence.",
    );
    expectNoRemovedWording(dialog);
    getByText(dialog, "button", "Confirmer").click();
    await expectModalClosed(target);

    await waitForCondition(
      () => eventMaterielStore.headers.length === 0,
      "le header est supprimé après la réduction étrangère",
      100,
      flushSync,
    );
    expect(order).toEqual(["route", "delete"]);
    expect(await pb.collection("event_materiel").getFullList()).toHaveLength(0);
  });

  it("échec de la route : header et apports intacts, erreur serveur remontée, modale ouverte", async () => {
    await seedAndInit({
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 5,
          type: "cooking",
        }),
        foreignAllocation(),
        makeEventMaterielRecord({
          id: TEST_EM_ALLOC2_ID,
          name: MATERIEL_NAME,
          quantity: 1,
          type: "cooking",
          groupId: TEST_EM_HEADER_ID,
          status: "confirmed",
          who: "Jean",
        }),
      ],
    });
    vi.spyOn(currentFakePb(), "send").mockRejectedValue(
      Object.assign(new Error("boom"), {
        status: 400,
        response: { message: "Réduction refusée par le serveur (sonde)" },
      }),
    );

    const { target } = mountModal();
    setInputValue(needInput(target, MATERIEL_NAME), "0");
    getByText(target, "button", "Enregistrer").click();
    flushSync();
    getByText(confirmDialog(target), "button", "Confirmer").click();

    await waitForCondition(
      () =>
        toastStub.error.mock.calls.some(
          (call) => call[0] === "Réduction refusée par le serveur (sonde)",
        ),
      "le message serveur de la route est remonté",
      100,
      flushSync,
    );
    expect(modalDialog(target)?.textContent).toContain("Ajouter du matériel");
    const serverItems = (await pb
      .collection("event_materiel")
      .getFullList()) as unknown as Array<Record<string, unknown>>;
    expect(serverItems).toHaveLength(3);
    expect(serverItems.find((i) => i.id === TEST_EM_HEADER_ID)?.quantity).toBe(
      5,
    );
  });

  it("échec de la route après un prêt déjà vidé : bilan des écritures passées, rejeu sans doublon", async () => {
    const myLoan = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      eventName: "T12 Harness Event",
      status: "accepted",
      startDate: "2026-12-19",
      endDate: "2026-12-20",
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    await seedAndInit({
      loans: [myLoan],
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 5,
          type: "cooking",
        }),
        foreignAllocation(),
      ],
    });
    const fake = currentFakePb();
    let routeCalls = 0;
    vi.spyOn(fake, "send").mockImplementation((async (
      path: string,
      options?: { body?: { loanId?: string } },
    ) => {
      routeCalls++;
      if (routeCalls === 1) {
        throw Object.assign(new Error("boom"), {
          status: 400,
          response: { message: "Réduction refusée par le serveur (sonde)" },
        });
      }
      expect(path).toBe("/api/enka/event-loan-reduce");
      // Effet serveur simulé, comme le test de succès de la route ci-dessus.
      const records = fake.records("event_materiel");
      const index = records.findIndex((r) => r.id === TEST_EM_ALLOC_ID);
      if (index >= 0) {
        const [removed] = records.splice(index, 1);
        fake.emit("event_materiel", "delete", { ...removed });
      }
      return { ok: true, loanId: options?.body?.loanId, items: [] };
    }) as never);

    const { target } = mountModal();
    setInputValue(needInput(target, MATERIEL_NAME), "0");
    getByText(target, "button", "Enregistrer").click();
    flushSync();
    getByText(confirmDialog(target), "button", "Confirmer").click();

    await waitForCondition(
      () =>
        toastStub.warning.mock.calls.some(
          (call) => call[0] === "Déjà enregistré : 1 prêt.",
        ),
      "le bilan des écritures déjà commitées est affiché",
      100,
      flushSync,
    );
    // Le prêt vidé a été écrit AVANT l'échec de la route.
    const afterFailure = (await pb
      .collection("materiel_loan")
      .getOne(myLoan.id)) as unknown as Record<string, unknown>;
    expect(serverLoanItems(afterFailure)).toEqual([]);
    expect(modalDialog(target)?.textContent).toContain("Ajouter du matériel");

    // Rejeu : la route passe cette fois, sans réécrire le prêt ni le dupliquer.
    getByText(target, "button", "Enregistrer").click();
    flushSync();
    getByText(confirmDialog(target), "button", "Confirmer").click();
    await expectModalClosed(target);
    await waitForCondition(
      () => eventMaterielStore.headers.length === 0,
      "le rejeu supprime le header après la réduction réussie",
      100,
      flushSync,
    );

    const loans = await pb.collection("materiel_loan").getFullList();
    expect(loans).toHaveLength(1);
    expect(loans[0].status).toBe("accepted");
    expect(
      serverLoanItems(loans[0] as unknown as Record<string, unknown>),
    ).toEqual([]);
    expect(await pb.collection("event_materiel").getFullList()).toHaveLength(0);
  });

  it("baisse partielle sous un apport étranger : aucun appel route", async () => {
    await seedAndInit({
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 10,
          type: "cooking",
        }),
        foreignAllocation(),
      ],
    });
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "2");
    getByText(target, "button", "Enregistrer").click();
    await expectModalClosed(target);

    expect(
      currentFakePb().sendCalls.filter(
        (call) => call.path === "/api/enka/event-loan-reduce",
      ),
    ).toHaveLength(0);
    const serverItems = (await pb
      .collection("event_materiel")
      .getFullList()) as unknown as Array<Record<string, unknown>>;
    expect(serverItems.find((i) => i.id === TEST_EM_HEADER_ID)?.quantity).toBe(
      2,
    );
    expect(serverItems.find((i) => i.id === TEST_EM_ALLOC_ID)?.quantity).toBe(
      3,
    );
  });

  it("clamp : la réservation ne dépasse jamais le besoin courant", async () => {
    const loan = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      status: "accepted",
      startDate: "2026-12-19",
      endDate: "2026-12-20",
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 3,
        },
      ],
    });
    await seedAndInit({
      quantity: 8,
      loans: [loan],
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 3,
          type: "cooking",
        }),
      ],
    });
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "1");
    setInputValue(reserveInput(rowFor(target, MATERIEL_NAME)), "3");
    expect(reserveInput(rowFor(target, MATERIEL_NAME)).value).toBe("1");
  });

  it("clamp dispo : une saisie tapée au-delà de la disponibilité est bornée à la dispo, à l'état comme au save", async () => {
    await seedAndInit({ quantity: 2 });
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "5");
    rowFor(target, MATERIEL_NAME)
      .querySelector<HTMLInputElement>(
        'input[aria-label="Réserver chez Team One"]',
      )!
      .click();
    flushSync();
    const row = rowFor(target, MATERIEL_NAME);
    expect(reserveInput(row).value).toBe("2");
    // Le bouton + est déjà désactivé à la dispo relative.
    const plus = row.querySelector<HTMLButtonElement>(
      'button[aria-label="Augmenter la réservation"]',
    )!;
    expect(plus.disabled).toBe(true);

    setInputValue(reserveInput(row), "5");
    expect(reserveInput(rowFor(target, MATERIEL_NAME)).value).toBe("2");

    getByText(target, "button", "Enregistrer").click();
    flushSync();
    getByText(saveConfirmDialog(target), "button", "Confirmer").click();
    await expectModalClosed(target);

    await waitForCondition(
      () => materielStore.loans.length === 1,
      "le prêt est écrit",
      100,
      flushSync,
    );
    const loans = await pb.collection("materiel_loan").getFullList();
    expect(serverLoanItems(loans[0])).toEqual([
      {
        materielId: TEST_MATERIEL_ID,
        materielName: MATERIEL_NAME,
        quantity: 2,
      },
    ]);
    const need = eventMaterielStore.items.find(
      (i) => i.name === MATERIEL_NAME && !i.groupId,
    );
    expect(need?.quantity).toBe(5);
  });

  it("clamp besoin : baisser le besoin sous une réservation existante la reclampe", async () => {
    await seedAndInit({ quantity: 8 });
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "5");
    rowFor(target, MATERIEL_NAME)
      .querySelector<HTMLInputElement>(
        'input[aria-label="Réserver chez Team One"]',
      )!
      .click();
    flushSync();
    expect(reserveInput(rowFor(target, MATERIEL_NAME)).value).toBe("5");

    setInputValue(needInput(target, MATERIEL_NAME), "2");
    expect(reserveInput(rowFor(target, MATERIEL_NAME)).value).toBe("2");

    getByText(target, "button", "Enregistrer").click();
    flushSync();
    getByText(saveConfirmDialog(target), "button", "Confirmer").click();
    await expectModalClosed(target);

    await waitForCondition(
      () => materielStore.loans.length === 1,
      "le prêt est écrit",
      100,
      flushSync,
    );
    const loans = await pb.collection("materiel_loan").getFullList();
    expect(serverLoanItems(loans[0])).toEqual([
      {
        materielId: TEST_MATERIEL_ID,
        materielName: MATERIEL_NAME,
        quantity: 2,
      },
    ]);
  });
});

describe("AddMaterielNeedsModal — ligne tardive pendant l'ouverture", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("un header créé pendant l'ouverture n'est ni un changement fantôme ni supprimé par un save sans rapport", async () => {
    await seedAndInit({
      items: [
        makeEventMaterielRecord({
          name: "Tables pliantes",
          quantity: 2,
          type: "other",
        }),
      ],
    });
    const { target } = mountModal();

    // Un collègue crée le besoin Gastro pendant que la modale est ouverte :
    // la ligne adopte le header (son id devient header:<id>, sans entrée
    // dans les quantités éditées) — son besoin initial doit faire foi.
    const late = await eventMaterielStore.addItem(
      {
        eventId: TEST_EVENT_ID,
        name: MATERIEL_NAME,
        quantity: 4,
        type: "cooking",
        status: "to_find",
      },
      USER_ID,
    );
    await waitForCondition(
      () => needInput(target, MATERIEL_NAME).value === "4",
      "la ligne tardive affiche son besoin initial",
      100,
      flushSync,
    );
    const save = getByText(
      target,
      "button",
      "Enregistrer",
    ) as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    // Un save sans rapport (autre ligne) laisse le header tardif intact.
    setInputValue(needInput(target, "Tables pliantes"), "3");
    getByText(target, "button", "Enregistrer").click();
    await expectModalClosed(target);

    const serverItems = (await pb
      .collection("event_materiel")
      .getFullList()) as unknown as Array<Record<string, unknown>>;
    expect(serverItems.find((i) => i.id === late.id)?.quantity).toBe(4);
    expect(
      serverItems.find((i) => i.name === "Tables pliantes")?.quantity,
    ).toBe(3);
  });
});

describe("AddMaterielNeedsModal — deux équipes dans la même session", () => {
  const TEAM2_ID = "t12team00000002";
  const TEAM2_MATERIEL_ID = "t12mater0000002";
  const TEAM1_15CM_ID = "t12mater0000003";

  beforeEach(async () => {
    teamsMock.myTeams = [
      { id: TEST_TEAM_ID, name: "Team One" },
      { id: TEAM2_ID, name: "Team Two" },
    ];
    await resetState();
  });
  afterEach(() => {
    teamsMock.myTeams = [{ id: TEST_TEAM_ID, name: "Team One" }];
    cleanupSvelte();
  });

  it("réservations créées sur les deux teams dans la même session, filtre team exercé", async () => {
    currentFakePb().seed("materiel", [
      makeMaterielRecord({
        name: MATERIEL_NAME,
        type: "cooking",
        quantity: 8,
      }),
      makeMaterielRecord({
        id: TEAM2_MATERIEL_ID,
        teamId: TEAM2_ID,
        name: MATERIEL_NAME,
        type: "cooking",
        quantity: 8,
      }),
      makeMaterielRecord({
        id: TEAM1_15CM_ID,
        name: "Gastro 1/1 (15cm)",
        type: "cooking",
        quantity: 4,
      }),
    ]);
    currentFakePb().seed("materiel_loan", []);
    currentFakePb().seed("event_materiel", []);
    await materielStore.initialize();
    await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
    await waitForTick(5);

    const { target } = mountModal();
    const reserveCheckbox = (teamName: string): HTMLInputElement => {
      const checkbox = rowFor(
        target,
        MATERIEL_NAME,
      ).querySelector<HTMLInputElement>(
        `input[aria-label="Réserver chez ${teamName}"]`,
      );
      if (!checkbox) throw new Error(`Case « ${teamName} » introuvable`);
      return checkbox;
    };

    setInputValue(needInput(target, MATERIEL_NAME), "6");
    reserveCheckbox("Team One").click();
    flushSync();
    setInputValue(reserveInput(rowFor(target, MATERIEL_NAME), "Team One"), "2");
    reserveCheckbox("Team Two").click();
    flushSync();
    setInputValue(reserveInput(rowFor(target, MATERIEL_NAME), "Team Two"), "3");

    // Filtre team exercé : la ligne partagée reste, celle de Team One seule part.
    expect(rowFor(target, "Gastro 1/1 (15cm)")).toBeTruthy();
    const teamSelect = target.querySelector<HTMLSelectElement>(
      'select[aria-label="Filtrer par équipe"]',
    )!;
    setSelectValue(teamSelect, TEAM2_ID);
    expect(rowFor(target, MATERIEL_NAME)).toBeTruthy();
    expect(queryByText(target, "span", "Gastro 1/1 (15cm)")).toBeNull();
    setSelectValue(teamSelect, "");

    getByText(target, "button", "Enregistrer").click();
    flushSync();
    getByText(saveConfirmDialog(target), "button", "Confirmer").click();
    await expectModalClosed(target);
    await waitForCondition(
      () => materielStore.loans.length === 2,
      "les deux prêts sont écrits",
      100,
      flushSync,
    );

    const loans = await pb.collection("materiel_loan").getFullList();
    expect(loans).toHaveLength(2);
    const loanTeamOne = loans.find((loan) => loan.ownerId === TEST_TEAM_ID);
    const loanTeamTwo = loans.find((loan) => loan.ownerId === TEAM2_ID);
    expect(
      serverLoanItems(loanTeamOne as unknown as Record<string, unknown>),
    ).toEqual([
      {
        materielId: TEST_MATERIEL_ID,
        materielName: MATERIEL_NAME,
        quantity: 2,
      },
    ]);
    expect(
      serverLoanItems(loanTeamTwo as unknown as Record<string, unknown>),
    ).toEqual([
      {
        materielId: TEAM2_MATERIEL_ID,
        materielName: MATERIEL_NAME,
        quantity: 3,
      },
    ]);
    const need = eventMaterielStore.items.find(
      (i) => i.name === MATERIEL_NAME && !i.groupId,
    );
    expect(need?.quantity).toBe(6);
  });
});

describe("AddMaterielNeedsModal — wording de confirmation (conséquences)", () => {
  beforeEach(resetState);
  afterEach(() => {
    teamsMock.myTeams = [{ id: TEST_TEAM_ID, name: "Team One" }];
    cleanupSvelte();
  });

  it("deux suppressions : accord pluriel, équipes des deux lignes nommées une fois", async () => {
    const loan = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      eventName: "T12 Harness Event",
      borrowerUser: USER_ID,
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    await seedAndInit({
      loans: [loan],
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 5,
          type: "cooking",
        }),
        makeEventMaterielRecord({
          id: TEST_EM_ALLOC_ID,
          name: MATERIEL_NAME,
          quantity: 2,
          type: "cooking",
          groupId: TEST_EM_HEADER_ID,
          status: "confirmed",
          loanId: TEST_LOAN_ID,
          sourceMaterielId: TEST_MATERIEL_ID,
          fromTeamName: "Team One",
          who: "test-user",
        }),
        makeEventMaterielRecord({
          id: TEST_EM_HEADER2_ID,
          name: "Casserole spéciale",
          quantity: 4,
          type: "cooking",
        }),
        makeEventMaterielRecord({
          id: TEST_EM_ALLOC2_ID,
          name: "Casserole spéciale",
          quantity: 3,
          type: "cooking",
          groupId: TEST_EM_HEADER2_ID,
          status: "confirmed",
          loanId: "foreignloan00001",
          sourceMaterielId: TEST_MATERIEL_ID,
          fromTeamName: "Team Étrangère",
          who: "ghald",
        }),
      ],
    });
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "0");
    setInputValue(needInput(target, "Casserole spéciale"), "0");
    getByText(target, "button", "Enregistrer").click();
    flushSync();

    const dialog = confirmDialog(target);
    expect(dialog.textContent).toContain(
      "Les 2 éléments dont le besoin est passé à 0 seront retirés de la liste du matériel requis pour l'événement.",
    );
    expect(dialog.textContent).toMatch(
      /Les réservations des équipes (Team One et Team Étrangère|Team Étrangère et Team One) seront modifiées en conséquence\./,
    );
    expect(occurrences(dialog.textContent!, "Team One")).toBe(1);
    expect(occurrences(dialog.textContent!, "Team Étrangère")).toBe(1);
    expectNoRemovedWording(dialog);
    getByText(dialog, "button", "Annuler").click();
  });

  it("suppression + réduction de la même équipe : une seule mention de l'équipe", async () => {
    const MATERIEL_B_ID = "t12mater0000009";
    const MATERIEL_B_NAME = "Casserole spéciale";
    const loan = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      eventName: "T12 Harness Event",
      borrowerUser: USER_ID,
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
        {
          materielId: MATERIEL_B_ID,
          materielName: MATERIEL_B_NAME,
          quantity: 3,
        },
      ],
    });
    currentFakePb().seed("materiel", [
      makeMaterielRecord({
        name: MATERIEL_NAME,
        type: "cooking",
        quantity: 8,
      }),
      makeMaterielRecord({
        id: MATERIEL_B_ID,
        name: MATERIEL_B_NAME,
        type: "cooking",
        quantity: 8,
      }),
    ]);
    currentFakePb().seed("materiel_loan", [loan]);
    currentFakePb().seed("event_materiel", [
      makeEventMaterielRecord({
        name: MATERIEL_NAME,
        quantity: 5,
        type: "cooking",
      }),
      makeEventMaterielRecord({
        id: TEST_EM_ALLOC_ID,
        name: MATERIEL_NAME,
        quantity: 2,
        type: "cooking",
        groupId: TEST_EM_HEADER_ID,
        status: "confirmed",
        loanId: TEST_LOAN_ID,
        sourceMaterielId: TEST_MATERIEL_ID,
        fromTeamName: "Team One",
        who: "test-user",
      }),
      makeEventMaterielRecord({
        id: TEST_EM_HEADER2_ID,
        name: MATERIEL_B_NAME,
        quantity: 4,
        type: "cooking",
      }),
      makeEventMaterielRecord({
        id: TEST_EM_ALLOC2_ID,
        name: MATERIEL_B_NAME,
        quantity: 3,
        type: "cooking",
        groupId: TEST_EM_HEADER2_ID,
        status: "confirmed",
        loanId: TEST_LOAN_ID,
        sourceMaterielId: MATERIEL_B_ID,
        fromTeamName: "Team One",
        who: "test-user",
      }),
    ]);
    await materielStore.initialize();
    await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
    await waitForTick(5);
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "0");
    setInputValue(reserveInput(rowFor(target, MATERIEL_B_NAME)), "1");
    getByText(target, "button", "Enregistrer").click();
    flushSync();

    const dialog = confirmDialog(target);
    expect(dialog.textContent).toContain(
      "L'élément dont le besoin est passé à 0 sera retiré de la liste du matériel requis pour l'événement.",
    );
    expect(dialog.textContent).toContain(
      "La réservation de l'équipe Team One sera modifiée en conséquence.",
    );
    // Suppression et réduction de la même équipe : une seule phrase de
    // baisse fusionnée, l'équipe nommée une seule fois.
    expect(occurrences(dialog.textContent!, "en conséquence")).toBe(1);
    expect(occurrences(dialog.textContent!, "Team One")).toBe(1);
    expectNoRemovedWording(dialog);
    getByText(dialog, "button", "Annuler").click();
  });

  it("suppression chez Team One + réduction chez Team Two : union des équipes dans la seule phrase de baisse", async () => {
    const TEAM2_ID = "t12team00000002";
    const MATERIEL_B_ID = "t12mater0000009";
    const MATERIEL_B_NAME = "Casserole spéciale";
    const TEAM2_LOAN_ID = "t12loan00000002";
    teamsMock.myTeams = [
      { id: TEST_TEAM_ID, name: "Team One" },
      { id: TEAM2_ID, name: "Team Two" },
    ];
    const loanOne = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      eventName: "T12 Harness Event",
      borrowerUser: USER_ID,
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    const loanTwo = makeLoanRecord({
      id: TEAM2_LOAN_ID,
      eventId: TEST_EVENT_ID,
      eventName: "T12 Harness Event",
      borrowerUser: USER_ID,
      responsibleId: USER_ID,
      responsibleName: "test-user",
      ownerId: TEAM2_ID,
      ownerName: "Team Two",
      materiels: [
        {
          materielId: MATERIEL_B_ID,
          materielName: MATERIEL_B_NAME,
          quantity: 3,
        },
      ],
    });
    currentFakePb().seed("materiel", [
      makeMaterielRecord({
        name: MATERIEL_NAME,
        type: "cooking",
        quantity: 8,
      }),
      makeMaterielRecord({
        id: MATERIEL_B_ID,
        teamId: TEAM2_ID,
        name: MATERIEL_B_NAME,
        type: "cooking",
        quantity: 8,
      }),
    ]);
    currentFakePb().seed("materiel_loan", [loanOne, loanTwo]);
    currentFakePb().seed("event_materiel", [
      makeEventMaterielRecord({
        name: MATERIEL_NAME,
        quantity: 5,
        type: "cooking",
      }),
      makeEventMaterielRecord({
        id: TEST_EM_ALLOC_ID,
        name: MATERIEL_NAME,
        quantity: 2,
        type: "cooking",
        groupId: TEST_EM_HEADER_ID,
        status: "confirmed",
        loanId: TEST_LOAN_ID,
        sourceMaterielId: TEST_MATERIEL_ID,
        fromTeamName: "Team One",
        who: "test-user",
      }),
      makeEventMaterielRecord({
        id: TEST_EM_HEADER2_ID,
        name: MATERIEL_B_NAME,
        quantity: 4,
        type: "cooking",
      }),
      makeEventMaterielRecord({
        id: TEST_EM_ALLOC2_ID,
        name: MATERIEL_B_NAME,
        quantity: 3,
        type: "cooking",
        groupId: TEST_EM_HEADER2_ID,
        status: "confirmed",
        loanId: TEAM2_LOAN_ID,
        sourceMaterielId: MATERIEL_B_ID,
        fromTeamName: "Team Two",
        who: "test-user",
      }),
    ]);
    await materielStore.initialize();
    await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
    await waitForTick(5);
    const { target } = mountModal();

    setInputValue(needInput(target, MATERIEL_NAME), "0");
    setInputValue(
      reserveInput(rowFor(target, MATERIEL_B_NAME), "Team Two"),
      "1",
    );
    getByText(target, "button", "Enregistrer").click();
    flushSync();

    const dialog = confirmDialog(target);
    expect(dialog.textContent).toContain(
      "L'élément dont le besoin est passé à 0 sera retiré de la liste du matériel requis pour l'événement.",
    );
    expect(dialog.textContent).toMatch(
      /Les réservations des équipes (Team One et Team Two|Team Two et Team One) seront modifiées en conséquence\./,
    );
    expect(occurrences(dialog.textContent!, "en conséquence")).toBe(1);
    expect(occurrences(dialog.textContent!, "Team One")).toBe(1);
    expect(occurrences(dialog.textContent!, "Team Two")).toBe(1);
    expectNoRemovedWording(dialog);
    getByText(dialog, "button", "Annuler").click();
  });
});

describe("AddMaterielNeedsModal — badges de source du Row", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("baseline > 0 : badge de disponibilité masqué, badge success en sm", async () => {
    const loan = makeLoanRecord({
      eventId: TEST_EVENT_ID,
      status: "accepted",
      startDate: "2026-12-19",
      endDate: "2026-12-20",
      responsibleId: USER_ID,
      responsibleName: "test-user",
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: MATERIEL_NAME,
          quantity: 2,
        },
      ],
    });
    await seedAndInit({
      quantity: 8,
      loans: [loan],
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 10,
          type: "cooking",
        }),
      ],
    });
    const { target } = mountModal();
    const row = rowFor(target, MATERIEL_NAME);

    expect(row.textContent).toContain("Team One: 2");
    // Le badge « Team One : dispo/total » du header est masqué dès que la
    // baseline existe ; le « dispo x/y » de la sous-ligne reste, lui.
    expect(row.textContent).not.toMatch(/Team One : \d+\/\d+/);
    const successBadge = Array.from(row.querySelectorAll("span")).find((el) =>
      el.textContent?.includes("Team One: 2"),
    );
    expect(successBadge).toBeTruthy();
    expect(successBadge!.className).toContain("badge-sm");
  });

  it("baseline à 0 : badge de disponibilité présent dans le header", async () => {
    await seedAndInit({ quantity: 8 });
    const { target } = mountModal();
    const row = rowFor(target, MATERIEL_NAME);

    expect(row.textContent).toMatch(/Team One : \d+\/\d+/);
  });
});

describe("AddMaterielNeedsModal — preset d'ouverture (Voir la réservation)", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  async function seedPreset() {
    await seedAndInit({
      quantity: 8,
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 5,
          type: "cooking",
        }),
      ],
    });
  }

  it("preset team + segment declared : filtres appliqués à l'ouverture, liste réduite", async () => {
    await seedPreset();
    const { target } = mountModal({
      initialTeamId: TEST_TEAM_ID,
      initialSegment: "declared",
    });

    expect(declaredToggle(target).checked).toBe(true);
    expect(teamFilterSelect(target).value).toBe(TEST_TEAM_ID);
    // Seule la ligne déclarée avec une source Team One disponible survit aux filtres.
    const rows = target.querySelectorAll("[data-line-id]");
    expect(rows).toHaveLength(1);
    expect(rowFor(target, MATERIEL_NAME)).toBeTruthy();
  });

  it("réouverture sans preset (props retirées) : défauts, aucune fuite", async () => {
    await seedPreset();
    const { target, holder } = mountModal({
      initialTeamId: TEST_TEAM_ID,
      initialSegment: "declared",
    });
    expect(declaredToggle(target).checked).toBe(true);

    getByText(target, "button", "Annuler").click();
    flushSync();
    holder.initialTeamId = "";
    holder.initialSegment = "";
    holder.isOpen = true;
    flushSync();

    expect(declaredToggle(target).checked).toBe(false);
    expect(teamFilterSelect(target).value).toBe("");
  });

  it("preset search : recherche semée à l'ouverture, liste filtrée au nom, réouverture normale sans trace", async () => {
    await seedPreset();
    const { target, holder } = mountModal({
      initialTeamId: TEST_TEAM_ID,
      initialSegment: "declared",
      initialSearch: MATERIEL_NAME,
    });

    expect(searchInput(target).value).toBe(MATERIEL_NAME);
    expect(target.querySelectorAll("[data-line-id]")).toHaveLength(1);
    expect(rowFor(target, MATERIEL_NAME)).toBeTruthy();
    expect(teamFilterSelect(target).value).toBe(TEST_TEAM_ID);

    getByText(target, "button", "Annuler").click();
    flushSync();
    holder.initialTeamId = "";
    holder.initialSegment = "";
    holder.initialSearch = "";
    holder.isOpen = true;
    flushSync();

    expect(searchInput(target).value).toBe("");
    expect(declaredToggle(target).checked).toBe(false);
    expect(teamFilterSelect(target).value).toBe("");
  });
});

describe("AddMaterielNeedsModal — filtre équipe réservante étrangère", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  const FOREIGN_TEAM_NAME = "Team Étrangère";
  const FOREIGN_LOAN_ID = "foreignloan00001";
  const FOREIGN_TEAM_ID = "foreignteam000001";

  function foreignAllocation() {
    return makeEventMaterielRecord({
      id: TEST_EM_ALLOC_ID,
      name: MATERIEL_NAME,
      quantity: 3,
      type: "cooking",
      groupId: TEST_EM_HEADER_ID,
      status: "confirmed",
      loanId: FOREIGN_LOAN_ID,
      fromTeamName: FOREIGN_TEAM_NAME,
      who: "ghald",
    });
  }

  async function seedForeign(
    options: {
      withReadableLoan?: boolean;
    } = {},
  ) {
    await seedAndInit({
      quantity: 8,
      loans: options.withReadableLoan
        ? [
            makeLoanRecord({
              id: FOREIGN_LOAN_ID,
              eventId: TEST_EVENT_ID,
              status: "accepted",
              startDate: "2026-12-19",
              endDate: "2026-12-20",
              ownerId: FOREIGN_TEAM_ID,
              ownerName: FOREIGN_TEAM_NAME,
              materiels: [
                {
                  materielId: TEST_MATERIEL_ID,
                  materielName: MATERIEL_NAME,
                  quantity: 3,
                },
              ],
            }),
          ]
        : [],
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 10,
          type: "cooking",
        }),
        foreignAllocation(),
        makeEventMaterielRecord({
          id: "t12evem00000009",
          name: "Besoin déclaré",
          quantity: 5,
          type: "other",
        }),
      ],
    });
  }

  function teamOptionValues(target: HTMLElement): string[] {
    return Array.from(teamFilterSelect(target).options).map((o) => o.value);
  }

  it("select : l'équipe étrangère sans prêt lisible est proposée par sa clé nom, et filtre les lignes à sa réservation", async () => {
    await seedForeign();
    const { target } = mountModal();

    const foreignKey = foreignTeamFilterKey(FOREIGN_TEAM_NAME);
    expect(teamOptionValues(target)).toContain(foreignKey);
    expect(
      Array.from(teamFilterSelect(target).options)
        .find((o) => o.value === foreignKey)
        ?.textContent?.trim(),
    ).toBe(FOREIGN_TEAM_NAME);

    setSelectValue(teamFilterSelect(target), foreignKey);
    flushSync();

    const rows = target.querySelectorAll("[data-line-id]");
    expect(rows).toHaveLength(1);
    expect(rowFor(target, MATERIEL_NAME).textContent).toContain(
      `Réservé à ${FOREIGN_TEAM_NAME} ×3`,
    );
  });

  it("preset étranger : modale ouverte filtrée sur l'équipe étrangère, segment Déclarés inclus", async () => {
    await seedForeign();
    const foreignKey = foreignTeamFilterKey(FOREIGN_TEAM_NAME);
    const { target } = mountModal({
      initialTeamId: foreignKey,
      initialSegment: "declared",
    });

    expect(teamFilterSelect(target).value).toBe(foreignKey);
    expect(declaredToggle(target).checked).toBe(true);
    expect(target.querySelectorAll("[data-line-id]")).toHaveLength(1);
    expect(rowFor(target, MATERIEL_NAME)).toBeTruthy();
  });

  it("prêt étranger lisible : le filtre porte son id réel de propriétaire, pas la clé par nom", async () => {
    await seedForeign({ withReadableLoan: true });
    const { target } = mountModal();

    expect(teamOptionValues(target)).toContain(FOREIGN_TEAM_ID);
    expect(teamOptionValues(target)).not.toContain(
      foreignTeamFilterKey(FOREIGN_TEAM_NAME),
    );

    setSelectValue(teamFilterSelect(target), FOREIGN_TEAM_ID);
    flushSync();

    expect(target.querySelectorAll("[data-line-id]")).toHaveLength(1);
    expect(rowFor(target, MATERIEL_NAME).textContent).toContain(
      `Réservé à ${FOREIGN_TEAM_NAME} ×3`,
    );
  });
});

describe("AddMaterielNeedsModal — hint équipes réservantes non membres", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  const FOREIGN_TEAM_NAME = "Team Étrangère";
  const FOREIGN_LOAN_ID = "foreignloan00001";
  const SINGULAR_HINT =
    "L'équipe Team Étrangère a des réservations sur cet événement ; seuls ses membres voient le matériel non encore réservé dont elle dispose et peuvent le réserver pour cet événement.";

  function foreignHint(target: HTMLElement): HTMLElement | null {
    return target.querySelector<HTMLElement>("[data-foreign-reserving-hint]");
  }

  function foreignAllocation(
    overrides: Partial<ReturnType<typeof makeEventMaterielRecord>> = {},
  ) {
    return makeEventMaterielRecord({
      id: TEST_EM_ALLOC_ID,
      name: "Besoin déclaré",
      quantity: 3,
      type: "other",
      groupId: TEST_EM_HEADER2_ID,
      status: "confirmed",
      loanId: FOREIGN_LOAN_ID,
      fromTeamName: FOREIGN_TEAM_NAME,
      who: "ghald",
      ...overrides,
    });
  }

  it("hint présent en vue Tout et indépendant du filtre équipe (mon équipe, puis l'équipe étrangère)", async () => {
    await seedAndInit({
      quantity: 8,
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 10,
          type: "cooking",
        }),
        makeEventMaterielRecord({
          id: TEST_EM_HEADER2_ID,
          name: "Besoin déclaré",
          quantity: 5,
          type: "other",
        }),
        foreignAllocation(),
      ],
    });
    const { target } = mountModal();

    // Vue Tout par défaut : la seule réservation étrangère est sur la ligne
    // « Besoin déclaré », sans source de mon équipe.
    expect(foreignHint(target)?.textContent?.trim()).toBe(SINGULAR_HINT);

    // Filtre sur mon équipe : la ligne étrangère sort de la liste, le hint
    // dérivé de toutes les lignes reste.
    setSelectValue(teamFilterSelect(target), TEST_TEAM_ID);
    flushSync();
    expect(queryByText(target, "span", "Besoin déclaré")).toBeNull();
    expect(foreignHint(target)?.textContent?.trim()).toBe(SINGULAR_HINT);

    // Filtre sur l'équipe étrangère elle-même : le hint reste identique.
    setSelectValue(
      teamFilterSelect(target),
      foreignTeamFilterKey(FOREIGN_TEAM_NAME),
    );
    flushSync();
    expect(rowFor(target, "Besoin déclaré")).toBeTruthy();
    expect(foreignHint(target)?.textContent?.trim()).toBe(SINGULAR_HINT);
  });

  it("plusieurs équipes réservantes : formulation plurielle jointe « A et B »", async () => {
    await seedAndInit({
      quantity: 8,
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 10,
          type: "cooking",
        }),
        makeEventMaterielRecord({
          id: TEST_EM_ALLOC_ID,
          name: MATERIEL_NAME,
          quantity: 3,
          type: "cooking",
          groupId: TEST_EM_HEADER_ID,
          status: "confirmed",
          loanId: FOREIGN_LOAN_ID,
          fromTeamName: FOREIGN_TEAM_NAME,
          who: "ghald",
        }),
        makeEventMaterielRecord({
          id: TEST_EM_HEADER2_ID,
          name: "Besoin déclaré",
          quantity: 5,
          type: "other",
        }),
        foreignAllocation({
          id: TEST_EM_ALLOC2_ID,
          quantity: 2,
          loanId: "foreignloan00002",
          fromTeamName: "Team Bêta",
        }),
      ],
    });
    const { target } = mountModal();

    expect(foreignHint(target)?.textContent?.trim()).toBe(
      "Les équipes Team Étrangère et Team Bêta ont des réservations sur cet événement ; seuls leurs membres voient le matériel non encore réservé dont elles disposent et peuvent le réserver pour cet événement.",
    );
  });

  it("aucune réservation étrangère active : hint absent, aucun élément résiduel", async () => {
    await seedAndInit({
      quantity: 8,
      items: [
        makeEventMaterielRecord({
          name: MATERIEL_NAME,
          quantity: 10,
          type: "cooking",
        }),
      ],
    });
    const { target } = mountModal();

    expect(foreignHint(target)).toBeNull();
  });
});

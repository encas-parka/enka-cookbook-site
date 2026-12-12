/**
 * @vitest-environment happy-dom
 */

/**
 * EventDocumentEditPage — courses du cycle de vie du verrou et de l'autosave.
 *
 * Ces tests décrivent le contrat attendu et restent ROUGES sur `0fcfabf3` :
 *  - acquisition différée puis démontage : le heartbeat/autosave démarre après
 *    le destroy et écrit dans un composant détruit ;
 *  - autosave en vol (heartbeat de 5 min en attente) puis « quitter sans
 *    sauvegarder » : l'écriture de fond aboutit après la décision de sortie,
 *    car `performAutosave` ne re-teste pas la propriété du bail après l'await.
 *
 * Seam : vraie page + vrai teamdocsStore + vrai pb-sync + transport factice ;
 * route (avec capture du blocker de navigation), stores de session/événement,
 * locks et status bar doublés.
 */

const EVENT_ID = "t16evdocs00000001";
const DOC_ID = "t16evdoc0000000001";
const USER_ID = "t16user0000000001";
const RESOURCE_ID = `doc_${DOC_ID}`;

const routerState = vi.hoisted(() => ({
  mode: "edit" as string | null,
  block: null as null | (() => boolean),
}));

vi.mock("$lib/router", () => ({
  route: {
    params: { id: "t16evdocs00000001", docId: "t16evdoc0000000001" },
  },
  navigate: vi.fn(),
  navigateTo: vi.fn(),
  p: (path: string) => path,
  searchParams: {
    get: (key: string) => (key === "mode" ? routerState.mode : null),
    set: (key: string, value: string) => {
      if (key === "mode") routerState.mode = value;
    },
  },
  blockNavigation: vi.fn((callback: () => boolean) => {
    routerState.block = callback;
    return vi.fn();
  }),
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "t16user0000000001",
    userName: "Aline",
    userTeams: [],
    isAuthenticated: true,
    isMobile: true,
  },
}));

vi.mock("$lib/stores/EventsStore.svelte", async () => {
  const { mockEventsStoreModule } =
    await import("$lib/stores/__tests__/harness/mock-events-store");
  return mockEventsStoreModule({
    getEventById: () => ({
      id: "t16evdocs00000001",
      name: "Événement test",
    }),
    canUserEditEvent: () => true,
  });
});

vi.mock("$lib/stores/StatusBarStore.svelte", () => ({
  statusBarStore: { setLockStatus: vi.fn(), clearLockStatus: vi.fn() },
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("$lib/services/pb-locks", async () => {
  const { mockLocksModule } = await import("./harness/locks-control");
  return mockLocksModule();
});

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { navigateTo } from "$lib/router";
import { flushSync } from "svelte";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
} from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { clearDexie } from "$lib/stores/__tests__/harness/seed-dexie";
import { makeTeamdocsRecord } from "$lib/stores/__tests__/harness/fixtures";
import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
import { locksControl, deferred, makeLock } from "./harness/locks-control";
import { mountNavActionsProbe } from "./harness/nav-actions-probe";
import EventDocumentEditPage from "../EventDocumentEditPage.svelte";

const mine = () => makeLock(RESOURCE_ID, USER_ID, "Aline");

async function seedDoc(): Promise<void> {
  currentFakePb().seed("teamdocs", [
    makeTeamdocsRecord({
      id: DOC_ID,
      eventId: EVENT_ID,
      teamId: null,
      title: "Doc événement",
      content: "Contenu initial",
    }),
  ]);
  await teamdocsStore.initialize();
  await waitForCondition(
    () => teamdocsStore.getDocumentById(DOC_ID) !== undefined,
    "doc dans le cache du store",
    300,
  );
}

function titleInput(target: HTMLElement): HTMLInputElement | null {
  return target.querySelector<HTMLInputElement>(
    'input[placeholder="Titre du document"]',
  );
}

function makeDirty(target: HTMLElement): void {
  const input = titleInput(target);
  expect(input).not.toBeNull();
  setInputValue(input!, "Doc modifié");
}

function queryButton(
  target: HTMLElement,
  text: string,
): HTMLButtonElement | null {
  return (
    Array.from(target.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === text,
    ) ?? null
  );
}

describe("EventDocumentEditPage — cycle de vie verrou + autosave (rouges T2)", () => {
  beforeEach(async () => {
    locksControl.reset();
    routerState.mode = "edit";
    routerState.block = null;
    vi.mocked(navigateTo).mockClear();
    currentFakePb().reset();
    await teamdocsStore.softReset();
    await clearDexie();
  });

  afterEach(async () => {
    cleanupSvelte();
    vi.useRealTimers();
    vi.restoreAllMocks();
    await teamdocsStore.softReset();
  });

  it("acquisition différée puis démontage : l'autosave orpheline ne rafraîchit pas le verrou", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const pending = deferred<ReturnType<typeof mine>>();
    locksControl.acquireLock.mockReturnValue(pending.promise);
    await seedDoc();

    const target = mountSvelte(EventDocumentEditPage);
    await waitForCondition(
      () => titleInput(target) !== null,
      "formulaire chargé",
      300,
      flushSync,
    );
    const actions = mountNavActionsProbe();
    makeDirty(target);
    await waitForCondition(
      () => queryButton(actions, "Enregistrer") !== null,
      "formulaire dirty (snippet d'actions)",
      300,
      flushSync,
    );

    await waitForCondition(
      () => locksControl.acquireLock.mock.calls.length === 1,
      "acquisition lancée",
      300,
    );

    cleanupSvelte();
    pending.resolve(mine());
    await waitForTick(5);

    // L'intervalle d'autosave ne doit pas survivre au composant : le heartbeat
    // de fond ne doit pas rafraîchir un verrou que plus personne ne libère.
    vi.advanceTimersByTime(300000);
    await waitForTick(5);
    expect({
      released: locksControl.releaseLock.mock.calls.length,
      acquireCalls: locksControl.acquireLock.mock.calls.length,
    }).toEqual({ released: 1, acquireCalls: 1 });
  });

  it("autosave en vol puis « quitter sans sauvegarder » : aucune écriture après la décision", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    locksControl.acquireLock.mockResolvedValueOnce(mine());
    const heartbeat = deferred<ReturnType<typeof mine>>();
    locksControl.acquireLock.mockReturnValueOnce(heartbeat.promise);
    await seedDoc();

    const target = mountSvelte(EventDocumentEditPage);
    await waitForCondition(
      () => {
        const input = titleInput(target);
        return input !== null && !input.disabled;
      },
      "formulaire éditable (verrou tenu)",
      300,
      flushSync,
    );
    makeDirty(target);

    // L'autosave de 5 min démarre et attend son heartbeat.
    vi.advanceTimersByTime(300000);
    await waitForCondition(
      () => locksControl.acquireLock.mock.calls.length === 2,
      "heartbeat de l'autosave en vol",
      300,
    );
    expect(routerState.block).not.toBeNull();

    const updateSpy = vi
      .spyOn(teamdocsStore, "updateDocument")
      .mockResolvedValue(undefined as never);

    // « Quitter sans sauvegarder » : le guard libère la session.
    vi.spyOn(window, "confirm").mockReturnValue(true);
    expect(routerState.block!()).toBe(true);
    flushSync();

    // T1 sérialise acquire/refresh/release : le release enfilé par end()
    // s'exécute après ce refresh en vol. Décision → jeton invalide →
    // résolution du heartbeat → aucune écriture ne doit suivre.
    heartbeat.resolve(mine());
    await waitForCondition(
      () => locksControl.releaseLock.mock.calls.length === 1,
      "release de sortie",
      300,
      flushSync,
    );
    await waitForTick(5);

    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("autosave réussi : le contenu est persisté sans terminer la session", async () => {
    await seedDoc();
    locksControl.acquireLock.mockResolvedValue(mine());
    vi.useFakeTimers();
    const target = mountSvelte(EventDocumentEditPage);
    // Promettes d'acquisition/souscription : aucune horloge réelle à attendre.
    for (let i = 0; i < 10; i++) {
      await vi.advanceTimersByTimeAsync(0);
      flushSync();
    }
    expect(titleInput(target)?.disabled).toBe(false);
    makeDirty(target);

    const updateSpy = vi
      .spyOn(teamdocsStore, "updateDocument")
      .mockResolvedValue(undefined as never);
    // 4 min : heartbeat du bail ; 5 min : autosave de contenu.
    await vi.advanceTimersByTimeAsync(300000);
    flushSync();

    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(locksControl.releaseLock).not.toHaveBeenCalled();
    expect(titleInput(target)?.disabled).toBe(false);
  });

  it("takeover SSE : lecture seule et autosave muet", async () => {
    await seedDoc();
    locksControl.acquireLock.mockResolvedValue(mine());
    vi.useFakeTimers();
    const target = mountSvelte(EventDocumentEditPage);
    for (let i = 0; i < 10; i++) {
      await vi.advanceTimersByTimeAsync(0);
      flushSync();
    }
    expect(titleInput(target)?.disabled).toBe(false);
    makeDirty(target);
    for (let i = 0; i < 10 && locksControl.subscribers.length === 0; i++) {
      await vi.advanceTimersByTimeAsync(0);
    }

    locksControl.emitLock(makeLock(RESOURCE_ID, "t16other00000000001", "Bob"));
    flushSync();
    // Le mock de searchParams n'est pas réactif : le contrat observable ici est
    // le jeton invalidé (champ désactivé) et le bandeau d'autrui.
    expect(titleInput(target)?.disabled).toBe(true);
    expect(target.textContent).toContain("Document verrouillé");

    const updateSpy = vi
      .spyOn(teamdocsStore, "updateDocument")
      .mockResolvedValue(undefined as never);
    await vi.advanceTimersByTimeAsync(300000);
    flushSync();

    expect(updateSpy).not.toHaveBeenCalled();
    expect(locksControl.releaseLock).not.toHaveBeenCalled();
  });

  it("Annuler jette le brouillon, rend le verrou et navigue vers la lecture", async () => {
    await seedDoc();
    locksControl.acquireLock.mockResolvedValue(mine());

    const target = mountSvelte(EventDocumentEditPage);
    await waitForCondition(
      () => {
        const input = titleInput(target);
        return input !== null && !input.disabled;
      },
      "formulaire éditable (verrou tenu)",
      300,
      flushSync,
    );
    const actions = mountNavActionsProbe();
    const updateSpy = vi
      .spyOn(teamdocsStore, "updateDocument")
      .mockResolvedValue(undefined as never);

    makeDirty(target);
    flushSync();

    const cancel = queryButton(actions, "Annuler");
    if (!cancel) throw new Error("Bouton Annuler introuvable");
    cancel.click();
    flushSync();

    // Brouillon sale → confirmation avant de jeter ; un propre ne l'exigerait pas.
    const confirm = queryButton(target, "Oui, annuler");
    if (!confirm) throw new Error("Confirmation Annuler introuvable");
    confirm.click();
    flushSync();

    await waitForCondition(
      () => locksControl.releaseLock.mock.calls.length >= 1,
      "verrou rendu",
      300,
      flushSync,
    );

    expect(updateSpy).not.toHaveBeenCalled();
    expect(vi.mocked(navigateTo)).toHaveBeenCalledWith(
      `/event/${EVENT_ID}/document/${DOC_ID}`,
    );
    // Le mock de searchParams n'est pas réactif : le formulaire reste monté ici,
    // et porte la valeur persistée — le brouillon a bien été jeté.
    expect(titleInput(target)?.value).toBe("Doc événement");
  });

  it("Enregistrer un brouillon sale : sauvegarde, verrou rendu, retour à la lecture", async () => {
    await seedDoc();
    locksControl.acquireLock.mockResolvedValue(mine());

    const target = mountSvelte(EventDocumentEditPage);
    await waitForCondition(
      () => {
        const input = titleInput(target);
        return input !== null && !input.disabled;
      },
      "formulaire éditable (verrou tenu)",
      300,
      flushSync,
    );
    const updateSpy = vi
      .spyOn(teamdocsStore, "updateDocument")
      .mockResolvedValue(undefined as never);

    makeDirty(target);
    flushSync();

    const actions = mountNavActionsProbe();
    const save = queryButton(actions, "Enregistrer");
    if (!save) throw new Error("Bouton Enregistrer introuvable");
    save.click();
    flushSync();

    await waitForCondition(
      () => locksControl.releaseLock.mock.calls.length >= 1,
      "verrou rendu après sauvegarde",
      300,
      flushSync,
    );

    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(vi.mocked(navigateTo)).toHaveBeenCalledWith(
      `/event/${EVENT_ID}/document/${DOC_ID}`,
    );
  });

  it("Échec de sauvegarde : on reste en édition, brouillon et verrou conservés", async () => {
    await seedDoc();
    locksControl.acquireLock.mockResolvedValue(mine());

    const target = mountSvelte(EventDocumentEditPage);
    await waitForCondition(
      () => {
        const input = titleInput(target);
        return input !== null && !input.disabled;
      },
      "formulaire éditable (verrou tenu)",
      300,
      flushSync,
    );
    const updateSpy = vi
      .spyOn(teamdocsStore, "updateDocument")
      .mockRejectedValue(new Error("réseau"));

    makeDirty(target);
    flushSync();

    const actions = mountNavActionsProbe();
    const save = queryButton(actions, "Enregistrer");
    if (!save) throw new Error("Bouton Enregistrer introuvable");
    save.click();
    flushSync();

    await waitForCondition(
      () => updateSpy.mock.calls.length === 1,
      "sauvegarde tentée malgré l'échec",
      300,
      flushSync,
    );

    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(locksControl.releaseLock).not.toHaveBeenCalled();
    expect(titleInput(target)?.value).toBe("Doc modifié");
    expect(vi.mocked(navigateTo)).not.toHaveBeenCalled();
  });
});

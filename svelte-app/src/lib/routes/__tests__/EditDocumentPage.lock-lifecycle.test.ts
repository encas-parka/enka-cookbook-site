/**
 * @vitest-environment happy-dom
 */

/**
 * EditDocumentPage — courses du cycle de vie du verrou (vérification
 * adversariale).
 *
 * Ces tests décrivent le contrat attendu (bail vivant avant toute écriture) et
 * restent ROUGES sur `0fcfabf3` : ils exposent les trois défauts constatés par
 * lecture —
 *  1. acquisition différée puis démontage : le verrou est posé après
 *     `onDestroy`, le heartbeat démarre, personne ne le libère ;
 *  2. souscription différée : l'`unsubscribe` obtenu après le démontage n'est
 *     jamais appelé ;
 *  3. échec d'acquisition : le formulaire reste éditable et Ctrl+S écrit hors
 *     bail (le handler ne teste ni la propriété ni `canEdit`).
 *
 * Seam : vraie page + vrai teamdocsStore + vrai pb-sync + transport factice ;
 * route, stores de session/équipes, locks et status bar doublés. Ces rouges
 * sont l'acceptation de T2 (pages document) ; ne pas les supprimer avant.
 */

const TEAM_ID = "t16team0000000001";
const DOC_ID = "t16doc00000000001";
const USER_ID = "t16user0000000001";
const RESOURCE_ID = `doc_${DOC_ID}`;

const routerState = vi.hoisted(() => ({
  mode: "edit" as string | null,
  block: null as null | (() => boolean),
}));

vi.mock("$lib/router", () => ({
  route: {
    params: { teamId: "t16team0000000001", docId: "t16doc00000000001" },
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

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: {
    myTeams: [{ id: "t16team0000000001", name: "Équipe test" }],
    getTeamById: () => ({ id: "t16team0000000001", name: "Équipe test" }),
  },
}));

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
import EditDocumentPage from "../EditDocumentPage.svelte";

const mine = () => makeLock(RESOURCE_ID, USER_ID, "Aline");

async function seedDoc(): Promise<void> {
  currentFakePb().seed("teamdocs", [
    makeTeamdocsRecord({
      id: DOC_ID,
      teamId: TEAM_ID,
      eventId: null,
      title: "Doc test",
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

describe("EditDocumentPage — cycle de vie du verrou (rouges d'acceptation T2)", () => {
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

  it("acquisition différée puis démontage : release rendue, aucun heartbeat", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const pending = deferred<ReturnType<typeof mine>>();
    locksControl.acquireLock.mockReturnValue(pending.promise);
    await seedDoc();

    mountSvelte(EditDocumentPage);
    await waitForCondition(
      () => locksControl.acquireLock.mock.calls.length === 1,
      "acquisition lancée",
      300,
    );

    cleanupSvelte();
    pending.resolve(mine());
    await waitForTick(5);

    vi.advanceTimersByTime(240000);
    await waitForTick(5);
    expect({
      released: locksControl.releaseLock.mock.calls.length,
      acquireCalls: locksControl.acquireLock.mock.calls.length,
    }).toEqual({ released: 1, acquireCalls: 1 });
  });

  it("souscription différée puis démontage : unsubscribe appelé une fois", async () => {
    locksControl.acquireLock.mockResolvedValue(mine());
    const subscribePending = deferred<() => void>();
    const unsubscribe = vi.fn();
    locksControl.subscribeToLock.mockImplementation(
      async (_resourceId: string, callback: (lock: unknown) => void) => {
        locksControl.subscribers.push(callback as never);
        return subscribePending.promise;
      },
    );
    await seedDoc();

    mountSvelte(EditDocumentPage);
    await waitForCondition(
      () => locksControl.subscribeToLock.mock.calls.length === 1,
      "souscription lancée",
      300,
    );

    cleanupSvelte();
    subscribePending.resolve(unsubscribe);
    await waitForTick(5);

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("échec d'acquisition : Ctrl+S n'écrit pas hors bail", async () => {
    // Panne persistante, avec latence : sans elle, la reprise immédiate de
    // l'effet affame la boucle d'événements (même défaut que la recette).
    locksControl.acquireLock.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      throw new Error("réseau");
    });
    locksControl.getLock.mockResolvedValue(null);
    await seedDoc();

    const target = mountSvelte(EditDocumentPage);
    await waitForCondition(
      () => titleInput(target) !== null,
      "formulaire chargé",
      300,
      flushSync,
    );
    const updateSpy = vi
      .spyOn(teamdocsStore, "updateDocument")
      .mockResolvedValue(undefined as never);

    window.dispatchEvent(
      new KeyboardEvent("keydown", { ctrlKey: true, key: "s" }),
    );
    flushSync();
    await waitForTick(5);

    // Contrat visé : sans verrou tenu, aucun chemin d'écriture n'aboutit.
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("Annuler jette le brouillon, rend le verrou et navigue vers la lecture", async () => {
    locksControl.acquireLock.mockResolvedValue(mine());
    await seedDoc();

    const target = mountSvelte(EditDocumentPage);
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
      `/documents/${TEAM_ID}/${DOC_ID}`,
    );
    // Le mock de searchParams n'est pas réactif : le formulaire reste monté ici,
    // et porte la valeur persistée — le brouillon a bien été jeté.
    expect(titleInput(target)?.value).toBe("Doc test");
  });

  it("Enregistrer un brouillon sale : sauvegarde, verrou rendu, retour à la lecture", async () => {
    locksControl.acquireLock.mockResolvedValue(mine());
    await seedDoc();

    const target = mountSvelte(EditDocumentPage);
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
      `/documents/${TEAM_ID}/${DOC_ID}`,
    );
  });

  it("Échec de sauvegarde : on reste en édition, brouillon et verrou conservés", async () => {
    locksControl.acquireLock.mockResolvedValue(mine());
    await seedDoc();

    const target = mountSvelte(EditDocumentPage);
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

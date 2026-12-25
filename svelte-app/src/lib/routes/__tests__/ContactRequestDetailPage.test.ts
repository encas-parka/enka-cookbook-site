/**
 * @vitest-environment happy-dom
 */

/**
 * ContactRequestDetailPage — détail, objet, fil à deux voix, réponse,
 * archivage, suppression owners.
 *
 * Seam : page réelle, vrai `contactRequestsStore` + service sur
 * `FakePocketBase`, routeur et `teamsStore` simulés, toasts doublés.
 * Contrats épinglés : passage `new → read` à l'ouverture par update partiel
 * (une tentative), objet et fil à deux voix (visiteur / équipe, mention
 * « email non envoyé » côté équipe seulement), réponse `pb.send` qui ajoute
 * l'entrée et passe `answered`, échec d'envoi sans écriture avec erreur
 * visible (saisie conservée), archivage membres, suppression définitive owners
 * avec confirmation (absente pour un non-owner), refus hors ligne sans
 * écriture.
 */

const navigateMock = vi.hoisted(() => vi.fn());
const routeMock = vi.hoisted(() => ({
  params: {} as Record<string, string>,
}));
const globalStateMock = vi.hoisted(() => ({
  userId: "t12user00000001" as string | null,
  isMobile: false,
  isTeamOwner: vi.fn(() => true),
}));
const teamsStoreMock = vi.hoisted(() => ({
  getTeamById: vi.fn(),
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

vi.mock("$lib/router", () => ({
  route: routeMock,
  navigate: navigateMock,
  p: (path: string) => path,
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: globalStateMock,
}));

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: teamsStoreMock,
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import {
  currentFakePb,
  pbDate,
  type FakePocketBase,
} from "$lib/stores/__tests__/harness/stub-pb";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { presence } from "$lib/db-sync/presence";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";
import { OFFLINE_WRITE_MESSAGE } from "$lib/utils/write-guard.svelte";
import { toastStub } from "$lib/test/toast-stub";
import { contactRequestsStore } from "$lib/stores/ContactRequestsStore.svelte";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
} from "$lib/test/mount-svelte";
import ContactRequestDetailPage from "../ContactRequestDetailPage.svelte";

const TEAM_ID = "t123team0000001";
const REQUEST_ID = "t12req000000001";
const USER_ID = "t12user00000001";
const OWNER_ID = "t12user00000002";

function teamWithRole(role: "owner" | "member"): Record<string, unknown> {
  return {
    id: TEAM_ID,
    name: "Les Marmitons",
    description: "",
    created: "",
    updated: "",
    members: [
      {
        id: "membership-1",
        userId: globalStateMock.userId,
        name: "Test User",
        userEmail: "test@example.test",
        roles: [role],
      },
    ],
  };
}

function requestRecord(overrides: Record<string, unknown> = {}) {
  const now = pbDate(new Date(Date.UTC(2026, 11, 24, 9)));
  return {
    id: REQUEST_ID,
    team: TEAM_ID,
    senderName: "Camille Dupont",
    senderEmail: "camille@example.test",
    message: "Bonjour !\n\nPouvez-vous cuisiner samedi ?",
    subject: "",
    status: "new",
    messages: [],
    created: now,
    updated: now,
    ...overrides,
  };
}

function signIn(): void {
  const fake = currentFakePb();
  fake.authStore.token = "test-token";
  fake.authStore.isValid = true;
  fake.authStore.record = { id: globalStateMock.userId } as never;
}

function trackUpdates(fake: FakePocketBase) {
  const updates: Array<{ id: string; data: Record<string, unknown> }> = [];
  const original = fake.collection.bind(fake);
  vi.spyOn(fake, "collection").mockImplementation((name: string) => {
    const api = original(name);
    if (name !== "team_contact_requests") return api;
    return {
      ...api,
      update: (id: string, data: Record<string, unknown>) => {
        updates.push({ id, data });
        return api.update(id, data);
      },
    };
  });
  return { updates };
}

function replyTextarea(target: HTMLElement): HTMLTextAreaElement {
  const el = target.querySelector<HTMLTextAreaElement>(
    '[data-role="reply-body"]',
  );
  if (!el) throw new Error("Zone de réponse introuvable");
  return el;
}

function buttonByAction(
  target: HTMLElement,
  action: string,
): HTMLButtonElement {
  const el = target.querySelector<HTMLButtonElement>(
    `[data-action="${action}"]`,
  );
  if (!el) throw new Error(`Action ${action} introuvable`);
  return el;
}

beforeEach(async () => {
  vi.restoreAllMocks();
  await resetSessionRealtime("logout");
  const fake = currentFakePb();
  fake.reset();
  presence.reset();
  toastStub.reset();
  routeMock.params = { teamId: TEAM_ID, requestId: REQUEST_ID };
  navigateMock.mockReset();
  globalStateMock.userId = USER_ID;
  globalStateMock.isTeamOwner.mockReset();
  globalStateMock.isTeamOwner.mockReturnValue(true);
  teamsStoreMock.getTeamById.mockReset();
  teamsStoreMock.getTeamById.mockReturnValue(teamWithRole("owner"));
  contactRequestsStore.softReset();
  contactRequestsStore.setIdentity(USER_ID);
  signIn();
});

afterEach(async () => {
  cleanupSvelte();
  await resetSessionRealtime("logout");
  vi.restoreAllMocks();
});

describe("ContactRequestDetailPage — ouverture", () => {
  it("passe new → read à l'ouverture par update partiel, une seule fois", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord({ status: "new" })]);
    const tracked = trackUpdates(fake);

    const target = mountSvelte(ContactRequestDetailPage);

    await waitForCondition(
      () => fake.records("team_contact_requests")[0]?.status === "read",
      "le statut est passé à read",
      100,
      flushSync,
    );
    await waitForCondition(
      () =>
        target
          .querySelector('[data-role="contact-status"]')
          ?.textContent?.trim() === "Lue",
      "le badge affiche Lue",
      100,
      flushSync,
    );

    expect(tracked.updates).toEqual([
      { id: REQUEST_ID, data: { status: "read" } },
    ]);
    expect(target.textContent).toContain("Camille Dupont");
    expect(target.textContent).toContain("camille@example.test");
    expect(
      target.querySelector('[data-role="contact-message"]')?.textContent,
    ).toContain("Pouvez-vous cuisiner samedi ?");
    expect(
      target.querySelector('[data-role="contact-no-messages"]')?.textContent,
    ).toContain("Aucun échange");
  });

  it("affiche l'objet et le fil à deux voix (visiteur et équipe)", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [
      requestRecord({
        status: "read",
        subject: "Menu de fête",
        messages: [
          {
            at: pbDate(new Date(Date.UTC(2026, 11, 24, 10))),
            author: "team",
            byName: "Marion",
            body: "Oui, samedi dès 9 h.",
            emailOk: false,
          },
          {
            at: pbDate(new Date(Date.UTC(2026, 11, 24, 11))),
            author: "visitor",
            byName: "",
            body: "Parfait, merci !",
            emailOk: false,
          },
          {
            at: pbDate(new Date(Date.UTC(2026, 11, 24, 12))),
            author: "team",
            byName: "",
            body: "À samedi.",
            emailOk: true,
          },
        ],
      }),
    ]);

    const target = mountSvelte(ContactRequestDetailPage);

    await waitForCondition(
      () =>
        target.querySelectorAll('[data-role="contact-message-entry"]')
          .length === 3,
      "les entrées du fil sont rendues",
      100,
      flushSync,
    );
    expect(
      target.querySelector('[data-role="contact-subject"]')?.textContent,
    ).toContain("Menu de fête");
    const entries = Array.from(
      target.querySelectorAll('[data-role="contact-message-entry"]'),
    );
    expect(entries[0]?.textContent).toContain("Marion");
    expect(entries[0]?.textContent).toContain("email non envoyé");
    expect(entries[0]?.textContent).toContain("Oui, samedi dès 9 h.");
    expect(entries[1]?.textContent).toContain("Visiteur");
    expect(entries[1]?.textContent).not.toContain("email non envoyé");
    expect(entries[1]?.textContent).toContain("Parfait, merci !");
    expect(entries[2]?.textContent).toContain("Équipe");
    expect(entries[2]?.textContent).not.toContain("email non envoyé");
    expect(entries[2]?.textContent).toContain("À samedi.");
  });

  it("affiche la section Proposition d'événement avec date, couverts et lieu", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [
      requestRecord({
        status: "read",
        requestType: "event",
        eventDate: "2026-06-20 00:00:00.000Z",
        eventCovers: 40,
        eventLocation: "Salle des fêtes",
      }),
    ]);

    const target = mountSvelte(ContactRequestDetailPage);
    await waitForCondition(
      () => target.querySelector('[data-section="contact-event"]') !== null,
      "la section événement est rendue",
      100,
      flushSync,
    );

    const section = target.querySelector('[data-section="contact-event"]');
    expect(
      target.querySelector('[data-role="contact-event-date"]')?.textContent,
    ).toContain("20 juin 2026");
    expect(
      target
        .querySelector('[data-role="contact-event-covers"]')
        ?.textContent?.trim(),
    ).toBe("40");
    expect(
      target
        .querySelector('[data-role="contact-event-location"]')
        ?.textContent?.trim(),
    ).toBe("Salle des fêtes");
    expect(section?.textContent).toContain("Proposition d'événement");
  });

  it("n'affiche pas la section Proposition d'événement pour une autre demande", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [
      requestRecord({ status: "read", requestType: "other" }),
      requestRecord({
        id: "t12req000000002",
        status: "read",
        senderName: "Demande antérieure",
      }),
    ]);

    const target = mountSvelte(ContactRequestDetailPage);
    await waitForCondition(
      () => target.querySelector('[data-section="contact-message"]') !== null,
      "le détail est rendu",
      100,
      flushSync,
    );

    expect(target.querySelector('[data-section="contact-event"]')).toBeNull();
  });

  it("demande introuvable : message explicite et retour à la liste", async () => {
    currentFakePb().seed("team_contact_requests", []);
    const target = mountSvelte(ContactRequestDetailPage);

    await waitForCondition(
      () => target.querySelector('[data-role="contact-not-found"]') !== null,
      "le message introuvable est rendu",
      100,
      flushSync,
    );

    const back = Array.from(target.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Retour aux demandes de contact"),
    );
    back!.click();
    flushSync();
    expect(navigateMock).toHaveBeenCalledWith(
      `/dashboard/teams/${TEAM_ID}/contact`,
    );
  });
});

describe("ContactRequestDetailPage — réponse", () => {
  it("envoie la réponse, ajoute l'entrée au fil et passe answered", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord({ status: "read" })]);
    const sent: unknown[] = [];
    vi.spyOn(fake, "send").mockImplementation(async (_path, options) => {
      sent.push(options?.body);
      const reply = {
        at: pbDate(new Date(Date.UTC(2026, 11, 24, 11))),
        author: "team",
        byName: "Test User",
        body: "Oui, samedi !",
        emailOk: true,
      };
      await fake.collection("team_contact_requests").update(REQUEST_ID, {
        status: "answered",
        messages: [reply],
      });
      return { ok: true } as never;
    });

    const target = mountSvelte(ContactRequestDetailPage);
    await waitForCondition(
      () =>
        target.querySelector('[data-section="contact-reply-form"]') !== null,
      "le formulaire de réponse est rendu",
      100,
      flushSync,
    );

    setInputValue(replyTextarea(target), "  Oui, samedi !  ");
    expect(buttonByAction(target, "send-reply").disabled).toBe(false);
    buttonByAction(target, "send-reply").click();
    flushSync();

    await waitForCondition(
      () =>
        fake.records("team_contact_requests")[0]?.status === "answered" &&
        target.querySelectorAll('[data-role="contact-message-entry"]')
          .length === 1,
      "la réponse est ajoutée et le statut answered",
      100,
      flushSync,
    );

    expect(sent).toEqual([{ requestId: REQUEST_ID, body: "Oui, samedi !" }]);
    expect(
      target.querySelector('[data-role="contact-status"]')?.textContent?.trim(),
    ).toBe("Répondue");
    expect(
      target.querySelector('[data-role="contact-message-entry"]')?.textContent,
    ).toContain("Oui, samedi !");
    expect(replyTextarea(target).value).toBe("");
  });

  it("échec d'envoi : aucune écriture, erreur visible, saisie conservée", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord({ status: "read" })]);
    vi.spyOn(fake, "send").mockRejectedValue(
      new Error("L'envoi de l'email de réponse a échoué."),
    );

    const target = mountSvelte(ContactRequestDetailPage);
    await waitForCondition(
      () =>
        target.querySelector('[data-section="contact-reply-form"]') !== null,
      "le formulaire de réponse est rendu",
      100,
      flushSync,
    );

    setInputValue(replyTextarea(target), "Ma réponse conservée");
    buttonByAction(target, "send-reply").click();
    flushSync();

    await waitForCondition(
      () => target.querySelector('[data-role="reply-error"]') !== null,
      "l'erreur de réponse est visible",
      100,
      flushSync,
    );

    expect(
      target.querySelector('[data-role="reply-error"]')?.textContent?.trim(),
    ).toBeTruthy();
    expect(replyTextarea(target).value).toBe("Ma réponse conservée");
    const record = fake.records("team_contact_requests")[0];
    expect(record?.status).toBe("read");
    expect(record?.messages).toEqual([]);
    expect(
      target.querySelectorAll('[data-role="contact-message-entry"]').length,
    ).toBe(0);
  });

  it("hors ligne : le geste de réponse est refusé sans écriture", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord({ status: "read" })]);
    const sendSpy = vi.spyOn(fake, "send");

    const target = mountSvelte(ContactRequestDetailPage);
    await waitForCondition(
      () =>
        target.querySelector('[data-section="contact-reply-form"]') !== null,
      "le formulaire de réponse est rendu",
      100,
      flushSync,
    );

    setInputValue(replyTextarea(target), "Réponse hors ligne");
    presence.recordNetwork(false);
    flushSync();

    buttonByAction(target, "send-reply").click();
    flushSync();

    expect(toastStub.warning).toHaveBeenCalledWith(OFFLINE_WRITE_MESSAGE, {
      autoCloseDelay: 3000,
    });
    expect(sendSpy).not.toHaveBeenCalled();
    expect(fake.records("team_contact_requests")[0]?.status).toBe("read");
    expect(replyTextarea(target).value).toBe("Réponse hors ligne");
  });
});

describe("ContactRequestDetailPage — archivage et suppression", () => {
  it("archive la demande (membre) et retire l'action", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord({ status: "read" })]);
    globalStateMock.isTeamOwner.mockReturnValue(false);

    const target = mountSvelte(ContactRequestDetailPage);
    await waitForCondition(
      () => target.querySelector('[data-action="archive-request"]') !== null,
      "l'action Archiver est rendue",
      100,
      flushSync,
    );
    expect(target.querySelector('[data-action="delete-request"]')).toBeNull();

    buttonByAction(target, "archive-request").click();
    flushSync();

    await waitForCondition(
      () =>
        fake.records("team_contact_requests")[0]?.status === "archived" &&
        target
          .querySelector('[data-role="contact-status"]')
          ?.textContent?.trim() === "Archivée",
      "la demande est archivée et le badge mis à jour",
      100,
      flushSync,
    );
    expect(target.querySelector('[data-action="archive-request"]')).toBeNull();
  });

  it("supprime la demande (owner) après confirmation, puis revient à la liste", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord({ status: "read" })]);

    const target = mountSvelte(ContactRequestDetailPage);
    await waitForCondition(
      () => target.querySelector('[data-action="delete-request"]') !== null,
      "l'action Supprimer est rendue pour un owner",
      100,
      flushSync,
    );

    buttonByAction(target, "delete-request").click();
    flushSync();

    const dialog = target.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    const confirm = Array.from(dialog!.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Supprimer",
    );
    confirm!.click();
    flushSync();

    await waitForCondition(
      () =>
        fake.records("team_contact_requests").length === 0 &&
        navigateMock.mock.calls.length > 0,
      "la demande est supprimée puis retour à la liste",
      100,
      flushSync,
    );
    expect(navigateMock).toHaveBeenCalledWith(
      `/dashboard/teams/${TEAM_ID}/contact`,
    );
  });

  it("un non-owner (membre) ne voit pas l'action Supprimer", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord({ status: "read" })]);
    globalStateMock.isTeamOwner.mockReturnValue(false);

    const target = mountSvelte(ContactRequestDetailPage);
    await waitForCondition(
      () => target.querySelector('[data-action="archive-request"]') !== null,
      "la page est rendue",
      100,
      flushSync,
    );

    expect(target.querySelector('[data-action="delete-request"]')).toBeNull();
    expect(
      target.querySelector('[data-role="contact-message"]')?.textContent,
    ).toContain("Pouvez-vous cuisiner samedi ?");
  });
});

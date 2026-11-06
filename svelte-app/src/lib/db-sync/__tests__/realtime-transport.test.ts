/**
 * realtime-transport — l'adaptateur du port sur un faux SDK scriptable.
 *
 * Le faux ne prouve pas le SDK (c'est le rôle de
 * `realtime-transport-conformance.test.ts`, branché sur le vrai
 * `RealtimeService`) : il laisse seulement piloter accepter, rejeter,
 * différer un envoi, rejouer la map et vider le transport, et il tient la map
 * topic → écouteurs pour compter les orphelins.
 *
 * Contrats épinglés ici :
 *  - lot vide = aucun envoi ; lot accepté = `topics` lus dans le corps du POST,
 *    lot refusé attribué à ses propres topics ;
 *  - un envoi refusé retire ses écouteurs (ni orphelin, ni doublon au rejeu) ;
 *  - `withdraw` retire par écouteur : deux déclarations voisines du même topic
 *    ne meurent pas ensemble, une clé inconnue est un no-op ;
 *  - la clé SDK distingue deux déclarations qui ne diffèrent que par
 *    filtre/options ;
 *  - la déconnexion est débouncée et n'est jamais une issue de lot ;
 *  - un reset du superviseur ne laisse que `PB_CONNECT`.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import { RealtimeSupervisor } from "$lib/db-sync/realtime-supervisor";
import {
  createRealtimeTransport,
  sdkTopicFor,
} from "$lib/db-sync/realtime-transport";
import { createFake, FakeRealtime } from "./harness/fake-sdk-realtime";

async function waitForSendCount(
  sdk: FakeRealtime,
  count: number,
): Promise<void> {
  await vi.waitFor(
    () => {
      expect(sdk.sends.length).toBe(count);
    },
    { interval: 1, timeout: 1_000 },
  );
}

/** Ouvre le transport : PB_CONNECT souscrit, envoi de connexion acquitté. */
async function openSignal(sdk: FakeRealtime): Promise<void> {
  sdk.connect();
  await waitForSendCount(sdk, 1);
  sdk.respond(204);
  await vi.waitFor(() => {
    expect(sdk.isConnected).toBe(true);
  });
}

/** Transport déjà connecté, sans signal `PB_CONNECT` (aucun `onConnect`). */
function connected(sdk: FakeRealtime): void {
  sdk.isConnected = true;
}

const declaration = (key: string, topic = key) => ({ key, topic });

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("submit — issue d'un lot", () => {
  it("un lot vide ne produit aucun envoi", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const outcome = await transport.submit([]);

    expect(outcome).toEqual({ status: "accepted", topics: [] });
    expect(sdk.sends).toHaveLength(0);
    expect(sdk.subscribeCalls).toHaveLength(0);
  });

  it("un lot accepté rend les topics réellement envoyés, lus dans le corps", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const recipes = {
      key: "recipes",
      topic: "recipes",
      filter: 'event = "e1"',
    };
    const submitted = transport.submit([declaration("events"), recipes]);
    await waitForSendCount(sdk, 1);
    const body = [...sdk.sends[0]!.body.subscriptions];
    expect(body).toEqual(["events", sdkTopicFor(recipes)]);
    sdk.respond(204);

    const outcome = await submitted;
    expect(outcome.status).toBe("accepted");
    expect(outcome.topics).toEqual(body);
  });

  it("un refus est classé sur le statut et attribué au lot qui l'a envoyé", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const first = transport.submit([declaration("events")]);
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    const acceptedOutcome = await first;
    expect(acceptedOutcome.status).toBe("accepted");
    expect(acceptedOutcome.topics).toEqual(["events"]);

    const second = transport.submit([declaration("products")]);
    await waitForSendCount(sdk, 1);
    // Le corps de CET envoi est la map entière, pas seulement la nouveauté.
    const refusedTopics = [...sdk.sends[0]!.body.subscriptions];
    expect(refusedTopics).toEqual(["events", "products"]);
    sdk.respond(403);

    const outcome = await second;
    expect(outcome.status).toBe("rejected");
    expect((outcome as { error: unknown }).error).toMatchObject({
      status: 403,
    });
    expect(outcome.topics).toEqual(refusedTopics);
    expect(outcome.topics).not.toEqual(acceptedOutcome.topics);
    // Le lot refusé est nettoyé : rejouer n'empile pas d'orphelin.
    expect(sdk.listenerCount("products")).toBe(0);
    expect(sdk.listenerCount("events")).toBe(1);
  });

  it("un 5xx est un refus de protocole, pas un échec de transport", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const submission = transport.submit([declaration("events")]);
    await waitForSendCount(sdk, 1);
    sdk.respond(500);

    const outcome = await submission;
    expect(outcome.status).toBe("rejected");
    expect((outcome as { error: unknown }).error).toMatchObject({
      status: 500,
    });
    // Le lot refusé est nettoyé, comme pour un 4xx : laisser l'écouteur
    // « en vol » éternellement mentirait sur la livraison.
    expect(sdk.listenerCount("events")).toBe(0);
  });

  it("un échec de transport rejette la promesse, pas une issue de lot", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);

    const submission = transport.submit([declaration("events")]);
    await vi.waitFor(() => {
      expect(sdk.listenerCount("events")).toBe(1);
    });
    sdk.fail();

    await expect(submission).rejects.toThrow(/socket closed/);
    expect(sdk.listenerCount("events")).toBe(0);
  });

  it("resoumettre une déclaration inchangée ne re-POST pas et n'empile rien", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const item = declaration("events");
    const first = transport.submit([item]);
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await first;
    expect(sdk.listenerCount("events")).toBe(1);

    const second = await transport.submit([{ ...item, onEvent: () => {} }]);
    expect(second).toEqual({ status: "accepted", topics: [] });
    expect(sdk.sends).toHaveLength(0);
    expect(sdk.listenerCount("events")).toBe(1);
  });

  it("changer la cible d'une même clé remplace l'écouteur", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const first = transport.submit([declaration("events", "events/a")]);
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await first;

    const second = transport.submit([declaration("events", "events/b")]);
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await second;

    expect(sdk.listenerCount("events/a")).toBe(0);
    expect(sdk.listenerCount("events/b")).toBe(1);
  });
});

describe("withdraw — retrait par écouteur", () => {
  it("retire la clé connue et ignore une clé inconnue", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const delivered = vi.fn();
    const submission = transport.submit([
      { key: "events", topic: "events", onEvent: delivered },
    ]);
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await submission;
    expect(sdk.listenerCount("events")).toBe(1);

    await transport.withdraw(["inconnue"]);
    expect(sdk.listenerCount("events")).toBe(1);

    await transport.withdraw(["events"]);
    expect(sdk.listenerCount("events")).toBe(0);
    sdk.deliver("events", { action: "create" });
    expect(delivered).not.toHaveBeenCalled();
  });

  it("retirer une déclaration refusée sans tuer sa voisine filtrée du même topic", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const delivered = vi.fn();
    const filtered = {
      key: "filtered",
      topic: "events",
      filter: 'event = "b"',
      onEvent: delivered,
    };
    const keyB = sdkTopicFor(filtered);
    const accepted = transport.submit([filtered]);
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await accepted;
    expect(sdk.listenerCount(keyB)).toBe(1);

    // La déclaration NUE part seule et se fait refuser : son écouteur reste
    // dans la map SDK. Le retrait exact (identité) ne doit pas emporter la
    // variante filtrée déjà acceptée.
    const nude = transport.submit([{ key: "nude", topic: "events" }]);
    await waitForSendCount(sdk, 1);
    sdk.respond(403);
    const outcome = await nude;

    expect(outcome.status).toBe("rejected");
    expect(sdk.listenerCount("events")).toBe(0);
    expect(sdk.listenerCount(keyB)).toBe(1);

    sdk.deliver(keyB, { action: "create" });
    expect(delivered).toHaveBeenCalledTimes(1);
  });

  it("ne tue pas deux déclarations voisines du même topic", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const a = { key: "a", topic: "events", filter: 'event = "a"' };
    const b = { key: "b", topic: "events", filter: 'event = "b"' };
    const submission = transport.submit([a, b]);
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await submission;

    const keyA = sdkTopicFor(a);
    const keyB = sdkTopicFor(b);
    expect(keyA).not.toBe(keyB);
    expect(sdk.listenerCount(keyA)).toBe(1);
    expect(sdk.listenerCount(keyB)).toBe(1);

    await transport.withdraw(["a"]);

    expect(sdk.listenerCount(keyA)).toBe(0);
    expect(sdk.listenerCount(keyB)).toBe(1);
  });

  it("referme un écouteur retiré pendant son établissement", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);

    const submission = transport.submit([declaration("events")]);
    await vi.waitFor(() => {
      expect(sdk.listenerCount("events")).toBe(1);
    });
    await transport.withdraw(["events"]);
    expect(sdk.listenerCount("events")).toBe(0);

    sdk.connect();
    await waitForSendCount(sdk, 1);
    sdk.respond(204);

    await expect(submission).resolves.toMatchObject({ status: "accepted" });
    expect(sdk.listenerCount("events")).toBe(0);
  });
});

describe("clé SDK — réversibilité et collisions", () => {
  it("le topic de l'adaptateur est exactement celui envoyé par le SDK", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const declarations = [
      { key: "events", topic: "events/*" },
      { key: "scoped", topic: "events/e1", filter: 'event = "e1"' },
      { key: "query", topic: "events/*", query: { expand: "team" } },
    ];
    const submission = transport.submit(declarations);
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await submission;

    expect(sdk.keys()).toEqual(declarations.map((item) => sdkTopicFor(item)));
    // Le suffixe d'options fait partie de la clé : trois entrées distinctes.
    expect(new Set(declarations.map((item) => sdkTopicFor(item))).size).toBe(3);
  });
});

describe("connexion et déconnexion", () => {
  it("connected reflète la socket", () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    expect(transport.connected).toBe(false);
    connected(sdk);
    expect(transport.connected).toBe(true);
    sdk.drop();
    expect(transport.connected).toBe(false);
  });

  it("onConnect déclenche une réconciliation sans réabonner l'existant", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    const supervisor = new RealtimeSupervisor(transport);
    await openSignal(sdk);

    supervisor.declare(declaration("events"));
    const first = supervisor.reconcile();
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await first;
    expect(sdk.listenerCount("events")).toBe(1);

    sdk.reconnect();
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    // Le SDK a re-soumis la map ; l'adaptateur ne réabonne rien.
    await vi.waitFor(() => {
      expect(supervisor.diagnostics()[0]!.state).toBe("acked");
    });
    expect(sdk.listenerCount("events")).toBe(1);
    expect(sdk.sends).toHaveLength(0);
  });

  it("une déconnexion stable est débouncée et n'est jamais une issue de lot", async () => {
    vi.useFakeTimers();
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    transport.onConnect(() => {});
    const stable = vi.fn();
    transport.onStableDisconnect(stable);
    await openSignal(sdk);

    sdk.drop();
    // Micro-coupure guérie avant l'échéance : rien n'est signalé.
    vi.advanceTimersByTime(1_000);
    sdk.reconnect();
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    vi.advanceTimersByTime(5_000);
    expect(stable).not.toHaveBeenCalled();

    // Coupure qui dure : le signal sort après le debounce.
    sdk.drop();
    vi.advanceTimersByTime(2_999);
    expect(stable).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(stable).toHaveBeenCalledTimes(1);
  });

  it("une déconnexion en vol produit un échec de transport, pas un refus", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    connected(sdk);

    const submission = transport.submit([declaration("events")]);
    await waitForSendCount(sdk, 1);
    sdk.drop();
    sdk.fail(new Error("coupure"));

    await expect(submission).rejects.toThrow(/coupure/);
    expect(sdk.listenerCount("events")).toBe(0);
  });

  it("onConnect ne prend pas possession de onDisconnect d'un tiers", () => {
    const { sdk, client } = createFake();
    const previous = vi.fn();
    sdk.onDisconnect = previous;
    const transport = createRealtimeTransport(client);

    // C'est ce que fait le constructeur du superviseur.
    transport.onConnect(() => {});

    expect(sdk.onDisconnect).toBe(previous);
  });

  it("onStableDisconnect arme le hook à la demande, filtre un débranchement propre et le rend au dernier auditeur", () => {
    vi.useFakeTimers();
    const { sdk, client } = createFake();
    const previous = vi.fn();
    sdk.onDisconnect = previous;
    const transport = createRealtimeTransport(client);
    transport.onConnect(() => {});

    const stable = vi.fn();
    const unsubscribe = transport.onStableDisconnect(stable);
    expect(sdk.onDisconnect).not.toBe(previous);
    const hook = sdk.onDisconnect!;

    // Débranchement propre : 0 abonné, pas une panne.
    hook([]);
    vi.advanceTimersByTime(5_000);
    expect(stable).not.toHaveBeenCalled();

    // Perte réelle : signal après le debounce, pas avant.
    hook(["events"]);
    vi.advanceTimersByTime(2_999);
    expect(stable).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(stable).toHaveBeenCalledTimes(1);

    // Dernier auditeur parti : la propriété retrouve sa valeur précédente.
    unsubscribe();
    expect(sdk.onDisconnect).toBe(previous);
    // `drop()` passe désormais par le tiers : l'adaptateur n'émet plus.
    sdk.drop();
    vi.advanceTimersByTime(5_000);
    expect(stable).toHaveBeenCalledTimes(1);
  });

  it("closeSignal range PB_CONNECT ; ensureConnectSignal et le lot suivant le ré-arment", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    transport.onConnect(() => {});
    await openSignal(sdk);
    expect(sdk.listenerCount("PB_CONNECT")).toBe(1);

    transport.closeSignal();
    expect(sdk.listenerCount("PB_CONNECT")).toBe(0);

    // Un ré-armement explicite (ouverture de session) réinscrit le signal.
    transport.ensureConnectSignal();
    await vi.waitFor(() => expect(sdk.listenerCount("PB_CONNECT")).toBe(1));
    // Acquitte les envois du ré-armement avant la suite.
    while (sdk.sends.length > 0) sdk.respond(204);

    // Un lot après un wipe le ré-arme aussi, sans action de l'appelant.
    transport.closeSignal();
    const submission = transport.submit([declaration("events")]);
    await vi.waitFor(() =>
      expect(sdk.sends.at(-1)?.body.subscriptions).toContain("events"),
    );
    sdk.respond(204);
    await submission;
    expect(sdk.listenerCount("PB_CONNECT")).toBe(1);
  });
});

describe("superviseur branché sur l'adaptateur", () => {
  it("un reset ne laisse aucun listener orphelin, PB_CONNECT excepté", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    const supervisor = new RealtimeSupervisor(transport);
    await openSignal(sdk);

    supervisor.declare(declaration("events"));
    const recipes = { key: "recipes", topic: "recipes", filter: "x = 1" };
    supervisor.declare(recipes);
    const submission = supervisor.reconcile();
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await submission;
    expect(sdk.keys()).toEqual(["PB_CONNECT", "events", sdkTopicFor(recipes)]);

    await supervisor.reset("logout");

    expect(sdk.keys()).toEqual(["PB_CONNECT"]);
  });

  it("accepte un lot, en accuse les déclarations, et livre au bon handler", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    const supervisor = new RealtimeSupervisor(transport);
    await openSignal(sdk);

    const received: unknown[] = [];
    supervisor.declare({
      key: "events",
      topic: "events/*",
      onEvent: (event) => received.push(event),
    });
    const submission = supervisor.reconcile();
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await submission;

    expect(supervisor.diagnostics()[0]!.state).toBe("acked");
    expect(supervisor.live).toBe(true);

    sdk.deliver("events/*", { action: "create", record: { id: "e1" } });
    expect(received).toEqual([{ action: "create", record: { id: "e1" } }]);
  });
});

describe("signal de connexion — ré-arme après un wipe", () => {
  it("un wipe externe ré-inscrit PB_CONNECT au lot suivant et onConnect reste vivant", async () => {
    const { sdk, client } = createFake();
    const transport = createRealtimeTransport(client);
    const connects = vi.fn();
    connected(sdk);
    const dispose = transport.onConnect(connects);

    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await vi.waitFor(() => expect(sdk.keys()).toContain("PB_CONNECT"));

    // Wipe externe (fin de session, protocole) : la map SDK est vidée sans
    // prévenir l'adaptateur — le handle du signal est mort.
    sdk.wipe();
    expect(sdk.keys()).not.toContain("PB_CONNECT");

    const submitted = transport.submit([declaration("events")]);
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await submitted;

    // Le lot suivant a ré-inscrit le signal, sans empiler un second écouteur.
    expect(sdk.keys()).toEqual(
      expect.arrayContaining(["PB_CONNECT", "events"]),
    );
    expect(sdk.listenerCount("PB_CONNECT")).toBe(1);

    // La reconnexion du SDK tire PB_CONNECT : onConnect n'est pas muet pour
    // la vie de l'onglet.
    sdk.reconnect();
    await waitForSendCount(sdk, 1);
    sdk.respond(204);
    await vi.waitFor(() => expect(connects).toHaveBeenCalledTimes(1));

    dispose();
  });
});

/**
 * realtime-transport-conformance — les faits du transport mesurés depuis
 * l'adaptateur, contre le `RealtimeService` réel (SDK 0.28.1), sans serveur.
 *
 * Même harnais que `realtime-sdk-conformance.test.ts` : `Client` neuf,
 * `EventSource` de test par `vi.stubGlobal`, faux `fetch` par `beforeSend`.
 * Ce fichier ne rejoue pas les faits bruts du SDK : il vérifie qu'ils restent
 * vrais quand le superviseur passe par le port — traduction déclaration →
 * topic, issue de lot, retrait par écouteur, réconciliation au retour.
 *
 * Mesures consignées (voir `run.md` § 04) :
 *  - `realtime.subscribe("<collection>/<record>", …)` et
 *    `collection("<collection>").subscribe("<record>", …)` produisent le même
 *    corps de POST, suffixe d'options compris ;
 *  - un lot dont les déclarations sont déjà enregistrées ne re-POST pas ;
 *    `subscribe()` résout sans nouvel accusé, et au retour d'une connexion le
 *    SDK a déjà re-soumis la map entière avant de tirer `PB_CONNECT` ;
 *  - un `4xx` est classé sur le statut du rejet, y compris quand il a fermé la
 *    socket (premier submit) — jamais sur l'état de la socket.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type PocketBase from "pocketbase";

import { RealtimeSupervisor } from "$lib/db-sync/realtime-supervisor";
import {
  createRealtimeTransport,
  sdkTopicFor,
} from "$lib/db-sync/realtime-transport";

import {
  FakeEventSource,
  createClient,
  createHarness,
  installSdkGlobals,
  lastSentSubscriptions,
  noop,
  restoreSdkGlobals,
  waitForEventSources,
  waitForRequests,
  type Harness,
} from "./harness/realtime-sdk";

beforeEach(() => {
  installSdkGlobals();
});

afterEach(() => {
  restoreSdkGlobals();
});

/** Map de souscriptions du SDK, pour compter les écouteurs restants. */
function sdkKeys(pb: PocketBase): string[] {
  const subscriptions = (
    pb.realtime as unknown as { subscriptions: Record<string, unknown> }
  ).subscriptions;
  return Object.keys(subscriptions);
}

/** `clientId` runtime du RealtimeService (absent des typings publics). */
function currentClientId(pb: PocketBase): string {
  return (pb.realtime as unknown as { clientId?: string }).clientId ?? "";
}

/**
 * Établit la connexion d'un transport : le premier `subscribe` a ouvert la
 * socket, il reste à émettre `PB_CONNECT` puis à acquitter le POST.
 */
async function establishTransport(
  harness: Harness,
  submission: Promise<unknown>,
  clientId = "client-1",
): Promise<FakeEventSource> {
  const eventSource = await waitForEventSources(1);
  eventSource.emitConnect(clientId);
  await waitForRequests(harness, 1);
  harness.respond(204);
  await submission;
  return eventSource;
}

describe("traduction déclaration → topic SDK", () => {
  it("realtime.subscribe(construit) et collection().subscribe() envoient le même corps", async () => {
    const harnessA = createHarness();
    const pbA = createClient(harnessA);
    const harnessB = createHarness();
    const pbB = createClient(harnessB);
    const options = { filter: 'event = "abc"', query: { expand: "team" } };

    const direct = pbA.realtime.subscribe("events/abc", noop, options);
    const viaCollection = pbB
      .collection("events")
      .subscribe("abc", noop, options);

    await vi.waitFor(
      () => {
        expect(FakeEventSource.instances).toHaveLength(2);
      },
      { interval: 1, timeout: 1_000 },
    );
    const [sourceA, sourceB] = FakeEventSource.instances;
    sourceA!.emitConnect("client-1");
    sourceB!.emitConnect("client-1");
    await waitForRequests(harnessA, 1);
    await waitForRequests(harnessB, 1);

    expect(harnessA.requests[0]!.body.subscriptions).toEqual(
      harnessB.requests[0]!.body.subscriptions,
    );
    expect(harnessA.requests[0]!.body.subscriptions).toHaveLength(1);
    expect(harnessA.requests[0]!.body.subscriptions[0]).toBe(
      sdkTopicFor({
        key: "a",
        topic: "events/abc",
        filter: 'event = "abc"',
        query: { expand: "team" },
      }),
    );

    harnessA.respond(204);
    harnessB.respond(204);
    await Promise.all([direct, viaCollection]);
  });

  it("sans filtre ni options, l'adaptateur n'ajoute pas de suffixe vide", async () => {
    const harness = createHarness();
    const pb = createClient(harness);
    const transport = createRealtimeTransport(pb);

    const submission = transport.submit([{ key: "events", topic: "events/*" }]);
    const eventSource = await waitForEventSources(1);
    eventSource.emitConnect("client-1");
    await waitForRequests(harness, 1);

    expect(harness.requests[0]!.body.subscriptions).toEqual(["events/*"]);
    // À titre de mesure : la forme historique de `pb-collection` passe `{}` et
    // obtient, elle, un suffixe d'options vide.
    harness.respond(204);
    await submission;

    const other = createHarness();
    const pbOther = createClient(other);
    const legacy = pbOther.collection("events").subscribe("*", noop, {});
    const source = await waitForEventSources(2);
    source.emitConnect("client-2");
    await waitForRequests(other, 1);
    expect(other.requests[0]!.body.subscriptions[0]).toContain("?options=");
    other.respond(204);
    await legacy;
  });
});

describe("issue de lot vue depuis l'adaptateur", () => {
  it("un lot accepté nomme son corps ; un lot vide n'envoie rien", async () => {
    const harness = createHarness();
    const pb = createClient(harness);
    const transport = createRealtimeTransport(pb);

    const empty = await transport.submit([]);
    expect(empty).toEqual({ status: "accepted", topics: [] });
    expect(harness.requests).toHaveLength(0);

    const declarations = [
      { key: "events", topic: "events/*" },
      { key: "scoped", topic: "events/e1", filter: 'event = "e1"' },
    ];
    const submission = transport.submit(declarations);
    const eventSource = await waitForEventSources(1);
    eventSource.emitConnect("client-1");
    await waitForRequests(harness, 1);
    const sent = [...harness.requests[0]!.body.subscriptions];
    expect(sent).toEqual(declarations.map((item) => sdkTopicFor(item)));
    expect(lastSentSubscriptions(pb)).toEqual(sent);
    harness.respond(204);

    const outcome = await submission;
    expect(outcome).toEqual({ status: "accepted", topics: sent });
  });

  it("un 4xx sur connexion établie est un refus, pas une coupure ; le lot est nettoyé", async () => {
    const harness = createHarness();
    const pb = createClient(harness);
    const onDisconnect = vi.fn();
    pb.realtime.onDisconnect = onDisconnect;
    const transport = createRealtimeTransport(pb);

    const accepted = transport.submit([{ key: "events", topic: "events/a" }]);
    const eventSource = await establishTransport(harness, accepted);

    const refused = transport.submit([{ key: "products", topic: "products" }]);
    await waitForRequests(harness, 2);
    expect(harness.requests[1]!.body.subscriptions).toEqual([
      "events/a",
      "products",
    ]);
    harness.respond(403, { code: 403, message: "isSameAuth" });

    // Le nettoyage du lot refusé retire son écouteur et re-soumet la map
    // restante : c'est le POST observé ici.
    await waitForRequests(harness, 3);
    expect(harness.requests[2]!.body.subscriptions).toEqual(["events/a"]);
    harness.respond(204);

    const outcome = await refused;
    expect(outcome.status).toBe("rejected");
    expect((outcome as { error: unknown }).error).toMatchObject({
      status: 403,
    });
    expect(pb.realtime.isConnected).toBe(true);
    expect(onDisconnect).not.toHaveBeenCalled();
    expect(eventSource.closed).toBe(false);
    expect(sdkKeys(pb)).toEqual(["events/a"]);
  });

  it("un 4xx au premier submit ferme la socket et reste classé sur le statut", async () => {
    const harness = createHarness();
    const pb = createClient(harness);
    const transport = createRealtimeTransport(pb);

    const submission = transport.submit([{ key: "events", topic: "events/a" }]);
    const eventSource = await waitForEventSources(1);
    eventSource.emitConnect("client-1");
    await waitForRequests(harness, 1);
    harness.respond(403, { code: 403, message: "isSameAuth" });

    const outcome = await submission;
    expect(outcome.status).toBe("rejected");
    expect((outcome as { error: unknown }).error).toMatchObject({
      status: 403,
    });
    // La socket est basse : un classement sur cet état manquerait le refus.
    expect(pb.realtime.isConnected).toBe(false);
    expect(sdkKeys(pb)).toEqual([]);
  });

  it("recycleSocket libère la socket : le prochain envoi part avec un clientId neuf", async () => {
    const harness = createHarness();
    const pb = createClient(harness);
    const transport = createRealtimeTransport(pb);
    // Le superviseur enregistre `onConnect` : le signal est armé et la
    // première connexion s'ouvre.
    transport.onConnect(() => {});

    const firstSource = await waitForEventSources(1);
    firstSource.emitConnect("client-1");
    await waitForRequests(harness, 1);
    harness.respond(204);
    await vi.waitFor(() => expect(pb.realtime.isConnected).toBe(true));

    const accepted = transport.submit([{ key: "events", topic: "events/*" }]);
    await waitForRequests(harness, 2);
    harness.respond(204);
    await accepted;
    expect(currentClientId(pb)).toBe("client-1");

    // Récupération auth-mismatch : la socket est libérée puis le signal est
    // ré-armé. Le SDK ouvre une nouvelle connexion — nouveau `clientId` —
    // parce que la map a été vidée et `disconnect()` a effacé l'identité.
    const recycling = transport.recycleSocket();
    const secondSource = await waitForEventSources(2);
    expect(firstSource.closed).toBe(true);
    secondSource.emitConnect("client-2");
    await waitForRequests(harness, 3);
    expect(harness.requests[2]!.body.clientId).toBe("client-2");
    expect(harness.requests[2]!.body.subscriptions).toEqual(["PB_CONNECT"]);
    harness.respond(204);
    await recycling;

    expect(currentClientId(pb)).toBe("client-2");
    await vi.waitFor(() => expect(pb.realtime.isConnected).toBe(true));
  });
});

describe("retour de connexion et déclarations déjà enregistrées", () => {
  it("resoumettre l'identique ne re-POST pas ; la reconnexion re-soumet la map", async () => {
    const harness = createHarness();
    const pb = createClient(harness);
    const transport = createRealtimeTransport(pb);
    const declarations = [
      { key: "events", topic: "events/*" },
      { key: "products", topic: "products" },
    ];

    const first = transport.submit(declarations);
    const eventSource = await establishTransport(harness, first);
    expect(sdkKeys(pb)).toEqual(declarations.map((item) => sdkTopicFor(item)));

    const before = harness.requests.length;
    const again = await transport.submit(declarations);
    // Rien n'a été envoyé : le verdict ne fait que reconfirmer l'enregistrement.
    expect(again).toEqual({ status: "accepted", topics: [] });
    expect(harness.requests).toHaveLength(before);
    expect(sdkKeys(pb)).toHaveLength(2);

    // Coupure : le SDK reconnecte (backoff 200 ms) et re-soumet la map entière.
    eventSource.fail();
    vi.advanceTimersByTime(200);
    const secondSource = await waitForEventSources(2);
    secondSource.emitConnect("client-2");
    await waitForRequests(harness, before + 1);
    expect(harness.requests[before]!.body.clientId).toBe("client-2");
    expect(harness.requests[before]!.body.subscriptions).toEqual(
      declarations.map((item) => sdkTopicFor(item)),
    );
    harness.respond(204);
    await vi.waitFor(() => {
      expect(pb.realtime.isConnected).toBe(true);
    });

    const third = await transport.submit(declarations);
    expect(third).toEqual({ status: "accepted", topics: [] });
    expect(sdkKeys(pb)).toHaveLength(2);
  });

  it("un wipe externe (unsubscribe() global) est détecté : le lot est ré-inscrit", async () => {
    const harness = createHarness();
    const pb = createClient(harness);
    const transport = createRealtimeTransport(pb);
    const declarations = [{ key: "events", topic: "events/*" }];

    const first = transport.submit(declarations);
    await establishTransport(harness, first);
    // `subscriptions` est la map réellement lue par l'adaptateur (cast privé).
    expect(sdkKeys(pb)).toEqual(["events/*"]);

    // VRAI wipe : la map du SDK est remplacée, la socket fermée.
    await pb.realtime.unsubscribe();
    expect(sdkKeys(pb)).toEqual([]);

    const before = harness.requests.length;
    const again = transport.submit(declarations);
    // Le SDK reconnecte (nouvel EventSource), puis re-POST la déclaration.
    const source = await waitForEventSources(2);
    source.emitConnect("client-2");
    await waitForRequests(harness, before + 1);
    expect(harness.requests[before]!.body.subscriptions).toEqual(["events/*"]);
    harness.respond(204);
    await again;

    expect(sdkKeys(pb)).toEqual(["events/*"]);
  });
});

describe("retrait et orphelins", () => {
  it("une clé retirée ne tue pas sa voisine du même topic", async () => {
    const harness = createHarness();
    const pb = createClient(harness);
    const transport = createRealtimeTransport(pb);
    const a = { key: "a", topic: "events", filter: 'event = "a"' };
    const b = { key: "b", topic: "events", filter: 'event = "b"' };
    const keyA = sdkTopicFor(a);
    const keyB = sdkTopicFor(b);

    const submission = transport.submit([a, b]);
    const eventSource = await establishTransport(harness, submission);
    expect(eventSource.listenerCount(keyA)).toBe(1);
    expect(eventSource.listenerCount(keyB)).toBe(1);

    const withdrawing = transport.withdraw(["a"]);
    await waitForRequests(harness, 2);
    harness.respond(204);
    await withdrawing;

    expect(eventSource.listenerCount(keyA)).toBe(0);
    expect(eventSource.listenerCount(keyB)).toBe(1);
    expect(sdkKeys(pb)).toEqual([keyB]);
  });

  it("retirer une déclaration refusée ne tue pas sa voisine filtrée du même topic", async () => {
    const harness = createHarness();
    const pb = createClient(harness);
    const transport = createRealtimeTransport(pb);
    const filtered = {
      key: "filtered",
      topic: "events",
      filter: 'event = "b"',
    };
    const keyB = sdkTopicFor(filtered);

    const accepted = transport.submit([filtered]);
    await establishTransport(harness, accepted);
    expect(sdkKeys(pb)).toEqual([keyB]);

    // La déclaration NUE part seule et se fait refuser : son écouteur reste
    // dans la map SDK, sans handle. Le retrait doit être exact (identité),
    // pas un préfixe « events » qui emporterait la variante filtrée.
    const nude = transport.submit([{ key: "nude", topic: "events" }]);
    await waitForRequests(harness, 2);
    harness.respond(403, { code: 403, message: "isSameAuth" });
    // Le SDK re-soumet la map restante après le retrait exact.
    await waitForRequests(harness, 3);
    harness.respond(204);

    const outcome = await nude;
    expect(outcome.status).toBe("rejected");
    expect(sdkKeys(pb)).toEqual([keyB]);
  });

  it("un reset du superviseur ne laisse que PB_CONNECT", async () => {
    const harness = createHarness();
    const pb = createClient(harness);
    const transport = createRealtimeTransport(pb);
    const supervisor = new RealtimeSupervisor(transport);
    const onConnect = vi.fn();

    // Le superviseur s'enregistre à la connexion ; l'adaptateur arme le signal.
    transport.onConnect(onConnect);

    const opened = waitForEventSources(1).then(async (eventSource) => {
      eventSource.emitConnect("client-1");
      await waitForRequests(harness, 1);
      harness.respond(204);
      await vi.waitFor(() => expect(onConnect).toHaveBeenCalled());
    });
    await opened;

    supervisor.declare({ key: "events", topic: "events/*" });
    supervisor.declare({ key: "products", topic: "products" });
    const reconciled = supervisor.reconcile();
    await waitForRequests(harness, 2);
    expect(harness.requests[1]!.body.subscriptions).toEqual([
      "PB_CONNECT",
      "events/*",
      "products",
    ]);
    harness.respond(204);
    await reconciled;

    // Le retrait vide la map de données : le SDK re-soumet la map restante.
    const resetting = supervisor.reset("logout");
    await waitForRequests(harness, 3);
    expect(harness.requests[2]!.body.subscriptions).toEqual(["PB_CONNECT"]);
    harness.respond(204);
    await resetting;

    expect(sdkKeys(pb)).toEqual(["PB_CONNECT"]);
  });
});

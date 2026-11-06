/**
 * realtime-sdk-conformance — la gestion CLIENT du `RealtimeService` réel,
 * sans serveur. C'est la porte de l'adaptateur du superviseur (ADR 0011).
 *
 * Ce que la suite prouve (SDK 0.28.1, `dist/pocketbase.es.mjs`) :
 *  - toutes les souscriptions d'un client partagent UN SEUL `EventSource` ;
 *  - le corps de `POST /api/realtime` est `{ clientId, subscriptions }`, où
 *    chaque entrée est le topic souscrit, suffixe `?options=…` compris ;
 *  - une réponse `204` couvre la liste entière : le client ne reçoit aucun
 *    accusé par topic, un seul envoi sert tous les topics du lot ;
 *  - un `4xx` sur une connexion ÉTABLIE rejette le lot sans déconnecter :
 *    `isConnected` reste vrai, `onDisconnect` n'est pas appelé ; les écouteurs
 *    du lot restent dans la map du SDK (un ré-armement naïf en empile un
 *    second) ;
 *  - une reconnexion re-soumet la MAP ENTIÈRE, pas seulement les ajouts ;
 *  - l'issue de lot est exploitable par l'adaptateur : `lastSentSubscriptions`
 *    est le reflet exact du corps envoyé, les promesses de `subscribe()`
 *    portent le verdict (résolues = couvertes, rejetées = refusées) et
 *    `isConnected` décrit le tuyau. L'adaptateur de transport réalisera son
 *    `submit(declarations)` ainsi : déclarer chaque topic via
 *    `realtime.subscribe()`, attendre les promesses du lot, lire
 *    `lastSentSubscriptions` pour le corps — et ne JAMAIS prendre cette
 *    dernière valeur pour un accusé, car le SDK l'écrit AVANT l'envoi et ne
 *    réessaie pas un envoi refusé sur la même connexion.
 *
 * Ce que la suite ne prouve PAS : les faits SERVEUR. `204` pour la liste,
 * `isSameAuth` en `403`, silence sur un filtre invalide, plafonds de topics
 * restent mesurés sur PocketBase 0.37.5 (ADR 0011) alors que le runtime est
 * passé à 0.41.1. Aucun serveur n'est joignable ici : ces faits restent `doc`
 * et leur re-confirmation runtime appartient à la passe click-through finale.
 *
 * Pourquoi le SDK réel et pas un faux : les doubles existants (`stub-pb.ts`,
 * `realtime-establishment`, `realtime-recovery`) simulent la map ou deux
 * méthodes, jamais le POST ni l'`EventSource`. Étendre un faux prouverait le
 * faux ; ici un `Client` neuf (`new PocketBase(url, new BaseAuthStore())`,
 * jamais le singleton `pb` dont l'`afterSend` est câblé sur la présence)
 * reçoit un `EventSource` de test par `vi.stubGlobal` et un faux `fetch` par
 * `beforeSend` (le POST realtime n'accepte pas d'option `fetch`).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sdkTopicFor } from "$lib/db-sync/realtime-transport";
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
} from "./harness/realtime-sdk";

type Harness = ReturnType<typeof createHarness>;

beforeEach(() => {
  installSdkGlobals();
});

afterEach(() => {
  restoreSdkGlobals();
});

describe("conformité du RealtimeService réel — gestion client sans serveur", () => {
  it("un seul EventSource par client pour toutes les souscriptions", async () => {
    const harness = createHarness();
    const pb = createClient(harness);

    const pending = [
      pb.realtime.subscribe("events/a", noop),
      pb.realtime.subscribe("events/b", noop),
      pb.realtime.subscribe("teams", noop),
    ];

    const eventSource = await waitForEventSources(1);
    eventSource.emitConnect("client-1");
    await waitForRequests(harness, 1);
    harness.respond(204);
    await Promise.all(pending);

    // Trois souscriptions, trois topics, une seule socket et un seul envoi.
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(eventSource.url).toBe("http://realtime.test/api/realtime");
    expect(harness.requests).toHaveLength(1);
    expect(harness.requests[0]!.body.subscriptions).toEqual([
      "events/a",
      "events/b",
      "teams",
    ]);
  });

  it("le corps du POST porte clientId et les topics souscrits, suffixe d'options compris", async () => {
    const harness = createHarness();
    const pb = createClient(harness);
    const filter = 'event = "abc"';

    const pending = [
      pb.realtime.subscribe("events/abc", noop, { query: { filter } }),
      pb.realtime.subscribe("recipes/one", noop),
    ];

    const eventSource = await waitForEventSources(1);
    eventSource.emitConnect("client-42");
    await waitForRequests(harness, 1);
    harness.respond(204);
    await Promise.all(pending);

    const { body } = harness.requests[0]!;
    expect(Object.keys(body).sort()).toEqual(["clientId", "subscriptions"]);
    expect(body.clientId).toBe("client-42");

    const optionsTopic = body.subscriptions.find((topic) =>
      topic.startsWith("events/abc?options="),
    );
    expect(optionsTopic).toBeDefined();
    expect(body.subscriptions).toContain("recipes/one");

    // Le suffixe est exactement `?options=<encodeURIComponent(JSON)…>`.
    const encoded = optionsTopic!.slice("events/abc?options=".length);
    expect(JSON.parse(decodeURIComponent(encoded))).toEqual({
      query: { filter },
    });
  });

  it("un 204 couvre la liste entière : aucun accusé par topic côté client", async () => {
    const harness = createHarness();
    const pb = createClient(harness);

    const first = pb.realtime.subscribe("events/a", noop);
    const second = pb.realtime.subscribe("events/b", noop);

    const eventSource = await waitForEventSources(1);
    eventSource.emitConnect("client-1");
    await waitForRequests(harness, 1);

    // Le client écrit `lastSentSubscriptions` avant l'envoi : on le voit
    // pendant que la réponse est encore en vol.
    expect(lastSentSubscriptions(pb)).toEqual(["events/a", "events/b"]);
    expect(harness.requests[0]!.body.subscriptions).toEqual([
      "events/a",
      "events/b",
    ]);

    harness.respond(204);

    // Le MÊME corps, la MÊME réponse, et les deux souscriptions résolvent :
    // rien ne distingue le topic A du topic B dans l'accusé.
    const handles = await Promise.all([first, second]);
    expect(handles.every((handle) => typeof handle === "function")).toBe(true);
    expect(harness.requests).toHaveLength(1);
  });

  it("la map `subscriptions` reste lisible par clé SDK, écouteur compris", async () => {
    const harness = createHarness();
    const pb = createClient(harness);
    const options = { filter: 'event = "a"' };
    const subscription = pb.realtime.subscribe("events/a", noop, options);
    const eventSource = await waitForEventSources(1);
    eventSource.emitConnect("client-1");
    await waitForRequests(harness, 1);
    harness.respond(204);
    await subscription;

    // Fait lu par l'adaptateur (divergence après wipe, retrait par identité) :
    // la clé est le topic SDK encodé, la valeur un tableau d'écouteurs.
    const subscriptions = (
      pb.realtime as unknown as {
        subscriptions: Record<string, unknown[]>;
      }
    ).subscriptions;
    const key = sdkTopicFor({ key: "x", topic: "events/a", ...options });
    expect(Object.keys(subscriptions)).toEqual([key]);
    expect(Array.isArray(subscriptions[key])).toBe(true);
    expect(subscriptions[key]).toHaveLength(1);
    expect(eventSource.listenerCount(key)).toBe(1);
  });

  it("un 4xx sur une connexion établie rejette le lot sans déconnecter", async () => {
    const harness = createHarness();
    const pb = createClient(harness);
    const onDisconnect = vi.fn();
    pb.realtime.onDisconnect = onDisconnect;

    const first = pb.realtime.subscribe("events/a", noop);
    const eventSource = await waitForEventSources(1);
    eventSource.emitConnect("client-1");
    await waitForRequests(harness, 1);
    harness.respond(204);
    await first;

    expect(pb.realtime.isConnected).toBe(true);

    const rejected = pb.realtime.subscribe("events/b", noop);
    await waitForRequests(harness, 2);
    harness.respond(403, { code: 403, message: "isSameAuth" });

    await expect(rejected).rejects.toMatchObject({ status: 403 });

    // Le refus est un verdict de protocole, pas une coupure : la socket,
    // `isConnected` et `onDisconnect` ne bougent pas.
    expect(pb.realtime.isConnected).toBe(true);
    expect(onDisconnect).not.toHaveBeenCalled();
    expect(eventSource.closed).toBe(false);
    expect(FakeEventSource.instances).toHaveLength(1);
    // Le lot refusé n'est pas réémis de lui-même sur la même connexion.
    expect(harness.requests).toHaveLength(2);
  });

  it("une reconnexion re-soumet la map entière, pas seulement les ajouts", async () => {
    const harness = createHarness();
    const pb = createClient(harness);

    const pending = [
      pb.realtime.subscribe("events/a", noop),
      pb.realtime.subscribe("events/b", noop),
    ];
    const firstSource = await waitForEventSources(1);
    firstSource.emitConnect("client-1");
    await waitForRequests(harness, 1);
    harness.respond(204);
    await Promise.all(pending);

    // Coupure réseau : le SDK déconnecte puis reconnecte après son backoff
    // prédéfini (200 ms pour la première tentative).
    firstSource.fail();
    vi.advanceTimersByTime(200);

    const secondSource = await waitForEventSources(2);
    secondSource.emitConnect("client-2");
    await waitForRequests(harness, 2);

    // La map entière repart, avec le nouveau clientId.
    expect(harness.requests[1]!.body.clientId).toBe("client-2");
    expect(harness.requests[1]!.body.subscriptions).toEqual([
      "events/a",
      "events/b",
    ]);
    expect(firstSource.closed).toBe(true);
  });

  it("un subscribe rejeté laisse son listener dans la map ; un ré-armement naïf en empile un second", async () => {
    const harness = createHarness();
    const pb = createClient(harness);

    const first = pb.realtime.subscribe("events/a", noop);
    const eventSource = await waitForEventSources(1);
    eventSource.emitConnect("client-1");
    await waitForRequests(harness, 1);
    harness.respond(204);
    await first;

    const rejected = pb.realtime.subscribe("events/b", noop);
    await waitForRequests(harness, 2);
    harness.respond(403, { code: 403, message: "isSameAuth" });
    await expect(rejected).rejects.toMatchObject({ status: 403 });

    // L'écouteur du topic refusé est resté branché (le SDK l'ajoute avant
    // l'envoi et ne le retire pas sur rejet).
    expect(eventSource.listenerCount("events/b")).toBe(1);

    // Un ré-armement naïf (même appel) ne re-POST pas : le topic est déjà en
    // map, il empile simplement un second écouteur — l'état « ré-armé » ment.
    await pb.realtime.subscribe("events/b", noop);
    expect(eventSource.listenerCount("events/b")).toBe(2);
    expect(harness.requests).toHaveLength(2);
    expect(pb.realtime.isConnected).toBe(true);
  });

  it("l'issue de lot est exploitable par l'adaptateur : corps lu, couverture portée par les promesses", async () => {
    const harness = createHarness();
    const pb = createClient(harness);

    // Lot initial accusé.
    const first = pb.realtime.subscribe("events/a", noop);
    const eventSource = await waitForEventSources(1);
    eventSource.emitConnect("client-1");
    await waitForRequests(harness, 1);
    harness.respond(204);
    await first;

    // Second lot en vol : `lastSentSubscriptions` décrit le corps avant que la
    // réponse n'arrive, c'est ce que l'adaptateur lira pour nommer le lot.
    const second = pb.realtime.subscribe("events/b", noop);
    await waitForRequests(harness, 2);
    const sentBody = harness.requests[1]!.body.subscriptions;
    expect(sentBody).toEqual(["events/a", "events/b"]);
    expect(lastSentSubscriptions(pb)).toEqual(sentBody);
    expect(pb.realtime.isConnected).toBe(true);

    harness.respond(204);
    await second;
    // Promesse résolue = le lot est couvert (204 sur la liste entière).
    expect(harness.requests[1]!.body.subscriptions).toEqual(sentBody);

    // Lot suivant refusé : `lastSentSubscriptions` montre encore le corps —
    // l'adaptateur ne doit pas le lire comme un accusé, seulement comme la
    // composition du lot. Le verdict est le rejet de la promesse.
    const third = pb.realtime.subscribe("events/c", noop);
    await waitForRequests(harness, 3);
    const rejectedBody = harness.requests[2]!.body.subscriptions;
    expect(rejectedBody).toEqual(["events/a", "events/b", "events/c"]);
    expect(lastSentSubscriptions(pb)).toEqual(rejectedBody);

    harness.respond(403, { code: 403, message: "isSameAuth" });
    await expect(third).rejects.toMatchObject({ status: 403 });
    // Ni déconnexion ni accusé : le tuyau reste haut, le lot est refusé.
    expect(pb.realtime.isConnected).toBe(true);
    expect(lastSentSubscriptions(pb)).toEqual(rejectedBody);
  });
});

/**
 * presence — table de transitions du réducteur pur (aucun DOM, aucun client).
 *
 * Contrats épinglés :
 *  - `PB_CONNECT` réfute `unreachable` ET `realtime-down` d'un seul coup ;
 *  - une réponse 2xx réfute `unreachable` seul (le transport SSE garde son
 *    observation) ;
 *  - `403`/`404`/`5xx`/requêtes annulées ne changent rien ; un `401` expire ;
 *  - un échec de transport de lecture dégrade `unreachable`, réfuté par une
 *    réponse 2xx ou un `PB_CONNECT` ;
 *  - `offline → online` invalide l'évidence d'avant-coupure : l'ancien statut
 *    n'est pas réaffiché, l'état est silencieux jusqu'à la première
 *    observation ;
 *  - priorité d'affichage `expired > offline > unreachable > realtime-down`,
 *    « connecté » silencieux ;
 *  - une observation neutre retourne le MÊME objet d'état (pas d'abonné
 *    réveillé, pas de sonde relancée).
 */

import { describe, it, expect, vi } from "vitest";
import {
  INITIAL_PRESENCE,
  PresenceTracker,
  needsServerProbe,
  presenceStatus,
  reducePresence,
  type PresenceEvent,
  type PresenceState,
} from "$lib/db-sync/presence";

const AT = 1_700_000_000_000;

function apply(
  state: PresenceState,
  ...events: PresenceEvent[]
): PresenceState {
  return events.reduce((acc, event) => reducePresence(acc, event, AT), state);
}

describe("presence — réfutations", () => {
  it("PB_CONNECT efface unreachable et realtime-down (fail → SSE up → silence)", () => {
    const degraded = apply(
      INITIAL_PRESENCE,
      { type: "pass", outcome: "incomplete" },
      { type: "sse-down" },
    );
    expect(presenceStatus(degraded)).toBe("unreachable");

    const refuted = reducePresence(degraded, { type: "sse-up" }, AT);

    expect(refuted.server).toBe("reachable");
    expect(refuted.realtime).toBe("up");
    expect(presenceStatus(refuted)).toBeNull();
  });

  it("une réponse 2xx efface unreachable sans toucher au transport", () => {
    const degraded = apply(
      INITIAL_PRESENCE,
      { type: "pass", outcome: "incomplete" },
      { type: "sse-down" },
    );

    const refuted = reducePresence(
      degraded,
      { type: "http-response", status: 200 },
      AT,
    );

    expect(refuted.server).toBe("reachable");
    // Le transport reste bas : seule la preuve SSE peut le relever.
    expect(presenceStatus(refuted)).toBe("realtime-down");

    const thenSse = reducePresence(refuted, { type: "sse-up" }, AT);
    expect(presenceStatus(thenSse)).toBeNull();
  });

  it("une réponse 2xx seule suffit à faire disparaître « serveur indisponible »", () => {
    const degraded = reducePresence(
      INITIAL_PRESENCE,
      { type: "pass", outcome: "incomplete" },
      AT,
    );

    const refuted = reducePresence(
      degraded,
      { type: "http-response", status: 204 },
      AT,
    );

    expect(presenceStatus(refuted)).toBeNull();
  });
});

describe("presence — échec de transport d'une lecture", () => {
  it("dégrade unreachable et date l'observation", () => {
    const after = reducePresence(
      INITIAL_PRESENCE,
      { type: "transport-failure" },
      AT,
    );

    expect(after.server).toBe("unreachable");
    expect(after.observedAt).toBe(AT);
    expect(presenceStatus(after)).toBe("unreachable");
  });

  it("une réponse 2xx ultérieure l'efface sans passe", () => {
    const degraded = reducePresence(
      INITIAL_PRESENCE,
      { type: "transport-failure" },
      AT,
    );

    const refuted = reducePresence(
      degraded,
      { type: "http-response", status: 200 },
      AT + 1_000,
    );

    expect(presenceStatus(refuted)).toBeNull();
    expect(refuted.observedAt).toBe(AT + 1_000);
  });

  it("PB_CONNECT l'efface aussi", () => {
    const degraded = reducePresence(
      INITIAL_PRESENCE,
      { type: "transport-failure" },
      AT,
    );

    const refuted = reducePresence(degraded, { type: "sse-up" }, AT);

    expect(refuted.server).toBe("reachable");
    expect(presenceStatus(refuted)).toBeNull();
  });

  it("un 4xx ne change pas la dégradation", () => {
    const degraded = reducePresence(
      INITIAL_PRESENCE,
      { type: "transport-failure" },
      AT,
    );

    expect(
      reducePresence(degraded, { type: "http-response", status: 403 }, AT),
    ).toBe(degraded);
  });

  it("le tracker notifie l'observation et arme la sonde", () => {
    let now = AT;
    const tracker = new PresenceTracker(() => now);
    const listener = vi.fn();
    tracker.subscribe(listener);

    tracker.recordTransportFailure();

    expect(tracker.status).toBe("unreachable");
    expect(tracker.needsProbe).toBe(true);
    expect(listener).toHaveBeenCalledOnce();

    now += 1_000;
    tracker.recordHttpResponse(204);

    expect(tracker.status).toBeNull();
    expect(tracker.needsProbe).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe("presence — pas de dégradation sans observation", () => {
  it.each([403, 404, 400, 408, 429, 500, 503, 0])(
    "un %i ne change pas l'état",
    (status) => {
      const before = apply(
        INITIAL_PRESENCE,
        { type: "pass", outcome: "complete" },
        { type: "sse-up" },
      );

      const after = reducePresence(
        before,
        { type: "http-response", status },
        AT,
      );

      expect(after).toBe(before);
    },
  );

  it("un 401 expire la session et prouve le serveur joignable", () => {
    const after = reducePresence(
      INITIAL_PRESENCE,
      { type: "http-response", status: 401 },
      AT,
    );

    expect(after.auth).toBe("expired");
    expect(after.server).toBe("reachable");
    expect(presenceStatus(after)).toBe("expired");
  });

  it("un verdict `forbidden` ne change rien (ni panne ni expiration)", () => {
    const before = INITIAL_PRESENCE;
    expect(
      reducePresence(before, { type: "pass", outcome: "forbidden" }, AT),
    ).toBe(before);
  });

  it("une sonde en échec conserve la dégradation", () => {
    const degraded = reducePresence(
      INITIAL_PRESENCE,
      { type: "pass", outcome: "incomplete" },
      AT,
    );

    const after = reducePresence(degraded, { type: "probe", ok: false }, AT);

    expect(after).toBe(degraded);
    expect(presenceStatus(after)).toBe("unreachable");
  });

  it("une sonde réussie lève la dégradation", () => {
    const degraded = reducePresence(
      INITIAL_PRESENCE,
      { type: "pass", outcome: "incomplete" },
      AT,
    );

    const after = reducePresence(degraded, { type: "probe", ok: true }, AT);

    expect(presenceStatus(after)).toBeNull();
  });
});

describe("presence — verdicts et auth", () => {
  it("passe complète → serveur joignable, silence", () => {
    const after = reducePresence(
      INITIAL_PRESENCE,
      { type: "pass", outcome: "complete" },
      AT,
    );
    expect(after.server).toBe("reachable");
    expect(presenceStatus(after)).toBeNull();
  });

  it("passe incomplète → « serveur indisponible »", () => {
    const after = reducePresence(
      INITIAL_PRESENCE,
      { type: "pass", outcome: "incomplete" },
      AT,
    );
    expect(presenceStatus(after)).toBe("unreachable");
  });

  it("passe refusée → expiration, sans passer par « serveur indisponible »", () => {
    const after = reducePresence(
      INITIAL_PRESENCE,
      { type: "pass", outcome: "refused" },
      AT,
    );
    expect(after.auth).toBe("expired");
    expect(presenceStatus(after)).toBe("expired");
  });

  it("verdict de direct : live faux → « temps réel indisponible », vrai → silence", () => {
    const down = reducePresence(
      INITIAL_PRESENCE,
      { type: "realtime", live: false },
      AT,
    );
    expect(presenceStatus(down)).toBe("realtime-down");

    const up = reducePresence(down, { type: "realtime", live: true }, AT);
    expect(presenceStatus(up)).toBeNull();
  });

  it("recordAuthOk n'efface que l'expiration (l'évidence serveur reste)", () => {
    const expired = apply(INITIAL_PRESENCE, {
      type: "http-response",
      status: 401,
    });
    expect(expired.server).toBe("reachable");

    const expiredViaSse = apply(
      INITIAL_PRESENCE,
      { type: "auth-expired" },
      { type: "sse-up" },
    );
    const restored = reducePresence(expiredViaSse, { type: "auth-ok" }, AT);

    expect(restored.auth).toBe("ok");
    expect(restored.realtime).toBe("up");
    expect(presenceStatus(restored)).toBeNull();
  });

  it("auth-ok sans expiration est neutre (même objet)", () => {
    expect(reducePresence(INITIAL_PRESENCE, { type: "auth-ok" }, AT)).toBe(
      INITIAL_PRESENCE,
    );
  });
});

describe("presence — réseau local et fin de session", () => {
  it("offline est prioritaire sur les dégradations serveur", () => {
    const state = apply(
      INITIAL_PRESENCE,
      { type: "pass", outcome: "incomplete" },
      { type: "sse-down" },
      { type: "network", online: false },
    );

    expect(presenceStatus(state)).toBe("offline");
    expect(state.server).toBe("unknown");
    expect(state.realtime).toBe("unknown");
  });

  it("expired reste prioritaire sur offline", () => {
    const state = apply(
      INITIAL_PRESENCE,
      { type: "auth-expired" },
      { type: "network", online: false },
    );
    expect(presenceStatus(state)).toBe("expired");
  });

  it("offline → online n'affiche pas l'ancien statut (grâce silencieuse)", () => {
    const offline = apply(
      INITIAL_PRESENCE,
      { type: "pass", outcome: "incomplete" },
      { type: "network", online: false },
    );
    expect(presenceStatus(offline)).toBe("offline");

    const back = reducePresence(offline, { type: "network", online: true }, AT);

    expect(presenceStatus(back)).toBeNull();
    expect(back.observedAt).toBeNull();

    // La première observation retenue retranche.
    expect(
      presenceStatus(
        reducePresence(back, { type: "pass", outcome: "incomplete" }, AT),
      ),
    ).toBe("unreachable");
  });

  it("la sonde ne tourne ni hors ligne ni sans dégradation serveur", () => {
    expect(needsServerProbe(INITIAL_PRESENCE)).toBe(false);
    expect(
      needsServerProbe(
        reducePresence(
          INITIAL_PRESENCE,
          { type: "pass", outcome: "incomplete" },
          AT,
        ),
      ),
    ).toBe(true);
    // `realtime-down` seul n'ouvre pas la sonde : la reconnexion SSE est au SDK.
    expect(
      needsServerProbe(
        reducePresence(INITIAL_PRESENCE, { type: "sse-down" }, AT),
      ),
    ).toBe(false);
    expect(
      needsServerProbe(
        apply(
          INITIAL_PRESENCE,
          { type: "pass", outcome: "incomplete" },
          { type: "network", online: false },
        ),
      ),
    ).toBe(false);
  });

  it("fin de session : plus d'évidence serveur/transport, le réseau local reste", () => {
    const state = apply(
      INITIAL_PRESENCE,
      { type: "auth-expired" },
      { type: "sse-down" },
      { type: "network", online: false },
      { type: "session-ended" },
    );

    expect(state.auth).toBe("ok");
    expect(state.server).toBe("unknown");
    expect(state.realtime).toBe("unknown");
    expect(state.network).toBe("offline");
    expect(presenceStatus(state)).toBe("offline");
  });
});

describe("PresenceTracker — notification", () => {
  it("notifie une seule fois par changement et jamais sur une observation neutre", () => {
    let now = AT;
    const tracker = new PresenceTracker(() => now);
    const listener = vi.fn();
    tracker.subscribe(listener);

    tracker.recordSseUp();
    expect(listener).toHaveBeenCalledTimes(1);

    tracker.recordHttpResponse(403);
    tracker.recordPass("forbidden");
    tracker.recordProbe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    now += 1_000;
    tracker.recordHttpResponse(200);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenLastCalledWith(tracker.state);
    expect(tracker.state.observedAt).toBe(AT + 1_000);
  });

  it("désabonnement : plus de notification", () => {
    const tracker = new PresenceTracker(() => AT);
    const listener = vi.fn();
    const unsubscribe = tracker.subscribe(listener);

    unsubscribe();
    tracker.recordSseDown();

    expect(listener).not.toHaveBeenCalled();
  });

  it("reset revient à l'état initial sans toucher aux abonnés désinscrits", () => {
    const tracker = new PresenceTracker(() => AT);
    tracker.recordPass("incomplete");
    tracker.reset();

    expect(tracker.state).toBe(INITIAL_PRESENCE);
    expect(tracker.status).toBeNull();
  });
});

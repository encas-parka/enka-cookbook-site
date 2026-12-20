/**
 * sessionState — transitions de l'état de session unique.
 *
 * Contrats épinglés :
 *  - les trois états parcourent anonymous → active → expired → active →
 *    anonymous ;
 *  - `markExpired()` est un no-op en anonymous (un visiteur n'a rien à
 *    expirer) ;
 *  - `markAnonymous()` sur anonymous reste anonymous.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { sessionState } from "$lib/stores/globalstate/session-state.svelte";

describe("sessionState — transitions", () => {
  beforeEach(() => sessionState.markAnonymous());
  afterEach(() => sessionState.markAnonymous());

  it("parcourt anonymous → active → expired → active → anonymous", () => {
    expect(sessionState.status).toBe("anonymous");

    sessionState.markActive();
    expect(sessionState.status).toBe("active");

    sessionState.markExpired();
    expect(sessionState.status).toBe("expired");

    sessionState.markActive();
    expect(sessionState.status).toBe("active");

    sessionState.markAnonymous();
    expect(sessionState.status).toBe("anonymous");
  });

  it("markExpired est no-op en anonymous", () => {
    sessionState.markExpired();

    expect(sessionState.status).toBe("anonymous");
  });

  it("markAnonymous sur anonymous reste anonymous", () => {
    sessionState.markAnonymous();

    expect(sessionState.status).toBe("anonymous");
  });
});

/**
 * Barrière d'identité et vocabulaire d'issue — modules purs de la lib.
 *
 * Contrats épinglés :
 *  - le mandat est opaque et non forgeable : seule la barrière le remplace ;
 *  - l'armement est synchrone et révoque immédiatement les mandats capturés ;
 *  - le vocabulaire d'issue est figé à quatre valeurs, aucune autre ne passe.
 *
 * Aucun store, aucun réseau : la barrière est actionnée par son API publique,
 * comme l'app le fera à la transition d'identité.
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  armIdentityBarrier,
  captureIdentityMandate,
  isIdentityBarrierArmed,
  isMandateCurrent,
  resetIdentityBarrier,
} from "$lib/db-sync/identity-barrier";
import { PASS_OUTCOMES, isPassOutcome } from "$lib/db-sync/pass-outcomes";

describe("barrière d'identité", () => {
  beforeEach(() => {
    resetIdentityBarrier();
  });

  it("non armée au départ : un jeton capturé reste courant", () => {
    const mandate = captureIdentityMandate();

    expect(isIdentityBarrierArmed()).toBe(false);
    expect(isMandateCurrent(mandate)).toBe(true);
  });

  it("armée : un jeton capturé avant l'armement devient périmé", () => {
    const before = captureIdentityMandate();
    armIdentityBarrier();

    expect(isIdentityBarrierArmed()).toBe(true);
    expect(isMandateCurrent(before)).toBe(false);
    expect(isMandateCurrent(captureIdentityMandate())).toBe(true);
  });

  it("deux armements successifs révoquent le mandat du premier", () => {
    const first = armIdentityBarrier();
    armIdentityBarrier();

    expect(isMandateCurrent(first)).toBe(false);
    expect(isMandateCurrent(armIdentityBarrier())).toBe(true);
  });

  it("un jeton fabriqué ailleurs n'est jamais reconnu", () => {
    captureIdentityMandate();

    expect(isMandateCurrent({ token: Symbol("enka-identity-mandate") })).toBe(
      false,
    );
  });
});

describe("vocabulaire d'issue", () => {
  it("figé : exactement quatre valeurs, gelées, et rien d'autre n'entre", () => {
    expect(Object.isFrozen(PASS_OUTCOMES)).toBe(true);
    expect([...PASS_OUTCOMES]).toEqual([
      "complete",
      "failed",
      "abandoned",
      "skipped",
    ]);

    for (const outcome of PASS_OUTCOMES) {
      expect(isPassOutcome(outcome)).toBe(true);
    }
    for (const invalid of [
      "incomplete",
      "refused",
      "forbidden",
      "ok",
      "transport-failure",
      "done",
      "",
      null,
      undefined,
      0,
    ]) {
      expect(isPassOutcome(invalid)).toBe(false);
    }
  });
});

import { describe, it, expect, vi } from "vitest";
import { onceInFlight } from "$lib/utils/in-flight";

function deferred(): { promise: Promise<void>; resolve(): void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("onceInFlight", () => {
  it("deux appels concurrents sur la même clé ne lancent qu'un travail", async () => {
    const registry = new Map<string, Promise<void>>();
    const gate = deferred();
    let starts = 0;
    const work = () => {
      starts++;
      return gate.promise;
    };

    const first = onceInFlight(registry, "a", work);
    const second = onceInFlight(registry, "a", work);
    expect(second).toBe(first);
    expect(starts).toBe(1);

    gate.resolve();
    await Promise.all([first, second]);
  });

  it("la clé est libérée après settlement : succès puis échec relancent", async () => {
    const registry = new Map<string, Promise<number>>();
    const work = vi.fn(async () => 1);

    await onceInFlight(registry, "a", work);
    expect(registry.size).toBe(0);
    await onceInFlight(registry, "a", work);
    expect(work).toHaveBeenCalledTimes(2);

    const failing = vi.fn(async () => {
      throw new Error("boom");
    });
    await expect(onceInFlight(registry, "a", failing)).rejects.toThrow("boom");
    expect(registry.size).toBe(0);
  });
});

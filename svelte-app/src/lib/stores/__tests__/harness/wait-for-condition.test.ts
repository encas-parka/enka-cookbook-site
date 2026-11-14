import { describe, expect, it, vi } from "vitest";
import { waitForCondition } from "./wait-for-condition";

describe("waitForCondition", () => {
  it("résout immédiatement une condition synchrone vraie", async () => {
    await expect(
      waitForCondition(() => true, "déjà vrai"),
    ).resolves.toBeUndefined();
  });

  it("résout une condition devenue vraie après quelques ticks", async () => {
    let ticks = 0;
    await waitForCondition(() => ticks++ >= 2, "après deux ticks");

    expect(ticks).toBeGreaterThanOrEqual(3);
  });

  it("attend une condition asynchrone (lecture Dexie ou promesse)", async () => {
    let ready = false;
    void Promise.resolve().then(() => {
      ready = true;
    });

    await waitForCondition(async () => {
      await Promise.resolve();
      return ready;
    }, "lecture asynchrone");

    expect(ready).toBe(true);
  });

  it("échoue avec la description quand le budget est épuisé", async () => {
    await expect(
      waitForCondition(() => false, "jamais prête", 2),
    ).rejects.toThrow("Timeout : jamais prête");
  });

  it("appelle flush après chaque tick, jamais quand la condition est déjà vraie", async () => {
    const flush = vi.fn();
    await waitForCondition(() => true, "déjà vrai", 3, flush);
    expect(flush).not.toHaveBeenCalled();

    flush.mockClear();
    let ticks = 0;
    await waitForCondition(() => ticks++ >= 1, "un tick", 3, flush);
    expect(flush).toHaveBeenCalledTimes(1);
  });
});

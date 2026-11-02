import { describe, it, expect, vi } from "vitest";
import { createRevalidateGate } from "$lib/db-sync/revalidate-gate";

describe("createRevalidateGate", () => {
  it("joint un appel concurrent sur la même promesse sans relancer exec", async () => {
    const gate = createRevalidateGate();
    let release!: () => void;
    const exec = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );

    const first = gate.run(exec);
    const second = gate.run(exec);

    expect(second).toBe(first);
    expect(exec).toHaveBeenCalledTimes(1);

    release();
    await Promise.all([first, second]);
  });

  it("libère le slot après résolution et reste réutilisable séquentiellement", async () => {
    const gate = createRevalidateGate();
    const exec = vi.fn(async () => {});

    await gate.run(exec);
    await gate.run(exec);

    expect(exec).toHaveBeenCalledTimes(2);
  });

  it("propage le rejet à tous les joigneurs", async () => {
    const gate = createRevalidateGate();
    let reject!: (err: unknown) => void;
    const exec = vi.fn(
      () =>
        new Promise<void>((_, r) => {
          reject = r;
        }),
    );

    const first = gate.run(exec);
    const second = gate.run(exec);
    const boom = new Error("boom");
    reject(boom);

    await expect(first).rejects.toBe(boom);
    await expect(second).rejects.toBe(boom);
  });

  it("libère le slot après un rejet et relance exec à l'appel suivant", async () => {
    const gate = createRevalidateGate();
    const failing = vi.fn(async () => {
      throw new Error("boom");
    });
    const succeeding = vi.fn(async () => {});

    await expect(gate.run(failing)).rejects.toThrow("boom");
    await gate.run(succeeding);

    expect(failing).toHaveBeenCalledTimes(1);
    expect(succeeding).toHaveBeenCalledTimes(1);
  });

  it("renvoie un rejet quand exec jette synchroniquement", async () => {
    const gate = createRevalidateGate();
    const boom = new Error("sync boom");

    await expect(
      gate.run(() => {
        throw boom;
      }),
    ).rejects.toBe(boom);
  });
});

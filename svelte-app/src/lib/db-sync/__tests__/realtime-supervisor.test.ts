/**
 * realtime-supervisor — le noyau piloté par un faux port minimal.
 *
 * Contrats épinglés (les 8 scénarios guidés du spike + la coalescence) :
 *  - un lot accepté accuse toutes les déclarations du lot ;
 *  - un refus de protocole les passe `unacked` avec la dernière erreur ;
 *  - un échec de transport les laisse `submitted` (« en attente n'est pas
 *    morte ») tout en gardant l'erreur au diagnostic ;
 *  - deux `reconcile()` concurrents partagent un seul lot ; seul un
 *    `declare()` ajouté ou retargetté pendant le vol en déclenche un second ;
 *  - un reset change la génération et jette le lot en vol ;
 *  - `live` se déduit de la socket et des états de déclaration.
 *
 * Le double ne simule pas le SDK : il laisse seulement piloter accepté /
 * refusé / échec de transport / connexion, ce qui suffit au noyau.
 */

import { describe, it, expect } from "vitest";
import {
  RealtimeSupervisor,
  type RealtimeDeclaration,
  type RealtimeSubmissionOutcome,
  type RealtimeTransportPort,
} from "$lib/db-sync/realtime-supervisor";

interface PendingSubmission {
  resolve: (outcome: RealtimeSubmissionOutcome) => void;
  reject: (error: unknown) => void;
}

function accepted(topics: readonly string[]): RealtimeSubmissionOutcome {
  return { status: "accepted", topics };
}

function rejected(
  topics: readonly string[],
  error: unknown,
): RealtimeSubmissionOutcome {
  return { status: "rejected", topics, error };
}

function createPort() {
  const listeners = new Set<() => void>();
  const pending: PendingSubmission[] = [];

  const port = {
    connected: true,
    /** Suspend les `submit` jusqu'à `settleNext`/`rejectNext`. */
    hold: false,
    nextOutcome: "accepted" as "accepted" | "rejected" | "throw",
    nextError: undefined as unknown,
    submissions: [] as RealtimeDeclaration[][],
    withdrawals: [] as string[][],

    submit(
      declarations: readonly RealtimeDeclaration[],
    ): Promise<RealtimeSubmissionOutcome> {
      port.submissions.push([...declarations]);
      const topics = declarations.map((declaration) => declaration.topic);

      if (port.hold) {
        return new Promise<RealtimeSubmissionOutcome>((resolve, reject) => {
          pending.push({ resolve, reject });
        });
      }

      const mode = port.nextOutcome;
      port.nextOutcome = "accepted";
      const error = port.nextError;
      port.nextError = undefined;

      if (mode === "throw") {
        return Promise.reject(error ?? new Error("transport"));
      }
      return Promise.resolve(
        mode === "rejected" ? rejected(topics, error) : accepted(topics),
      );
    },

    withdraw(keys: readonly string[]): Promise<void> {
      port.withdrawals.push([...keys]);
      return Promise.resolve();
    },

    onConnect(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    disconnect(): void {
      port.connected = false;
    },

    connect(): void {
      port.connected = true;
      for (const listener of [...listeners]) listener();
    },

    settleNext(outcome: RealtimeSubmissionOutcome): void {
      const next = pending.shift();
      if (!next) throw new Error("aucune soumission en attente");
      next.resolve(outcome);
    },

    rejectNext(error: unknown): void {
      const next = pending.shift();
      if (!next) throw new Error("aucune soumission en attente");
      next.reject(error);
    },
  } satisfies RealtimeTransportPort & Record<string, unknown>;

  return port;
}

/** Laisse tourner les microtâches et la chaîne de réconciliation déclenchée. */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function declaration(key: string, topic = key): RealtimeDeclaration {
  return { key, topic };
}

describe("scénarios du prototype", () => {
  it("1. Premier envoi accepté", async () => {
    const port = createPort();
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events"));
    supervisor.declare(declaration("products"));

    expect(supervisor.live).toBe(false);

    await supervisor.reconcile();

    expect(port.submissions).toHaveLength(1);
    expect(port.submissions[0].map((d) => d.topic)).toEqual([
      "events",
      "products",
    ]);
    expect(supervisor.diagnostics().map((d) => d.state)).toEqual([
      "acked",
      "acked",
    ]);
    expect(supervisor.live).toBe(true);
  });

  it("2. Refus 403 puis reset", async () => {
    const port = createPort();
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events"));

    port.nextOutcome = "rejected";
    port.nextError = { status: 403, message: "isSameAuth" };
    await supervisor.reconcile();

    const refused = supervisor.diagnostics()[0];
    expect(refused.state).toBe("unacked");
    expect(refused.lastError).toEqual({ status: 403, message: "isSameAuth" });
    expect(supervisor.live).toBe(false);

    port.nextOutcome = "accepted";
    await supervisor.reset("auth-mismatch");

    expect(port.withdrawals).toEqual([["events"]]);
    expect(port.submissions).toHaveLength(2);
    expect(supervisor.diagnostics()).toHaveLength(1);
    expect(supervisor.diagnostics()[0].state).toBe("acked");
    expect(supervisor.live).toBe(true);
  });

  it("3. Coupure et reconnexion", async () => {
    const port = createPort();
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events"));
    await supervisor.reconcile();

    port.disconnect();
    expect(supervisor.live).toBe(false);
    // La coupure ne condamne pas l'accusé déjà reçu.
    expect(supervisor.diagnostics()[0].state).toBe("acked");

    port.connect();
    await flush();

    expect(port.submissions).toHaveLength(2);
    expect(supervisor.diagnostics()[0].state).toBe("acked");
    expect(supervisor.live).toBe(true);
  });

  it("4. Nouvelle déclaration après un lot accusé", async () => {
    const port = createPort();
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events"));
    await supervisor.reconcile();

    supervisor.declare(declaration("products"));
    const byKey = () =>
      Object.fromEntries(supervisor.diagnostics().map((d) => [d.key, d.state]));
    expect(byKey()).toEqual({ events: "acked", products: "declared" });
    expect(supervisor.live).toBe(false);

    await supervisor.reconcile();

    expect(port.submissions).toHaveLength(2);
    expect(byKey()).toEqual({ events: "acked", products: "acked" });
    expect(supervisor.live).toBe(true);
  });

  it("5. Refus 400 sans rejeu", async () => {
    const port = createPort();
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events"));

    port.nextOutcome = "rejected";
    port.nextError = { status: 400, message: "validation" };
    await supervisor.reconcile();

    expect(supervisor.diagnostics()[0].state).toBe("unacked");
    expect(supervisor.diagnostics()[0].lastError).toEqual({
      status: 400,
      message: "validation",
    });

    // Aucun rejeu automatique : il faut une nouvelle réconciliation.
    await flush();
    expect(port.submissions).toHaveLength(1);

    port.nextOutcome = "accepted";
    await supervisor.reconcile();
    expect(port.submissions).toHaveLength(2);
    expect(supervisor.diagnostics()[0].state).toBe("acked");
  });

  it("6. Reset logout", async () => {
    const port = createPort();
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events"));
    await supervisor.reconcile();

    await supervisor.reset("logout");

    expect(supervisor.diagnostics()).toEqual([]);
    expect(port.withdrawals).toEqual([["events"]]);
    // Socket haute sans déclaration : vivant.
    expect(supervisor.live).toBe(true);
  });

  it("7. Réconciliations concurrentes", async () => {
    const port = createPort();
    port.hold = true;
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events"));
    supervisor.declare(declaration("products"));

    const first = supervisor.reconcile();
    const second = supervisor.reconcile();
    expect(port.submissions).toHaveLength(1);

    port.settleNext(accepted(["events", "products"]));
    await Promise.all([first, second]);

    expect(port.submissions).toHaveLength(1);
    expect(supervisor.diagnostics().map((d) => d.state)).toEqual([
      "acked",
      "acked",
    ]);
    expect(supervisor.live).toBe(true);
  });

  it("8. Diagnostic listable", async () => {
    const port = createPort();
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events", "events/*"));
    supervisor.declare({ ...declaration("teamdocs"), filter: "team = {:t}" });

    port.nextOutcome = "rejected";
    port.nextError = { status: 403, message: "isSameAuth" };
    await supervisor.reconcile();

    const rows = supervisor.diagnostics();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      key: "events",
      topic: "events/*",
      filter: undefined,
      state: "unacked",
      lastError: { status: 403, message: "isSameAuth" },
    });
    expect(rows[1]).toMatchObject({
      key: "teamdocs",
      topic: "teamdocs",
      filter: "team = {:t}",
      state: "unacked",
    });
    expect(rows[0].lastSubmitAt).toBeTypeOf("number");
    // Listable tel quel : aucune référence circulaire, pas de handler exposé.
    expect(() => JSON.stringify(rows)).not.toThrow();
  });
});

describe("coalescence trouvée par le spike", () => {
  it("un declare() pendant le vol déclenche un second lot après le premier", async () => {
    const port = createPort();
    port.hold = true;
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events"));

    const running = supervisor.reconcile();
    supervisor.declare(declaration("products"));

    port.settleNext(accepted(["events"]));
    await flush();

    expect(port.submissions).toHaveLength(2);
    expect(port.submissions[1].map((d) => d.key)).toEqual([
      "events",
      "products",
    ]);

    port.settleNext(accepted(["events", "products"]));
    await running;

    expect(supervisor.diagnostics().map((d) => d.state)).toEqual([
      "acked",
      "acked",
    ]);
    expect(supervisor.live).toBe(true);
  });

  it("redéclarer la même cible pendant le vol ne marque pas de second lot", async () => {
    const port = createPort();
    port.hold = true;
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare({ key: "events", topic: "events", filter: "a = 1" });

    const running = supervisor.reconcile();
    supervisor.declare({ key: "events", topic: "events", filter: "a = 1" });

    port.settleNext(accepted(["events"]));
    await running;

    expect(port.submissions).toHaveLength(1);
    expect(supervisor.diagnostics()[0].state).toBe("acked");
  });

  it("changer la cible pendant le vol déclenche un second lot de la nouvelle cible", async () => {
    const port = createPort();
    port.hold = true;
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events", "events/old"));

    const running = supervisor.reconcile();
    supervisor.declare(declaration("events", "events/new"));

    port.settleNext(accepted(["events/old"]));
    await flush();

    expect(port.submissions).toHaveLength(2);
    expect(port.submissions[1][0].topic).toBe("events/new");

    port.settleNext(accepted(["events/new"]));
    await running;

    expect(supervisor.diagnostics()[0]).toMatchObject({
      key: "events",
      topic: "events/new",
      state: "acked",
    });
  });

  it("changer seulement les options marque une nouvelle cible ; l'ordre des clés compte pour rien", async () => {
    const port = createPort();
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare({
      key: "events",
      topic: "events",
      query: { expand: "team", fields: "id" },
    });
    await supervisor.reconcile();
    expect(port.submissions).toHaveLength(1);

    // Même couple d'options, ordre inversé : la cible est inchangée.
    supervisor.declare({
      key: "events",
      topic: "events",
      query: { fields: "id", expand: "team" },
    });
    expect(supervisor.diagnostics()[0].state).toBe("acked");

    // Une option qui change est une nouvelle cible : lot suivant.
    supervisor.declare({
      key: "events",
      topic: "events",
      query: { expand: "event" },
    });
    expect(supervisor.diagnostics()[0].state).toBe("declared");

    await supervisor.reconcile();
    expect(port.submissions).toHaveLength(2);
    expect(port.submissions[1][0].query).toEqual({ expand: "event" });
    expect(supervisor.diagnostics()[0].state).toBe("acked");
  });
});

describe("sémantique du port : transport contre protocole", () => {
  it("un échec de transport laisse les déclarations en vol, erreur au diagnostic", async () => {
    const port = createPort();
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events"));
    const failure = new Error("socket closed");
    port.nextOutcome = "throw";
    port.nextError = failure;

    await expect(supervisor.reconcile()).resolves.toBeUndefined();

    const row = supervisor.diagnostics()[0];
    expect(row.state).toBe("submitted");
    expect(row.lastError).toBe(failure);
    expect(row.lastSubmitAt).toBeTypeOf("number");
    // En vol = en attente, pas mort : la vivacité tient.
    expect(supervisor.live).toBe(true);

    // Le vol est libéré : une réconciliation ultérieure réessaie.
    port.nextOutcome = "accepted";
    await supervisor.reconcile();
    expect(port.submissions).toHaveLength(2);
    expect(supervisor.diagnostics()[0]).toMatchObject({
      state: "acked",
      lastError: null,
    });
  });

  it("un refus de protocole n'est pas une exception et se rejoue explicitement", async () => {
    const port = createPort();
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events"));
    port.nextOutcome = "rejected";
    port.nextError = { status: 403 };

    await expect(supervisor.reconcile()).resolves.toBeUndefined();

    expect(supervisor.diagnostics()[0].state).toBe("unacked");
    expect(supervisor.live).toBe(false);
  });
});

describe("declare", () => {
  it("refuse une déclaration sans clé ou sans topic", () => {
    const supervisor = new RealtimeSupervisor(createPort());

    expect(() => supervisor.declare({ key: "", topic: "events" })).toThrow(
      /clé et un topic/,
    );
    expect(() => supervisor.declare({ key: "events", topic: "" })).toThrow(
      /clé et un topic/,
    );
  });

  it("redéclarer la même cible hors vol conserve l'état sans planifier de lot", async () => {
    const port = createPort();
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events"));
    await supervisor.reconcile();

    supervisor.declare({ ...declaration("events"), onEvent: () => {} });

    expect(supervisor.diagnostics()[0].state).toBe("acked");
    await supervisor.reconcile();
    // Le lot explicite resoumet tout l'ensemble : c'est le seul envoi.
    expect(port.submissions).toHaveLength(2);
  });
});

describe("reset", () => {
  it("identity vide l'ensemble et retire les clés du port", async () => {
    const port = createPort();
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("user_1"));
    await supervisor.reconcile();

    await supervisor.reset("identity");

    expect(supervisor.diagnostics()).toEqual([]);
    expect(port.withdrawals).toEqual([["user_1"]]);
  });

  it("auth-mismatch sans déclaration n'appelle ni withdraw ni submit", async () => {
    const port = createPort();
    const supervisor = new RealtimeSupervisor(port);

    await supervisor.reset("auth-mismatch");

    expect(port.withdrawals).toEqual([]);
    expect(port.submissions).toEqual([]);
    expect(supervisor.live).toBe(true);
  });

  it("auth-mismatch pendant un vol jette le lot et rejoue l'ensemble", async () => {
    const port = createPort();
    port.hold = true;
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events"));

    const running = supervisor.reconcile();
    const resetting = supervisor.reset("auth-mismatch");

    // Le lot en vol est refusé sous l'ancienne génération : il est jeté.
    port.settleNext(rejected(["events"], { status: 403 }));
    await flush();

    expect(port.submissions).toHaveLength(2);
    expect(supervisor.diagnostics()[0].state).toBe("submitted");

    port.settleNext(accepted(["events"]));
    await Promise.all([running, resetting]);

    expect(supervisor.diagnostics()[0].state).toBe("acked");
    expect(supervisor.live).toBe(true);
  });

  it("logout pendant un vol jette le lot résolu", async () => {
    const port = createPort();
    port.hold = true;
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events"));

    const running = supervisor.reconcile();
    await supervisor.reset("logout");

    port.settleNext(accepted(["events"]));
    await running;

    expect(supervisor.diagnostics()).toEqual([]);
    expect(port.submissions).toHaveLength(1);
  });

  it("une raison inconnue échoue explicitement sans toucher l'ensemble", async () => {
    const port = createPort();
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events"));

    await expect(supervisor.reset("bogus")).rejects.toThrow(/raison inconnue/);

    expect(port.withdrawals).toEqual([]);
    expect(supervisor.diagnostics()[0].state).toBe("declared");
  });
});

describe("live", () => {
  it("faux socket basse, même sans déclaration", () => {
    const port = createPort();
    port.connected = false;
    const supervisor = new RealtimeSupervisor(port);

    expect(supervisor.live).toBe(false);
  });

  it("vrai sans déclaration socket haute", () => {
    const supervisor = new RealtimeSupervisor(createPort());

    expect(supervisor.live).toBe(true);
  });

  it("faux dès qu'une déclaration est seulement déclarée", () => {
    const supervisor = new RealtimeSupervisor(createPort());
    supervisor.declare(declaration("events"));

    expect(supervisor.live).toBe(false);
  });

  it("une déclaration posée pendant un lot en vol est en attente, pas morte", async () => {
    const port = createPort();
    port.hold = true;
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events"));

    const running = supervisor.reconcile();
    // Le second lot est marqué pendant le vol : la déclaration est dans sa
    // file, pas abandonnée.
    supervisor.declare(declaration("products"));

    expect(
      supervisor.diagnostics().map((diagnostic) => diagnostic.state),
    ).toEqual(["submitted", "declared"]);
    expect(supervisor.live).toBe(true);

    port.settleNext(accepted(["events"]));
    await flush();
    expect(port.submissions).toHaveLength(2);

    port.settleNext(accepted(["products"]));
    await running;
    expect(supervisor.live).toBe(true);
    expect(
      supervisor.diagnostics().map((diagnostic) => diagnostic.state),
    ).toEqual(["acked", "acked"]);
  });
});

describe("échec de transport — reconnexion, sans boucle", () => {
  it("les déclarations restent en vol ; aucun rejeu avant la reconnexion", async () => {
    const port = createPort();
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events"));

    port.nextOutcome = "throw";
    await supervisor.reconcile();

    expect(supervisor.diagnostics()[0]!.state).toBe("submitted");
    expect(port.submissions).toHaveLength(1);
    // L'échec ne se rappelle pas tout seul : pas de rafale de réconciliations.
    await flush();
    expect(port.submissions).toHaveLength(1);

    // La reconnexion du SDK déclenche UNE réconciliation qui rejoue le lot.
    port.connect();
    await flush();
    expect(port.submissions).toHaveLength(2);
    expect(supervisor.diagnostics()[0]!.state).toBe("acked");
    expect(supervisor.live).toBe(true);
  });
});

describe("has / undeclare — retrait ciblé d'une déclaration", () => {
  it("undeclare retire la clé de l'ensemble et du transport, sans toucher les autres", async () => {
    const port = createPort();
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events"));
    supervisor.declare(declaration("products"));
    await supervisor.reconcile();
    expect(supervisor.has("events")).toBe(true);

    await supervisor.undeclare("events");

    expect(supervisor.has("events")).toBe(false);
    expect(supervisor.has("products")).toBe(true);
    expect(port.withdrawals).toEqual([["events"]]);
    expect(supervisor.diagnostics().map((d) => d.key)).toEqual(["products"]);
  });

  it("undeclare d'une clé inconnue est un no-op", async () => {
    const port = createPort();
    const supervisor = new RealtimeSupervisor(port);

    await supervisor.undeclare("absente");

    expect(port.withdrawals).toEqual([]);
    expect(supervisor.diagnostics()).toEqual([]);
  });

  it("undeclare pendant un lot en vol attend la fin du lot avant le retrait", async () => {
    const port = createPort();
    port.hold = true;
    const supervisor = new RealtimeSupervisor(port);
    supervisor.declare(declaration("events"));

    const running = supervisor.reconcile();
    const removed = supervisor.undeclare("events");
    expect(port.withdrawals).toEqual([]);

    port.settleNext(accepted(["events"]));
    await running;
    await removed;

    expect(port.withdrawals).toEqual([["events"]]);
    expect(supervisor.has("events")).toBe(false);
  });
});

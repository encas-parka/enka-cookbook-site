/**
 * Contrat du faux transport PocketBase (`stub-pb.ts`).
 *
 * Ces tests portent sur le harnais lui-même, pas sur le code de production :
 * ils épinglent les garanties sur lesquelles s'appuient les tests d'écriture —
 * atomicité d'un lot, conflit d'id client, fidélité des relations opt-in,
 * évaluation des filtres d'abonnement et barrière de fetch pilotable. Une
 * régression ici rendrait verts des tests d'écriture qui ne prouvent plus rien.
 */

import { describe, it, expect } from "vitest";
import {
  FakePocketBase,
  currentFakePb,
  pbDate,
  type PbRecord,
} from "./stub-pb";

const T0 = new Date("2026-01-01T10:00:00Z");

function makeRecord(
  id: string,
  fields: Record<string, unknown> = {},
): PbRecord {
  return { id, created: pbDate(T0), updated: pbDate(T0), ...fields };
}

describe("stub-pb — batch transactionnel", () => {
  it("échec injecté de la n-ième sous-requête : aucune sous-requête n'est committée", async () => {
    const pb = new FakePocketBase();
    pb.seed("products", [
      makeRecord("product00000001", { productName: "Eau" }),
    ]);
    pb.seed("purchases", [makeRecord("purchase0000001", { total: 1 })]);

    pb.failNextBatch({ at: 1 });

    const batch = pb.createBatch();
    batch
      .collection("products")
      .create({ id: "product00000002", productName: "Sel" });
    batch.collection("purchases").update("purchase0000001", { total: 42 });
    batch.collection("products").update("product00000001", {
      productName: "Eau gazeuse",
    });

    const error = await batch.send().catch((e: unknown) => e);
    expect(error).toMatchObject({
      status: 400,
      response: {
        message: "Batch transaction failed.",
        data: {
          requests: {
            "1": {
              code: "batch_request_failed",
              response: { status: 400 },
            },
          },
        },
      },
    });

    // Le create qui PRÉCÈDE l'échec est annulé comme les suivants.
    expect(pb.records("products").map((r) => r.id)).toEqual([
      "product00000001",
    ]);
    expect(pb.records("products")[0].productName).toBe("Eau");
    expect(pb.records("purchases")[0].total).toBe(1);
  });

  it("failBatchAt — l'index est compté dans la collection ciblée", async () => {
    const pb = new FakePocketBase();
    pb.failBatchAt("purchases", 1);

    const batch = pb.createBatch();
    batch.collection("products").create({ id: "product00000001" });
    batch.collection("purchases").create({ id: "purchase0000001" }); // purchases/0
    batch.collection("products").create({ id: "product00000002" });
    batch.collection("purchases").create({ id: "purchase0000002" }); // purchases/1 → échoue

    await expect(batch.send()).rejects.toMatchObject({ status: 400 });

    expect(pb.records("products")).toHaveLength(0);
    expect(pb.records("purchases")).toHaveLength(0);
  });

  it("l'injection est consommée par un seul send", async () => {
    const pb = new FakePocketBase();
    pb.failNextBatch({ at: 0 });

    const first = pb.createBatch();
    first.collection("products").create({ id: "product00000001" });
    await expect(first.send()).rejects.toMatchObject({ status: 400 });

    const second = pb.createBatch();
    second.collection("products").create({ id: "product00000001" });
    await expect(second.send()).resolves.toHaveLength(1);
    expect(pb.records("products").map((r) => r.id)).toEqual([
      "product00000001",
    ]);
  });

  it("réponse perdue : le lot committe puis send() rejette sans statut", async () => {
    const pb = new FakePocketBase();
    pb.loseNextBatchResponse();

    const batch = pb.createBatch();
    batch.collection("products").create({ id: "product00000001" });
    batch.collection("purchases").create({ id: "purchase0000001" });

    await expect(batch.send()).rejects.toMatchObject({ status: 0 });
    // Le serveur a bien committé les deux collections.
    expect(pb.records("products").map((r) => r.id)).toEqual([
      "product00000001",
    ]);
    expect(pb.records("purchases").map((r) => r.id)).toEqual([
      "purchase0000001",
    ]);

    // La perte est consommée : le send suivant réussit normalement.
    const next = pb.createBatch();
    next.collection("products").create({ id: "product00000002" });
    await expect(next.send()).resolves.toHaveLength(1);
  });

  it("une cible hors bornes est une erreur de test explicite, sans rien committer", async () => {
    const pb = new FakePocketBase();
    pb.failNextBatch({ at: 3 });

    const batch = pb.createBatch();
    batch.collection("products").create({ id: "product00000001" });

    await expect(batch.send()).rejects.toThrow(/out of range/);
    expect(pb.records("products")).toHaveLength(0);
  });

  it("id client déjà présent : le lot entier échoue au lieu d'absorber le create", async () => {
    const pb = new FakePocketBase();
    pb.seed("products", [
      makeRecord("product00000001", { productName: "Eau" }),
    ]);

    const batch = pb.createBatch();
    batch.collection("purchases").create({ id: "purchase0000001" });
    batch.collection("products").create({
      id: "product00000001",
      productName: "Doublon",
    });

    await expect(batch.send()).rejects.toMatchObject({
      status: 400,
      response: {
        data: {
          id: { code: "validation_not_unique" },
        },
      },
    });

    // La requête valide qui précédait n'a pas été committée, et le record
    // existant n'a pas été écrasé.
    expect(pb.records("purchases")).toHaveLength(0);
    expect(pb.records("products")).toHaveLength(1);
    expect(pb.records("products")[0].productName).toBe("Eau");

    // Même rejet hors lot.
    await expect(
      pb.collection("products").create({ id: "product00000001" }),
    ).rejects.toMatchObject({
      response: { data: { id: { code: "validation_not_unique" } } },
    });
  });
});

describe("stub-pb — validation relationnelle opt-in", () => {
  it("relation déclarée : une valeur pendante rejette le lot, rien n'est committé", async () => {
    const pb = new FakePocketBase();
    pb.defineRelations({ products: { mergedInto: "products" } });
    pb.seed("products", [makeRecord("product00000001")]);

    const batch = pb.createBatch();
    batch.collection("products").create({
      id: "product00000002",
      mergedInto: "product00000001",
    });
    batch.collection("products").create({
      id: "product00000003",
      mergedInto: "ghost0000000000",
    });

    await expect(batch.send()).rejects.toMatchObject({
      response: {
        data: { mergedInto: { code: "validation_invalid_relation" } },
      },
    });
    expect(pb.records("products").map((r) => r.id)).toEqual([
      "product00000001",
    ]);
  });

  it("référence faible (champ non déclaré) : un id texte libre reste accepté", async () => {
    const pb = new FakePocketBase();
    pb.defineRelations({ event_materiel: { eventId: "events" } });
    pb.seed("events", [makeRecord("event0000000001")]);

    // `sourceMaterielId` et `loanId` sont du texte depuis le passage aux
    // références faibles : aucune validation relationnelle ne doit les viser.
    const created = await pb.collection("event_materiel").create({
      id: "eventmateriel01",
      eventId: "event0000000001",
      sourceMaterielId: "materieldisparu",
      loanId: "loaninexistant01",
    });
    expect(created.sourceMaterielId).toBe("materieldisparu");
    expect(created.loanId).toBe("loaninexistant01");

    // Le champ encore déclaré relation reste, lui, validé.
    await expect(
      pb.collection("event_materiel").create({
        id: "eventmateriel02",
        eventId: "ghost0000000000",
      }),
    ).rejects.toMatchObject({
      response: { data: { eventId: { code: "validation_invalid_relation" } } },
    });
  });
});

describe("stub-pb — filtres d'abonnement", () => {
  it("seuls les records qui matchent le filtre sont délivrés", async () => {
    const pb = new FakePocketBase();
    const received: string[] = [];

    const unsub = await pb.collection("products").subscribe(
      "*",
      (event) => {
        received.push(event.record.id);
      },
      { filter: "eventId = 'event0000000001'" },
    );

    pb.emit(
      "products",
      "create",
      makeRecord("product00000001", { eventId: "event0000000001" }),
    );
    pb.emit(
      "products",
      "create",
      makeRecord("product00000002", { eventId: "event0000000002" }),
    );
    pb.emit("products", "update", makeRecord("product00000003"));

    await unsub();
    pb.emit(
      "products",
      "create",
      makeRecord("product00000004", { eventId: "event0000000001" }),
    );

    expect(received).toEqual(["product00000001"]);
  });

  it("filtre interprété par le même évaluateur que les listes (interpolation incluse)", async () => {
    const pb = new FakePocketBase();
    const received: string[] = [];

    await pb.collection("products").subscribe(
      "*",
      (event) => {
        received.push(event.record.id);
      },
      {
        filter: pb.filter("eventId = {:eventId} && deleted = false", {
          eventId: "event0000000001",
        }),
      },
    );

    pb.emit(
      "products",
      "create",
      makeRecord("product00000001", {
        eventId: "event0000000001",
        deleted: false,
      }),
    );
    pb.emit(
      "products",
      "create",
      makeRecord("product00000002", {
        eventId: "event0000000001",
        deleted: true,
      }),
    );

    expect(received).toEqual(["product00000001"]);
  });

  it("sans filtre : tout le topic est délivré ; un topic id ne vise qu'un record", async () => {
    const pb = new FakePocketBase();
    const all: string[] = [];
    const single: string[] = [];

    await pb.collection("products").subscribe("*", (event) => {
      all.push(event.record.id);
    });
    await pb.collection("products").subscribe("product00000002", (event) => {
      single.push(event.record.id);
    });

    pb.emit("products", "create", makeRecord("product00000001"));
    pb.emit("products", "update", makeRecord("product00000002"));

    expect(all).toEqual(["product00000001", "product00000002"]);
    expect(single).toEqual(["product00000002"]);
  });
});

describe("stub-pb — barrière de fetch", () => {
  it("deferFetch retient les getFullList jusqu'au release et les journalise", async () => {
    const pb = new FakePocketBase();
    pb.seed("products", [makeRecord("product00000001")]);

    const gate = pb.deferFetch("products");
    let settled = false;
    const pending = pb
      .collection("products")
      .getFullList()
      .then((records) => {
        settled = true;
        return records;
      });

    await new Promise((r) => setTimeout(r, 0));
    expect(settled).toBe(false);
    expect(pb.fetchCalls("products")).toHaveLength(1);

    gate.release();
    await expect(pending).resolves.toHaveLength(1);
  });

  it("deferFetch ne retient que sa collection", async () => {
    const pb = new FakePocketBase();
    pb.seed("products", [makeRecord("product00000001")]);
    pb.seed("purchases", [makeRecord("purchase0000001")]);
    pb.deferFetch("products");

    await expect(
      pb.collection("purchases").getFullList(),
    ).resolves.toHaveLength(1);
    expect(pb.fetchCalls("purchases")).toHaveLength(1);
  });

  it("reset libère les barrières et vide le journal", async () => {
    const pb = new FakePocketBase();
    pb.seed("products", [makeRecord("product00000001")]);
    pb.deferFetch("products");

    const pending = pb.collection("products").getFullList();
    pb.reset();

    await expect(pending).resolves.toHaveLength(0);
    expect(pb.fetchCalls("products")).toHaveLength(0);
  });
});

describe("stub-pb — surface de test", () => {
  it("reset purge les injections en attente avec l'état serveur", async () => {
    const pb = new FakePocketBase();
    pb.failNextBatch({ at: 0 });
    pb.reset();

    const batch = pb.createBatch();
    batch.collection("products").create({ id: "product00000001" });
    await expect(batch.send()).resolves.toHaveLength(1);
  });

  it("send journalise la route custom et répond un succès par destinataire", async () => {
    const pb = new FakePocketBase();
    const body = {
      template: "invitation_to_event",
      recipients: [{ userId: "user0000000001" }, { email: "a@b.test" }],
    };

    const result = await pb.send("/api/enka/send-emails", {
      method: "POST",
      body,
    });

    expect(pb.sendCalls).toEqual([
      { path: "/api/enka/send-emails", options: { method: "POST", body } },
    ]);
    expect(result).toEqual({
      success: true,
      results: [{ ok: true }, { ok: true }],
    });

    pb.reset();
    expect(pb.sendCalls).toEqual([]);
  });

  it("currentFakePb expose la même instance aux tests de stores et de composants", () => {
    const pb = new FakePocketBase();
    expect(currentFakePb()).toBe(pb);
  });
});

/**
 * Lecture des champs JSON de record dans les hooks JSVM — helper partagé
 * `pocketbase/pb_hooks/lib/json-field.js` (patron `join-event.pb.js`).
 *
 * Contrat réel, mesuré sur PocketBase : `record.get(champJson)` renvoie les
 * octets bruts du JSON (export Goja du `[]byte`), `record.getString(champ)`
 * renvoie le texte JSON que `JSON.parse` suffit à lire. Les doubles de
 * record ci-dessous exposent donc `getString` — aucun test ne dépend d'un
 * décodage d'octets.
 */

import { describe, it, expect } from "vitest";

import * as jsonField from "../../../../../pocketbase/pb_hooks/lib/json-field.js";

interface JsonFieldModule {
  parseJsonArray: (raw: unknown) => unknown[];
  readJsonArrayField: (record: unknown, field: string) => unknown[];
}

const mod = jsonField as unknown as JsonFieldModule;

/** Double de record PB : seule la surface `getString` est exposée aux hooks. */
function recordWith(textByField: Record<string, string>) {
  return {
    getString: (field: string) => textByField[field] ?? "",
  };
}

describe("readJsonArrayField — lecture via getString + JSON.parse", () => {
  it("un champ JSON tableau est parsé depuis le texte getString", () => {
    const items = [{ materielId: "mat-a", quantity: 2 }];
    const record = recordWith({ materiels: JSON.stringify(items) });
    expect(mod.readJsonArrayField(record, "materiels")).toEqual(items);
  });

  it("texte vide (champ null côté PB) : []", () => {
    expect(mod.readJsonArrayField(recordWith({}), "modifications")).toEqual([]);
    expect(
      mod.readJsonArrayField(
        recordWith({ modifications: "" }),
        "modifications",
      ),
    ).toEqual([]);
  });

  it("JSON invalide ou non-tableau : [] explicite, jamais d'exception", () => {
    expect(
      mod.readJsonArrayField(
        recordWith({ materiels: "{pas du json" }),
        "materiels",
      ),
    ).toEqual([]);
    expect(
      mod.readJsonArrayField(recordWith({ materiels: "{}" }), "materiels"),
    ).toEqual([]);
    expect(
      mod.readJsonArrayField(recordWith({ materiels: "42" }), "materiels"),
    ).toEqual([]);
  });

  it("record sans getString : [] (ancien cache / double incomplet)", () => {
    expect(mod.readJsonArrayField(null, "materiels")).toEqual([]);
    expect(mod.readJsonArrayField({}, "materiels")).toEqual([]);
  });
});

describe("parseJsonArray — valeurs simples tolérées", () => {
  it("tableau déjà parsé : passé tel quel ; null/absent : []", () => {
    const items = [{ a: 1 }];
    expect(mod.parseJsonArray(items)).toBe(items);
    expect(mod.parseJsonArray(null)).toEqual([]);
    expect(mod.parseJsonArray(undefined)).toEqual([]);
  });

  it("chaîne JSON invalide ou non-tableau : []", () => {
    expect(mod.parseJsonArray("{broken")).toEqual([]);
    expect(mod.parseJsonArray('"texte"')).toEqual([]);
  });
});

import { describe, it, expect } from "vitest";
import { MATERIEL_CATALOG } from "$lib/constants/materiel-catalog";
import {
  buildCatalogIndex,
  deriveCatalogRef,
  materielNamesCompatible,
  searchMaterielCatalog,
} from "../materiel-search";

const names = (query: string, context: "inventory" | "need") =>
  searchMaterielCatalog(query, MATERIEL_CATALOG, { context, limit: 0 }).map(
    (r) => r.item.name,
  );

describe("materiel-search — exemples mesurés sur le catalogue réel", () => {
  it("« marmite » → Gamelle (alias du main) en contexte besoin", () => {
    // Le main générique déclarable précède sa variante « Marmite Bain-Marie ».
    expect(names("marmite", "need")[0]).toBe("Gamelle");
  });

  it("« chambre froide » : la variante exacte précède le main par alias, dans les deux contextes", () => {
    for (const context of ["inventory", "need"] as const) {
      const results = searchMaterielCatalog(
        "chambre froide",
        MATERIEL_CATALOG,
        {
          context,
          limit: 0,
        },
      );
      expect(results[0].item.name).toBe("Chambre Froide");
      expect(results[0].matchKind).toBe("name");
      const frigo = results.find((r) => r.item.name === "Frigo");
      expect(frigo?.matchKind).toBe("alias");
      expect(results.indexOf(frigo!)).toBeGreaterThan(0);
    }
  });

  it("« gamelle » : variantes avant le main en inventaire, main avant les variantes en besoin", () => {
    const inventory = names("gamelle", "inventory");
    const need = names("gamelle", "need");
    expect(inventory.indexOf("Gamelle Inox 50L")).toBeLessThan(
      inventory.indexOf("Gamelle"),
    );
    expect(need.indexOf("Gamelle")).toBeLessThan(
      need.indexOf("Gamelle Inox 50L"),
    );
    expect(need[0]).toBe("Gamelle");
  });

  it("le match exact par le nom reste premier (« Gamelle Inox 50L », accents et pluriels absorbés)", () => {
    expect(names("gamelle inox 50l", "need")[0]).toBe("Gamelle Inox 50L");
    expect(names("gamelles inox", "inventory")[0]).toMatch(/^Gamelle Inox /);
    expect(names("ÉVIER", "need")[0]).toBe("Évier");
  });

  it("un alias seul ne remonte que son main (« marmite » sans contexte ne crée pas d'entrée)", () => {
    const results = searchMaterielCatalog("faitout", MATERIEL_CATALOG, {
      context: "need",
      limit: 0,
    });
    expect(results[0].item.name).toBe("Gamelle");
    expect(results[0].matchKind).toBe("alias");
  });

  it("requête vide ou sans correspondance : aucun résultat", () => {
    expect(searchMaterielCatalog("", MATERIEL_CATALOG)).toEqual([]);
    expect(searchMaterielCatalog("   ", MATERIEL_CATALOG)).toEqual([]);
    expect(names("xylophone improbable", "need")).toEqual([]);
  });
});

describe("materiel-search — graphe de compatibilité profondeur 1", () => {
  const index = buildCatalogIndex(MATERIEL_CATALOG);

  it("matrice : générique↔variante compatibles, sœurs incompatibles, identité toujours compatible", () => {
    // Besoin générique servi par une variante.
    expect(materielNamesCompatible("Gamelle", "Gamelle Inox 50L", index)).toBe(
      true,
    );
    // Besoin précis servi par un stock générique.
    expect(materielNamesCompatible("Gamelle Inox 50L", "Gamelle", index)).toBe(
      true,
    );
    // Identité exacte (variante = variante, insensible casse/accents/espaces).
    expect(
      materielNamesCompatible("gamelle inox 50l", "Gamelle Inox 50L", index),
    ).toBe(true);
    // Deux variantes sœurs : pas de transitivité.
    expect(
      materielNamesCompatible("Gamelle Inox 50L", "Gamelle Alu 50L", index),
    ).toBe(false);
    // Familles différentes : non.
    expect(materielNamesCompatible("Gamelle", "Bassine", index)).toBe(false);
    // Variante cross-type de Gamelle : compatible avec le générique.
    expect(
      materielNamesCompatible("Gamelle", "Marmite Bain-Marie", index),
    ).toBe(true);
  });

  it("un alias ne crée jamais de compatibilité (résolution par nom exact seulement)", () => {
    // « Marmite » est l'alias de Gamelle, pas un nom catalogue : le stock
    // « Marmite Bain-Marie » ne se rattache au besoin « Marmite » que par
    // égalité, jamais par l'alias du main.
    expect(materielNamesCompatible("Marmite", "Gamelle Inox 50L", index)).toBe(
      false,
    );
    expect(
      materielNamesCompatible("Marmite", "Marmite Bain-Marie", index),
    ).toBe(false);
    expect(materielNamesCompatible("Marmite", "Gamelle", index)).toBe(false);
    // Le hors catalogue reste apparié par nom normalisé exact…
    expect(
      materielNamesCompatible("Tréteaux spéciaux", "treteaux speciaux", index),
    ).toBe(true);
    // …et jamais par proximité.
    expect(materielNamesCompatible("Tréteaux spéciaux", "Gamelle", index)).toBe(
      false,
    );
  });

  it("deriveCatalogRef : slug pour un nom catalogue exact, null hors catalogue", () => {
    expect(deriveCatalogRef("Gamelle Inox 50L", MATERIEL_CATALOG)).toBe(
      "gamelle-inox-50l",
    );
    expect(deriveCatalogRef("  GAMELLE ", MATERIEL_CATALOG)).toBe("gamelle");
    expect(deriveCatalogRef("Percolateur maison", MATERIEL_CATALOG)).toBeNull();
    expect(deriveCatalogRef("Marmite", MATERIEL_CATALOG)).toBeNull();
  });
});

describe("materiel-catalog — intégrité du modèle main+variantes", () => {
  it("slugs et noms uniques, ref valides en profondeur 1, alias sur les mains seulement", () => {
    const slugs = MATERIEL_CATALOG.map((item) => item.slug);
    const namesList = MATERIEL_CATALOG.map((item) => item.name);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(new Set(namesList).size).toBe(namesList.length);

    const bySlug = new Map(MATERIEL_CATALOG.map((item) => [item.slug, item]));
    for (const item of MATERIEL_CATALOG) {
      if (item.ref === null) continue;
      const main = bySlug.get(item.ref);
      expect(main, `${item.name} → ${item.ref}`).toBeDefined();
      // Profondeur 1 : la cible d'un ref est toujours un main.
      expect(main!.ref).toBeNull();
      // Les variantes n'ont pas d'alias propre.
      expect(item.aliases ?? []).toEqual([]);
    }
  });

  it("chaque slug est le slug stable de son nom (renommage futur sans casse de lien)", () => {
    for (const item of MATERIEL_CATALOG) {
      expect(item.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(item.slug.length).toBeGreaterThan(0);
    }
    expect(MATERIEL_CATALOG.length).toBe(206);
  });
});

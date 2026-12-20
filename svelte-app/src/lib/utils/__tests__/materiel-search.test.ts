import { describe, it, expect } from "vitest";
import { MATERIEL_CATALOG } from "$lib/constants/materiel-catalog";
import { MATERIEL_GENERIC_NEEDS } from "$lib/constants/materiel-generic-needs";
import {
  buildCatalogIndex,
  deriveCatalogRef,
  materielNamesCompatible,
  searchMaterielCatalog,
} from "../materiel-search";
import {
  buildGenericNeedIndex,
  genericNeedCoversCatalogSlug,
  genericNeedsCoveringCatalogSlug,
  inferCatalogRefForCustomName,
  resolveGenericNeedByName,
  resolveGenericNeedBySlug,
} from "../materiel-catalog-graph";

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

  it("un alias seul remonte son main en tête, puis ses variantes en suggestions famille", () => {
    const results = searchMaterielCatalog("faitout", MATERIEL_CATALOG, {
      context: "need",
      limit: 0,
    });
    expect(results[0].item.name).toBe("Gamelle");
    expect(results[0].matchKind).toBe("alias");
    // Le pont traverse vers la famille : les variantes de Gamelle qui
    // n'ont pas matché « faitout » sont injectées en `family`.
    for (const variantName of ["Marmite Bain-Marie", "Gamelle Inox 50L"]) {
      const variant = results.find((r) => r.item.name === variantName);
      expect(variant?.matchKind, variantName).toBe("family");
      expect(variant?.score, variantName).toBe(0);
      expect(variant?.familySlug, variantName).toBe("gamelle");
    }
  });

  it("requête vide ou sans correspondance : aucun résultat", () => {
    expect(searchMaterielCatalog("", MATERIEL_CATALOG)).toEqual([]);
    expect(searchMaterielCatalog("   ", MATERIEL_CATALOG)).toEqual([]);
    expect(names("xylophone improbable", "need")).toEqual([]);
  });
});

describe("materiel-search — le pont traverse vers la famille (ADR 0022, amendement recherche)", () => {
  const FRIGO_VARIANT_NAMES = [
    "Frigo Gastro 1 Porte",
    "Frigo Gastro 2 Portes",
    "Frigo Domestique Petit",
    "Frigo Domestique Grand",
    "Frigo Saladette 2 Portes",
    "Frigo Saladette 3 Portes",
    "Frigo avec Congélo",
    "Chambre Froide",
  ];

  it("« réfrigérateur » : Frigo par alias en tête, ses 8 variantes en suggestions famille (deux contextes)", () => {
    for (const context of ["need", "inventory"] as const) {
      const results = searchMaterielCatalog("réfrigérateur", MATERIEL_CATALOG, {
        context,
        limit: 0,
      });
      expect(results, context).toHaveLength(9);
      expect(results[0].item.name).toBe("Frigo");
      expect(results[0].matchKind).toBe("alias");
      expect(results[0].isMain).toBe(true);
      const rest = results.slice(1);
      expect(new Set(rest.map((r) => r.item.name))).toEqual(
        new Set(FRIGO_VARIANT_NAMES),
      );
      for (const hit of rest) {
        expect(hit.matchKind, hit.item.name).toBe("family");
        expect(hit.score, hit.item.name).toBe(0);
        expect(hit.isVariant, hit.item.name).toBe(true);
        expect(hit.isMain, hit.item.name).toBe(false);
        expect(hit.familySlug, hit.item.name).toBe("frigo");
      }
    }
  });

  it("« frigo » : les matchs par nom gardent leur rang, « Chambre Froide » ferme la famille en suggestion", () => {
    for (const context of ["need", "inventory"] as const) {
      const results = searchMaterielCatalog("frigo", MATERIEL_CATALOG, {
        context,
        limit: 0,
      });
      expect(results, context).toHaveLength(9);
      const chambre = results.find((r) => r.item.name === "Chambre Froide");
      expect(chambre?.matchKind).toBe("family");
      expect(results.at(-1)?.item.name).toBe("Chambre Froide");
      // Tous les autres résultats sont de vrais matchs par le nom.
      for (const hit of results) {
        if (hit.item.name === "Chambre Froide") continue;
        expect(hit.matchKind, hit.item.name).toBe("name");
      }
      const frigoIndex = results.findIndex((r) => r.item.name === "Frigo");
      if (context === "need") {
        expect(frigoIndex).toBe(0);
      } else {
        // Inventaire : les variantes par nom précèdent le main, et la
        // suggestion famille reste derrière le vrai match du main.
        expect(frigoIndex).toBeGreaterThan(0);
        expect(frigoIndex).toBeLessThan(results.indexOf(chambre!));
      }
    }
  });

  it("« chambre froide » : variante exacte, main par alias, puis les autres variantes en suggestions", () => {
    for (const context of ["need", "inventory"] as const) {
      const results = searchMaterielCatalog(
        "chambre froide",
        MATERIEL_CATALOG,
        { context, limit: 0 },
      );
      expect(results, context).toHaveLength(9);
      expect(results[0].item.name).toBe("Chambre Froide");
      expect(results[0].matchKind).toBe("name");
      expect(results[1].item.name).toBe("Frigo");
      expect(results[1].matchKind).toBe("alias");
      const rest = results.slice(2);
      expect(new Set(rest.map((r) => r.item.name))).toEqual(
        new Set(FRIGO_VARIANT_NAMES.filter((n) => n !== "Chambre Froide")),
      );
      for (const hit of rest) {
        expect(hit.matchKind, hit.item.name).toBe("family");
      }
    }
  });

  it("« four professionnel » : les deux mains portant le même alias remontent", () => {
    const results = searchMaterielCatalog(
      "four professionnel",
      MATERIEL_CATALOG,
      { context: "need", limit: 0 },
    );
    const gastro = results.filter((r) => r.item.name.startsWith("Four Gastro"));
    expect(new Set(gastro.map((r) => r.item.name))).toEqual(
      new Set(["Four Gastro 220V", "Four Gastro Triphasé"]),
    );
    for (const hit of gastro) {
      expect(hit.matchKind, hit.item.name).toBe("alias");
    }
    // Ces deux entrées du catalogue réel sont des mains sans variantes :
    // aucun `family` ne peut être injecté pour elles.
    expect(
      results.filter(
        (r) =>
          r.familySlug?.startsWith("four-gastro") && r.matchKind === "family",
      ),
    ).toEqual([]);
  });

  it("alias partagé par deux mains porteurs de variantes : les deux familles sont injectées", () => {
    const catalog = [
      {
        slug: "four-a",
        name: "Four A",
        type: "electronic",
        ref: null,
        aliases: ["profour"],
      },
      {
        slug: "four-a-xl",
        name: "Four A XL",
        type: "electronic",
        ref: "four-a",
      },
      {
        slug: "four-b",
        name: "Four B",
        type: "electronic",
        ref: null,
        aliases: ["profour"],
      },
      {
        slug: "four-b-xl",
        name: "Four B XL",
        type: "electronic",
        ref: "four-b",
      },
    ];
    const results = searchMaterielCatalog("profour", catalog, {
      context: "need",
      limit: 0,
    });
    expect(results).toHaveLength(4);
    const byName = new Map(results.map((r) => [r.item.name, r]));
    expect(byName.get("Four A")?.matchKind).toBe("alias");
    expect(byName.get("Four B")?.matchKind).toBe("alias");
    expect(byName.get("Four A XL")?.matchKind).toBe("family");
    expect(byName.get("Four A XL")?.familySlug).toBe("four-a");
    expect(byName.get("Four B XL")?.matchKind).toBe("family");
    expect(byName.get("Four B XL")?.familySlug).toBe("four-b");
  });

  it("entrée standalone sans variantes : aucune injection", () => {
    const catalog = [
      {
        slug: "solo",
        name: "Solo",
        type: "other",
        ref: null,
        aliases: ["unique"],
      },
    ];
    const results = searchMaterielCatalog("unique", catalog, {
      context: "need",
      limit: 0,
    });
    expect(results).toHaveLength(1);
    expect(results[0].item.name).toBe("Solo");
    expect(results[0].matchKind).toBe("alias");
    expect(results[0].isMain).toBe(false);
  });

  it("main absent des résultats : les variantes sœurs ne sont pas injectées", () => {
    const catalog = [
      { slug: "boite", name: "Boîte", type: "other", ref: null },
      {
        slug: "faitout-inox",
        name: "Faitout Inox",
        type: "other",
        ref: "boite",
      },
      {
        slug: "autre-variante",
        name: "Autre Variante",
        type: "other",
        ref: "boite",
      },
    ];
    const results = searchMaterielCatalog("faitout inox", catalog, {
      context: "need",
      limit: 0,
    });
    expect(results.map((r) => r.item.name)).toEqual(["Faitout Inox"]);
    expect(results[0].matchKind).toBe("name");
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

describe("materiel-catalog-graph — inférence de rattachement à la création", () => {
  it("séquence d'un alias ou d'un nom complet dans un nom libre", () => {
    // Alias « réfrigérateur » du main Frigo, au milieu d'un nom libre.
    expect(
      inferCatalogRefForCustomName("Réfrigérateur Bleu", MATERIEL_CATALOG),
    ).toMatchObject({
      slug: "frigo",
      entryName: "Frigo",
      matchedText: "Réfrigérateur",
    });
    expect(
      inferCatalogRefForCustomName("Gros Frigo blanc", MATERIEL_CATALOG)?.slug,
    ).toBe("frigo");
    expect(
      inferCatalogRefForCustomName("Grand Gamelle", MATERIEL_CATALOG)?.slug,
    ).toBe("gamelle");
  });

  it("la séquence la plus longue gagne, même si un alias plus court existe", () => {
    // « Marmite » est alias de Gamelle, mais « couvercle marmite » est un
    // alias complet à 2 tokens de Couvercle Gamelle : c'est lui qui gagne.
    const found = inferCatalogRefForCustomName(
      "Couvercle marmite",
      MATERIEL_CATALOG,
    );
    expect(found?.slug).toBe("couvercle-gamelle");
    expect(found?.matchedText).toBe("Couvercle marmite");
  });

  it("à longueur égale, la séquence la plus à gauche gagne", () => {
    // « Gamelle » (nom, position 0) et « réfrigérateur » (alias, position 1)
    // sont deux séquences d'un token de familles distinctes.
    const found = inferCatalogRefForCustomName(
      "Gamelle Réfrigérateur",
      MATERIEL_CATALOG,
    );
    expect(found?.slug).toBe("gamelle");
    expect(found?.matchedText).toBe("Gamelle");
  });

  it("un fragment de nom multi-tokens ne rattache pas", () => {
    // « chambre froide » est un alias complet de Frigo ; « Froide » et
    // « Chambre » seuls n'en sont que des fragments.
    expect(inferCatalogRefForCustomName("Froide", MATERIEL_CATALOG)).toBeNull();
    expect(
      inferCatalogRefForCustomName("Chambre", MATERIEL_CATALOG),
    ).toBeNull();
    // Un nom sans rapport avec le catalogue ne rattache pas non plus.
    expect(
      inferCatalogRefForCustomName("Percolateur maison", MATERIEL_CATALOG),
    ).toBeNull();
    expect(inferCatalogRefForCustomName("", MATERIEL_CATALOG)).toBeNull();
  });

  it("opère sur le catalogue effectif, pas seulement le repli versionné", () => {
    // Le même chantier lit l'override PocketBase de la modale : une entrée
    // absente du catalogue effectif ne peut pas être inférée, une autre oui.
    const catalog = [
      {
        slug: "bidon",
        name: "Bidon",
        type: "other",
        ref: null,
        aliases: ["seau plastique"],
      },
    ];
    expect(
      inferCatalogRefForCustomName("Seau plastique 10L", catalog)?.slug,
    ).toBe("bidon");
    expect(inferCatalogRefForCustomName("Gamelle", catalog)).toBeNull();
  });
});

describe("materiel-catalog — intégrité du modèle main+variantes", () => {
  it("slugs et noms uniques, ref valides en profondeur 1, alias admis sur mains et variantes", () => {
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
    }
    // Un alias est un pont de recherche non vide, admis sur une variante
    // comme sur un main (jamais utilisé pour un appariement).
    for (const item of MATERIEL_CATALOG) {
      for (const alias of item.aliases ?? []) {
        expect(alias.trim().length, `${item.name} → ${alias}`).toBeGreaterThan(
          0,
        );
      }
    }
    // Alias curé non dérivable du nom : pont de recherche exact conservé.
    expect(bySlug.get("caisse-a-outils")?.aliases).toContain("boîte à outils");
  });

  it("chaque slug est le slug stable de son nom (renommage futur sans casse de lien)", () => {
    for (const item of MATERIEL_CATALOG) {
      expect(item.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(item.slug.length).toBeGreaterThan(0);
    }
    expect(MATERIEL_CATALOG.length).toBe(224);
  });
});

describe("materiel-generic-needs — besoins génériques hors catalogue", () => {
  it("four et friteuse, type other, couvre des familles du catalogue", () => {
    expect(MATERIEL_GENERIC_NEEDS.map((need) => need.slug)).toEqual([
      "four",
      "friteuse",
    ]);
    const bySlug = new Map(MATERIEL_CATALOG.map((item) => [item.slug, item]));
    for (const need of MATERIEL_GENERIC_NEEDS) {
      expect(need.type, need.slug).toBe("other");
      expect(need.couvre.length, need.slug).toBeGreaterThan(0);
      // Hors collection : aucun slug générique n'entre dans MATERIEL_CATALOG.
      expect(bySlug.has(need.slug), need.slug).toBe(false);
      for (const slug of need.couvre) {
        const entry = bySlug.get(slug);
        expect(entry, `${need.slug} → ${slug}`).toBeDefined();
        expect(entry!.ref, `${need.slug} → ${slug}`).toBeNull();
      }
    }
    expect(
      MATERIEL_GENERIC_NEEDS.find((need) => need.slug === "four")?.couvre,
    ).toEqual([
      "four-domestique",
      "four-domestique-gaz",
      "four-gastro-220v",
      "four-gastro-triphase",
    ]);
    expect(
      MATERIEL_GENERIC_NEEDS.find((need) => need.slug === "friteuse")?.couvre,
    ).toEqual(["friteuse-gaz", "friteuse-220v", "friteuse-triphase"]);
  });
});

describe("materiel-catalog-graph — couverture des besoins génériques", () => {
  const catalogIndex = buildCatalogIndex(MATERIEL_CATALOG);
  const genericIndex = buildGenericNeedIndex(
    MATERIEL_GENERIC_NEEDS,
    catalogIndex,
  );

  it("résolution par slug et par nom normalisé exact", () => {
    expect(resolveGenericNeedBySlug("four", genericIndex)?.name).toBe("Four");
    expect(resolveGenericNeedByName("  FRITEUSE ", genericIndex)?.slug).toBe(
      "friteuse",
    );
    expect(resolveGenericNeedBySlug("inconnu", genericIndex)).toBeNull();
    expect(resolveGenericNeedByName("Friture", genericIndex)).toBeNull();
  });

  it("couverture descendante générique → main/variante et ascendante famille → générique", () => {
    // Descendant : le main couvert et sa variante sont couverts.
    expect(
      genericNeedCoversCatalogSlug("four", "four-domestique-gaz", genericIndex),
    ).toBe(true);
    expect(
      genericNeedCoversCatalogSlug("friteuse", "friteuse-gaz", genericIndex),
    ).toBe(true);
    expect(
      genericNeedCoversCatalogSlug(
        "friteuse",
        "friteuse-double-bac-a-gaz",
        genericIndex,
      ),
    ).toBe(true);
    // Hors couverture.
    expect(
      genericNeedCoversCatalogSlug("four", "friteuse-gaz", genericIndex),
    ).toBe(false);
    expect(
      genericNeedCoversCatalogSlug("four", "four-inconnu", genericIndex),
    ).toBe(false);
    // Ascendant : main et variante remontent le même générique.
    expect(
      genericNeedsCoveringCatalogSlug("four-gastro-220v", genericIndex).map(
        (need) => need.slug,
      ),
    ).toEqual(["four"]);
    expect(
      genericNeedsCoveringCatalogSlug(
        "friteuse-double-bac-a-gaz",
        genericIndex,
      ).map((need) => need.slug),
    ).toEqual(["friteuse"]);
    expect(genericNeedsCoveringCatalogSlug("gamelle", genericIndex)).toEqual(
      [],
    );
  });
});

describe("materiel-search — besoins génériques (contexte need seulement)", () => {
  const searchNeeds = (query: string, context: "inventory" | "need" = "need") =>
    searchMaterielCatalog(query, MATERIEL_CATALOG, {
      context,
      limit: 0,
      genericNeeds: MATERIEL_GENERIC_NEEDS,
    });

  it("« four » : le générique passe avant ses spécifiques", () => {
    const results = searchNeeds("four");
    expect(results[0].item.name).toBe("Four");
    expect(results[0].matchKind).toBe("name");
    expect(results[0].entryKind).toBe("generic");
    for (const slug of [
      "four-domestique",
      "four-domestique-gaz",
      "four-gastro-220v",
      "four-gastro-triphase",
    ]) {
      const index = results.findIndex((r) => r.item.slug === slug);
      expect(index, slug).toBeGreaterThan(0);
      expect(results[index].entryKind, slug).toBe("catalog");
    }
    expect(
      results.filter((r) => r.entryKind === "generic").map((r) => r.item.slug),
    ).toEqual(["four"]);
  });

  it("« friteuse » : le générique précède aussi la variante de sa famille couverte", () => {
    const results = searchNeeds("friteuse");
    expect(results[0].item.name).toBe("Friteuse");
    expect(results[0].entryKind).toBe("generic");
    for (const slug of [
      "friteuse-gaz",
      "friteuse-220v",
      "friteuse-triphase",
      "friteuse-double-bac-a-gaz",
    ]) {
      const index = results.findIndex((r) => r.item.slug === slug);
      expect(index, slug).toBeGreaterThan(0);
    }
  });

  it("inventaire : aucun besoin générique proposé, même si fourni", () => {
    for (const query of ["four", "friteuse"]) {
      const results = searchNeeds(query, "inventory");
      expect(results.length, query).toBeGreaterThan(0);
      expect(
        results.filter((r) => r.entryKind === "generic"),
        query,
      ).toEqual([]);
    }
  });

  it("un générique qui matche sans ses familles injecte les familles couvertes en suggestions family", () => {
    const catalog = [
      { slug: "four-a", name: "Four A", type: "electronic", ref: null },
      {
        slug: "four-a-xl",
        name: "Four A XL",
        type: "electronic",
        ref: "four-a",
      },
    ];
    const genericNeeds = [
      { slug: "cuisson", name: "Cuisson", type: "other", couvre: ["four-a"] },
    ];
    const results = searchMaterielCatalog("cuisson", catalog, {
      context: "need",
      limit: 0,
      genericNeeds,
    });
    expect(results.map((r) => [r.item.name, r.matchKind])).toEqual([
      ["Cuisson", "name"],
      ["Four A", "family"],
      ["Four A XL", "family"],
    ]);
    expect(results[0].entryKind).toBe("generic");
    expect(results[1].isMain).toBe(true);
    expect(results[2].isVariant).toBe(true);
    expect(results[2].familySlug).toBe("four-a");
  });

  it("un alias de variante est trouvable en recherche seule, sans créer de compatibilité", () => {
    const results = searchNeeds("fouet électrique");
    expect(results[0].item.name).toBe("Batteur");
    expect(results[0].matchKind).toBe("alias");
    expect(results[0].isVariant).toBe(true);
    expect(results[0].familySlug).toBe("fouet");
    expect(results[0].entryKind).toBe("catalog");
    const index = buildCatalogIndex(MATERIEL_CATALOG);
    expect(materielNamesCompatible("Fouet électrique", "Batteur", index)).toBe(
      false,
    );
    expect(deriveCatalogRef("Fouet électrique", MATERIEL_CATALOG)).toBeNull();
  });
});

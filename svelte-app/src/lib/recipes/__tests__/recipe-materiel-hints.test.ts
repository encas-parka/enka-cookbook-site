import { describe, it, expect } from "vitest";
import { MATERIEL_CATALOG } from "$lib/constants/materiel-catalog";
import { MATERIEL_GENERIC_NEEDS } from "$lib/constants/materiel-generic-needs";
import {
  MATERIEL_CATEGORY_HINTS,
  MATERIEL_TEXT_HINTS,
} from "$lib/constants/materiel-text-hints";
import {
  detectMissingMaterielHints,
  type MaterielHintInput,
} from "../recipe-materiel-hints";

function refs(input: MaterielHintInput): string[] {
  return detectMissingMaterielHints(input).map((item) => item.ref);
}

describe("detectMissingMaterielHints — texte de préparation", () => {
  it("détecte une cible par un verbe fléchi et une autre par un geste", () => {
    expect(
      refs({ preparation: "Étalez la pâte puis enfournez 20 min." }),
    ).toEqual(["four", "rouleau-a-patisserie"]);
  });

  it("respecte les frontières de mot (fourchette ne déclenche pas four)", () => {
    expect(refs({ preparation: "Servir avec une fourchette." })).toEqual([]);
  });

  it("ne confond pas le rouleau à pâtisserie avec le rouleau de printemps", () => {
    expect(
      refs({ preparation: "Servir avec des rouleaux de printemps." }),
    ).toEqual([]);
  });

  it("scanne aussi preparation24h", () => {
    expect(
      refs({ preparation24h: "La veille, enfourner 10 minutes." }),
    ).toEqual(["four"]);
  });

  it("propose plusieurs cibles alternatives pour mixer (mixer plongeant et robocoupe)", () => {
    expect(refs({ preparation: "Mixer le tout." })).toEqual([
      "mixer-plongeant",
      "robocoupe",
    ]);
  });

  it("dédoublonne par cible et garde l'ordre du dictionnaire", () => {
    expect(refs({ preparation: "Mixer puis enfourner." })).toEqual([
      "four",
      "mixer-plongeant",
      "robocoupe",
    ]);
  });

  it("reconnaît batteur comme un besoin de fouet (la variante couvre le main)", () => {
    expect(refs({ preparation: "Battre les œufs au batteur." })).toEqual([
      "fouet",
    ]);
  });

  it("reconnaît les gestes de cuisson pour le trépied gaz", () => {
    expect(refs({ preparation: "Laisser mijoter à feu doux." })).toEqual([
      "trepied-gaz",
    ]);
    expect(refs({ preparation: "Mettre au feu." })).toEqual(["trepied-gaz"]);
  });

  it("reconnaît essorer la salade et ignore les moules (coquillages)", () => {
    expect(refs({ preparation: "Essorer les feuilles de salade." })).toEqual([
      "essoreuse-a-salade",
    ]);
    expect(refs({ preparation: "Des moules marinières." })).toEqual([]);
  });

  it("ignore un texte vide ou nul", () => {
    expect(
      refs({
        preparation: null,
        preparation24h: null,
        materiel: null,
        categories: null,
        cuisson: null,
      }),
    ).toEqual([]);
  });
});

describe("detectMissingMaterielHints — gastro", () => {
  it("gastro nu propose gastro-1-1", () => {
    expect(refs({ preparation: "Le gastro devra être sulfurisé." })).toEqual([
      "gastro-1-1",
    ]);
  });

  it("gastro dimensionné propose la taille exacte", () => {
    expect(refs({ preparation: "Répartir dans un gastro 1/6." })).toEqual([
      "gastro-1-6",
    ]);
  });

  it("four gastro ne déclenche pas le bac, même avec une taille", () => {
    expect(refs({ preparation: "Cuire dans le four gastro 1/1." })).toEqual([
      "four",
    ]);
  });

  it("gastro nu est couvert par n'importe quelle taille déjà déclarée", () => {
    expect(
      refs({
        preparation: "Le gastro devra être sulfurisé.",
        materiel: [{ ref: "gastro-1-6", name: "Gastro 1/6" }],
      }),
    ).toEqual([]);
  });
});

describe("detectMissingMaterielHints — catégories et cuisson", () => {
  it("applique les catégories seulement quand cuisson === true", () => {
    expect(refs({ categories: ["Cake"], cuisson: true })).toEqual(["four"]);
    expect(refs({ categories: ["Cake"], cuisson: false })).toEqual([]);
    expect(refs({ categories: ["Cake"], cuisson: "" })).toEqual([]);
    expect(refs({ categories: ["Cake"], cuisson: null })).toEqual([]);
  });

  it("fold les libellés (accents, casse, parenthèses) et couvre les catégories four", () => {
    expect(refs({ categories: ["Gâteau"], cuisson: true })).toEqual(["four"]);
    expect(refs({ categories: ["Tarte (salée)"], cuisson: true })).toEqual([
      "four",
    ]);
    expect(refs({ categories: ["Plat au Four"], cuisson: true })).toEqual([
      "four",
    ]);
    expect(refs({ categories: ["Soupe"], cuisson: true })).toEqual([
      "trepied-gaz",
    ]);
    expect(refs({ categories: ["Plat en Sauce"], cuisson: true })).toEqual([
      "trepied-gaz",
    ]);
    expect(refs({ categories: ["Friture"], cuisson: true })).toEqual([
      "friteuse",
    ]);
  });

  it("dédoublonne texte et catégorie sur la même cible", () => {
    expect(
      refs({
        preparation: "Enfourner 20 minutes.",
        categories: ["Cake"],
        cuisson: true,
      }),
    ).toEqual(["four"]);
  });

  it("garde l'ordre du dictionnaire pour plusieurs catégories", () => {
    expect(refs({ categories: ["Soupe", "Cake"], cuisson: true })).toEqual([
      "four",
      "trepied-gaz",
    ]);
  });
});

describe("detectMissingMaterielHints — couverture par le matériel déclaré", () => {
  it("un générique présent couvre sa famille (four-domestique satisfait four)", () => {
    expect(
      refs({
        preparation: "Enfourner 20 minutes.",
        materiel: [{ ref: "four-domestique", name: "Four Domestique" }],
      }),
    ).toEqual([]);
  });

  it("une variante satisfait le main (batteur satisfait fouet)", () => {
    expect(
      refs({
        preparation: "Battre les œufs au fouet.",
        materiel: [{ ref: "batteur", name: "Batteur" }],
      }),
    ).toEqual([]);
  });

  it("un groupe d'alternatives est satisfait par une seule cible couverte", () => {
    expect(
      refs({
        preparation: "Mixer le tout.",
        materiel: [{ ref: "mixer-plongeant-pro", name: "Mixer Plongeant Pro" }],
      }),
    ).toEqual([]);
  });

  it("une saisie libre est résolue par nom exact ou alias avant couverture", () => {
    expect(
      refs({
        preparation: "Verser dans un moule à cake.",
        materiel: [{ ref: "", name: "Moule à cake" }],
      }),
    ).toEqual([]);
    expect(
      refs({
        preparation: "Mettre au réfrigérateur.",
        materiel: [{ ref: "", name: "réfrigérateur" }],
      }),
    ).toEqual([]);
  });
});

describe("dictionnaire matériel — invariant des cibles", () => {
  const mainSlugs = new Set(
    MATERIEL_CATALOG.filter((item) => item.ref === null).map(
      (item) => item.slug,
    ),
  );
  const genericSlugs = new Set(MATERIEL_GENERIC_NEEDS.map((need) => need.slug));
  const allCatalogSlugs = new Set(MATERIEL_CATALOG.map((item) => item.slug));

  it("chaque cible texte ou catégorie est un main du catalogue ou un besoin générique", () => {
    const targets = [
      ...MATERIEL_TEXT_HINTS.flatMap((hint) => hint.targets),
      ...MATERIEL_CATEGORY_HINTS.flatMap((hint) => hint.targets),
    ];
    for (const target of targets) {
      expect(
        mainSlugs.has(target) || genericSlugs.has(target),
        `cible hors mains/génériques : ${target}`,
      ).toBe(true);
    }
  });

  it("chaque cible de couverture texte existe dans le catalogue ou les génériques", () => {
    for (const hint of MATERIEL_TEXT_HINTS) {
      for (const target of hint.coverageTargets ?? []) {
        expect(
          allCatalogSlugs.has(target) || genericSlugs.has(target),
          `cible de couverture inconnue : ${target}`,
        ).toBe(true);
      }
    }
  });

  it("tous les motifs regex compilent", () => {
    for (const hint of MATERIEL_TEXT_HINTS) {
      for (const pattern of [
        ...hint.patterns,
        ...(hint.excludePatterns ?? []),
      ]) {
        expect(() => new RegExp(pattern)).not.toThrow();
      }
    }
  });
});

/**
 * Catalogue matériel — modèle « main + variantes » (ADR 0022).
 *
 * Source versionnée unique du catalogue : le script de seed
 * `scripts_dev/materiel-catalog/import.ts` la projette dans la collection
 * PocketBase `materiel_catalog` (lecture publique, hors moteur db-sync).
 *
 * Chaque entrée porte un nom riche humain et un `slug` stable qui sert
 * d'identifiant métier : `ref` vise le slug du main, jamais son nom — un
 * renommage ne casse donc aucun lien. `ref: null` = main ou standalone,
 * `ref` posé = variante (profondeur 1, jamais transitif). Les `aliases`
 * ne vivent que sur les mains/standalone : ponts de recherche vers un main
 * que le mot tapé ne nomme pas, jamais utilisés pour un rapprochement.
 *
 * Le main cross-type (ex. « Gamelle » accueillant « Marmite Bain-Marie »
 * variante `gaz`) porte un type nominal neutre ; le type utile est celui
 * de la variante et aucune surface ne filtre une déclaration par le type
 * du main.
 */
export type CatalogType =
  | "electronic"
  | "manual"
  | "other"
  | "tools"
  | "dish"
  | "cooking"
  | "gaz"
  | "hygiene";

export interface CatalogItem {
  /** Identifiant stable (slug du nom à la curation) — clé métier PB/Dexie. */
  slug: string;
  name: string;
  type: CatalogType;
  /** Slug du main (`null` = main ou standalone ; posé = variante). */
  ref: string | null;
  /** Ponts de recherche du main seulement ; absent = aucun alias. */
  aliases?: string[];
}

/** Slug stable dérivé d'un nom — même règle que la curation du catalogue. */
export function catalogSlugOf(name: string): string {
  return name
    .replace(/œ/gi, "oe")
    .replace(/æ/gi, "ae")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const MATERIEL_CATALOG: CatalogItem[] = [
  {
    slug: "gastro-1-1",
    name: "Gastro 1/1",
    type: "cooking",
    ref: null,
    aliases: ["bac gastro 1/1", "GN 1/1", "gastronorme 1/1"],
  },
  {
    slug: "gastro-1-1-2cm",
    name: "Gastro 1/1 (2cm)",
    type: "cooking",
    ref: "gastro-1-1",
  },
  {
    slug: "gastro-1-1-10cm",
    name: "Gastro 1/1 (10cm)",
    type: "cooking",
    ref: "gastro-1-1",
  },
  {
    slug: "gastro-1-1-15cm",
    name: "Gastro 1/1 (15cm)",
    type: "cooking",
    ref: "gastro-1-1",
  },
  {
    slug: "gastro-1-1-20cm",
    name: "Gastro 1/1 (20cm)",
    type: "cooking",
    ref: "gastro-1-1",
  },
  {
    slug: "gastro-1-2",
    name: "Gastro 1/2",
    type: "cooking",
    ref: null,
    aliases: ["bac gastro 1/2", "GN 1/2"],
  },
  {
    slug: "gastro-1-2-5cm",
    name: "Gastro 1/2 (5cm)",
    type: "cooking",
    ref: "gastro-1-2",
  },
  {
    slug: "gastro-1-2-10cm",
    name: "Gastro 1/2 (10cm)",
    type: "cooking",
    ref: "gastro-1-2",
  },
  {
    slug: "gastro-1-2-15cm",
    name: "Gastro 1/2 (15cm)",
    type: "cooking",
    ref: "gastro-1-2",
  },
  {
    slug: "gastro-1-3",
    name: "Gastro 1/3",
    type: "cooking",
    ref: null,
    aliases: ["bac gastro 1/3", "GN 1/3"],
  },
  {
    slug: "gastro-1-3-5cm",
    name: "Gastro 1/3 (5cm)",
    type: "cooking",
    ref: "gastro-1-3",
  },
  {
    slug: "gastro-1-3-10cm",
    name: "Gastro 1/3 (10cm)",
    type: "cooking",
    ref: "gastro-1-3",
  },
  {
    slug: "gastro-1-4",
    name: "Gastro 1/4",
    type: "cooking",
    ref: null,
    aliases: ["bac gastro 1/4", "GN 1/4"],
  },
  {
    slug: "gastro-1-4-5cm",
    name: "Gastro 1/4 (5cm)",
    type: "cooking",
    ref: "gastro-1-4",
  },
  {
    slug: "gastro-1-6",
    name: "Gastro 1/6",
    type: "cooking",
    ref: null,
    aliases: ["bac gastro 1/6", "GN 1/6"],
  },
  {
    slug: "gastro-1-6-10cm",
    name: "Gastro 1/6 (10cm)",
    type: "cooking",
    ref: "gastro-1-6",
  },
  {
    slug: "gastro-1-9",
    name: "Gastro 1/9",
    type: "cooking",
    ref: null,
    aliases: ["bac gastro 1/9", "GN 1/9"],
  },
  {
    slug: "gastro-1-9-5cm",
    name: "Gastro 1/9 (5cm)",
    type: "cooking",
    ref: "gastro-1-9",
  },
  {
    slug: "passoire",
    name: "Passoire",
    type: "cooking",
    ref: null,
    aliases: ["passoire gastro", "égouttoir"],
  },
  {
    slug: "passoire-gn-1-1-fine-6-5cm",
    name: "Passoire GN 1/1 Fine (6,5cm)",
    type: "cooking",
    ref: "passoire",
  },
  {
    slug: "passoire-gn-1-1-moyenne-10cm",
    name: "Passoire GN 1/1 Moyenne (10cm)",
    type: "cooking",
    ref: "passoire",
  },
  {
    slug: "passoire-gn-1-1-grande-20cm",
    name: "Passoire GN 1/1 Grande (20cm)",
    type: "cooking",
    ref: "passoire",
  },
  {
    slug: "passoire-grande",
    name: "Passoire Grande",
    type: "cooking",
    ref: "passoire",
  },
  {
    slug: "passoire-petite",
    name: "Passoire Petite",
    type: "cooking",
    ref: "passoire",
  },
  {
    slug: "gamelle",
    name: "Gamelle",
    type: "cooking",
    ref: null,
    aliases: ["marmite", "marmitte", "faitout", "grande marmite"],
  },
  {
    slug: "gamelle-inox-20l",
    name: "Gamelle Inox 20L",
    type: "cooking",
    ref: "gamelle",
  },
  {
    slug: "gamelle-inox-30l",
    name: "Gamelle Inox 30L",
    type: "cooking",
    ref: "gamelle",
  },
  {
    slug: "gamelle-inox-40l",
    name: "Gamelle Inox 40L",
    type: "cooking",
    ref: "gamelle",
  },
  {
    slug: "gamelle-inox-50l",
    name: "Gamelle Inox 50L",
    type: "cooking",
    ref: "gamelle",
  },
  {
    slug: "gamelle-inox-80l",
    name: "Gamelle Inox 80L",
    type: "cooking",
    ref: "gamelle",
  },
  {
    slug: "gamelle-inox-100l",
    name: "Gamelle Inox 100L",
    type: "cooking",
    ref: "gamelle",
  },
  {
    slug: "gamelle-inox-120l",
    name: "Gamelle Inox 120L",
    type: "cooking",
    ref: "gamelle",
  },
  {
    slug: "gamelle-alu-20l",
    name: "Gamelle Alu 20L",
    type: "cooking",
    ref: "gamelle",
  },
  {
    slug: "gamelle-alu-30l",
    name: "Gamelle Alu 30L",
    type: "cooking",
    ref: "gamelle",
  },
  {
    slug: "gamelle-alu-40l",
    name: "Gamelle Alu 40L",
    type: "cooking",
    ref: "gamelle",
  },
  {
    slug: "gamelle-alu-50l",
    name: "Gamelle Alu 50L",
    type: "cooking",
    ref: "gamelle",
  },
  {
    slug: "gamelle-alu-80l",
    name: "Gamelle Alu 80L",
    type: "cooking",
    ref: "gamelle",
  },
  {
    slug: "gamelle-alu-100l",
    name: "Gamelle Alu 100L",
    type: "cooking",
    ref: "gamelle",
  },
  {
    slug: "gamelle-alu-120l",
    name: "Gamelle Alu 120L",
    type: "cooking",
    ref: "gamelle",
  },
  {
    slug: "marmite-bain-marie",
    name: "Marmite Bain-Marie",
    type: "gaz",
    ref: "gamelle",
  },
  {
    slug: "couvercle-gastro-1-1",
    name: "Couvercle Gastro 1/1",
    type: "cooking",
    ref: null,
    aliases: ["couvercle bac gastro 1/1"],
  },
  {
    slug: "couvercle-gastro-1-2",
    name: "Couvercle Gastro 1/2",
    type: "cooking",
    ref: null,
    aliases: ["couvercle bac gastro 1/2"],
  },
  {
    slug: "couvercle-gastro-1-3",
    name: "Couvercle Gastro 1/3",
    type: "cooking",
    ref: null,
    aliases: ["couvercle bac gastro 1/3"],
  },
  {
    slug: "couvercle-gastro-1-4",
    name: "Couvercle Gastro 1/4",
    type: "cooking",
    ref: null,
    aliases: ["couvercle bac gastro 1/4"],
  },
  {
    slug: "couvercle-gastro-1-6",
    name: "Couvercle Gastro 1/6",
    type: "cooking",
    ref: null,
    aliases: ["couvercle bac gastro 1/6"],
  },
  {
    slug: "couvercle-gastro-1-9",
    name: "Couvercle Gastro 1/9",
    type: "cooking",
    ref: null,
    aliases: ["couvercle bac gastro 1/9"],
  },
  {
    slug: "couvercle-gamelle",
    name: "Couvercle Gamelle",
    type: "cooking",
    ref: null,
    aliases: ["couvercle marmite", "couvercle faitout"],
  },
  {
    slug: "couvercle-gamelle-petit",
    name: "Couvercle Gamelle Petit",
    type: "cooking",
    ref: "couvercle-gamelle",
  },
  {
    slug: "couvercle-gamelle-moyen",
    name: "Couvercle Gamelle Moyen",
    type: "cooking",
    ref: "couvercle-gamelle",
  },
  {
    slug: "couvercle-gamelle-grand",
    name: "Couvercle Gamelle Grand",
    type: "cooking",
    ref: "couvercle-gamelle",
  },
  { slug: "coupe-frites", name: "Coupe Frites", type: "manual", ref: null },
  {
    slug: "coupe-frites-petit",
    name: "Coupe Frites Petit",
    type: "manual",
    ref: "coupe-frites",
  },
  {
    slug: "coupe-frites-grand",
    name: "Coupe Frites Grand",
    type: "manual",
    ref: "coupe-frites",
  },
  { slug: "hachoir", name: "Hachoir", type: "manual", ref: null },
  {
    slug: "essoreuse-a-salade",
    name: "Essoreuse à Salade",
    type: "manual",
    ref: null,
  },
  {
    slug: "essoreuse-a-salade-domestique",
    name: "Essoreuse à Salade Domestique",
    type: "manual",
    ref: "essoreuse-a-salade",
  },
  {
    slug: "essoreuse-a-salade-grande",
    name: "Essoreuse à Salade Grande",
    type: "manual",
    ref: "essoreuse-a-salade",
  },
  {
    slug: "econome",
    name: "Économe",
    type: "manual",
    ref: null,
    aliases: ["éplucheur"],
  },
  {
    slug: "econome-castor",
    name: "Économe Castor",
    type: "manual",
    ref: "econome",
  },
  {
    slug: "econome-couteau",
    name: "Économe Couteau",
    type: "manual",
    ref: "econome",
  },
  {
    slug: "rouleau-a-patisserie",
    name: "Rouleau à Pâtisserie",
    type: "manual",
    ref: null,
  },
  {
    slug: "rouleau-a-patisserie-grand",
    name: "Rouleau à Pâtisserie Grand",
    type: "manual",
    ref: "rouleau-a-patisserie",
  },
  {
    slug: "planche-a-decouper",
    name: "Planche à Découper",
    type: "manual",
    ref: null,
  },
  {
    slug: "planche-a-decouper-bois",
    name: "Planche à Découper Bois",
    type: "manual",
    ref: "planche-a-decouper",
  },
  {
    slug: "planche-a-decouper-bois-grande",
    name: "Planche à Découper Bois Grande",
    type: "manual",
    ref: "planche-a-decouper",
  },
  {
    slug: "planche-a-decouper-plastique",
    name: "Planche à Découper Plastique",
    type: "manual",
    ref: "planche-a-decouper",
  },
  {
    slug: "planche-a-decouper-plastique-grande",
    name: "Planche à Découper Plastique Grande",
    type: "manual",
    ref: "planche-a-decouper",
  },
  {
    slug: "caisse-a-outils",
    name: "Caisse à Outils",
    type: "tools",
    ref: null,
    aliases: ["boîte à outils"],
  },
  {
    slug: "feutres-et-stylos",
    name: "Feutres et Stylos",
    type: "tools",
    ref: null,
    aliases: ["véleda", "marqueur effaçable"],
  },
  { slug: "stylo", name: "Stylo", type: "tools", ref: "feutres-et-stylos" },
  {
    slug: "marqueur",
    name: "Marqueur",
    type: "tools",
    ref: "feutres-et-stylos",
  },
  { slug: "veleda", name: "Véléda", type: "tools", ref: "feutres-et-stylos" },
  {
    slug: "pince-multiprise",
    name: "Pince Multiprise",
    type: "tools",
    ref: null,
  },
  {
    slug: "pince-universelle",
    name: "Pince Universelle",
    type: "tools",
    ref: null,
  },
  {
    slug: "tournevis-cruciforme",
    name: "Tournevis Cruciforme",
    type: "tools",
    ref: null,
  },
  { slug: "tournevis-plat", name: "Tournevis Plat", type: "tools", ref: null },
  { slug: "cle-plate", name: "Clé Plate", type: "tools", ref: null },
  { slug: "cle-plate-8", name: "Clé Plate 8", type: "tools", ref: "cle-plate" },
  { slug: "cle-plate-9", name: "Clé Plate 9", type: "tools", ref: "cle-plate" },
  {
    slug: "cle-plate-10",
    name: "Clé Plate 10",
    type: "tools",
    ref: "cle-plate",
  },
  {
    slug: "cle-plate-11",
    name: "Clé Plate 11",
    type: "tools",
    ref: "cle-plate",
  },
  {
    slug: "cle-plate-12",
    name: "Clé Plate 12",
    type: "tools",
    ref: "cle-plate",
  },
  {
    slug: "cle-plate-13",
    name: "Clé Plate 13",
    type: "tools",
    ref: "cle-plate",
  },
  {
    slug: "cle-plate-14",
    name: "Clé Plate 14",
    type: "tools",
    ref: "cle-plate",
  },
  {
    slug: "cle-plate-15",
    name: "Clé Plate 15",
    type: "tools",
    ref: "cle-plate",
  },
  {
    slug: "cle-plate-16",
    name: "Clé Plate 16",
    type: "tools",
    ref: "cle-plate",
  },
  {
    slug: "cle-plate-17",
    name: "Clé Plate 17",
    type: "tools",
    ref: "cle-plate",
  },
  {
    slug: "cle-plate-18",
    name: "Clé Plate 18",
    type: "tools",
    ref: "cle-plate",
  },
  {
    slug: "cle-plate-19",
    name: "Clé Plate 19",
    type: "tools",
    ref: "cle-plate",
  },
  {
    slug: "jeu-de-cles-plates",
    name: "Jeu de Clés Plates",
    type: "tools",
    ref: "cle-plate",
  },
  { slug: "extincteur", name: "Extincteur", type: "tools", ref: null },
  {
    slug: "couverture-anti-feu",
    name: "Couverture Anti-Feu",
    type: "tools",
    ref: null,
  },
  {
    slug: "trousse-premiers-soins",
    name: "Trousse Premiers Soins",
    type: "tools",
    ref: null,
    aliases: ["trousse de secours", "pharmacie"],
  },
  { slug: "bain-marie", name: "Bain Marie", type: "electronic", ref: null },
  {
    slug: "bain-marie-simple",
    name: "Bain Marie Simple",
    type: "electronic",
    ref: "bain-marie",
  },
  {
    slug: "bain-marie-double",
    name: "Bain Marie Double",
    type: "electronic",
    ref: "bain-marie",
  },
  {
    slug: "mixer-plongeant",
    name: "Mixer Plongeant",
    type: "electronic",
    ref: null,
    aliases: ["bras plongeur", "girafe", "mixeur plongeur"],
  },
  {
    slug: "mixer-plongeant-pro",
    name: "Mixer Plongeant Pro",
    type: "electronic",
    ref: "mixer-plongeant",
  },
  {
    slug: "mixer-plongeant-familial",
    name: "Mixer Plongeant Familial",
    type: "electronic",
    ref: "mixer-plongeant",
  },
  {
    slug: "robocoupe",
    name: "Robocoupe",
    type: "electronic",
    ref: null,
    aliases: ["robot-coupe", "robot coupe-légumes"],
  },
  {
    slug: "lames-robocoupe",
    name: "Lames Robocoupe",
    type: "electronic",
    ref: null,
    aliases: ["lames de robot-coupe"],
  },
  {
    slug: "four-gastro-220v",
    name: "Four Gastro 220V",
    type: "electronic",
    ref: null,
    aliases: ["four professionnel"],
  },
  {
    slug: "four-gastro-triphase",
    name: "Four Gastro Triphasé",
    type: "electronic",
    ref: null,
    aliases: ["four professionnel"],
  },
  {
    slug: "frigo",
    name: "Frigo",
    type: "electronic",
    ref: null,
    aliases: ["réfrigérateur", "frigidaire", "saladette", "chambre froide"],
  },
  {
    slug: "frigo-gastro-1-porte",
    name: "Frigo Gastro 1 Porte",
    type: "electronic",
    ref: "frigo",
  },
  {
    slug: "frigo-gastro-2-portes",
    name: "Frigo Gastro 2 Portes",
    type: "electronic",
    ref: "frigo",
  },
  {
    slug: "frigo-domestique-petit",
    name: "Frigo Domestique Petit",
    type: "electronic",
    ref: "frigo",
  },
  {
    slug: "frigo-domestique-grand",
    name: "Frigo Domestique Grand",
    type: "electronic",
    ref: "frigo",
  },
  {
    slug: "frigo-saladette-2-portes",
    name: "Frigo Saladette 2 Portes",
    type: "electronic",
    ref: "frigo",
  },
  {
    slug: "frigo-saladette-3-portes",
    name: "Frigo Saladette 3 Portes",
    type: "electronic",
    ref: "frigo",
  },
  {
    slug: "frigo-avec-congelo",
    name: "Frigo avec Congélo",
    type: "electronic",
    ref: "frigo",
  },
  {
    slug: "chambre-froide",
    name: "Chambre Froide",
    type: "electronic",
    ref: "frigo",
  },
  { slug: "congelateur", name: "Congélateur", type: "electronic", ref: null },
  {
    slug: "congelateur-bac",
    name: "Congélateur Bac",
    type: "electronic",
    ref: "congelateur",
  },
  {
    slug: "congelateur-vertical",
    name: "Congélateur Vertical",
    type: "electronic",
    ref: "congelateur",
  },
  {
    slug: "four-domestique",
    name: "Four Domestique",
    type: "electronic",
    ref: null,
    aliases: ["four ménager"],
  },
  {
    slug: "ricecooker",
    name: "Ricecooker",
    type: "electronic",
    ref: null,
    aliases: ["cuiseur de riz"],
  },
  {
    slug: "ricecooker-domestique",
    name: "Ricecooker Domestique",
    type: "electronic",
    ref: "ricecooker",
  },
  {
    slug: "ricecooker-grand",
    name: "Ricecooker Grand",
    type: "electronic",
    ref: "ricecooker",
  },
  { slug: "friteuse-gaz", name: "Friteuse Gaz", type: "gaz", ref: null },
  {
    slug: "friteuse-double-bac-a-gaz",
    name: "Friteuse Double Bac à Gaz",
    type: "gaz",
    ref: "friteuse-gaz",
  },
  {
    slug: "friteuse-220v",
    name: "Friteuse 220V",
    type: "electronic",
    ref: null,
  },
  {
    slug: "friteuse-triphase",
    name: "Friteuse Triphasé",
    type: "electronic",
    ref: null,
  },
  {
    slug: "plancha-electrique",
    name: "Plancha Électrique",
    type: "electronic",
    ref: null,
  },
  {
    slug: "plancha-electrique-grand",
    name: "Plancha Électrique Grand",
    type: "electronic",
    ref: "plancha-electrique",
  },
  { slug: "plancha-gaz", name: "Plancha Gaz", type: "gaz", ref: null },
  {
    slug: "plancha-gaz-grand",
    name: "Plancha Gaz Grand",
    type: "gaz",
    ref: "plancha-gaz",
  },
  {
    slug: "trepied-gaz",
    name: "Trépied Gaz",
    type: "gaz",
    ref: null,
    aliases: ["gazinière"],
  },
  {
    slug: "trepied-gaz-30cm",
    name: "Trépied Gaz (30cm)",
    type: "gaz",
    ref: "trepied-gaz",
  },
  {
    slug: "trepied-gaz-40cm",
    name: "Trépied Gaz (40cm)",
    type: "gaz",
    ref: "trepied-gaz",
  },
  {
    slug: "trepied-gaz-60cm",
    name: "Trépied Gaz (60cm)",
    type: "gaz",
    ref: "trepied-gaz",
  },
  {
    slug: "trepied-gaz-80cm",
    name: "Trépied Gaz (80cm)",
    type: "gaz",
    ref: "trepied-gaz",
  },
  { slug: "gaziniere", name: "Gazinière", type: "gaz", ref: "trepied-gaz" },
  {
    slug: "bouteille-de-gaz",
    name: "Bouteille de Gaz",
    type: "gaz",
    ref: null,
    aliases: ["bonbonne de gaz"],
  },
  {
    slug: "bouteille-de-gaz-butane",
    name: "Bouteille de Gaz Butane",
    type: "gaz",
    ref: "bouteille-de-gaz",
  },
  {
    slug: "bouteille-de-gaz-propane",
    name: "Bouteille de Gaz Propane",
    type: "gaz",
    ref: "bouteille-de-gaz",
  },
  {
    slug: "bouteille-de-gaz-a-vis",
    name: "Bouteille de Gaz à Vis",
    type: "gaz",
    ref: "bouteille-de-gaz",
  },
  {
    slug: "bouteille-de-gaz-a-clic",
    name: "Bouteille de Gaz à Clic",
    type: "gaz",
    ref: "bouteille-de-gaz",
  },
  {
    slug: "detendeur",
    name: "Détendeur",
    type: "gaz",
    ref: null,
    aliases: ["détendeur gaz", "détendeur bouteille"],
  },
  {
    slug: "detendeur-propane-a-vis",
    name: "Détendeur Propane à Vis",
    type: "gaz",
    ref: "detendeur",
  },
  {
    slug: "detendeur-propane-a-clic",
    name: "Détendeur Propane à Clic",
    type: "gaz",
    ref: "detendeur",
  },
  {
    slug: "detendeur-butane-a-vis",
    name: "Détendeur Butane à Vis",
    type: "gaz",
    ref: "detendeur",
  },
  {
    slug: "detendeur-butane-a-clic",
    name: "Détendeur Butane à Clic",
    type: "gaz",
    ref: "detendeur",
  },
  {
    slug: "four-domestique-gaz",
    name: "Four Domestique Gaz",
    type: "gaz",
    ref: null,
    aliases: ["four à gaz domestique"],
  },
  {
    slug: "sauteuse-basculante-pro",
    name: "Sauteuse Basculante Pro",
    type: "gaz",
    ref: null,
  },
  { slug: "assiette", name: "Assiette", type: "dish", ref: null },
  {
    slug: "assiette-plate",
    name: "Assiette Plate",
    type: "dish",
    ref: "assiette",
  },
  {
    slug: "assiette-petite",
    name: "Assiette Petite",
    type: "dish",
    ref: "assiette",
  },
  {
    slug: "assiette-creuse",
    name: "Assiette Creuse",
    type: "dish",
    ref: "assiette",
  },
  { slug: "fourchette", name: "Fourchette", type: "dish", ref: null },
  { slug: "couteau", name: "Couteau", type: "dish", ref: null },
  { slug: "cuillere", name: "Cuillère", type: "dish", ref: null },
  {
    slug: "cuillere-grande",
    name: "Cuillère Grande",
    type: "dish",
    ref: "cuillere",
  },
  { slug: "bol", name: "Bol", type: "dish", ref: null },
  { slug: "ramequin", name: "Ramequin", type: "dish", ref: null },
  { slug: "tasse", name: "Tasse", type: "dish", ref: null },
  { slug: "verre", name: "Verre", type: "dish", ref: null },
  {
    slug: "plateau",
    name: "Plateau",
    type: "dish",
    ref: null,
    aliases: ["plateau de service"],
  },
  { slug: "bouteille", name: "Bouteille", type: "dish", ref: null },
  { slug: "gant", name: "Gant", type: "hygiene", ref: null },
  { slug: "tablier", name: "Tablier", type: "hygiene", ref: null },
  {
    slug: "charlotte",
    name: "Charlotte",
    type: "hygiene",
    ref: null,
    aliases: ["coiffe de cuisine"],
  },
  {
    slug: "casquette",
    name: "Casquette",
    type: "hygiene",
    ref: null,
    aliases: ["casquette de cuisine"],
  },
  { slug: "torchon", name: "Torchon", type: "hygiene", ref: null },
  {
    slug: "caddy",
    name: "Caddy",
    type: "other",
    ref: null,
    aliases: ["chariot"],
  },
  {
    slug: "caisse",
    name: "Caisse",
    type: "other",
    ref: null,
    aliases: ["caisse de transport"],
  },
  {
    slug: "caisse-plastique-petite",
    name: "Caisse Plastique Petite",
    type: "other",
    ref: "caisse",
  },
  {
    slug: "caisse-plastique-moyenne",
    name: "Caisse Plastique Moyenne",
    type: "other",
    ref: "caisse",
  },
  {
    slug: "caisse-plastique-grande",
    name: "Caisse Plastique Grande",
    type: "other",
    ref: "caisse",
  },
  {
    slug: "caisse-bois-petite",
    name: "Caisse Bois Petite",
    type: "other",
    ref: "caisse",
  },
  {
    slug: "caisse-bois-moyenne",
    name: "Caisse Bois Moyenne",
    type: "other",
    ref: "caisse",
  },
  {
    slug: "caisse-bois-grande",
    name: "Caisse Bois Grande",
    type: "other",
    ref: "caisse",
  },
  {
    slug: "desserte",
    name: "Desserte",
    type: "other",
    ref: null,
    aliases: ["desserte roulante", "chariot de service"],
  },
  { slug: "bassine", name: "Bassine", type: "other", ref: null },
  { slug: "bassine-2l", name: "Bassine (~2L)", type: "other", ref: "bassine" },
  { slug: "bassine-5l", name: "Bassine (~5L)", type: "other", ref: "bassine" },
  {
    slug: "bassine-10l",
    name: "Bassine (~10L)",
    type: "other",
    ref: "bassine",
  },
  {
    slug: "bassine-20l",
    name: "Bassine (~20L)",
    type: "other",
    ref: "bassine",
  },
  {
    slug: "bassine-40l",
    name: "Bassine (~40L)",
    type: "other",
    ref: "bassine",
  },
  {
    slug: "sceau-alim",
    name: "Sceau Alim",
    type: "other",
    ref: null,
    aliases: ["seau alimentaire", "seau alim"],
  },
  {
    slug: "sceau-alim-5l",
    name: "Sceau Alim 5L",
    type: "other",
    ref: "sceau-alim",
  },
  {
    slug: "sceau-alim-10l",
    name: "Sceau Alim 10L",
    type: "other",
    ref: "sceau-alim",
  },
  {
    slug: "sceau-alim-15l",
    name: "Sceau Alim 15L",
    type: "other",
    ref: "sceau-alim",
  },
  {
    slug: "sceau-alim-25l",
    name: "Sceau Alim 25L",
    type: "other",
    ref: "sceau-alim",
  },
  { slug: "evier", name: "Évier", type: "other", ref: null },
  {
    slug: "evier-plastique",
    name: "Évier Plastique",
    type: "other",
    ref: "evier",
  },
  { slug: "evier-grand", name: "Évier Grand", type: "other", ref: "evier" },
  {
    slug: "evier-inox-1-bac",
    name: "Évier Inox 1 Bac",
    type: "other",
    ref: "evier",
  },
  {
    slug: "evier-inox-2-bacs",
    name: "Évier Inox 2 Bacs",
    type: "other",
    ref: "evier",
  },
  {
    slug: "plan-de-travail-inox",
    name: "Plan de Travail Inox",
    type: "other",
    ref: null,
  },
  {
    slug: "poubelle-a-pied",
    name: "Poubelle à Pied",
    type: "other",
    ref: null,
  },
  {
    slug: "tableau",
    name: "Tableau",
    type: "other",
    ref: null,
    aliases: ["tableau blanc"],
  },
  {
    slug: "tableau-veleda",
    name: "Tableau Véléda",
    type: "other",
    ref: "tableau",
  },
  {
    slug: "barnum",
    name: "Barnum",
    type: "other",
    ref: null,
    aliases: ["tente", "tonnelle", "tente de réception"],
  },
  {
    slug: "barnum-3m-x-3m",
    name: "Barnum 3m x 3m",
    type: "other",
    ref: "barnum",
  },
  {
    slug: "barnum-4m-x-4m",
    name: "Barnum 4m x 4m",
    type: "other",
    ref: "barnum",
  },
  {
    slug: "barnum-6m-x-6m",
    name: "Barnum 6m x 6m",
    type: "other",
    ref: "barnum",
  },
  {
    slug: "barnum-5m-x-8m",
    name: "Barnum 5m x 8m",
    type: "other",
    ref: "barnum",
  },
  { slug: "table", name: "Table", type: "other", ref: null },
  {
    slug: "table-pliante-bois",
    name: "Table Pliante Bois",
    type: "other",
    ref: "table",
  },
  {
    slug: "table-pliante-plastique",
    name: "Table Pliante Plastique",
    type: "other",
    ref: "table",
  },
  { slug: "table-bois", name: "Table Bois", type: "other", ref: "table" },
  {
    slug: "table-plastique",
    name: "Table Plastique",
    type: "other",
    ref: "table",
  },
  { slug: "etagere", name: "Étagère", type: "other", ref: null },
  {
    slug: "etagere-metal",
    name: "Étagère Métal",
    type: "other",
    ref: "etagere",
  },
  { slug: "etagere-bois", name: "Étagère Bois", type: "other", ref: "etagere" },
];

export type CatalogTypeGroup = {
  type: CatalogType;
  label: string;
  icon: string;
  defaultOpen: boolean;
};

export const CATALOG_TYPE_GROUPS: CatalogTypeGroup[] = [
  { type: "cooking", label: "Cuisine", icon: "Soup", defaultOpen: true },
  { type: "manual", label: "Ustensiles", icon: "ChefHat", defaultOpen: false },
  { type: "tools", label: "Outils", icon: "Wrench", defaultOpen: false },
  { type: "dish", label: "Vaisselle", icon: "Utensils", defaultOpen: false },
  {
    type: "electronic",
    label: "Électronique",
    icon: "Zap",
    defaultOpen: false,
  },
  { type: "gaz", label: "Gaz", icon: "Flame", defaultOpen: false },
  { type: "hygiene", label: "Hygiène", icon: "Hand", defaultOpen: false },
  { type: "other", label: "Autre", icon: "Package", defaultOpen: false },
];

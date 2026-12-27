import {
  Bean,
  Beef,
  Carrot,
  CandyCane,
  Egg,
  ChefHat,
  Leaf,
  Refrigerator,
  Package,
} from "@lucide/svelte";
import type { RecipeIngredient } from "$lib/types/recipes.types";

/**
 * Ordre canonique d'affichage des rayons d'ingrédients : source unique pour
 * la lecture des recettes, l'éditeur et le formulaire de création. Les types
 * hors liste suivent en ordre alphabétique de leur libellé affiché.
 */
export const INGREDIENT_TYPE_ORDER: readonly string[] = [
  "legumes",
  "animaux",
  "lof",
  "frais",
  "sec",
  "epices",
  "sucres",
  "autres",
  "non-alimentaire",
];

/** Normalise un type : vide → `autres`, rayon connu → clé canonique. */
function normalizeIngredientType(type: string | null | undefined): string {
  const raw = type?.trim() ?? "";
  const key = raw.toLowerCase();
  return INGREDIENT_TYPE_ORDER.includes(key) ? key : raw || "autres";
}

/** Ordonne des types selon `INGREDIENT_TYPE_ORDER`, inconnus à la fin. */
export function orderIngredientTypes(types: Iterable<string>): string[] {
  const present = new Set(types);
  const known = INGREDIENT_TYPE_ORDER.filter((type) => present.has(type));
  const unknown = [...present]
    .filter((type) => !INGREDIENT_TYPE_ORDER.includes(type))
    .sort(
      (a, b) =>
        getProductTypeInfo(a).displayName.localeCompare(
          getProductTypeInfo(b).displayName,
          "fr",
        ) || a.localeCompare(b, "fr"),
    );
  return [...known, ...unknown];
}

/**
 * Regroupe les lignes par rayon dans l'ordre canonique, en conservant l'ordre
 * des lignes à l'intérieur de chaque groupe. Ne mute ni les lignes ni l'entrée.
 */
export function groupIngredientsByType(
  ingredients: readonly RecipeIngredient[],
): [string, RecipeIngredient[]][] {
  const byType = new Map<string, RecipeIngredient[]>();
  for (const ingredient of ingredients) {
    const type = normalizeIngredientType(ingredient.type);
    const lines = byType.get(type) ?? [];
    lines.push(ingredient);
    byType.set(type, lines);
  }
  return orderIngredientTypes(byType.keys()).map((type) => [
    type,
    byType.get(type)!,
  ]);
}

// Fonction pour obtenir le nom d'affichage et l'icône d'un type de produit
export function getProductTypeInfo(type: string) {
  const typeLower = type.toLowerCase();

  switch (typeLower) {
    case "sec":
      return { displayName: "Produits Sec", icon: Bean };
    case "animaux":
      return { displayName: "Viandes et Poissons", icon: Beef };
    case "legumes":
      return { displayName: "Fruits et Légumes", icon: Carrot };
    case "sucres":
      return { displayName: "Sucrées", icon: CandyCane };
    case "lof":
      return { displayName: "L.O.F", icon: Egg };
    case "autres":
      return { displayName: "Autres", icon: ChefHat };
    case "non-alimentaire":
      return { displayName: "Non-alimentaire", icon: Package };
    case "epices":
      return { displayName: "Assaisonnements", icon: Leaf };
    case "frais":
      return { displayName: "Produits Frais", icon: Refrigerator };
    default:
      return { displayName: type, icon: Package };
  }
}

const TYPE_LABEL_TO_KEY: Record<string, string> = {
  "Produits Sec": "sec",
  "Viandes et Poissons": "animaux",
  "Fruits et Légumes": "legumes",
  Sucrées: "sucres",
  "L.O.F": "lof",
  Autres: "autres",
  "Non-alimentaire": "non-alimentaire",
  Assaisonnements: "epices",
  "Produits Frais": "frais",
};

export function getProductTypeRawKey(displayName: string): string {
  return TYPE_LABEL_TO_KEY[displayName] ?? displayName;
}

// Import des fonctions de formatage depuis QuantityFormatter
import { convertAndFormatQuantity } from "./QuantityFormatter";

export function formatDate(dateString: string): string {
  if (!dateString) return "-";
  try {
    return new Date(dateString).toLocaleDateString("fr-FR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return dateString;
  }
}

export function formatDateShort(dateString: string): string {
  if (!dateString) return "";
  try {
    const date = new Date(dateString);
    return date.toLocaleDateString("fr-FR", {
      weekday: "short",
      day: "numeric",
      month: "short",
    });
  } catch {
    return dateString;
  }
}

// Fonctions pour la gestion des statuts d'achat
export function getStatusBadge(status: string | null): {
  text: string;
  class: string;
} {
  switch (status) {
    case "requested":
      return { text: "Demandé", class: "text-amber-600" };
    case "ordered":
      return { text: "Commandé", class: "badge-info" };
    case "pending":
      return {
        text: "En attente",
        class: "badge-accent",
      };
    case "delivered":
      return { text: "Livré", class: "badge-success" };
    case "cancelled":
      return { text: "Annulé", class: "badge-error" };
    default:
      return { text: "Livré", class: "badge-success" };
  }
}

export function formatDateOrNull(dateString: string | null): string {
  if (!dateString) return "-";
  return formatDate(dateString);
}

// Fonction pour formater les achats avec badges structurés
export function formatPurchasesWithBadges(purchases: any[]): Array<{
  quantity: string;
  unit: string;
  status: string | null;
  badgeClass: string;
  badgeText: string;
  icon: string;
  deliveryDate?: string;
}> {
  if (!purchases?.length) return [];

  // Grouper par statut et unité
  const grouped = purchases.reduce((acc, purchase) => {
    const status = purchase.status || "direct";
    const unit = purchase.unit || "unit";
    const key = `${status}_${unit}`;

    if (!acc[key]) {
      const badgeInfo = getStatusBadge(status);
      acc[key] = {
        status,
        unit,
        quantity: 0,
        badgeClass: badgeInfo.class,
        badgeText: badgeInfo.text,
        icon: getStatusIcon(status),
        deliveryDate:
          status === "ordered" && purchase.deliveryDate
            ? formatDateShort(purchase.deliveryDate)
            : undefined,
      };
    }

    acc[key].quantity += purchase.quantity || 0;
    return acc;
  }, {});

  // Formatter les quantités avec conversion d'unité si nécessaire
  return Object.values(grouped).map((item: any) => {
    // Utiliser convertAndFormatQuantity pour obtenir directement la valeur et l'unité converties
    const { value: numericQty, unit: convertedUnit } = convertAndFormatQuantity(
      item.quantity,
      item.unit,
    );

    // Convertir en chaîne pour l'affichage
    let formattedQty: string;
    if (convertedUnit === "kg" || convertedUnit === "l.") {
      // Garder jusqu'à 2 décimales mais retirer les zéros superflus
      formattedQty = numericQty.toFixed(2).replace(/\.?0+$/, "");
    } else {
      formattedQty = numericQty.toString();
    }

    return {
      ...item,
      quantity: formattedQty,
      unit: convertedUnit, // Mettre à jour l'unité avec l'unité convertie
    };
  });
}

// Fonction pour obtenir l'icône correspondant au statut
function getStatusIcon(status: string | null): string {
  switch (status) {
    case "requested":
      return "MessageCircleQuestionMark";
    case "ordered":
      return "ClipboardCheck";
    case "pending":
      return "Clock";
    case "delivered":
      return "Check";
    case "cancelled":
      return "CircleX";
    case "inStock":
      return "PackageCheck";
    default:
      return "Package";
  }
}

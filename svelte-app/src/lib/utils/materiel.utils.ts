/**
 * Utilitaires de parsing et d'enrichissement pour la gestion du matériel
 * Parsing centralisé et testable des données PocketBase
 */

import type { MaterielLoan, MaterielType } from "$lib/types/pb";
import type {
  EnrichedMateriel,
  EnrichedMaterielLoan,
  MaterielDisplayState,
  MaterielLoanItem,
  MaterielLoanDetail,
  MaterielLoanModification,
} from "$lib/types/materiel.types";
import type { Materiel } from "$lib/types/pb";
import type { EventMaterielStatus } from "$lib/types/event-materiel.types";
import {
  Box,
  ChefHat,
  Flame,
  Hammer,
  SoapDispenserDroplet,
  Utensils,
  Wrench,
  Zap,
} from "@lucide/svelte";
import type { Component } from "svelte";
import {
  getLoanBlockingWindow,
  getLoanPhase,
  loanBlocksPeriod,
  type LoanLifecycleInput,
  type LoanPhase,
} from "./loan-lifecycle";
import {
  formatInputDayMonth,
  toInputDate,
  todayInputDate,
} from "./date-helpers";

/**
 * Ordre canonique d'affichage des types (groupes, facettes, tris) —
 * source unique, partagée par l'inventaire et les emprunts.
 */
export const MATERIEL_TYPE_ORDER: string[] = [
  "cooking",
  "dish",
  "gaz",
  "hygiene",
  "electronic",
  "manual",
  "tools",
  "other",
];

export interface EventMaterielStatusConfig {
  label: string;
  badgeClass: string;
  bgClass: string;
  selectClass: string;
}

const eventMaterielStatusConfigs: Record<string, EventMaterielStatusConfig> = {
  to_find: {
    label: "À trouver",
    badgeClass: "badge-error badge-outline",
    bgClass: "bg-error/5 border border-error/20",
    selectClass: "text-error",
  },
  to_check: {
    label: "À vérifier",
    badgeClass: "badge-warning badge-outline",
    bgClass: "bg-warning/5 border border-warning/20",
    selectClass: "text-warning",
  },
  confirmed: {
    label: "Ok",
    badgeClass: "badge-success badge-outline",
    bgClass: "bg-success/5 border border-success/20",
    selectClass: "text-success",
  },
};

export function getEventMaterielStatusConfig(
  status: EventMaterielStatus | string | null | undefined,
): EventMaterielStatusConfig {
  return (
    eventMaterielStatusConfigs[status || "to_find"] ||
    eventMaterielStatusConfigs.to_find
  );
}

export const eventMaterielStatusLabels: Record<string, string> = {
  to_find: "À trouver",
  to_check: "À vérifier",
  confirmed: "Ok",
};

// =============================================================================
// LABELS - Fonctions de labellisation pour l'affichage
// =============================================================================

/**
 * Configuration complète pour un type de matériel
 */
export interface MaterielTypeConfig {
  label: string;
  badgeClass: string;
  textColor: string; // Classe de couleur pour le texte (ex: "text-warning")
  bgColor: string; // Classe de fond (ex: "bg-warning/10")
  /** Icône du type — source unique pour en-têtes, cards et rangées. */
  icon: Component<any>;
}

/**
 * Retourne la configuration complète (label, couleurs) pour un type de matériel
 */
export function getMaterielTypeConfig(
  type: MaterielType | string | null | undefined,
): MaterielTypeConfig {
  const configs: Record<string, MaterielTypeConfig> = {
    electronic: {
      label: "Électronique",
      badgeClass: "badge-warning",
      textColor: "text-warning",
      bgColor: "bg-warning/10",
      icon: Zap,
    },
    manual: {
      label: "Manuel",
      badgeClass: "badge-info",
      textColor: "text-info",
      bgColor: "bg-info/10",
      icon: Wrench,
    },
    tools: {
      label: "Outils",
      badgeClass: "badge-secondary",
      textColor: "text-secondary",
      bgColor: "bg-secondary/10",
      icon: Hammer,
    },
    dish: {
      label: "Vaisselle",
      badgeClass: "badge-primary",
      textColor: "text-primary",
      bgColor: "bg-primary/10",
      icon: Utensils,
    },
    cooking: {
      label: "Cuisine",
      badgeClass: "badge-success",
      textColor: "text-success",
      bgColor: "bg-success/10",
      icon: ChefHat,
    },
    gaz: {
      label: "Gaz",
      badgeClass: "badge-error",
      textColor: "text-error",
      bgColor: "bg-error/10",
      icon: Flame,
    },
    hygiene: {
      label: "Hygiène",
      badgeClass: "badge-info",
      textColor: "text-info",
      bgColor: "bg-info/10",
      icon: SoapDispenserDroplet,
    },
    other: {
      label: "Autre",
      badgeClass: "badge-neutral",
      textColor: "text-neutral",
      bgColor: "bg-neutral/10",
      icon: Box,
    },
  };

  return configs[type || "other"] || configs.other;
}

/** Libellés des phases — source unique (badge de carte et filtres). */
const LOAN_PHASE_LABELS: Record<LoanPhase, string> = {
  asked: "En attente",
  upcoming: "À venir",
  in_progress: "En cours",
  late: "En retard",
  returned: "Retourné",
  canceled: "Annulée",
};

const LOAN_PHASE_BADGES: Record<LoanPhase, string> = {
  asked: "badge-warning",
  upcoming: "badge-info",
  in_progress: "badge-accent",
  late: "badge-error",
  returned: "badge-success",
  canceled: "badge-neutral",
};

export function getLoanPhaseLabel(phase: LoanPhase): string {
  return LOAN_PHASE_LABELS[phase];
}

/** Libellé + badge de la phase d'un emprunt (liste et dossier). */
export function getLoanPhaseConfig(
  loan: LoanLifecycleInput,
  now: Date = new Date(),
): {
  label: string;
  badgeClass: string;
} {
  const phase = getLoanPhase(loan, now);
  const config = {
    label: LOAN_PHASE_LABELS[phase],
    badgeClass: LOAN_PHASE_BADGES[phase],
  };

  if (phase === "late") {
    const announced = toInputDate(loan.expectedReturnDate);
    return {
      ...config,
      label: announced
        ? `En retard — retour annoncé le ${formatInputDayMonth(announced)}`
        : "En retard — retour non annoncé",
    };
  }

  return config;
}

/**
 * Retourne le label lisible pour un type de matériel
 * @deprecated Use getMaterielTypeConfig().label instead
 */
export function getMaterielTypeLabel(
  type: MaterielType | string | null | undefined,
): string {
  return getMaterielTypeConfig(type).label;
}

/**
 * Retourne la classe de badge pour un type de matériel
 */
export function getMaterielTypeBadgeClass(
  type: MaterielType | string | null | undefined,
): string {
  return getMaterielTypeConfig(type).badgeClass;
}

/**
 * Retourne la classe de couleur pour les icônes d'un type de matériel
 */
export function getMaterielTypeColorClass(
  type: MaterielType | string | null | undefined,
): string {
  return getMaterielTypeConfig(type).textColor;
}

/**
 * Retourne la classe de fond pour un type de matériel
 */
export function getMaterielTypeBgClass(
  type: MaterielType | string | null | undefined,
): string {
  return getMaterielTypeConfig(type).bgColor;
}

/**
 * Icône d'un type de matériel (composant Lucide) — remplace les quatre
 * mappings locaux qui coexistaient (listes, cards, retours).
 */
export function getMaterielTypeIcon(
  type: MaterielType | string | null | undefined,
): Component<any> {
  return getMaterielTypeConfig(type).icon;
}

/**
 * Libellé FR d'un état d'affichage dérivé (jamais persisté). L'état
 * « partial » porte le nombre d'exemplaires en réparation.
 */
export function getMaterielDisplayStateLabel(
  state: MaterielDisplayState | string | null | undefined,
  repairQuantity: number = 0,
): string {
  const labels: Record<string, string> = {
    complete: "Complet",
    partial: `Partiel : ${repairQuantity} à réparer`,
    repair: "En réparation",
    depleted: "Stock épuisé",
    loan: "Emprunté",
    reserved: "Réservé",
  };
  return (state && labels[state]) || "Inconnu";
}

/**
 * Libellé court d'un état d'affichage, sans le décompte — le vocabulaire de
 * getMaterielDisplayStateLabel pour les facettes agrégées (« Partiel (à
 * réparer) » plutôt que « Partiel : N à réparer », sans sens pour une
 * facette qui ne décrit aucun item en particulier).
 */
export function getMaterielDisplayStateShortLabel(
  state: MaterielDisplayState | string | null | undefined,
): string {
  const labels: Record<string, string> = {
    complete: "Complet",
    partial: "Partiel (à réparer)",
    repair: "En réparation",
    depleted: "Stock épuisé",
    loan: "Emprunté",
    reserved: "Réservé",
  };
  return (state && labels[state]) || "Inconnu";
}

// =============================================================================
// PARSING - Parsing des données PocketBase (JSON multi-formats)
// =============================================================================

/**
 * Parse les items d'emprunt depuis le champ materiels (JSON string, string[] ou object[]) de PocketBase
 * Gère 3 formats :
 *   - string (JSON unique du tableau complet)  — legacy
 *   - string[] (chaque item JSON.stringify individuellement) — ancien format frontend
 *   - object[] (objets natifs, désérialisés par le SDK PB) — format cible
 * @param materiels - Valeur brute depuis PocketBase
 * @returns Tableau de MaterielLoanItem typé
 */
export function parseLoanItemsFromDb(materiels: unknown): MaterielLoanItem[] {
  if (!materiels) {
    return [];
  }

  try {
    // Format string[] ou object[] : chaque élément est un item
    if (Array.isArray(materiels)) {
      return materiels
        .map((item) => {
          // Objet natif (format cible : données créées après ce fix ou données migrées)
          if (typeof item === "object" && item !== null) {
            return item as MaterielLoanItem;
          }
          // String JSON (ancien format : chaque item JSON.stringify individuellement)
          if (typeof item === "string") {
            try {
              return JSON.parse(item) as MaterielLoanItem;
            } catch {
              console.warn(
                "[materiel.utils] Failed to parse loan item string:",
                item,
              );
              return null;
            }
          }
          return null;
        })
        .filter((item): item is MaterielLoanItem => item !== null);
    }

    // Format string : JSON unique du tableau complet (legacy)
    if (typeof materiels === "string") {
      return JSON.parse(materiels) as MaterielLoanItem[];
    }

    return [];
  } catch (e) {
    console.error(
      "[materiel.utils] Error parsing loan items from PocketBase:",
      materiels,
      e,
    );
    return [];
  }
}

// =============================================================================
// ENRICHISSEMENT - Calcul des données dérivées depuis PocketBase
// =============================================================================

/**
 * Enrichit un document avec les données calculées (emprunts, disponibilité)
 *
 * @param doc - Document brut (Materiel)
 * @param allLoans - Tous les emprunts pour calculer les statistiques
 * @param now - Date actuelle (pour éviter les appels répétés à new Date())
 * @returns Matériel enrichi avec toutes les données calculées
 */
export function enrichMateriel(
  doc: Materiel,
  allLoans: MaterielLoan[],
  now: Date = new Date(),
): EnrichedMateriel {
  // 1. Calculer les emprunts actifs/planifiés pour ce matériel
  const loanDetails: MaterielLoanDetail[] = [];
  let totalLoanedQuantity = 0;
  let hasActiveLoans = false;
  let hasFutureLoans = false;

  allLoans.forEach((loan) => {
    // Parser les items du loan
    const loanItems = parseLoanItemsFromDb(loan.materiels);

    // Filtrer les items pour ce matériel
    const itemsForThisMateriel = loanItems.filter(
      (item) => item.materielId === doc.id,
    );

    if (itemsForThisMateriel.length === 0) {
      return;
    }

    const startDate = toInputDate(loan.startDate);
    if (!startDate) return;

    // La fin effective remplace la date de fin brute : un prêt échu non rendu
    // reste actif (le matériel est encore sorti), une date annoncée repousse
    // la libération, un retour libère le jour même.
    const blockingWindow = getLoanBlockingWindow(loan, now);
    if (blockingWindow.kind === "none") return;

    const today = todayInputDate(now);
    const isActive =
      startDate <= today &&
      (blockingWindow.kind === "unbounded" || today <= blockingWindow.lastDay);
    const isPlanned = startDate > today;

    if (isActive || isPlanned) {
      const displayEnd =
        toInputDate(loan.endDate) ??
        (blockingWindow.kind === "until" ? blockingWindow.lastDay : startDate);
      itemsForThisMateriel.forEach((item) => {
        loanDetails.push({
          loanId: loan.id,
          responsibleName: loan.responsibleName || "",
          startDate,
          endDate: displayEnd,
          quantity: item.quantity,
          status: loan.status as "asked" | "accepted" | "canceled",
        });
      });
    }

    if (isActive) {
      hasActiveLoans = true;
      itemsForThisMateriel.forEach((item) => {
        totalLoanedQuantity += item.quantity;
      });
    } else if (isPlanned) {
      hasFutureLoans = true;
    }
  });

  // Exemplaires actuellement en réparation (champ PB optionnel → 0) ;
  // non empruntables tant qu'ils ne sont pas remis en service
  const repairQuantity = doc.repairQuantity ?? 0;

  // 4. Calculer les quantités disponibles (stock inconnu → 0, conservateur) ;
  // la réparation soustrait comme un emprunt (ADR 0003)
  const availableQuantity =
    (doc.quantity ?? 0) - totalLoanedQuantity - repairQuantity;

  // État d'affichage dérivé — jamais persisté (ADR 0003) : l'état de stock
  // cède devant l'activité d'emprunt
  const stockState: MaterielDisplayState =
    repairQuantity > 0
      ? availableQuantity > 0
        ? "partial"
        : "repair"
      : availableQuantity > 0
        ? "complete"
        : "depleted";

  const displayState: MaterielDisplayState = hasActiveLoans
    ? "loan"
    : hasFutureLoans
      ? "reserved"
      : stockState;

  return {
    // Tous les champs de Materiel (y compris PbDoc)
    ...doc,

    // État d'affichage dérivé (stock × activité)
    displayState,

    // Champs enrichis
    loanDetails,

    // Champs calculés
    availableQuantity,
    totalLoanedQuantity,
    isAvailable: availableQuantity > 0,
    isFullyLoaned: availableQuantity === 0,
  };
}

// =============================================================================
// ENRICHISSEMENT LOAN — Enrichissement des emprunts depuis PocketBase
// =============================================================================

/**
 * Parse le champ materiels d'un loan depuis PocketBase
 * Gère les 3 formats : string, string[], object[]
 * @param materielsField - Champ materiels brut depuis PocketBase
 * @returns Tableau de MaterielLoanItem
 */
export function parseMaterielLoanFieldFromDb(
  materielsField: unknown,
): MaterielLoanItem[] {
  return parseLoanItemsFromDb(materielsField);
}

/**
 * Parse le journal `modifications` d'un prêt. Toute valeur non-tableau
 * (cache antérieur à la migration, `null`, chaîne illisible) vaut `[]` :
 * l'enrichissement ne doit jamais produire un journal indéfinissable.
 */
export function parseLoanModificationsFromDb(
  modifications: unknown,
): MaterielLoanModification[] {
  let value: unknown = modifications;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is MaterielLoanModification =>
      typeof entry === "object" &&
      entry !== null &&
      typeof (entry as { entryId?: unknown }).entryId === "string",
  );
}

/**
 * Enrichit un emprunt avec les items de matériel parsés
 *
 * @param loan - Emprunt brut (MaterielLoan)
 * @returns Emprunt enrichi avec les items parsés
 */
export function enrichLoanFromDb(loan: MaterielLoan): EnrichedMaterielLoan {
  return {
    ...loan,
    materielItems: parseMaterielLoanFieldFromDb(loan.materiels),
    modifications: parseLoanModificationsFromDb(loan.modifications),
  };
}

// =============================================================================
// HELPERS - Disponibilité sur une période
// =============================================================================

/**
 * Normalise une journée de calcul : une date PB/ISO par extraction lexicale,
 * un `Date` par la journée locale (évite le passage UTC de `new Date("YYYY-MM-DD")`).
 */
function toCalendarDay(value: string | Date): string {
  return typeof value === "string" ? toInputDate(value) : todayInputDate(value);
}

/**
 * Calcule la quantité empruntée pour un matériel sur une période donnée
 * @param materielId - ID du matériel
 * @param loans - Liste des emprunts
 * @param periodStart - Début de la période (Date ou `YYYY-MM-DD`)
 * @param periodEnd - Fin de la période (Date ou `YYYY-MM-DD`)
 * @param excludeLoanId - Optionnel : ID d'un emprunt à exclure du calcul (pour l'édition)
 * @param now - Journée de référence (fin effective et retard)
 * @returns Quantité totale empruntée sur la période
 */
export function calculateLoanedQuantityForPeriod(
  materielId: string,
  loans: MaterielLoan[],
  periodStart: string | Date,
  periodEnd: string | Date,
  excludeLoanId?: string,
  now: Date = new Date(),
): number {
  let total = 0;
  const periodStartDay = toCalendarDay(periodStart);
  const periodEndDay = toCalendarDay(periodEnd);

  loans.forEach((loan) => {
    // Exclure le loan spécifié (pour l'édition)
    if (excludeLoanId && loan.id === excludeLoanId) {
      return;
    }

    // La fin effective décide du chevauchement : un prêt échu non rendu
    // bloque les périodes futures, une date annoncée repousse la libération.
    if (!loanBlocksPeriod(loan, periodStartDay, periodEndDay, now)) {
      return;
    }

    // Parser les items et sommer les quantités pour ce matériel
    const loanItems = parseLoanItemsFromDb(loan.materiels);
    const itemsForThisMateriel = loanItems.filter(
      (item) => item.materielId === materielId,
    );

    total += itemsForThisMateriel.reduce((sum, item) => sum + item.quantity, 0);
  });

  return total;
}

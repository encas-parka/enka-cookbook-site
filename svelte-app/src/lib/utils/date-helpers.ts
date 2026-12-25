/**
 * Utilitaires de conversion pour les dates de repas
 */

/**
 * Convertit une date (YYYY-MM-DD) + moment → datetime ISO 8601
 */
export function dateToDateTime(
  date: string,
  time: "matin" | "midi" | "soir",
): string {
  const hours = { matin: "08:00:00", midi: "12:00:00", soir: "20:00:00" };
  return `${date}T${hours[time]}`;
}

/**
 * Extrait `YYYY-MM-DD` d'une valeur date, quel que soit le séparateur.
 * PocketBase renvoie `YYYY-MM-DD HH:mm:ss.SSSZ` (espace, pas de `T`) —
 * extraction lexicale : passer par `new Date()` converttrait en UTC et
 * décalerait les dates proches de minuit.
 */
export function toInputDate(value: string | null | undefined): string {
  return typeof value === "string"
    ? (matchInputDayPrefix(value)?.raw ?? "")
    : "";
}

/** Journée locale au format `YYYY-MM-DD`, sans passage UTC. */
function formatLocalDay(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

interface InputDayPrefix {
  /** Préfixe brut `YYYY-MM-DD`. */
  raw: string;
  year: number;
  month: number;
  day: number;
}

/**
 * Extrait le préfixe `YYYY-MM-DD` d'une valeur, quel que soit le suffixe
 * (datetime PocketBase ou ISO). `null` si le préfixe est absent.
 */
function matchInputDayPrefix(value: string): InputDayPrefix | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return null;
  return {
    raw: match[0],
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

/** Parse une journée `YYYY-MM-DD` dans le fuseau local, sans passer par UTC. */
function parseInputDay(day: string): Date | null {
  const prefix = matchInputDayPrefix(day);
  if (!prefix) return null;
  return new Date(prefix.year, prefix.month - 1, prefix.day);
}

/**
 * Validation calendaire d'un préfixe `YYYY-MM-DD` : aller-retour `Date.UTC`
 * pour rejeter les jours qui débordent (ex. `2026-02-30`). Rend le jour
 * canonique, ou `""` si le préfixe est absent ou invalide. Le suffixe est
 * ignoré : un datetime ISO (`2026-12-25T10:00`) est accepté.
 */
function canonicalInputDay(value: string): string {
  const prefix = matchInputDayPrefix(value);
  if (!prefix) return "";
  const parsed = new Date(Date.UTC(prefix.year, prefix.month - 1, prefix.day));
  if (
    parsed.getUTCFullYear() !== prefix.year ||
    parsed.getUTCMonth() !== prefix.month - 1 ||
    parsed.getUTCDate() !== prefix.day
  ) {
    return "";
  }
  return prefix.raw;
}

/** Vrai si `value` commence par un jour calendaire `YYYY-MM-DD` valide. */
export function isValidInputDay(value: string): boolean {
  return canonicalInputDay(value) !== "";
}

/**
 * Jour canonique `YYYY-MM-DD` si `value` commence par une date valide, `""`
 * sinon. Préfixe accepté, suffixe ignoré.
 */
export function normalizeInputDay(value: string | null | undefined): string {
  return typeof value === "string" ? canonicalInputDay(value) : "";
}

/**
 * Date locale du jour au format `YYYY-MM-DD`.
 *
 * `toISOString()` bascule en UTC et décale la journée près de minuit :
 * les comparaisons de dates sans heure passent par ce jour local.
 */
export function todayInputDate(now: Date = new Date()): string {
  return formatLocalDay(now);
}

/** Décale une journée calendaire locale (`YYYY-MM-DD`), sans passer par UTC. */
export function addCalendarDays(day: string, delta: number): string {
  const date = parseInputDay(day);
  if (!date) return day;
  date.setDate(date.getDate() + delta);
  return formatLocalDay(date);
}

/**
 * Extrait la partie date d'un datetime ISO
 */
export function extractDate(datetime: string): string {
  return toInputDate(datetime);
}

/**
 * Déduit le moment depuis l'heure d'un datetime
 */
export function extractTime(
  datetime: string | null,
): "matin" | "midi" | "soir" | "" {
  if (!datetime) return "";

  const hour = parseInt(datetime.split("T")[1]?.split(":")[0] || "12");
  if (hour < 10) return "matin";
  if (hour < 17) return "midi";
  return "soir";
}

export function DayMonthMoment(date: string | null, noDay = false): string {
  if (!date) return "";
  const dayMonth = noDay
    ? formatDateDayMonthShort(date)
    : formatDateWdDayMonthShort(date);

  const moment = extractTime(date);
  return `${dayMonth} ${moment}`;
}

/**
 * Formate une durée en minutes en format lisible
 */
export function formatTime(minutes?: number): string {
  if (!minutes) return "";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `${hours}h${mins}` : `${hours}h`;
}

/**
 * Formate une date relative par rapport à maintenant
 */
export function formatDateRelative(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const diffTime = Math.abs(now.getTime() - date.getTime());
  // floor : tout écart < 24 h reste « Aujourd'hui » (ceil classait « Hier »
  // une modification vieille de quelques secondes)
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return "Aujourd'hui";
  if (diffDays === 1) return "Hier";
  if (diffDays < 7) return `Il y a ${diffDays} jours`;
  if (diffDays < 30) {
    const weeks = Math.floor(diffDays / 7);
    return `Il y a ${weeks} semaine${weeks > 1 ? "s" : ""}`;
  }
  return date.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

/**
 * Date relative très courte pour une rangée compacte : « à l'instant »,
 * « 5 min », « 3 h », « hier », « 2 j », puis `JJ/MM` (avec l'année si elle
 * diffère de celle de `now`). Le passage en jours calendaires compare des
 * minuits UTC pour rester stable à cheval sur un changement d'heure.
 */
export function formatDateRelativeShort(
  dateStr: string | null | undefined,
  now: Date = new Date(),
): string {
  if (!dateStr) return "";
  const time = new Date(dateStr).getTime();
  if (Number.isNaN(time)) return "";

  const date = new Date(time);
  const elapsed = now.getTime() - time;
  if (elapsed < 60 * 1000) return "à l'instant";
  if (elapsed < 60 * 60 * 1000) {
    return `${Math.floor(elapsed / (60 * 1000))} min`;
  }
  if (elapsed < 24 * 60 * 60 * 1000) {
    return `${Math.floor(elapsed / (60 * 60 * 1000))} h`;
  }

  const dayDiff = Math.round(
    (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) -
      Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())) /
      (24 * 60 * 60 * 1000),
  );
  if (dayDiff === 1) return "hier";
  if (dayDiff < 7) return `${dayDiff} j`;

  const dayMonth = `${String(date.getDate()).padStart(2, "0")}/${String(
    date.getMonth() + 1,
  ).padStart(2, "0")}`;
  return date.getFullYear() === now.getFullYear()
    ? dayMonth
    : `${dayMonth}/${date.getFullYear()}`;
}

/**
 * Formate une date pour l'affichage (français) - jour et mois court, en heure
 * locale. Accepte le format PocketBase (`YYYY-MM-DD HH:mm:ss.SSSZ`, séparateur
 * espace) et l'ISO `T` ; une chaîne vide ou invalide rend `""`.
 * `withTime` ajoute l'heure locale sur deux chiffres.
 */
export function formatDateDayMonthShort(
  dateStr: string | null,
  options?: { withTime?: boolean },
): string {
  if (!dateStr) return "";
  const iso = dateStr.includes("T") ? dateStr : dateStr.replace(" ", "T");
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    ...(options?.withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

/**
 * Formate une période en français, sans jour de semaine :
 * « Le 12 mars », « Du 12 au 14 mars 2026 ».
 *
 * L'année n'est affichée que si la période sort de l'année courante ou
 * chevauche deux années. Les valeurs sont lues via `toInputDate` (journée
 * locale, sans bascule UTC).
 */
export function formatDateRange(
  start: string | null | undefined,
  end: string | null | undefined,
  now: Date = new Date(),
): string {
  const startDay = toInputDate(start);
  const endDay = toInputDate(end);
  if (!startDay && !endDay) return "";

  const startDate = startDay ? parseInputDay(startDay) : null;
  const endDate = endDay ? parseInputDay(endDay) : null;
  if ((startDay && !startDate) || (endDay && !endDate)) return "";

  const currentYear = now.getFullYear();
  const startYear = startDate?.getFullYear();
  const endYear = endDate?.getFullYear();
  const sameYear =
    startYear !== undefined && endYear !== undefined && startYear === endYear;
  const spansYears =
    startYear !== undefined && endYear !== undefined && startYear !== endYear;

  const startIncludesYear =
    spansYears ||
    (startYear !== undefined && startYear !== currentYear && !sameYear);
  const endIncludesYear =
    spansYears || (endYear !== undefined && endYear !== currentYear);

  if (!startDate && endDate) {
    return `Jusqu'au ${formatRangeDay(endDate, endIncludesYear)}`;
  }
  if (startDate && !endDate) {
    return `Le ${formatRangeDay(startDate, startIncludesYear)}`;
  }
  if (startDate && endDate) {
    if (startDay === endDay) {
      return `Le ${formatRangeDay(startDate, endIncludesYear)}`;
    }
    const sameMonth = sameYear && startDate.getMonth() === endDate.getMonth();
    if (sameMonth) {
      return `Du ${startDate.getDate()} au ${formatRangeDay(
        endDate,
        endIncludesYear,
      )}`;
    }
    return `Du ${formatRangeDay(startDate, startIncludesYear)} au ${formatRangeDay(
      endDate,
      endIncludesYear,
    )}`;
  }
  return "";
}

function formatRangeDay(date: Date, includeYear: boolean): string {
  return date.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    ...(includeYear ? { year: "numeric" } : {}),
  });
}

/**
 * Formate une date pour l'affichage (français) - jour de semaine, jour et mois court
 */
export function formatDateWdDayMonthShort(dateStr: string | null): string {
  if (!dateStr) return "";
  return new Date(dateStr).toLocaleDateString("fr-FR", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

/**
 * Formate une journée `YYYY-MM-DD` en jour/mois court, en restant dans le
 * fuseau local : `new Date("2026-11-12")` bascule en UTC et peut reculer d'un
 * jour près de minuit.
 */
export function formatInputDayMonth(day: string | null): string {
  const date = day ? parseInputDay(day) : null;
  if (!date) return "";
  return date.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

export function formatDateWdDayMonth(dateStr: string | null): string {
  if (!dateStr) return "";
  return new Date(dateStr).toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "short",
  });
}

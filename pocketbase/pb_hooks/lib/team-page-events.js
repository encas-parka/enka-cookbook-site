/**
 * Evenements publies des pages d'equipe — logique pure et lecture serveur,
 * sans `require` inter-lib, sans acces direct aux globales PocketBase.
 *
 * Un evenement n'est publiable que par opt-in : `status === "confirmed"`,
 * `listedPublicly === true` (miroir serveur de `publicTeams` non vide),
 * `publicDateStart` non vide, et fin publique effective (`publicDateEnd` si
 * renseigne, sinon `publicDateStart`) encore a venir en journee locale
 * Europe/Paris (jour `YYYY-MM-DD` extrait lexicalement des dates PocketBase,
 * sans passage UTC — meme logique que `toInputDate` cote client).
 *
 * L'opt-in est **par equipe** : `events.publicTeams` porte un snapshot JSON
 * `[{ id, name }]` et une equipe ne voit l'evenement sur sa page publique que
 * si son `id` figure dans cette liste (`isPublicTeam`). `publicTeams` n'est
 * pas borne a `events.teams` : un membre peut publier un evenement sur la
 * page de son equipe sans qu'elle soit invitee a l'evenement.
 *
 * La page publique ne lit QUE le nom de l'evenement et les quatre champs
 * publics (`publicDescription`, `publicDateStart`, `publicDateEnd`,
 * `publicLocation`) : jamais les champs internes, et aucun repli d'un champ
 * public vide vers l'interne.
 *
 * Module CommonJS autonome : appele dans un handler JSVM via
 * `require(__hooks + "/lib/team-page-events.js")` et importe directement par
 * les tests Vitest.
 */

var MONTHS = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
];

var PUBLISHED_EVENTS_FILTER =
  'status = "confirmed" && listedPublicly = true && publicDateStart != ""';

function pad2(value) {
  return Number(value) < 10 ? "0" + Number(value) : String(value);
}

/**
 * Jour `YYYY-MM-DD` extrait lexicalement d'une date PocketBase
 * (`YYYY-MM-DD HH:mm:ss.SSSZ` ou ISO). Chaîne vide si illisible.
 *
 * @param {*} value
 * @returns {string}
 */
function toDayKey(value) {
  var match = /^(\d{4})-(\d{2})-(\d{2})/.exec(
    String(value === undefined || value === null ? "" : value),
  );
  if (!match) return "";
  var month = Number(match[2]);
  var day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return "";
  return match[1] + "-" + match[2] + "-" + match[3];
}

function toInstant(now) {
  if (now instanceof Date) return now.getTime();
  if (typeof now === "number") return now;
  if (typeof now === "string") return new Date(now).getTime();
  return new Date().getTime();
}

/** Dernier dimanche du mois (index 0 = janvier), a 01:00 UTC. */
function lastSundayUtc(year, monthIndex) {
  var last = new Date(Date.UTC(year, monthIndex + 1, 0));
  var lastDate = last.getUTCDate() - last.getUTCDay();
  return Date.UTC(year, monthIndex, lastDate, 1, 0, 0, 0);
}

/**
 * Decalage horaire de Paris pour un instant UTC : +60 min (CET) ou
 * +120 min (CEST, dernier dimanche de mars 01:00 UTC au dernier dimanche
 * d'octobre 01:00 UTC). Arithmetique pure : independant du fuseau du
 * processus.
 */
function parisOffsetMinutes(instantMs) {
  var year = new Date(instantMs).getUTCFullYear();
  var dstStart = lastSundayUtc(year, 2);
  var dstEnd = lastSundayUtc(year, 9);
  return instantMs >= dstStart && instantMs < dstEnd ? 120 : 60;
}

/**
 * Journee locale Europe/Paris (`YYYY-MM-DD`) d'un instant, sans dependre du
 * fuseau du processus ni d'Intl.
 *
 * @param {Date|number|string} [now]
 * @returns {string}
 */
function parisTodayKey(now) {
  var instantMs = toInstant(now);
  if (isNaN(instantMs)) instantMs = Date.now();
  var local = new Date(instantMs + parisOffsetMinutes(instantMs) * 60000);
  return (
    String(local.getUTCFullYear()) +
    "-" +
    pad2(local.getUTCMonth() + 1) +
    "-" +
    pad2(local.getUTCDate())
  );
}

function extractDateParts(value) {
  var dayKey = toDayKey(value);
  if (!dayKey) return null;
  return {
    year: Number(dayKey.slice(0, 4)),
    month: Number(dayKey.slice(5, 7)),
    day: Number(dayKey.slice(8, 10)),
    iso: dayKey,
  };
}

function formatDayMonth(parts, includeYear) {
  var text = parts.day + " " + MONTHS[parts.month - 1];
  return includeYear ? text + " " + parts.year : text;
}

/**
 * Formate une periode publique en francais, sans jour de semaine :
 * « Le 12 mars », « Du 12 au 14 mars 2026 ». Lecture lexicale du prefixe
 * `YYYY-MM-DD` (sans passage UTC) ; l'annee courante est celle de Paris.
 *
 * @param {string} start
 * @param {string} end
 * @param {Date|number|string} [now]
 * @returns {string}
 */
function formatPublicDateRange(start, end, now) {
  var startParts = extractDateParts(start);
  var endParts = extractDateParts(end);
  if (!startParts && !endParts) return "";

  var currentYear = Number(parisTodayKey(now).slice(0, 4));
  var startYear = startParts ? startParts.year : undefined;
  var endYear = endParts ? endParts.year : undefined;
  var sameYear =
    startYear !== undefined && endYear !== undefined && startYear === endYear;
  var spansYears =
    startYear !== undefined && endYear !== undefined && startYear !== endYear;
  var startIncludesYear =
    spansYears ||
    (startYear !== undefined && startYear !== currentYear && !sameYear);
  var endIncludesYear =
    spansYears || (endYear !== undefined && endYear !== currentYear);

  if (!startParts && endParts) {
    return "Jusqu'au " + formatDayMonth(endParts, endIncludesYear);
  }
  if (startParts && !endParts) {
    return "Le " + formatDayMonth(startParts, startIncludesYear);
  }
  if (startParts.iso === endParts.iso) {
    return "Le " + formatDayMonth(endParts, endIncludesYear);
  }
  if (sameYear && startParts.month === endParts.month) {
    return (
      "Du " +
      startParts.day +
      " au " +
      formatDayMonth(endParts, endIncludesYear)
    );
  }
  return (
    "Du " +
    formatDayMonth(startParts, startIncludesYear) +
    " au " +
    formatDayMonth(endParts, endIncludesYear)
  );
}

/**
 * Predicat public d'un evenement (objet simple aux champs publics et `teams`).
 *
 * @param {Object} event
 * @param {Date|number|string} [now]
 * @returns {boolean}
 */
function isPublishedEvent(event, now) {
  if (!event) return false;
  if (String(event.status || "") !== "confirmed") return false;
  if (event.listedPublicly !== true) return false;
  var startDay = toDayKey(event.publicDateStart);
  if (!startDay) return false;
  var endDay = toDayKey(event.publicDateEnd) || startDay;
  return endDay >= parisTodayKey(now);
}

function compareEvents(a, b) {
  var aStart = toDayKey(a && a.publicDateStart);
  var bStart = toDayKey(b && b.publicDateStart);
  if (aStart !== bStart) return aStart < bStart ? -1 : 1;
  var aEnd = toDayKey(a && a.publicDateEnd) || aStart;
  var bEnd = toDayKey(b && b.publicDateEnd) || bStart;
  if (aEnd !== bEnd) return aEnd < bEnd ? -1 : 1;
  var aName = String((a && a.name) || "").toLowerCase();
  var bName = String((b && b.name) || "").toLowerCase();
  if (aName < bName) return -1;
  if (aName > bName) return 1;
  return 0;
}

/**
 * Carte d'affichage d'un evenement pour la page publique : uniquement le nom
 * et les quatre champs publics ; un champ public vide reste vide.
 *
 * @param {Object} event
 * @param {Date|number|string} [now]
 * @returns {{name: string, description: string, datesText: string, location: string}}
 */
function buildPublicEventCard(event, now) {
  var source = event || {};
  return {
    name: String(
      source.name === undefined || source.name === null ? "" : source.name,
    ).trim(),
    description: String(
      source.publicDescription === undefined ||
        source.publicDescription === null
        ? ""
        : source.publicDescription,
    ).trim(),
    datesText: formatPublicDateRange(
      source.publicDateStart,
      source.publicDateEnd,
      now,
    ),
    location: String(
      source.publicLocation === undefined || source.publicLocation === null
        ? ""
        : source.publicLocation,
    ).trim(),
  };
}

/** Borne du nombre d'equipes dont une page publique peut afficher un evenement. */
var MAX_PUBLIC_TEAMS = 50;

/**
 * Snapshot `publicTeams` d'un evenement : liste `{ id, name }` en objets JS
 * purs. Accepte un tableau deja parse ou le texte JSON du champ ; toute autre
 * forme (null, JSON invalide, non-tableau) vaut une liste vide. Une entree
 * sans `id` texte est ignoree.
 *
 * @param {*} raw valeur du champ `publicTeams`
 * @returns {Array<{id: string, name: string}>}
 */
function publicTeamsOf(raw) {
  var value = raw;
  if (typeof value === "string") {
    if (!value) return [];
    try {
      value = JSON.parse(value);
    } catch (err) {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  var entries = [];
  for (var i = 0; i < value.length; i++) {
    var item = value[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    var id = typeof item.id === "string" ? item.id : "";
    if (!id) continue;
    var name = typeof item.name === "string" ? item.name : "";
    entries.push({ id: id, name: name });
  }
  return entries;
}

/**
 * Normalise un snapshot `publicTeams` candidat : entrees `{ id }` texte,
 * dedoublonnees (premiere gagne), nom force par `resolveTeamName(id)` — une
 * equipe introuvable (nom resolu vide) est retiree. Pure : aucune lecture
 * serveur, la resolution est injectee par l'appelant.
 *
 * @param {*} raw liste candidate (tableau ou texte JSON)
 * @param {(teamId: string) => string} resolveTeamName nom serveur de l'equipe
 * @returns {Array<{id: string, name: string}>}
 */
function normalizePublicTeams(raw, resolveTeamName) {
  var list = Array.isArray(raw) ? raw : publicTeamsOf(raw);
  var entries = [];
  var seen = {};
  for (var i = 0; i < list.length; i++) {
    var item = list[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    var id = typeof item.id === "string" ? item.id : "";
    if (!id || seen[id]) continue;
    var name = "";
    if (typeof resolveTeamName === "function") name = resolveTeamName(id);
    if (typeof name !== "string" || !name) continue;
    seen[id] = true;
    entries.push({ id: id, name: name });
  }
  return entries;
}

/**
 * L'evenement est-il publie sur la page publique de cette equipe ? Vrai
 * seulement si `teamId` figure dans `publicTeams` (jamais par simple
 * appartenance a `events.teams`).
 *
 * @param {Object} event
 * @param {string} teamId
 * @returns {boolean}
 */
function isPublicTeam(event, teamId) {
  var id = String(teamId === undefined || teamId === null ? "" : teamId);
  if (!id || !event) return false;
  var entries = publicTeamsOf(event.publicTeams);
  for (var i = 0; i < entries.length; i++) {
    if (entries[i].id === id) return true;
  }
  return false;
}

/**
 * Evenements publies d'une equipe, tries par date publique de debut puis de
 * fin puis nom, prets pour le view-model de page d'equipe.
 *
 * @param {Array<Object>} events
 * @param {string} teamId
 * @param {Date|number|string} [now]
 * @returns {Array<{name: string, description: string, datesText: string, location: string}>}
 */
function selectPublicEvents(events, teamId, now) {
  var list = Array.isArray(events) ? events : [];
  var selected = [];
  for (var i = 0; i < list.length; i++) {
    var event = list[i];
    if (!isPublishedEvent(event, now)) continue;
    if (!isPublicTeam(event, teamId)) continue;
    selected.push(event);
  }
  selected.sort(compareEvents);
  var cards = [];
  for (var j = 0; j < selected.length; j++) {
    cards.push(buildPublicEventCard(selected[j], now));
  }
  return cards;
}

/**
 * Dates `updated` des evenements publies rattaches a une equipe (pour le
 * `<lastmod>` du sitemap). La liste fournie est deja celle des evenements
 * publies visibles (`loadPublishedEvents`).
 *
 * @param {Array<Object>} events
 * @param {string} teamId
 * @returns {Array<string>}
 */
function eventUpdatedForTeam(events, teamId) {
  var list = Array.isArray(events) ? events : [];
  var updated = [];
  for (var i = 0; i < list.length; i++) {
    var event = list[i];
    if (!isPublicTeam(event, teamId)) continue;
    if (event.updated) updated.push(String(event.updated));
  }
  return updated;
}

function mapEventRecord(record) {
  return {
    id: record.getString("id") || "",
    name: record.getString("name") || "",
    status: record.getString("status") || "",
    listedPublicly: record.getBool("listedPublicly") === true,
    publicDescription: record.getString("publicDescription") || "",
    publicDateStart: record.getString("publicDateStart") || "",
    publicDateEnd: record.getString("publicDateEnd") || "",
    publicLocation: record.getString("publicLocation") || "",
    publicTeams: publicTeamsOf(record.getString("publicTeams")),
    teams: record.getStringSlice("teams") || [],
    updated: record.getString("updated") || "",
  };
}

function loadPublishedEvents(app, now) {
  var results = [];
  var offset = 0;
  for (;;) {
    var batch = app.findRecordsByFilter(
      "events",
      PUBLISHED_EVENTS_FILTER,
      "",
      500,
      offset,
      {},
    );
    if (!batch || !batch.length) break;
    for (var i = 0; i < batch.length; i++) {
      var mapped = mapEventRecord(batch[i]);
      if (isPublishedEvent(mapped, now)) results.push(mapped);
    }
    if (batch.length < 500) break;
    offset += 500;
  }
  return results;
}

module.exports = {
  PUBLISHED_EVENTS_FILTER: PUBLISHED_EVENTS_FILTER,
  MAX_PUBLIC_TEAMS: MAX_PUBLIC_TEAMS,
  toDayKey: toDayKey,
  parisTodayKey: parisTodayKey,
  isPublishedEvent: isPublishedEvent,
  formatPublicDateRange: formatPublicDateRange,
  buildPublicEventCard: buildPublicEventCard,
  publicTeamsOf: publicTeamsOf,
  normalizePublicTeams: normalizePublicTeams,
  isPublicTeam: isPublicTeam,
  selectPublicEvents: selectPublicEvents,
  eventUpdatedForTeam: eventUpdatedForTeam,
  loadPublishedEvents: loadPublishedEvents,
};

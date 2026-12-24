/**
 * Sitemap XML des pages publiques — fonctions pures, aucun acces base.
 *
 * Le hook de requete lit les records PUBLIES et passe une liste de pages
 * `{ slug, lastmod }` ; la lib construit le XML absolu et echappe.
 *
 * Regles de `<lastmod>` (= date reelle max des donnees visibles) :
 *   - page d'equipe : max(`team_pages.updated`, `teams.updated`, et
 *     `events.updated` des evenements publies rattaches) — calcule par
 *     `buildPageLastmod`, fourni avec la liste d'evenements ;
 *   - `/cantines` : max des pages publiees, omis quand aucune page ;
 *   - `<lastmod>` omis quand aucune date exploitable.
 *
 * Module CommonJS autonome (aucun `require` inter-lib) : appele dans un
 * handler JSVM via `require(__hooks + "/lib/team-page-sitemap.js")` et importe
 * directement par les tests Vitest.
 */

function escapeXml(value) {
  return String(value === undefined || value === null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function parseDateInstant(value) {
  if (!value) return NaN;
  var raw = String(value).trim();
  if (!raw) return NaN;
  var time = Date.parse(raw.replace(" ", "T"));
  return isNaN(time) ? NaN : time;
}

function normalizeW3cDate(time) {
  if (isNaN(time)) return "";
  return new Date(time).toISOString();
}

/**
 * Date la plus recente d'une liste, normalisee en W3C (ISO 8601, `T` et
 * `Z`). Retourne "" si aucune date lisible.
 *
 * @param {Array<*>} values
 * @returns {string}
 */
function latestDate(values) {
  var list = Array.isArray(values) ? values : [];
  var maxTime = NaN;
  for (var i = 0; i < list.length; i++) {
    var time = parseDateInstant(list[i]);
    if (isNaN(time)) continue;
    if (isNaN(maxTime) || time > maxTime) maxTime = time;
  }
  return normalizeW3cDate(maxTime);
}

/**
 * `<lastmod>` d'une page d'equipe : max reel des donnees visibles.
 *
 * @param {Object} input
 * @param {string} input.pageUpdated
 * @param {string} input.teamUpdated
 * @param {Array<string>} [input.eventUpdated]
 * @returns {string}
 */
function buildPageLastmod(input) {
  var data = input || {};
  var values = [data.pageUpdated, data.teamUpdated];
  if (Array.isArray(data.eventUpdated)) {
    for (var i = 0; i < data.eventUpdated.length; i++) {
      values.push(data.eventUpdated[i]);
    }
  }
  return latestDate(values);
}

function renderUrlEntry(loc, lastmod) {
  var lines = ["  <url>", "    <loc>" + escapeXml(loc) + "</loc>"];
  if (lastmod) {
    lines.push("    <lastmod>" + escapeXml(lastmod) + "</lastmod>");
  }
  lines.push("  </url>");
  return lines.join("\n");
}

/**
 * Construit le document sitemap.
 *
 * @param {Object} input
 * @param {string} input.baseUrl base publique normalisee, sans slash final
 * @param {Array<{slug: string, lastmod?: string}>} input.pages pages publiees
 * @returns {string}
 */
function buildSitemapXml(input) {
  var data = input || {};
  var baseUrl = String(data.baseUrl || "").replace(/\/+$/, "");
  var rawPages = Array.isArray(data.pages) ? data.pages : [];
  var pages = [];
  for (var i = 0; i < rawPages.length; i++) {
    var page = rawPages[i] || {};
    var slug = String(page.slug || "").trim();
    if (!slug) continue;
    pages.push({ slug: slug, lastmod: latestDate([page.lastmod]) });
  }
  pages.sort(function (a, b) {
    if (a.slug < b.slug) return -1;
    if (a.slug > b.slug) return 1;
    return 0;
  });

  var entries = [];
  var directoryLastmod = latestDate(
    pages.map(function (page) {
      return page.lastmod;
    }),
  );
  entries.push(renderUrlEntry(baseUrl + "/cantines", directoryLastmod));
  for (var j = 0; j < pages.length; j++) {
    entries.push(
      renderUrlEntry(baseUrl + "/cantines/" + pages[j].slug, pages[j].lastmod),
    );
  }

  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    (entries.length > 0 ? entries.join("\n") + "\n" : "") +
    "</urlset>\n"
  );
}

module.exports = {
  escapeXml: escapeXml,
  latestDate: latestDate,
  buildPageLastmod: buildPageLastmod,
  buildSitemapXml: buildSitemapXml,
};

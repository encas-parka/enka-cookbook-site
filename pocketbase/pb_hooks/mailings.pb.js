/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook : campagnes d'emails pilotées depuis la console PocketBase.
 *
 * Les règles API de `mailings` sont toutes `null` : seule la console
 * superuser peut créer une campagne et poser `status: "sending"`. Le déclencheur
 * est une transition explicite : `status = "sending"` ET `dispatched = false`.
 * Le hook réécrit ensuite la campagne avec `dispatched = true`, l'audience
 * résolue et l'issue par destinataire — cette réécriture, comme toute
 * re-sauvegarde, ne redéclenche aucun envoi. Un rejeu repasse explicitement
 * `dispatched` à false avec `status = "sending"` et ne touche que les échecs.
 *
 * `ENKA_MAILINGS_ENABLED=1` est requis : un serveur de dev n'envoie jamais
 * d'email. `ENKA_MAILINGS_DRY_RUN=1` substitue un transport fictif (aucun
 * SMTP) pour la sonde runtime.
 *
 * Hook MODÈLE (`onRecordAfterUpdateSuccess`) et non request : il voit les
 * écritures de la console comme les écritures internes, mais il est
 * ré-entrant — la garde `dispatched` porte l'idempotence. Les helpers sont
 * chargés DANS le handler (les handlers JSVM sont sérialisés/rejoués seuls) ;
 * toute variable ou fonction déclarée hors handler est indisponible à
 * l'exécution (mesuré sur 0.41.1). Style local conservé par cohérence
 * (goja accepte l'ES2020 courant).
 */

onRecordAfterUpdateSuccess(function (e) {
  if (e.record.collection().name !== "mailings") return;

  if ($os.getenv("ENKA_MAILINGS_ENABLED") !== "1") return;

  // Toutes les aides vivent ici : le handler est sérialisé puis rejoué dans
  // un runtime isolé, sans le scope du fichier.
  var page = 500;
  var loadUsers = function (campaign) {
    var filter;
    var params = {};
    if (campaign.audience === "all") {
      filter = 'email != ""';
    } else {
      var groups = campaign.groups || [];
      if (!groups.length) return [];
      var clauses = [];
      for (var i = 0; i < groups.length; i++) {
        params["g" + i] = groups[i];
        clauses.push("groupes ?~ {:g" + i + "}");
      }
      filter = clauses.join(" || ");
    }

    var users = [];
    var offset = 0;
    for (;;) {
      var rows = $app.findRecordsByFilter(
        "users",
        filter,
        "email",
        page,
        offset,
        params,
      );
      if (!rows || !rows.length) break;
      for (var j = 0; j < rows.length; j++) users.push(rows[j]);
      if (rows.length < page) break;
      offset += page;
    }
    return users;
  };

  var campaign = {
    id: e.record.id,
    status: e.record.getString("status"),
    audience: e.record.getString("audience"),
    groups: e.record.get("groups") || [],
    subject: e.record.getString("subject"),
    bodyHtml: e.record.getString("bodyHtml"),
    dispatched: e.record.getBool("dispatched"),
    dispatchCount: e.record.getInt("dispatchCount"),
    results: e.record.getString("results"),
    lastError: e.record.getString("lastError"),
  };

  var lib = require(__hooks + "/lib/mailings.js");
  if (!lib.shouldDispatch(campaign)) return;

  var mailer =
    $os.getenv("ENKA_MAILINGS_DRY_RUN") === "1"
      ? require(__hooks + "/lib/mailings-dry-mailer.js")
      : require(__hooks + "/lib/mailer.js");

  var summary;
  try {
    summary = lib.runMailing({
      enabled: true,
      campaign: campaign,
      users: loadUsers(campaign),
      mailer: mailer,
      batchSize: page,
      now: new Date().toISOString(),
    });
  } catch (err) {
    // Un échec d'orchestration ne doit pas refuser l'update ni rester
    // silencieux : on consigne et on verrouille l'envoi pour cette transition.
    console.log(
      "[mailings] ERREUR campagne " + campaign.id + " : " + String(err),
    );
    summary = {
      dispatched: true,
      status: "failed",
      audience: [],
      results: [],
      batches: 0,
      sent: 0,
      failed: 0,
      lastError: String(err),
      now: new Date().toISOString(),
    };
  }

  if (!summary.dispatched) return;

  try {
    e.record.set("dispatched", true);
    e.record.set("status", summary.status);
    e.record.set("dispatchCount", (campaign.dispatchCount || 0) + 1);
    e.record.set("audienceSnapshot", JSON.stringify(summary.audience || []));
    e.record.set("results", JSON.stringify(summary.results || []));
    e.record.set("sentAt", summary.now);
    e.record.set("lastError", summary.lastError || "");
    $app.save(e.record);
    console.log(
      "[mailings] dispatch campaign=" +
        campaign.id +
        " status=" +
        summary.status +
        " recipients=" +
        (summary.audience || []).length +
        " sent=" +
        summary.sent +
        " failed=" +
        summary.failed +
        " batches=" +
        summary.batches,
    );
  } catch (err) {
    console.log(
      "[mailings] ERREUR trace campagne " + campaign.id + " : " + String(err),
    );
  }
}, "mailings");

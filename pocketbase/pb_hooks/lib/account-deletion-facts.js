/**
 * Collecte des faits et nettoyage des snapshots — suppression d'un compte.
 *
 * Séparé de `lib/account-deletion.js` : la décision reste pure et testable,
 * ce module-ci ne fait que lire et écrire via l'`app` qu'on lui passe (même
 * partage que `review-digest.js` / `review-stats.js`).
 *
 * Chargé par `require(__hooks + "/lib/account-deletion-facts.js")` DANS le
 * handler (les handlers JSVM sont sérialisés puis rejoués isolément).
 * Sans état mutable. Style local conservé par cohérence (goja accepte
 * l'ES2020 courant).
 *
 * Limite assumée : `findRecordsByFilter` plafonne à 999 par page ; les prêts
 * et équipes d'un compte tiennent largement dans une page, les événements sont
 * paginés parce que `contributors` (JSON) n'est pas requêtable côté serveur.
 */

var PAGE_SIZE = 999;

/**
 * Prêts et équipes qui portent le compte, sous la forme attendue par
 * `decideAccountDeletion`. Seul le statut de prêt est laissé à la décision.
 *
 * @param {object} app app PocketBase (transactionnelle dans un hook)
 * @param {string} userId
 * @returns {{loans: Array<object>, teams: Array<object>}}
 */
function collectFacts(app, userId) {
  var loanRecords = app.findRecordsByFilter(
    "materiel_loan",
    "responsibleId = {:userId} || borrowerUser = {:userId}",
    "",
    PAGE_SIZE,
    0,
    { userId: userId },
  );
  var loans = [];
  for (var i = 0; i < loanRecords.length; i++) {
    var loan = loanRecords[i];
    loans.push({
      id: loan.id,
      status: loan.getString("status"),
      responsibleId: loan.getString("responsibleId"),
      borrowerUser: loan.getString("borrowerUser"),
      eventName: loan.getString("eventName"),
      responsibleName: loan.getString("responsibleName"),
    });
  }

  var teamRecords = app.findRecordsByFilter(
    "teams",
    "members ~ {:userId} || owners ~ {:userId}",
    "",
    PAGE_SIZE,
    0,
    { userId: userId },
  );
  var teams = [];
  for (var j = 0; j < teamRecords.length; j++) {
    var team = teamRecords[j];
    teams.push({
      id: team.id,
      name: team.getString("name"),
      owners: team.getStringSlice("owners"),
      members: team.getStringSlice("members"),
    });
  }

  return { loans: loans, teams: teams };
}

/**
 * Retire le compte des snapshots d'événements (`events` n'est pas une relation
 * de `users` : PocketBase ne touche que `guestUsers`, et sans bumper `updated`).
 *
 * - `guestUsers` : retrait de l'id ;
 * - `contributors` : retrait de l'entrée qui porte l'id — un participant sans
 *   compte redevient une entrée email si elle en porte une, sinon l'entrée
 *   disparaît (les entrées rattachées à un compte n'ont plus d'email depuis
 *   `join-event.pb.js`).
 *
 * Ne sauve que les événements modifiés : un second passage ne bumpe rien.
 *
 * @param {object} app
 * @param {string} userId
 * @returns {string[]} ids des événements nettoyés
 */
function scrubEventSnapshots(app, userId) {
  var scrubbed = [];
  var offset = 0;

  for (;;) {
    var events = app.findRecordsByFilter(
      "events",
      "",
      "",
      PAGE_SIZE,
      offset,
      {},
    );

    for (var i = 0; i < events.length; i++) {
      var event = events[i];
      if (!scrubEvent(event, userId)) continue;
      app.save(event);
      scrubbed.push(event.id);
    }

    if (events.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return scrubbed;
}

/**
 * @param {object} record événement
 * @param {string} userId
 * @returns {boolean} true si le record a été modifié
 */
function scrubEvent(record, userId) {
  var changed = false;

  var guests = record.getStringSlice("guestUsers");
  if (guests && guests.length > 0) {
    var keptGuests = [];
    for (var i = 0; i < guests.length; i++) {
      if (guests[i] !== userId) keptGuests.push(guests[i]);
    }
    if (keptGuests.length !== guests.length) {
      record.set("guestUsers", keptGuests);
      changed = true;
    }
  }

  var raw = record.getString("contributors");
  if (!raw) return changed;

  var entries;
  try {
    entries = JSON.parse(raw);
  } catch (err) {
    return changed;
  }
  if (!Array.isArray(entries)) return changed;

  var keptEntries = [];
  var contributorsTouched = false;
  for (var j = 0; j < entries.length; j++) {
    var entry = entries[j];
    if (
      entry &&
      typeof entry === "object" &&
      String(entry.id || "") === userId
    ) {
      contributorsTouched = true;
      if (entry.email) {
        // Participant sans compte : l'email reste l'identité de l'invitation.
        var emailEntry = {};
        for (var key in entry) {
          if (key !== "id") emailEntry[key] = entry[key];
        }
        keptEntries.push(emailEntry);
      }
      continue;
    }
    keptEntries.push(entry);
  }

  if (contributorsTouched) {
    // keptEntries est issu de JSON.parse (objets JS purs) → marshalling sûr
    record.set("contributors", keptEntries);
    changed = true;
  }

  return changed;
}

// CommonJS export
module.exports = {
  PAGE_SIZE: PAGE_SIZE,
  collectFacts: collectFacts,
  scrubEventSnapshots: scrubEventSnapshots,
};

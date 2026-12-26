/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook : cascade delete quand une team est supprimee.
 *
 * onRecordDelete (AVANT le delete) : les relations enfants sont encore
 * intactes a ce stade — PocketBase nullifie les references pendantes
 * apres le delete (et retire l'id des relations multi), un filtre
 * "teamId = ..." ne trouve donc plus rien en
 * onRecordAfterDeleteSuccess (mesure 06-10).
 *
 * IMPORTANT : ne supprime PAS les events (relation many-to-many).
 * Quand une team est supprimee, ce hook nettoie les ressources
 * qui lui appartiennent :
 *   - materiel (teamId reference directe)
 *   - teamdocs (teamId reference directe)
 *   - share_links de type "team" (link_type + target_id texte)
 *   - materiel_loan dont ownerId (= cette team) — un emprunt sans
 *     equipe propriétaire n'a pas de sens (delete, pas de detach) ; leurs
 *     projections event_materiel sont retirees pour les evenements non
 *     passes seulement (dateEnd vide ou >= jour serveur UTC, `loanId` mort
 *     tolere sur les evenements passes)
 *   - team_pages (teamId reference directe, hors sync)
 *   - team_contact_requests (team reference directe, hors sync)
 *   - team_borrowers (team reference directe, hors sync)
 *   - team_borrower_settings (team reference directe, hors sync)
 *   - events.teams : retrait de l'id de la team des relations events.
 *     PB purgerait l'id lui-meme, mais sans bump de `updated` — le
 *     save explicite resynchronise les clients (delta sync).
 *
 * Les events sont preserves car une team peut etre associee
 * a plusieurs events et un event a plusieurs teams.
 *
 * Fail-closed : pas d'avalage d'erreur — tout echec de cascade
 * propage et ANNULE la suppression de la team (pas de delete partiel,
 * pas d'orphelin silencieux). Limite 999/zone (acceptable).
 */

onRecordDelete(function (e) {
  var team = e.record;
  var teamId = team.id;
  var teamName = team.getString("name") || teamId;

  var totalDeleted = 0;

  // --- 1. Supprimer le materiel de la team ---
  var materielRecords = $app.findRecordsByFilter(
    "materiel",
    "teamId = {:teamId}",
    "",
    999,
    0,
    { teamId: teamId },
  );
  var materielCount = materielRecords.length;
  for (var i = 0; i < materielCount; i++) {
    $app.delete(materielRecords[i]);
  }
  totalDeleted += materielCount;
  $app
    .logger()
    .info(
      "Cascade delete team: materiel supprimes",
      "teamId",
      teamId,
      "teamName",
      teamName,
      "count",
      String(materielCount),
    );

  // --- 2. Supprimer les teamdocs de la team ---
  var teamdocsRecords = $app.findRecordsByFilter(
    "teamdocs",
    "teamId = {:teamId}",
    "",
    999,
    0,
    { teamId: teamId },
  );
  var teamdocsCount = teamdocsRecords.length;
  for (var j = 0; j < teamdocsCount; j++) {
    $app.delete(teamdocsRecords[j]);
  }
  totalDeleted += teamdocsCount;
  $app
    .logger()
    .info(
      "Cascade delete team: teamdocs supprimes",
      "teamId",
      teamId,
      "teamName",
      teamName,
      "count",
      String(teamdocsCount),
    );

  // --- 3. Supprimer les share_links de type "team" ciblant cette team ---
  var shareLinksRecords = $app.findRecordsByFilter(
    "share_links",
    "link_type = {:linkType} && target_id = {:targetId}",
    "",
    999,
    0,
    { linkType: "team", targetId: teamId },
  );
  var shareLinksCount = shareLinksRecords.length;
  for (var k = 0; k < shareLinksCount; k++) {
    $app.delete(shareLinksRecords[k]);
  }
  totalDeleted += shareLinksCount;
  $app
    .logger()
    .info(
      "Cascade delete team: share_links supprimes",
      "teamId",
      teamId,
      "teamName",
      teamName,
      "count",
      String(shareLinksCount),
    );

  // --- 4. Supprimer les materiel_loan dont la team est propriétaire ---
  // Decision : delete (pas de detach sur NULL) — un loan sans equipe
  // propriétaire n'a pas de sens metier.
  var loansRecords = $app.findRecordsByFilter(
    "materiel_loan",
    "ownerId = {:teamId}",
    "",
    999,
    0,
    { teamId: teamId },
  );
  var loansCount = loansRecords.length;
  var loanIds = [];
  for (var m = 0; m < loansCount; m++) {
    loanIds.push(loansRecords[m].id);
    $app.delete(loansRecords[m]);
  }
  totalDeleted += loansCount;
  $app
    .logger()
    .info(
      "Cascade delete team: materiel_loan supprimes",
      "teamId",
      teamId,
      "teamName",
      teamName,
      "count",
      String(loansCount),
    );

  // --- 4 bis. Nettoyer les projections event_materiel des prets supprimes,
  //     pour les evenements NON passes seulement (dateEnd vide ou >= jour
  //     serveur UTC, analyse par borrower-calendar.parseValidDay). Les
  //     evenements passes gardent leurs lignes (loanId mort tolere). ---
  if (loanIds.length > 0) {
    var calendar = require(__hooks + "/lib/borrower-calendar.js");
    var projection = require(__hooks + "/lib/event-materiel-projection.js");
    var today = new Date().toISOString().slice(0, 10);
    var loanRows = [];
    for (var lr = 0; lr < loanIds.length; lr++) {
      var matchedRows = $app.findRecordsByFilter(
        "event_materiel",
        "loanId = {:loanId}",
        "",
        999,
        0,
        { loanId: loanIds[lr] },
      );
      for (var mr = 0; mr < matchedRows.length; mr++) {
        loanRows.push(matchedRows[mr]);
      }
    }
    var candidateEventIds = [];
    for (var ei = 0; ei < loanRows.length; ei++) {
      var rowEventId = loanRows[ei].getString("eventId") || "";
      if (rowEventId && candidateEventIds.indexOf(rowEventId) === -1) {
        candidateEventIds.push(rowEventId);
      }
    }
    var keptEventIds = [];
    for (var ce = 0; ce < candidateEventIds.length; ce++) {
      var linkedEvent;
      try {
        linkedEvent = $app.findRecordById("events", candidateEventIds[ce]);
      } catch (err) {
        continue;
      }
      var endDay = calendar.parseValidDay(
        linkedEvent.getString("dateEnd") || "",
      );
      if (endDay && endDay < today) continue;
      keptEventIds.push(candidateEventIds[ce]);
    }
    var eventRows = [];
    for (var ke = 0; ke < keptEventIds.length; ke++) {
      var rowsForEvent = $app.findRecordsByFilter(
        "event_materiel",
        "eventId = {:eventId}",
        "",
        999,
        0,
        { eventId: keptEventIds[ke] },
      );
      for (var er = 0; er < rowsForEvent.length; er++) {
        var rowRecord = rowsForEvent[er];
        eventRows.push({
          id: rowRecord.id,
          eventId: rowRecord.getString("eventId") || "",
          name: rowRecord.getString("name") || "",
          quantity: rowRecord.getFloat("quantity"),
          status: rowRecord.getString("status") || "",
          groupId: rowRecord.getString("groupId") || "",
          loanId: rowRecord.getString("loanId") || "",
          sourceMaterielId: rowRecord.getString("sourceMaterielId") || "",
        });
      }
    }
    var removedProjections = 0;
    if (eventRows.length > 0) {
      var plan = projection.planProjection({
        mode: "remove",
        rows: eventRows,
        loanIds: loanIds,
      });
      for (var pd = 0; pd < plan.deleteIds.length; pd++) {
        var rowToDelete = $app.findRecordById(
          "event_materiel",
          plan.deleteIds[pd],
        );
        $app.delete(rowToDelete);
        removedProjections++;
      }
    }
    $app
      .logger()
      .info(
        "Cascade delete team: projections event_materiel retirees",
        "teamId",
        teamId,
        "teamName",
        teamName,
        "events",
        String(keptEventIds.length),
        "deleted",
        String(removedProjections),
      );
  }

  // --- 5. Supprimer la page publique de la team ---
  var teamPagesRecords = $app.findRecordsByFilter(
    "team_pages",
    "team = {:teamId}",
    "",
    999,
    0,
    { teamId: teamId },
  );
  var teamPagesCount = teamPagesRecords.length;
  for (var q = 0; q < teamPagesCount; q++) {
    $app.delete(teamPagesRecords[q]);
  }
  totalDeleted += teamPagesCount;
  $app
    .logger()
    .info(
      "Cascade delete team: team_pages supprimes",
      "teamId",
      teamId,
      "teamName",
      teamName,
      "count",
      String(teamPagesCount),
    );

  // --- 6. Supprimer les demandes de contact de la team ---
  var contactRequests = $app.findRecordsByFilter(
    "team_contact_requests",
    "team = {:teamId}",
    "",
    999,
    0,
    { teamId: teamId },
  );
  var contactRequestsCount = contactRequests.length;
  for (var cr = 0; cr < contactRequestsCount; cr++) {
    $app.delete(contactRequests[cr]);
  }
  totalDeleted += contactRequestsCount;
  $app
    .logger()
    .info(
      "Cascade delete team: team_contact_requests supprimees",
      "teamId",
      teamId,
      "teamName",
      teamName,
      "count",
      String(contactRequestsCount),
    );

  // --- 7. Supprimer les emprunteurs de la team (hors sync) ---
  var borrowersRecords = $app.findRecordsByFilter(
    "team_borrowers",
    "team = {:teamId}",
    "",
    999,
    0,
    { teamId: teamId },
  );
  var borrowersCount = borrowersRecords.length;
  for (var br = 0; br < borrowersCount; br++) {
    $app.delete(borrowersRecords[br]);
  }
  totalDeleted += borrowersCount;
  $app
    .logger()
    .info(
      "Cascade delete team: team_borrowers supprimes",
      "teamId",
      teamId,
      "teamName",
      teamName,
      "count",
      String(borrowersCount),
    );

  // --- 8. Supprimer les reglages emprunteurs de la team (hors sync) ---
  var borrowerSettingsRecords = $app.findRecordsByFilter(
    "team_borrower_settings",
    "team = {:teamId}",
    "",
    999,
    0,
    { teamId: teamId },
  );
  var borrowerSettingsCount = borrowerSettingsRecords.length;
  for (var bs = 0; bs < borrowerSettingsCount; bs++) {
    $app.delete(borrowerSettingsRecords[bs]);
  }
  totalDeleted += borrowerSettingsCount;
  $app
    .logger()
    .info(
      "Cascade delete team: team_borrower_settings supprimes",
      "teamId",
      teamId,
      "teamName",
      teamName,
      "count",
      String(borrowerSettingsCount),
    );

  // --- 9. Retirer l'id de la team des relations events.teams ---
  // events.teams est une relation multi (maxSelect 999) : accessor natif
  // des champs multi, `record.getStringSlice()` (pas le piege goja des
  // champs JSON, autre canon : getString).
  // Le save bump `updated` -> les clients resynchronisent (delta sync).
  var eventsRecords = $app.findRecordsByFilter(
    "events",
    "teams ~ {:teamId}",
    "",
    999,
    0,
    { teamId: teamId },
  );
  var eventsCount = eventsRecords.length;
  for (var n = 0; n < eventsCount; n++) {
    var ev = eventsRecords[n];
    var evTeams = ev.getStringSlice("teams");
    if (!Array.isArray(evTeams)) {
      continue;
    }
    var cleaned = [];
    for (var p = 0; p < evTeams.length; p++) {
      if (evTeams[p] !== teamId) {
        cleaned.push(evTeams[p]);
      }
    }
    ev.set("teams", cleaned);
    $app.save(ev);
  }
  $app
    .logger()
    .info(
      "Cascade delete team: events.teams nettoye",
      "teamId",
      teamId,
      "teamName",
      teamName,
      "events",
      String(eventsCount),
    );

  // Resume global
  if (totalDeleted > 0) {
    $app
      .logger()
      .info(
        "Cascade delete team: total ressources supprimees",
        "teamId",
        teamId,
        "teamName",
        teamName,
        "totalDeleted",
        String(totalDeleted),
      );
  }

  e.next();
}, "teams");

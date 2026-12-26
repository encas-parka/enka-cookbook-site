/// <reference path="../pb_data/types.d.ts" />

/**
 * Route custom : POST /api/enka/borrower-space
 *
 * État et projection de l'Espace emprunteur d'une équipe (session requise).
 * Le statut est résolu côté serveur : `member` (membre/owner de l'équipe),
 * `active` (ligne `team_borrowers` active), `revoked` (ligne révoquée),
 * `none` sinon. L'équipe est relue fraîche ; équipe inconnue → 404.
 *
 * Body : { teamId, clientToday, startDate?, endDate?, excludeLoanId? } —
 * `clientToday` est le jour local du client (`YYYY-MM-DD`), borné à ±1 jour du
 * jour UTC serveur par `lib/borrower-calendar.js` (repli serveur) ; il alimente
 * le calcul de disponibilité du catalogue. `startDate`/`endDate` valides
 * (jours calendaires `YYYY-MM-DD`) et statut `active` → `catalogue` joint ;
 * absent sinon. `excludeLoanId` est honoré seulement s'il désigne un prêt
 * `materiel_loan` existant de l'équipe appartenant à l'appelant (`ownerId =
 * teamId` et `borrowerUser = userId`, relu frais) : sa réservation est alors
 * exclue du comptage de disponibilité (édition de son propre prêt) ; sinon il
 * est ignoré comme s'il était absent (aucun oracle inter-emprunteurs).
 * Réponse 200 : { status, team?, settings?, loans?, catalogue?, contactUrl }
 *   - `team: {id, name}` pour `member`/`active`/`revoked`, absent pour `none` ;
 *   - `settings: {allowBorrowerReturn}` pour `active`/`revoked` seulement
 *     (défaut faux sans ligne de réglages) ;
 *   - `loans` pour `active`/`revoked` seulement, filtrés côté serveur :
 *     `active` → tous les prêts de l'équipe dont `borrowerUser = auth` (tous
 *     statuts, y compris prêts historiques) ; `revoked` → uniquement les
 *     `accepted` ; projection minimale par `lib/borrower-space.js` (events
 *     `eventId`/`eventName` compris) ;
 *   - `events` pour `active` seulement, toujours présent (tableau,
 *     éventuellement vide) : événements du serveur où l'appelant est
 *     participant (`lib/event-participant.js`, faits `events.teams` →
 *     `teams.members`), non `canceled`/`archive`, `dateEnd` absent ou ≥ jour
 *     client résolu ; filtrés et projetés `{id, name, dateStart, dateEnd}`
 *     par `lib/borrower-space.js` (`projectEvents`) ; clé absente pour
 *     `member`/`revoked`/`none` ;
 *   - `catalogue` pour `active` seulement quand `startDate` et `endDate` sont
 *     des jours valides : `{id, name, available}` par matériel du catalogue
 *     de l'équipe (`available > 0` seulement), calculé par
 *     `lib/borrower-availability.js` (miroir du calcul client) ;
 *   - `contactUrl` : `/cantines/{slug}` seulement pour `revoked` avec une
 *     page d'équipe publiée et formulaire de contact actif, vide sinon.
 *
 * Aucune écriture (lecture seule des projections) ; les accès passent par
 * `$app.findRecordsByFilter` (hors règles API, réservées aux owners pour les
 * deux collections emprunteur). Décision pure :
 * `lib/borrower-space.js` (`validatePayload`, `resolveExcludedLoanId`,
 * `resolveStatus`, `projectLoans`, `buildContactUrl`, `buildSpaceResponse`),
 * `lib/borrower-availability.js` (`computeCatalogueAvailability`) et
 * `lib/borrower-calendar.js` (`resolveClientToday`). Contraintes JSVM :
 * CommonJS, `require(__hooks + "/lib/…")` dans le handler, pas d'async.
 */

routerAdd(
  "POST",
  "/api/enka/borrower-space",
  function (e) {
    var space = require(__hooks + "/lib/borrower-space.js");
    var calendar = require(__hooks + "/lib/borrower-calendar.js");
    var availability = require(__hooks + "/lib/borrower-availability.js");
    var participant = require(__hooks + "/lib/event-participant.js");
    var jsonField = require(__hooks + "/lib/json-field.js");

    if (!e.auth || !e.auth.id) {
      throw new UnauthorizedError("Authentification requise");
    }
    var userId = e.auth.id;
    var body = e.requestInfo().body || {};
    var validation = space.validatePayload(body);
    if (!validation.ok) {
      throw new BadRequestError(validation.message);
    }
    var teamId = validation.teamId;

    // Jour de référence résolu (±1 jour du jour UTC serveur, repli serveur) :
    // alimente la disponibilité de période du catalogue pour les actifs.
    var nowIso = new Date().toISOString();
    var today = calendar.resolveClientToday(
      body.clientToday,
      nowIso.slice(0, 10),
    );

    var team;
    try {
      team = $app.findRecordById("teams", teamId);
    } catch (err) {
      throw new NotFoundError(space.MESSAGES.teamNotFound);
    }
    var teamFact = {
      id: team.id,
      name: team.getString("name") || "",
      members: team.getStringSlice("members") || [],
      owners: team.getStringSlice("owners") || [],
    };

    var borrowerStatus = "";
    var lines = $app.findRecordsByFilter(
      "team_borrowers",
      "team = {:teamId} && user = {:userId}",
      "",
      1,
      0,
      { teamId: teamId, userId: userId },
    );
    if (lines.length > 0) {
      borrowerStatus = lines[0].getString("status") || "";
    }

    var status = space.resolveStatus({
      userId: userId,
      team: teamFact,
      borrowerStatus: borrowerStatus,
    });

    var settingsFact = null;
    var loansFacts = [];
    var teamPageFact = null;
    var catalogueFact = null;

    if (status === "active" || status === "revoked") {
      var settingsRows = $app.findRecordsByFilter(
        "team_borrower_settings",
        "team = {:teamId}",
        "",
        1,
        0,
        { teamId: teamId },
      );
      if (settingsRows.length > 0) {
        settingsFact = {
          allowBorrowerReturn:
            settingsRows[0].getBool("allowBorrowerReturn") === true,
        };
      }

      var filter = "ownerId = {:teamId} && borrowerUser = {:userId}";
      var params = { teamId: teamId, userId: userId };
      if (status === "revoked") {
        filter += " && status = {:status}";
        params.status = "accepted";
      }
      var loanRows = $app.findRecordsByFilter(
        "materiel_loan",
        filter,
        "-created",
        999,
        0,
        params,
      );
      for (var i = 0; i < loanRows.length; i++) {
        var row = loanRows[i];
        loansFacts.push({
          id: row.id,
          status: row.getString("status") || "",
          startDate: row.getString("startDate") || "",
          endDate: row.getString("endDate") || "",
          expectedReturnDate: row.getString("expectedReturnDate") || "",
          eventId: row.getString("eventId") || "",
          eventName: row.getString("eventName") || "",
          materiels: jsonField.readJsonArrayField(row, "materiels"),
          notes: row.getString("notes") || "",
          returnNotes: row.getString("returnNotes") || "",
          returnedAt: row.getString("returnedAt") || "",
          completedAt: row.getString("completedAt") || "",
          completedByName: row.getString("completedByName") || "",
          modifications: jsonField.readJsonArrayField(row, "modifications"),
        });
      }
    }

    // Événements liables (statut `active` seulement) : événements du serveur
    // où l'appelant est participant, faits `events.teams` → `teams.members`
    // collectés, puis filtre et projection par `lib/borrower-space.js`.
    var eventsFacts = [];
    if (status === "active") {
      var eventRows = $app.findRecordsByFilter(
        "events",
        "createdBy = {:userId} || guestUsers ~ {:userId} || teams.members ?~ {:userId}",
        "",
        999,
        0,
        { userId: userId },
      );
      var teamsMembersCache = {};
      for (var ev = 0; ev < eventRows.length; ev++) {
        var eventRow = eventRows[ev];
        var eventTeamIds = eventRow.getStringSlice("teams") || [];
        var eventTeamsMembers = [];
        for (var et = 0; et < eventTeamIds.length; et++) {
          var eventTeamId = eventTeamIds[et];
          if (
            !Object.prototype.hasOwnProperty.call(
              teamsMembersCache,
              eventTeamId,
            )
          ) {
            var eventTeamMembers = [];
            try {
              var eventTeam = $app.findRecordById("teams", eventTeamId);
              eventTeamMembers = eventTeam.getStringSlice("members") || [];
            } catch (err) {
              eventTeamMembers = [];
            }
            teamsMembersCache[eventTeamId] = eventTeamMembers;
          }
          var cachedMembers = teamsMembersCache[eventTeamId];
          for (var em = 0; em < cachedMembers.length; em++) {
            eventTeamsMembers.push(cachedMembers[em]);
          }
        }
        eventsFacts.push({
          id: eventRow.id,
          name: eventRow.getString("name") || "",
          dateStart: eventRow.getString("dateStart") || "",
          dateEnd: eventRow.getString("dateEnd") || "",
          status: eventRow.getString("status") || "",
          createdBy: eventRow.getString("createdBy") || "",
          guestUsers: eventRow.getStringSlice("guestUsers") || [],
          teamsMembers: eventTeamsMembers,
        });
      }
      eventsFacts = space.projectEvents(
        eventsFacts,
        today,
        userId,
        participant.isEventParticipant,
      );
    }

    // Catalogue disponible sur période (statut `active` seulement, dates
    // valides) : matériels de l'équipe + prêts de l'équipe relus frais.
    if (
      status === "active" &&
      calendar.isValidDay(body.startDate) &&
      calendar.isValidDay(body.endDate)
    ) {
      var materielRows = $app.findRecordsByFilter(
        "materiel",
        "teamId = {:teamId}",
        "",
        999,
        0,
        { teamId: teamId },
      );
      var materielFacts = [];
      for (var m = 0; m < materielRows.length; m++) {
        materielFacts.push({
          id: materielRows[m].id,
          name: materielRows[m].getString("name") || "",
          quantity: materielRows[m].getFloat("quantity"),
          repairQuantity: materielRows[m].getFloat("repairQuantity"),
        });
      }

      var teamLoanRows = $app.findRecordsByFilter(
        "materiel_loan",
        "ownerId = {:teamId}",
        "-created",
        999,
        0,
        { teamId: teamId },
      );
      var teamLoanFacts = [];
      for (var t = 0; t < teamLoanRows.length; t++) {
        var teamLoan = teamLoanRows[t];
        teamLoanFacts.push({
          id: teamLoan.id,
          status: teamLoan.getString("status") || "",
          startDate: teamLoan.getString("startDate") || "",
          endDate: teamLoan.getString("endDate") || "",
          expectedReturnDate: teamLoan.getString("expectedReturnDate") || "",
          returnedAt: teamLoan.getString("returnedAt") || "",
          materiels: jsonField.readJsonArrayField(teamLoan, "materiels"),
        });
      }

      var excludeLoanId = "";
      if (validation.excludeLoanId) {
        try {
          var excludeLoanRow = $app.findRecordById(
            "materiel_loan",
            validation.excludeLoanId,
          );
          excludeLoanId = space.resolveExcludedLoanId(
            {
              id: excludeLoanRow.id,
              ownerId: excludeLoanRow.getString("ownerId") || "",
              borrowerUser: excludeLoanRow.getString("borrowerUser") || "",
            },
            teamId,
            userId,
          );
        } catch (err) {
          excludeLoanId = "";
        }
      }

      catalogueFact = availability.computeCatalogueAvailability(
        materielFacts,
        teamLoanFacts,
        body.startDate,
        body.endDate,
        today,
        excludeLoanId,
      );
    }

    if (status === "revoked") {
      var pages = $app.findRecordsByFilter(
        "team_pages",
        "team = {:teamId}",
        "",
        1,
        0,
        { teamId: teamId },
      );
      if (pages.length > 0) {
        teamPageFact = {
          published: pages[0].getBool("published") === true,
          contactFormEnabled: pages[0].getBool("contactFormEnabled") === true,
          slug: pages[0].getString("slug") || "",
        };
      }
    }

    var response = space.buildSpaceResponse({
      status: status,
      team: teamFact,
      settings: settingsFact,
      loans: loansFacts,
      events: eventsFacts,
      teamPage: teamPageFact,
      catalogue: catalogueFact,
      today: today,
    });

    return e.json(200, response);
  },
  $apis.requireAuth(),
  $apis.bodyLimit(32 * 1024),
);

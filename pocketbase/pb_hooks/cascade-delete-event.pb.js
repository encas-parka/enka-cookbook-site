/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook : cascade delete quand un event est supprime.
 *
 * onRecordDelete (AVANT le delete) : les relations enfants sont encore
 * intactes a ce stade — PocketBase nullifie les references pendantes
 * apres le delete, un filtre "eventId = ..." ne trouve donc plus rien
 * en onRecordAfterDeleteSuccess (mesure 06-10). Le delete AVANT rend
 * aussi possible la suppression d'un event reference par une relation
 * required (products/purchases/event_materiel/event_todos.eventId) :
 * PB refuse ce delete tant que les enfants existent (400).
 *
 * Ordre : enfants d'abord, puis traitement des prets lies, puis e.next().
 *   1. products       (eventId, required)
 *   2. purchases      (eventId, required)
 *   3. event_materiel (eventId, required)
 *   4. event_todos    (eventId, required)
 *   5. teamdocs       (eventId)
 *   6. share_links    (link_type = "event" AND target_id = event.id)
 *   7. materiel_loan  (eventId) — aucun delete : les prets lies sont
 *      annules (asked, accepted a venir) ou detaches (accepted commence,
 *      completed/returned/archived) au jour serveur UTC ; canceled/refused
 *      inchanges. Les gestes systeme ne posent aucune entree
 *      `modifications` (pas d'acteur).
 *
 * Fail-closed : pas d'avalage d'erreur — tout echec de cascade
 * propage et ANNULE la suppression de l'event (pas de delete partiel,
 * pas d'orphelin silencieux). Limite 999/enfant et 999/pret (acceptable).
 */

onRecordDelete(function (e) {
  var event = e.record;
  var eventId = event.id;

  // --- 1-5. Enfants a relation eventId (required ou non) ---
  var children = [
    { collection: "products", label: "products" },
    { collection: "purchases", label: "purchases" },
    { collection: "event_materiel", label: "event_materiel" },
    { collection: "event_todos", label: "event_todos" },
    { collection: "teamdocs", label: "teamdocs" },
  ];
  for (var c = 0; c < children.length; c++) {
    var child = children[c];
    var records = $app.findRecordsByFilter(
      child.collection,
      "eventId = {:eventId}",
      undefined,
      999,
      0,
      { eventId: eventId },
    );
    for (var i = 0; i < records.length; i++) {
      $app.delete(records[i]);
    }
    $app
      .logger()
      .info(
        "Cascade delete " + child.label,
        "eventId",
        eventId,
        "deleted",
        String(records.length),
      );
  }

  // --- 6. Supprimer les share_links (link_type = "event" ET target_id = eventId) ---
  var shareLinks = $app.findRecordsByFilter(
    "share_links",
    "link_type = {:linkType} && target_id = {:targetId}",
    undefined,
    999,
    0,
    { linkType: "event", targetId: eventId },
  );
  for (var n = 0; n < shareLinks.length; n++) {
    $app.delete(shareLinks[n]);
  }
  $app
    .logger()
    .info(
      "Cascade delete share_links",
      "eventId",
      eventId,
      "deleted",
      String(shareLinks.length),
    );

  // --- 7. Prets lies : annuler ou detacher, jamais supprimer ---
  var trace = require(__hooks + "/lib/materiel-loan-trace.js");
  var calendar = require(__hooks + "/lib/borrower-calendar.js");
  var nowIso = new Date().toISOString();
  var today = nowIso.slice(0, 10);
  var loanRecords = $app.findRecordsByFilter(
    "materiel_loan",
    "eventId = {:eventId}",
    undefined,
    999,
    0,
    { eventId: eventId },
  );
  var canceledCount = 0;
  var detachedCount = 0;
  for (var l = 0; l < loanRecords.length; l++) {
    var loan = loanRecords[l];
    var status = loan.getString("status") || "";
    if (status === "accepted") {
      var startDay = calendar.parseValidDay(loan.getString("startDate") || "");
      if (startDay && startDay <= today) {
        // Accepte deja commence (jour >= startDate, y compris en retard) :
        // historiquement engage, conserve avec eventName, eventId vide.
        loan.set("eventId", "");
        $app.save(loan);
        detachedCount++;
        continue;
      }
      // Accepte a venir (startDate absente ou > jour serveur) : annule.
    } else if (
      status === "completed" ||
      status === "returned" ||
      status === "archived"
    ) {
      // Terminaux : conserves, detaches explicitement, snapshot eventName garde.
      loan.set("eventId", "");
      $app.save(loan);
      detachedCount++;
      continue;
    } else if (status !== "asked") {
      // canceled / refused (et statut inconnu) : inchanges.
      continue;
    }

    // asked (toute date) ou accepted a venir : annulation tamponnee, sans
    // acteur ni entree `modifications` (geste systeme).
    var closure = trace.decideLoanClosure({
      storedStatus: status,
      requestedStatus: "canceled",
    });
    var stamp = trace.closureFields(closure, {
      loan: {
        completedAt: loan.getString("completedAt") || "",
        completedById: loan.getString("completedById") || "",
        completedByName: loan.getString("completedByName") || "",
      },
      actor: {},
      nowIso: nowIso,
    });
    loan.set("status", "canceled");
    loan.set("completedAt", stamp.completedAt);
    loan.set("completedById", stamp.completedById);
    loan.set("completedByName", stamp.completedByName);
    $app.save(loan);
    canceledCount++;
  }
  $app
    .logger()
    .info(
      "Cascade delete materiel_loan traites",
      "eventId",
      eventId,
      "canceled",
      String(canceledCount),
      "detached",
      String(detachedCount),
    );

  e.next();
}, "events");

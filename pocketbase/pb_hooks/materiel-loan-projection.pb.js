/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook requête : projection `event_materiel` des écritures API de
 * `materiel_loan` par les membres de l'équipe propriétaire.
 *
 * Périmètre (D9) : seules les écritures API d'un compte `users` membre de
 * l'équipe `ownerId.members` sont traitées. Superuser, session absente ou
 * hors collection `users`, et écritures non-membres (chemin emprunteur,
 * planifié explicitement par sa route) passent inchangées — aucune projection
 * n'est écrite par ce hook pour eux.
 *
 * Pour un membre, dans une transaction unique (`e.app.runInTransaction`) :
 *   - l'événement cible est validé avant `e.next()` quand `eventId` est créé
 *     ou changé : événement existant, non `canceled`/`archive`, non passé
 *     (jour serveur UTC : `dateEnd` absente ou ≥ jour) et appelant participant
 *     au sens P1 (`lib/event-participant.js`) ; un `eventId` inchangé n'est
 *     jamais revalidé ; un refus annule la transaction ;
 *   - `e.next()` laisse la chaîne continuer, notamment vers
 *     `materiel-loan-trace.pb.js` (journal `modifications` et tampons de
 *     clôture) dans la même transaction ;
 *   - après `e.next()`, le prêt est relu frais via `txApp` et la projection
 *     est planifiée par `lib/event-materiel-projection.js` puis appliquée via
 *     `txApp` : `eventId` final vide → retrait par `loanId` (tous les
 *     événements touchés) ; changement d'événement A→B → retrait des lignes
 *     du prêt dans les événements touchés puis projection dans B ; sinon
 *     projection/alignement dans l'événement cible. Les lignes manuelles
 *     (`loanId` vide) ne sont jamais touchées ;
 *   - sur suppression, les lignes du prêt sont retirées (mode `remove`,
 *     périmètre des événements touchés) avant `e.next()`.
 *
 * Contraintes JSVM : CommonJS, `require(__hooks + "/lib/…")` DANS chaque
 * handler (handlers sérialisés et rejoués isolément), handlers synchrones,
 * aucun état mutable partagé. Doctrine :
 * `docs/pocketbase_collections.md` § Hooks et routes serveur.
 */

onRecordCreateRequest(function (e) {
  const projection = require(__hooks + "/lib/event-materiel-projection.js");
  const participant = require(__hooks + "/lib/event-participant.js");
  const jsonField = require(__hooks + "/lib/json-field.js");
  const calendar = require(__hooks + "/lib/borrower-calendar.js");

  if (e.hasSuperuserAuth() || !e.auth || !e.auth.id) {
    e.next();
    return;
  }

  let authCollectionName = "";
  try {
    authCollectionName = e.auth.collection().name;
  } catch (err) {
    authCollectionName = "";
  }
  if (authCollectionName !== "users") {
    e.next();
    return;
  }

  const actorId = e.auth.id;
  const record = e.record;

  const isOwnerMember = (txApp, ownerId) => {
    if (!ownerId) return false;
    let team;
    try {
      team = txApp.findRecordById("teams", ownerId);
    } catch (err) {
      return false;
    }
    const members = team.getStringSlice("members") || [];
    for (const memberId of members) {
      if (memberId === actorId) return true;
    }
    return false;
  };

  const dayFromDateField = (value) => {
    const text = String(value || "");
    const parsed = calendar.parseValidDay(text);
    if (parsed) return parsed;
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(text);
    return match && calendar.isValidDay(match[1]) ? match[1] : "";
  };

  const validateEventLink = (txApp, eventId, today) => {
    let event;
    try {
      event = txApp.findRecordById("events", eventId);
    } catch (err) {
      return { ok: false, forbidden: false, message: "Événement introuvable." };
    }
    const status = event.getString("status") || "";
    if (status === "canceled" || status === "archive") {
      return {
        ok: false,
        forbidden: false,
        message: "Événement non réservable.",
      };
    }
    const endDay = dayFromDateField(event.getString("dateEnd"));
    if (endDay && endDay < today) {
      return { ok: false, forbidden: false, message: "Événement passé." };
    }
    const teamIds = event.getStringSlice("teams") || [];
    const teamsMembers = [];
    for (const teamId of teamIds) {
      try {
        const team = txApp.findRecordById("teams", teamId);
        const members = team.getStringSlice("members") || [];
        for (const memberId of members) teamsMembers.push(memberId);
      } catch (err) {
        // Équipe liée absente : ignorée, le participant peut venir d'ailleurs.
      }
    }
    const eventFact = {
      createdBy: event.getString("createdBy") || "",
      guestUsers: event.getStringSlice("guestUsers") || [],
      teamsMembers: teamsMembers,
    };
    if (!participant.isEventParticipant(eventFact, actorId)) {
      return {
        ok: false,
        forbidden: true,
        message: "Vous ne participez pas à cet événement.",
      };
    }
    return { ok: true };
  };

  const toRawRow = (rowRecord) => ({
    id: rowRecord.id,
    eventId: rowRecord.getString("eventId") || "",
    name: rowRecord.getString("name") || "",
    quantity: rowRecord.getFloat("quantity"),
    status: rowRecord.getString("status") || "",
    groupId: rowRecord.getString("groupId") || "",
    loanId: rowRecord.getString("loanId") || "",
    sourceMaterielId: rowRecord.getString("sourceMaterielId") || "",
  });

  const loadEventRows = (txApp, eventId) =>
    txApp.findAllRecords("event_materiel", $dbx.hashExp({ eventId: eventId }));

  const loadLoanRows = (txApp, loanId) =>
    txApp.findRecordsByFilter(
      "event_materiel",
      "loanId = {:loanId}",
      "",
      999,
      0,
      { loanId: loanId },
    );

  const applyPlan = (txApp, plan) => {
    const collection = txApp.findCollectionByNameOrId("event_materiel");
    const creates = plan.creates.map((create) => ({ ...create }));
    // D5 : un header auto-créé partagé par un autre prêt reste dans son
    // événement avec son id dérivé d'origine ; un changement d'événement du
    // prêt créateur réutilise sinon le même id dérivé dans l'événement cible.
    // En cas de collision constatée, l'id du header (et le groupId de ses
    // allocations dans le plan) est re-dérivé avec l'événement cible.
    const takenIds = {};
    for (const create of creates) {
      if (!create.id) continue;
      let collision = Boolean(takenIds[create.id]);
      if (!collision) {
        try {
          txApp.findRecordById("event_materiel", create.id);
          collision = true;
        } catch (err) {
          collision = false;
        }
      }
      if (!collision) {
        takenIds[create.id] = true;
        continue;
      }
      const oldId = create.id;
      const baseKey = create.groupId
        ? "loan-allocation:" +
          String(create.loanId || "") +
          ":" +
          String(create.sourceMaterielId || "")
        : "loan-header:" +
          String(create.loanId || "") +
          ":" +
          String(create.name || "")
            .toLowerCase()
            .trim();
      const eventId = String(create.eventId || "");
      let candidate = "";
      let attempt = 0;
      let candidateTaken = true;
      while (candidateTaken && attempt <= 50) {
        candidate = projection.derivePbId(
          baseKey + ":" + eventId + (attempt > 0 ? ":" + attempt : ""),
        );
        candidateTaken = Boolean(takenIds[candidate]);
        if (!candidateTaken) {
          try {
            txApp.findRecordById("event_materiel", candidate);
            candidateTaken = true;
          } catch (err) {
            candidateTaken = false;
          }
        }
        attempt++;
      }
      create.id = candidate;
      takenIds[candidate] = true;
      for (const other of creates) {
        if (other.groupId === oldId) other.groupId = candidate;
      }
    }
    for (const create of creates) {
      const rowRecord = new Record(collection);
      for (const key of Object.keys(create)) {
        const value = create[key];
        if (value === null || value === undefined) continue;
        rowRecord.set(key, value);
      }
      txApp.save(rowRecord);
    }
    for (const update of plan.updates) {
      const rowRecord = txApp.findRecordById("event_materiel", update.id);
      for (const key of Object.keys(update.fields)) {
        rowRecord.set(key, update.fields[key]);
      }
      txApp.save(rowRecord);
    }
    for (const deleteId of plan.deleteIds) {
      const rowRecord = txApp.findRecordById("event_materiel", deleteId);
      txApp.delete(rowRecord);
    }
  };

  const removeProjection = (txApp, loanId) => {
    const loanRowRecords = loadLoanRows(txApp, loanId);
    const touchedEventIds = [];
    for (const rowRecord of loanRowRecords) {
      const eventId = rowRecord.getString("eventId") || "";
      if (eventId && touchedEventIds.indexOf(eventId) === -1) {
        touchedEventIds.push(eventId);
      }
    }
    const rows = [];
    for (const eventId of touchedEventIds) {
      for (const rowRecord of loadEventRows(txApp, eventId)) {
        rows.push(toRawRow(rowRecord));
      }
    }
    const plan = projection.planProjection({
      mode: "remove",
      rows: rows,
      loanIds: [loanId],
    });
    applyPlan(txApp, plan);
  };

  const projectLoan = (txApp, fresh) => {
    const loanId = fresh.id;
    const finalEventId = fresh.getString("eventId") || "";
    if (!finalEventId) {
      removeProjection(txApp, loanId);
      return;
    }

    let targetEvent = null;
    try {
      targetEvent = txApp.findRecordById("events", finalEventId);
    } catch (err) {
      targetEvent = null;
    }
    if (!targetEvent) return;

    const rows = loadEventRows(txApp, finalEventId).map(toRawRow);
    const ownerId = fresh.getString("ownerId") || "";
    const materialRecords = ownerId
      ? txApp.findRecordsByFilter(
          "materiel",
          "teamId = {:teamId}",
          "",
          999,
          0,
          { teamId: ownerId },
        )
      : [];
    const catalogue = materialRecords.map((material) => ({
      id: material.id,
      name: material.getString("name") || "",
      type: material.getString("type") || "",
      location: material.getString("location") || "",
      quantity: material.getFloat("quantity"),
      repairQuantity: material.getFloat("repairQuantity"),
    }));
    const plan = projection.planProjection({
      mode: "upsert",
      loan: {
        id: loanId,
        status: fresh.getString("status") || "",
        eventId: finalEventId,
        eventName: targetEvent.getString("name") || "",
        ownerName: fresh.getString("ownerName") || "",
        responsibleName: fresh.getString("responsibleName") || "",
      },
      actorId: actorId,
      materiels: jsonField.readJsonArrayField(fresh, "materiels"),
      catalogue: catalogue,
      rows: rows,
    });
    applyPlan(txApp, plan);
  };

  e.app.runInTransaction(function (txApp) {
    e.app = txApp;

    const ownerId = record.getString("ownerId") || "";
    if (!isOwnerMember(txApp, ownerId)) {
      e.next();
      return;
    }

    const targetEventId = record.getString("eventId") || "";
    if (targetEventId) {
      const today = new Date().toISOString().slice(0, 10);
      const check = validateEventLink(txApp, targetEventId, today);
      if (!check.ok) {
        console.log(
          "Materiel loan projection refused",
          "reason=event-link",
          "userId=" + actorId,
          "eventId=" + targetEventId,
          "message=" + check.message,
        );
        if (check.forbidden) throw new ForbiddenError(check.message);
        throw new BadRequestError(check.message);
      }
    }

    e.next();

    let fresh = null;
    try {
      fresh = txApp.findRecordById("materiel_loan", record.id);
    } catch (err) {
      fresh = null;
    }
    if (!fresh) return;

    projectLoan(txApp, fresh);
  });
}, "materiel_loan");

onRecordUpdateRequest(function (e) {
  const projection = require(__hooks + "/lib/event-materiel-projection.js");
  const participant = require(__hooks + "/lib/event-participant.js");
  const jsonField = require(__hooks + "/lib/json-field.js");
  const calendar = require(__hooks + "/lib/borrower-calendar.js");

  if (e.hasSuperuserAuth() || !e.auth || !e.auth.id) {
    e.next();
    return;
  }

  let authCollectionName = "";
  try {
    authCollectionName = e.auth.collection().name;
  } catch (err) {
    authCollectionName = "";
  }
  if (authCollectionName !== "users") {
    e.next();
    return;
  }

  const actorId = e.auth.id;
  const record = e.record;

  const isOwnerMember = (txApp, ownerId) => {
    if (!ownerId) return false;
    let team;
    try {
      team = txApp.findRecordById("teams", ownerId);
    } catch (err) {
      return false;
    }
    const members = team.getStringSlice("members") || [];
    for (const memberId of members) {
      if (memberId === actorId) return true;
    }
    return false;
  };

  const dayFromDateField = (value) => {
    const text = String(value || "");
    const parsed = calendar.parseValidDay(text);
    if (parsed) return parsed;
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(text);
    return match && calendar.isValidDay(match[1]) ? match[1] : "";
  };

  const validateEventLink = (txApp, eventId, today) => {
    let event;
    try {
      event = txApp.findRecordById("events", eventId);
    } catch (err) {
      return { ok: false, forbidden: false, message: "Événement introuvable." };
    }
    const status = event.getString("status") || "";
    if (status === "canceled" || status === "archive") {
      return {
        ok: false,
        forbidden: false,
        message: "Événement non réservable.",
      };
    }
    const endDay = dayFromDateField(event.getString("dateEnd"));
    if (endDay && endDay < today) {
      return { ok: false, forbidden: false, message: "Événement passé." };
    }
    const teamIds = event.getStringSlice("teams") || [];
    const teamsMembers = [];
    for (const teamId of teamIds) {
      try {
        const team = txApp.findRecordById("teams", teamId);
        const members = team.getStringSlice("members") || [];
        for (const memberId of members) teamsMembers.push(memberId);
      } catch (err) {
        // Équipe liée absente : ignorée, le participant peut venir d'ailleurs.
      }
    }
    const eventFact = {
      createdBy: event.getString("createdBy") || "",
      guestUsers: event.getStringSlice("guestUsers") || [],
      teamsMembers: teamsMembers,
    };
    if (!participant.isEventParticipant(eventFact, actorId)) {
      return {
        ok: false,
        forbidden: true,
        message: "Vous ne participez pas à cet événement.",
      };
    }
    return { ok: true };
  };

  const toRawRow = (rowRecord) => ({
    id: rowRecord.id,
    eventId: rowRecord.getString("eventId") || "",
    name: rowRecord.getString("name") || "",
    quantity: rowRecord.getFloat("quantity"),
    status: rowRecord.getString("status") || "",
    groupId: rowRecord.getString("groupId") || "",
    loanId: rowRecord.getString("loanId") || "",
    sourceMaterielId: rowRecord.getString("sourceMaterielId") || "",
  });

  const loadEventRows = (txApp, eventId) =>
    txApp.findAllRecords("event_materiel", $dbx.hashExp({ eventId: eventId }));

  const loadLoanRows = (txApp, loanId) =>
    txApp.findRecordsByFilter(
      "event_materiel",
      "loanId = {:loanId}",
      "",
      999,
      0,
      { loanId: loanId },
    );

  const applyPlan = (txApp, plan) => {
    const collection = txApp.findCollectionByNameOrId("event_materiel");
    const creates = plan.creates.map((create) => ({ ...create }));
    // D5 : un header auto-créé partagé par un autre prêt reste dans son
    // événement avec son id dérivé d'origine ; un changement d'événement du
    // prêt créateur réutilise sinon le même id dérivé dans l'événement cible.
    // En cas de collision constatée, l'id du header (et le groupId de ses
    // allocations dans le plan) est re-dérivé avec l'événement cible.
    const takenIds = {};
    for (const create of creates) {
      if (!create.id) continue;
      let collision = Boolean(takenIds[create.id]);
      if (!collision) {
        try {
          txApp.findRecordById("event_materiel", create.id);
          collision = true;
        } catch (err) {
          collision = false;
        }
      }
      if (!collision) {
        takenIds[create.id] = true;
        continue;
      }
      const oldId = create.id;
      const baseKey = create.groupId
        ? "loan-allocation:" +
          String(create.loanId || "") +
          ":" +
          String(create.sourceMaterielId || "")
        : "loan-header:" +
          String(create.loanId || "") +
          ":" +
          String(create.name || "")
            .toLowerCase()
            .trim();
      const eventId = String(create.eventId || "");
      let candidate = "";
      let attempt = 0;
      let candidateTaken = true;
      while (candidateTaken && attempt <= 50) {
        candidate = projection.derivePbId(
          baseKey + ":" + eventId + (attempt > 0 ? ":" + attempt : ""),
        );
        candidateTaken = Boolean(takenIds[candidate]);
        if (!candidateTaken) {
          try {
            txApp.findRecordById("event_materiel", candidate);
            candidateTaken = true;
          } catch (err) {
            candidateTaken = false;
          }
        }
        attempt++;
      }
      create.id = candidate;
      takenIds[candidate] = true;
      for (const other of creates) {
        if (other.groupId === oldId) other.groupId = candidate;
      }
    }
    for (const create of creates) {
      const rowRecord = new Record(collection);
      for (const key of Object.keys(create)) {
        const value = create[key];
        if (value === null || value === undefined) continue;
        rowRecord.set(key, value);
      }
      txApp.save(rowRecord);
    }
    for (const update of plan.updates) {
      const rowRecord = txApp.findRecordById("event_materiel", update.id);
      for (const key of Object.keys(update.fields)) {
        rowRecord.set(key, update.fields[key]);
      }
      txApp.save(rowRecord);
    }
    for (const deleteId of plan.deleteIds) {
      const rowRecord = txApp.findRecordById("event_materiel", deleteId);
      txApp.delete(rowRecord);
    }
  };

  const removeProjection = (txApp, loanId) => {
    const loanRowRecords = loadLoanRows(txApp, loanId);
    const touchedEventIds = [];
    for (const rowRecord of loanRowRecords) {
      const eventId = rowRecord.getString("eventId") || "";
      if (eventId && touchedEventIds.indexOf(eventId) === -1) {
        touchedEventIds.push(eventId);
      }
    }
    const rows = [];
    for (const eventId of touchedEventIds) {
      for (const rowRecord of loadEventRows(txApp, eventId)) {
        rows.push(toRawRow(rowRecord));
      }
    }
    const plan = projection.planProjection({
      mode: "remove",
      rows: rows,
      loanIds: [loanId],
    });
    applyPlan(txApp, plan);
  };

  const projectLoan = (txApp, fresh, previousEventId) => {
    const loanId = fresh.id;
    const finalEventId = fresh.getString("eventId") || "";
    if (!finalEventId) {
      const existingLoanRows = loadLoanRows(txApp, loanId);
      if (previousEventId || existingLoanRows.length > 0) {
        removeProjection(txApp, loanId);
      }
      return;
    }

    if (previousEventId && previousEventId !== finalEventId) {
      removeProjection(txApp, loanId);
    }

    let targetEvent = null;
    try {
      targetEvent = txApp.findRecordById("events", finalEventId);
    } catch (err) {
      targetEvent = null;
    }
    if (!targetEvent) return;

    const rows = loadEventRows(txApp, finalEventId).map(toRawRow);
    const ownerId = fresh.getString("ownerId") || "";
    const materialRecords = ownerId
      ? txApp.findRecordsByFilter(
          "materiel",
          "teamId = {:teamId}",
          "",
          999,
          0,
          { teamId: ownerId },
        )
      : [];
    const catalogue = materialRecords.map((material) => ({
      id: material.id,
      name: material.getString("name") || "",
      type: material.getString("type") || "",
      location: material.getString("location") || "",
      quantity: material.getFloat("quantity"),
      repairQuantity: material.getFloat("repairQuantity"),
    }));
    const plan = projection.planProjection({
      mode: "upsert",
      loan: {
        id: loanId,
        status: fresh.getString("status") || "",
        eventId: finalEventId,
        eventName: targetEvent.getString("name") || "",
        ownerName: fresh.getString("ownerName") || "",
        responsibleName: fresh.getString("responsibleName") || "",
      },
      actorId: actorId,
      materiels: jsonField.readJsonArrayField(fresh, "materiels"),
      catalogue: catalogue,
      rows: rows,
    });
    applyPlan(txApp, plan);
  };

  e.app.runInTransaction(function (txApp) {
    e.app = txApp;

    const loanId = record.id;
    let stored = null;
    try {
      stored = txApp.findRecordById("materiel_loan", loanId);
    } catch (err) {
      stored = null;
    }
    if (!stored) {
      e.next();
      return;
    }

    const ownerId = stored.getString("ownerId") || "";
    if (!isOwnerMember(txApp, ownerId)) {
      e.next();
      return;
    }

    const previousEventId = stored.getString("eventId") || "";
    const submittedEventId = record.getString("eventId") || "";
    if (submittedEventId && submittedEventId !== previousEventId) {
      const today = new Date().toISOString().slice(0, 10);
      const check = validateEventLink(txApp, submittedEventId, today);
      if (!check.ok) {
        console.log(
          "Materiel loan projection refused",
          "reason=event-link",
          "userId=" + actorId,
          "eventId=" + submittedEventId,
          "message=" + check.message,
        );
        if (check.forbidden) throw new ForbiddenError(check.message);
        throw new BadRequestError(check.message);
      }
    }

    e.next();

    let fresh = null;
    try {
      fresh = txApp.findRecordById("materiel_loan", loanId);
    } catch (err) {
      fresh = null;
    }
    if (!fresh) return;

    projectLoan(txApp, fresh, previousEventId);
  });
}, "materiel_loan");

onRecordDeleteRequest(function (e) {
  const projection = require(__hooks + "/lib/event-materiel-projection.js");

  if (e.hasSuperuserAuth() || !e.auth || !e.auth.id) {
    e.next();
    return;
  }

  let authCollectionName = "";
  try {
    authCollectionName = e.auth.collection().name;
  } catch (err) {
    authCollectionName = "";
  }
  if (authCollectionName !== "users") {
    e.next();
    return;
  }

  const actorId = e.auth.id;
  const record = e.record;

  const isOwnerMember = (txApp, ownerId) => {
    if (!ownerId) return false;
    let team;
    try {
      team = txApp.findRecordById("teams", ownerId);
    } catch (err) {
      return false;
    }
    const members = team.getStringSlice("members") || [];
    for (const memberId of members) {
      if (memberId === actorId) return true;
    }
    return false;
  };

  const toRawRow = (rowRecord) => ({
    id: rowRecord.id,
    eventId: rowRecord.getString("eventId") || "",
    name: rowRecord.getString("name") || "",
    quantity: rowRecord.getFloat("quantity"),
    status: rowRecord.getString("status") || "",
    groupId: rowRecord.getString("groupId") || "",
    loanId: rowRecord.getString("loanId") || "",
    sourceMaterielId: rowRecord.getString("sourceMaterielId") || "",
  });

  const loadEventRows = (txApp, eventId) =>
    txApp.findAllRecords("event_materiel", $dbx.hashExp({ eventId: eventId }));

  const applyPlan = (txApp, plan) => {
    for (const deleteId of plan.deleteIds) {
      const rowRecord = txApp.findRecordById("event_materiel", deleteId);
      txApp.delete(rowRecord);
    }
  };

  e.app.runInTransaction(function (txApp) {
    e.app = txApp;

    let stored = null;
    try {
      stored = txApp.findRecordById("materiel_loan", record.id);
    } catch (err) {
      stored = null;
    }
    const source = stored || record;
    const ownerId = source.getString("ownerId") || "";
    if (!isOwnerMember(txApp, ownerId)) {
      e.next();
      return;
    }

    const loanId = record.id;
    const loanRowRecords = txApp.findRecordsByFilter(
      "event_materiel",
      "loanId = {:loanId}",
      "",
      999,
      0,
      { loanId: loanId },
    );
    const touchedEventIds = [];
    for (const rowRecord of loanRowRecords) {
      const eventId = rowRecord.getString("eventId") || "";
      if (eventId && touchedEventIds.indexOf(eventId) === -1) {
        touchedEventIds.push(eventId);
      }
    }
    const rows = [];
    for (const eventId of touchedEventIds) {
      for (const rowRecord of loadEventRows(txApp, eventId)) {
        rows.push(toRawRow(rowRecord));
      }
    }
    const plan = projection.planProjection({
      mode: "remove",
      rows: rows,
      loanIds: [loanId],
    });
    applyPlan(txApp, plan);

    e.next();
  });
}, "materiel_loan");

/**
 * Sonde 04 — lien emprunteur → événement sur les routes de création et
 * d'édition (`POST /api/collections/materiel_loan/records` par un emprunteur,
 * `POST /api/enka/borrower-loan-update`) contre une instance PocketBase
 * jetable (harnais partagé `probe-borrower-harness.ts`).
 *
 * Vérifie le branchement réel :
 *   - création emprunteur avec `eventId` où il est participant :
 *     prêt créé, `eventName` forcé serveur (valeur client ignorée),
 *     projection `event_materiel` créée (`asked` → allocation `to_check`) ;
 *   - création avec événement sans participation / `canceled` / `archive` /
 *     passé :
 *     refusée sans aucune écriture ; création sans `eventId` : `eventName`
 *     vide, aucune projection ;
 *   - édition : `eventId` changé vers un événement où l'appelant participe
 *     (`clientToday` résolu) →
 *     projection déplacée A→B (A retiré, B projeté) ; `eventId` inchangé avec
 *     d'autres champs modifiés → accepté sans revalidation ; changement hors
 *     fenêtre `canEditEvent` → refusé ; détachement (`eventId` vide) →
 *     projection retirée ; changement vers événement sans participation / passé
 *     refusé ; la réponse
 *     `borrower-loan-update` porte `eventId` et `eventName` ;
 *   - cycle de vie : acceptation par l'équipe (prêt `accepted`) → allocation
 *     `confirmed` ; retour (`borrower-loan-return`) → projection conservée
 *     `confirmed` avec `materiels` (`lost`/`broken`) ; annulation
 *     (`borrower-loan-cancel`) → projection retirée (allocation et header
 *     auto-créé, aucune orpheline) ; révocation (`borrower-revoke`) → prêts
 *     `asked` annulés, projection retirée pour chacun ;
 *   - `borrower-space` `active` : `events` présent (participant, non
 *     `canceled`/`archive` et non passés ; passés, `canceled`, `archive`,
 *     sans participation absents), `loans`
 *     portant `eventId`/`eventName` ; `revoked` : pas de clé `events`, `loans`
 *     portant `eventId`/`eventName` ;
 *   - superuser : routes inchangées (auth hors `users` non atteignable sur ce
 *     schéma, seule collection d'auth `users` + `_superusers`).
 *
 * Rejouable : `bun run scripts_dev/probe-borrower-loan-event-link.ts`
 * (instance jetable sur port 18099, supprimée en sortie).
 */

import {
  check,
  createBorrowerProbe,
  type BorrowerProbeContext,
  type CheckFailure,
} from "./probe-borrower-harness";

function day(offset: number): string {
  const base = new Date();
  base.setUTCHours(0, 0, 0, 0);
  return new Date(base.getTime() + offset * 86400000)
    .toISOString()
    .slice(0, 10);
}

function sortRows(rows: any[]): any[] {
  return rows.slice().sort((a, b) => {
    const left = String(a?.id ?? "");
    const right = String(b?.id ?? "");
    return left < right ? -1 : left > right ? 1 : 0;
  });
}

function messageOf(response: { json?: any }): string {
  return String(response.json?.message ?? "");
}

function keysOf(value: unknown): string {
  return JSON.stringify(
    Object.keys((value ?? {}) as Record<string, unknown>).sort(),
  );
}

function jsonArray(value: unknown): any[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string" && value) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

const EVENT_KEYS = keysOf({
  id: "",
  name: "",
  dateStart: "",
  dateEnd: "",
});

async function main(): Promise<void> {
  const failures: CheckFailure[] = [];
  const suffix = Date.now().toString(36);
  const ctx: BorrowerProbeContext = await createBorrowerProbe({ suffix });
  const { actors, adminToken } = ctx;
  const today = day(0);

  const createEvent = (input: {
    name: string;
    createdBy: string;
    status?: string;
    teams?: string[];
    guestUsers?: string[];
    dateStart?: string;
    dateEnd?: string;
  }) =>
    ctx.fixture("events", {
      name: input.name,
      createdBy: input.createdBy,
      status: input.status ?? "confirmed",
      teams: input.teams ?? [],
      guestUsers: input.guestUsers ?? [],
      dateStart: input.dateStart ?? day(0),
      dateEnd: input.dateEnd ?? day(5),
    });

  const rowsByLoan = async (loanId: string) => {
    const res = await ctx.listRecords("event_materiel", {
      filter: `loanId='${loanId}'`,
      perPage: 500,
      token: adminToken,
    });
    return sortRows(Array.isArray(res.json?.items) ? res.json.items : []);
  };

  const rowsByLoanInEvent = async (loanId: string, eventId: string) => {
    const res = await ctx.listRecords("event_materiel", {
      filter: `loanId='${loanId}' && eventId='${eventId}'`,
      perPage: 500,
      token: adminToken,
    });
    return sortRows(Array.isArray(res.json?.items) ? res.json.items : []);
  };

  const rowsByEvent = async (eventId: string) => {
    const res = await ctx.listRecords("event_materiel", {
      filter: `eventId='${eventId}'`,
      perPage: 500,
      token: adminToken,
    });
    return sortRows(Array.isArray(res.json?.items) ? res.json.items : []);
  };

  const adminLoan = async (loanId: string) => {
    const res = await ctx.getRecord("materiel_loan", loanId, adminToken);
    return res.json as Record<string, any>;
  };

  const loansForTeam = async (teamId: string) => {
    const res = await ctx.listRecords("materiel_loan", {
      filter: `ownerId='${teamId}'`,
      perPage: 500,
      token: adminToken,
    });
    return Array.isArray(res.json?.items) ? res.json.items : [];
  };

  const patchEvent = (eventId: string, body: Record<string, unknown>) =>
    ctx.request(`/api/collections/events/records/${eventId}`, {
      method: "PATCH",
      token: adminToken,
      json: body,
    });

  const patchLoan = (
    loanId: string,
    body: Record<string, unknown>,
    token = actors.owner.token,
  ) =>
    ctx.request(`/api/collections/materiel_loan/records/${loanId}`, {
      method: "PATCH",
      token,
      json: body,
    });

  const callCancel = (body: Record<string, unknown>) =>
    ctx.request("/api/enka/borrower-loan-cancel", {
      method: "POST",
      token: actors.borrower.token,
      json: { clientToday: today, ...body },
    });

  const callReturn = (body: Record<string, unknown>) =>
    ctx.request("/api/enka/borrower-loan-return", {
      method: "POST",
      token: actors.borrower.token,
      json: { clientToday: today, ...body },
    });

  const callRevoke = (body: Record<string, unknown>, token: string) =>
    ctx.request("/api/enka/borrower-revoke", {
      method: "POST",
      token,
      json: body,
    });

  try {
    // --- Équipe, matériel, ligne emprunteur et événements dédiés ---------
    const teamLink = await ctx.createTeam({
      name: `Equipe lien ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id],
    });
    const borrowerLine = await ctx.createBorrowerLine({
      team: teamLink.id,
      user: actors.borrower.id,
      status: "active",
      source: "link",
    });
    await ctx.createBorrowerSettings({
      team: teamLink.id,
      allowBorrowerReturn: true,
    });
    const callSpace = (body: Record<string, unknown> = {}, token?: string) =>
      ctx.request("/api/enka/borrower-space", {
        method: "POST",
        token: token ?? actors.borrower.token,
        json: { clientToday: today, teamId: teamLink.id, ...body },
      });
    const matLink = await ctx.createMateriel({
      name: `Ballon lien ${suffix}`,
      teamId: teamLink.id,
      quantity: 5,
      repairQuantity: 0,
    });
    const eventTeam = await ctx.createTeam({
      name: `Equipe evenement ${suffix}`,
      owners: [actors.borrower.id],
      members: [actors.borrower.id],
    });

    const eventParticipant = await createEvent({
      name: `Evenement participant ${suffix}`,
      createdBy: actors.owner.id,
      status: "confirmed",
      guestUsers: [actors.borrower.id],
      dateStart: day(0),
      dateEnd: day(5),
    });
    const eventParticipantTeams = await createEvent({
      name: `Evenement participant equipes ${suffix}`,
      createdBy: actors.owner.id,
      status: "proposition",
      teams: [eventTeam.id],
      dateStart: day(1),
      dateEnd: day(6),
    });
    const eventNonParticipant = await createEvent({
      name: `Evenement sans participant ${suffix}`,
      createdBy: actors.owner.id,
      status: "confirmed",
      dateStart: day(0),
      dateEnd: day(5),
    });
    const eventCanceled = await createEvent({
      name: `Evenement annule ${suffix}`,
      createdBy: actors.owner.id,
      status: "canceled",
      guestUsers: [actors.borrower.id],
      dateStart: day(0),
      dateEnd: day(5),
    });
    const eventArchive = await createEvent({
      name: `Evenement archive ${suffix}`,
      createdBy: actors.owner.id,
      status: "archive",
      guestUsers: [actors.borrower.id],
      dateStart: day(0),
      dateEnd: day(5),
    });
    const eventPast = await createEvent({
      name: `Evenement passe ${suffix}`,
      createdBy: actors.owner.id,
      status: "confirmed",
      guestUsers: [actors.borrower.id],
      dateStart: day(-5),
      dateEnd: day(-1),
    });

    const loanPayload = (overrides: Record<string, unknown> = {}) => ({
      ownerId: teamLink.id,
      status: "asked",
      startDate: day(2),
      endDate: day(4),
      materiels: [
        {
          materielId: matLink.id,
          materielName: "Faux nom client",
          quantity: 2,
        },
      ],
      notes: "",
      ...overrides,
    });
    const createAsBorrower = (overrides: Record<string, unknown> = {}) =>
      ctx.request("/api/collections/materiel_loan/records", {
        method: "POST",
        token: actors.borrower.token,
        json: loanPayload(overrides),
      });
    const callUpdate = (
      body: Record<string, unknown>,
      token = actors.borrower.token,
    ) =>
      ctx.request("/api/enka/borrower-loan-update", {
        method: "POST",
        token,
        json: { clientToday: today, ...body },
      });
    const makeAdminLoan = (overrides: Record<string, unknown> = {}) =>
      ctx.createLoan({
        ownerId: teamLink.id,
        ownerName: teamLink.name,
        borrowerUser: actors.borrower.id,
        responsibleId: actors.borrower.id,
        responsibleName: actors.borrower.name,
        createdBy: actors.borrower.id,
        status: "asked",
        startDate: day(2),
        endDate: day(4),
        materiels: [
          {
            materielId: matLink.id,
            materielName: matLink.name,
            quantity: 1,
          },
        ],
        notes: "",
        modifications: [],
        ...overrides,
      });

    // =====================================================================
    // 1. Création avec eventId où l'appelant participe : eventName forcé serveur + projection
    // =====================================================================
    const createParticipantRes = await createAsBorrower({
      eventId: eventParticipant.id,
      eventName: "Nom client piege",
      notes: "creation-p1",
    });
    const loan1 = (createParticipantRes.json ?? {}) as Record<string, any>;
    const loan1Stored = loan1.id ? await adminLoan(loan1.id) : null;
    const loan1Rows = loan1.id ? await rowsByLoan(loan1.id) : [];
    const loan1Alloc = loan1Rows.find((row) => row.groupId);
    const loan1Header = loan1Rows.find((row) => !row.groupId);
    check(
      failures,
      "creation-p1-eventname-serveur-projection-to_check",
      (createParticipantRes.status === 200 ||
        createParticipantRes.status === 201) &&
        !!loan1.id &&
        loan1Stored?.status === "asked" &&
        loan1Stored?.eventId === eventParticipant.id &&
        loan1Stored?.eventName === eventParticipant.name &&
        loan1Stored?.eventName !== "Nom client piege" &&
        loan1Rows.length === 2 &&
        !!loan1Header &&
        loan1Header.loanId === loan1.id &&
        loan1Header.eventId === eventParticipant.id &&
        loan1Header.name === matLink.name &&
        loan1Header.status === "to_find" &&
        !!loan1Alloc &&
        loan1Alloc.loanId === loan1.id &&
        loan1Alloc.eventId === eventParticipant.id &&
        loan1Alloc.groupId === loan1Header.id &&
        loan1Alloc.sourceMaterielId === matLink.id &&
        loan1Alloc.name === matLink.name &&
        loan1Alloc.type === "other" &&
        loan1Alloc.quantity === 2 &&
        loan1Alloc.status === "to_check" &&
        loan1Alloc.who === actors.borrower.name &&
        loan1Alloc.fromTeamName === teamLink.name &&
        loan1Alloc.createdBy === actors.borrower.id,
      `→ ${createParticipantRes.status}:${messageOf(createParticipantRes)} eventId=${loan1Stored?.eventId} eventName=${loan1Stored?.eventName} rows=${loan1Rows.length} alloc=${loan1Alloc?.status}/${loan1Alloc?.quantity}/${loan1Alloc?.name} header=${loan1Header?.status}/${loan1Header?.loanId}`,
    );

    // =====================================================================
    // 2. Création sans eventId : eventName vide, aucune projection
    // =====================================================================
    const createNoEventRes = await createAsBorrower({
      notes: "creation-sans-evenement",
      eventName: "Nom client piege",
    });
    const loanNoEvent = (createNoEventRes.json ?? {}) as Record<string, any>;
    const loanNoEventStored = loanNoEvent.id
      ? await adminLoan(loanNoEvent.id)
      : null;
    const loanNoEventRows = loanNoEvent.id
      ? await rowsByLoan(loanNoEvent.id)
      : [];
    check(
      failures,
      "creation-sans-eventid-eventname-vide-sans-projection",
      (createNoEventRes.status === 200 || createNoEventRes.status === 201) &&
        !!loanNoEvent.id &&
        loanNoEventStored?.eventId === "" &&
        loanNoEventStored?.eventName === "" &&
        loanNoEventRows.length === 0,
      `→ ${createNoEventRes.status}:${messageOf(createNoEventRes)} eventId=${loanNoEventStored?.eventId} eventName=${loanNoEventStored?.eventName} rows=${loanNoEventRows.length}`,
    );

    // =====================================================================
    // 3. Créations refusées : sans participation, canceled, archive, passé (zéro écriture)
    // =====================================================================
    const loansBeforeInvalid = (await loansForTeam(teamLink.id)).length;
    const rowsBeforeInvalid = (
      await ctx.listRecords("event_materiel", {
        perPage: 500,
        token: adminToken,
      })
    ).json?.items?.length;
    const createNonParticipant = await createAsBorrower({
      eventId: eventNonParticipant.id,
      notes: "creation-non-p1",
    });
    const createCanceled = await createAsBorrower({
      eventId: eventCanceled.id,
      notes: "creation-canceled",
    });
    const createArchive = await createAsBorrower({
      eventId: eventArchive.id,
      notes: "creation-archive",
    });
    const createPast = await createAsBorrower({
      eventId: eventPast.id,
      notes: "creation-past",
    });
    const loansAfterInvalid = (await loansForTeam(teamLink.id)).length;
    const rowsAfterInvalid = (
      await ctx.listRecords("event_materiel", {
        perPage: 500,
        token: adminToken,
      })
    ).json?.items?.length;
    check(
      failures,
      "creation-refus-non-p1-canceled-archive-passe-sans-ecriture",
      createNonParticipant.status === 403 &&
        messageOf(createNonParticipant) ===
          "Vous ne participez pas à cet événement." &&
        createCanceled.status === 400 &&
        messageOf(createCanceled) === "Événement non réservable." &&
        createArchive.status === 400 &&
        messageOf(createArchive) === "Événement non réservable." &&
        createPast.status === 400 &&
        messageOf(createPast) === "Événement passé." &&
        loansAfterInvalid === loansBeforeInvalid &&
        rowsAfterInvalid === rowsBeforeInvalid,
      `nonParticipant=${createNonParticipant.status}:${messageOf(createNonParticipant)}, annulé=${createCanceled.status}:${messageOf(createCanceled)}, archivé=${createArchive.status}:${messageOf(createArchive)}, passé=${createPast.status}:${messageOf(createPast)}, prets=${loansBeforeInvalid}→${loansAfterInvalid}, event_materiel=${rowsBeforeInvalid}→${rowsAfterInvalid}`,
    );

    // =====================================================================
    // 4. Édition : changement A→B (participant) → A retiré, B projeté, réponse porteur
    // =====================================================================
    const aToBRes = await callUpdate({
      loanId: loan1.id,
      entryId: "probe-a-vers-b-01",
      eventId: eventParticipantTeams.id,
    });
    const loan1AfterMove = await adminLoan(loan1.id);
    const rowsA = await rowsByLoanInEvent(loan1.id, eventParticipant.id);
    const rowsB = await rowsByLoanInEvent(loan1.id, eventParticipantTeams.id);
    const allocB = rowsB.find((row) => row.groupId);
    const headerB = rowsB.find((row) => !row.groupId);
    check(
      failures,
      "edition-changement-a-vers-b-projection-deplacee-reponse-evenement",
      aToBRes.status === 200 &&
        aToBRes.json?.eventId === eventParticipantTeams.id &&
        aToBRes.json?.eventName === eventParticipantTeams.name &&
        loan1AfterMove.eventId === eventParticipantTeams.id &&
        loan1AfterMove.eventName === eventParticipantTeams.name &&
        rowsA.length === 0 &&
        rowsB.length === 2 &&
        !!allocB &&
        allocB.eventId === eventParticipantTeams.id &&
        allocB.status === "to_check" &&
        allocB.quantity === 2 &&
        allocB.sourceMaterielId === matLink.id &&
        !!headerB &&
        headerB.eventId === eventParticipantTeams.id &&
        headerB.loanId === loan1.id &&
        (await rowsByLoan(loan1.id)).length === 2,
      `→ ${aToBRes.status}:${messageOf(aToBRes)} response=${aToBRes.json?.eventId}/${aToBRes.json?.eventName} stored=${loan1AfterMove.eventId}/${loan1AfterMove.eventName} rowsA=${rowsA.length} rowsB=${rowsB.length} allocB=${allocB?.status}/${allocB?.quantity} total=${(await rowsByLoan(loan1.id)).length}`,
    );

    // =====================================================================
    // 5. eventId inchangé + autres champs modifiés : accepté sans revalidation
    // =====================================================================
    const archiveB = await patchEvent(eventParticipantTeams.id, {
      status: "archive",
    });
    const unchangedRes = await callUpdate({
      loanId: loan1.id,
      entryId: "probe-inchange-01",
      eventId: eventParticipantTeams.id,
      notes: "notes-evenement-archive",
    });
    const loan1AfterUnchanged = await adminLoan(loan1.id);
    const rowsBAfterUnchanged = await rowsByLoanInEvent(
      loan1.id,
      eventParticipantTeams.id,
    );
    check(
      failures,
      "edition-eventid-inchange-accepte-sans-revalidation",
      archiveB.status === 200 &&
        unchangedRes.status === 200 &&
        unchangedRes.json?.eventId === eventParticipantTeams.id &&
        unchangedRes.json?.eventName === eventParticipantTeams.name &&
        unchangedRes.json?.notes === "notes-evenement-archive" &&
        loan1AfterUnchanged.eventId === eventParticipantTeams.id &&
        loan1AfterUnchanged.eventName === eventParticipantTeams.name &&
        loan1AfterUnchanged.notes === "notes-evenement-archive" &&
        rowsBAfterUnchanged.length === 2,
      `archive=${archiveB.status}, update=${unchangedRes.status}:${messageOf(unchangedRes)} response=${unchangedRes.json?.eventId}/${unchangedRes.json?.eventName}/${unchangedRes.json?.notes} stored=${loan1AfterUnchanged.eventId}/${loan1AfterUnchanged.eventName}/${loan1AfterUnchanged.notes} rowsB=${rowsBAfterUnchanged.length}`,
    );

    // =====================================================================
    // 6. Changement d'eventId vers événement sans participation / passé : refusé sans écriture
    // =====================================================================
    const changeNonParticipant = await callUpdate({
      loanId: loanNoEvent.id,
      entryId: "probe-changement-non-p1",
      eventId: eventNonParticipant.id,
    });
    const changePast = await callUpdate({
      loanId: loanNoEvent.id,
      entryId: "probe-changement-passe",
      eventId: eventPast.id,
    });
    const loanNoEventAfterRefus = await adminLoan(loanNoEvent.id);
    check(
      failures,
      "edition-changement-refus-non-p1-passe-sans-ecriture",
      changeNonParticipant.status === 403 &&
        messageOf(changeNonParticipant) ===
          "Vous ne participez pas à cet événement." &&
        changePast.status === 400 &&
        messageOf(changePast) === "Événement passé." &&
        loanNoEventAfterRefus.eventId === "" &&
        loanNoEventAfterRefus.eventName === "" &&
        (await rowsByLoan(loanNoEvent.id)).length === 0,
      `nonParticipant=${changeNonParticipant.status}:${messageOf(changeNonParticipant)}, passé=${changePast.status}:${messageOf(changePast)}, stored=${loanNoEventAfterRefus.eventId}/${loanNoEventAfterRefus.eventName}, rows=${(await rowsByLoan(loanNoEvent.id)).length}`,
    );

    // =====================================================================
    // 7. Changement hors fenêtre canEditEvent (accepted commencé) : refusé
    // =====================================================================
    const startedLoan = await makeAdminLoan({
      status: "accepted",
      startDate: day(-1),
      endDate: day(2),
      notes: "pret-commence",
    });
    const outOfWindowRes = await callUpdate({
      loanId: startedLoan.id,
      entryId: "probe-hors-fenetre-01",
      eventId: eventParticipant.id,
    });
    const startedLoanAfter = await adminLoan(startedLoan.id);
    check(
      failures,
      "edition-changement-hors-fenetre-canEditEvent-refuse",
      outOfWindowRes.status === 400 &&
        messageOf(outOfWindowRes).includes("eventId") &&
        startedLoanAfter.eventId === "" &&
        startedLoanAfter.eventName === "" &&
        (await rowsByLoan(startedLoan.id)).length === 0,
      `→ ${outOfWindowRes.status}:${messageOf(outOfWindowRes)} stored=${startedLoanAfter.eventId}/${startedLoanAfter.eventName} rows=${(await rowsByLoan(startedLoan.id)).length}`,
    );

    // =====================================================================
    // 8. Détachement (eventId vide) : projection retirée, réponse vidée
    // =====================================================================
    const detachRes = await callUpdate({
      loanId: loan1.id,
      entryId: "probe-detachement-01",
      eventId: "",
    });
    const loan1AfterDetach = await adminLoan(loan1.id);
    const loan1RowsAfterDetach = await rowsByLoan(loan1.id);
    check(
      failures,
      "edition-detachement-projection-retiree",
      detachRes.status === 200 &&
        detachRes.json?.eventId === "" &&
        detachRes.json?.eventName === "" &&
        loan1AfterDetach.eventId === "" &&
        loan1AfterDetach.eventName === "" &&
        loan1RowsAfterDetach.length === 0 &&
        (await rowsByEvent(eventParticipantTeams.id)).filter(
          (row) => row.loanId === loan1.id,
        ).length === 0,
      `→ ${detachRes.status}:${messageOf(detachRes)} response=${detachRes.json?.eventId}/${detachRes.json?.eventName} stored=${loan1AfterDetach.eventId}/${loan1AfterDetach.eventName} rows=${loan1RowsAfterDetach.length}`,
    );

    // =====================================================================
    // 9. Cycle de vie — acceptation par l'équipe : to_check → confirmed
    // =====================================================================
    const eventLife = await createEvent({
      name: `Evenement cycle ${suffix}`,
      createdBy: actors.owner.id,
      status: "confirmed",
      guestUsers: [actors.borrower.id],
      dateStart: day(0),
      dateEnd: day(5),
    });
    const eventLifeTeams = await createEvent({
      name: `Evenement cycle equipes ${suffix}`,
      createdBy: actors.owner.id,
      status: "proposition",
      teams: [eventTeam.id],
      dateStart: day(1),
      dateEnd: day(6),
    });

    const cycleCreateRes = await createAsBorrower({
      eventId: eventLife.id,
      notes: "cycle-acceptation",
      materiels: [
        { materielId: matLink.id, materielName: "Faux", quantity: 2 },
      ],
    });
    const cycleLoan = (cycleCreateRes.json ?? {}) as Record<string, any>;
    const cycleRowsBefore = cycleLoan.id
      ? await rowsByLoanInEvent(cycleLoan.id, eventLife.id)
      : [];
    const cycleAllocBefore = cycleRowsBefore.find((row) => row.groupId);
    const acceptRes = cycleLoan.id
      ? await patchLoan(cycleLoan.id, { status: "accepted" })
      : null;
    const cycleStored = cycleLoan.id ? await adminLoan(cycleLoan.id) : null;
    const cycleRowsAfter = cycleLoan.id
      ? await rowsByLoanInEvent(cycleLoan.id, eventLife.id)
      : [];
    const cycleAllocAfter = cycleRowsAfter.find((row) => row.groupId);
    const cycleHeaderAfter = cycleRowsAfter.find((row) => !row.groupId);
    check(
      failures,
      "cycle-acceptation-allocation-confirmee",
      (cycleCreateRes.status === 200 || cycleCreateRes.status === 201) &&
        !!cycleLoan.id &&
        cycleRowsBefore.length === 2 &&
        cycleAllocBefore?.status === "to_check" &&
        !!acceptRes &&
        acceptRes.status === 200 &&
        cycleStored?.status === "accepted" &&
        cycleRowsAfter.length === 2 &&
        cycleAllocAfter?.status === "confirmed" &&
        cycleAllocAfter?.quantity === 2 &&
        cycleAllocAfter?.eventId === eventLife.id &&
        cycleHeaderAfter?.loanId === cycleLoan.id &&
        cycleHeaderAfter?.eventId === eventLife.id,
      `→ create=${cycleCreateRes.status}:${messageOf(cycleCreateRes)} avant=${cycleRowsBefore.length}/${cycleAllocBefore?.status} accept=${acceptRes?.status}:${acceptRes ? messageOf(acceptRes) : "n/a"} stocke=${cycleStored?.status} apres=${cycleRowsAfter.length}/${cycleAllocAfter?.status}/${cycleAllocAfter?.quantity} header=${cycleHeaderAfter?.loanId}`,
    );

    // =====================================================================
    // 10. Cycle de vie — retour : projection conservée confirmed, materiels
    //     avec lost/broken
    // =====================================================================
    const cycleReturnRes = cycleLoan.id
      ? await callReturn({
          loanId: cycleLoan.id,
          entryId: "cycle-retour-0001",
          return: [
            { materielId: matLink.id, lostQuantity: 1, brokenQuantity: 0 },
          ],
          returnNotes: "Retour cycle",
        })
      : null;
    const cycleAfterReturn = cycleLoan.id
      ? await adminLoan(cycleLoan.id)
      : null;
    const cycleRowsAfterReturn = cycleLoan.id
      ? await rowsByLoanInEvent(cycleLoan.id, eventLife.id)
      : [];
    const cycleAllocReturn = cycleRowsAfterReturn.find((row) => row.groupId);
    const cycleHeaderReturn = cycleRowsAfterReturn.find((row) => !row.groupId);
    const cycleMaterielsAfterReturn = jsonArray(cycleAfterReturn?.materiels);
    const matAfterReturnRes = await ctx.getRecord(
      "materiel",
      matLink.id,
      adminToken,
    );
    const matAfterReturn = (matAfterReturnRes.json ?? {}) as Record<
      string,
      any
    >;
    check(
      failures,
      "cycle-retour-conserve-projection-confirmee",
      cycleReturnRes?.status === 200 &&
        cycleReturnRes.json?.status === "completed" &&
        cycleReturnRes.json?.eventId === eventLife.id &&
        cycleReturnRes.json?.eventName === eventLife.name &&
        cycleAfterReturn?.status === "completed" &&
        cycleAfterReturn?.eventId === eventLife.id &&
        cycleMaterielsAfterReturn.length === 1 &&
        cycleMaterielsAfterReturn[0]?.materielId === matLink.id &&
        cycleMaterielsAfterReturn[0]?.quantity === 2 &&
        cycleMaterielsAfterReturn[0]?.lostQuantity === 1 &&
        cycleMaterielsAfterReturn[0]?.brokenQuantity === 0 &&
        matAfterReturn.quantity === 4 &&
        cycleRowsAfterReturn.length === 2 &&
        cycleAllocReturn?.status === "confirmed" &&
        cycleAllocReturn?.quantity === 2 &&
        cycleAllocReturn?.eventId === eventLife.id &&
        cycleHeaderReturn?.loanId === cycleLoan.id,
      `→ ${cycleReturnRes?.status}:${cycleReturnRes ? messageOf(cycleReturnRes) : "n/a"} reponse=${cycleReturnRes?.json?.status}/${cycleReturnRes?.json?.eventId}/${cycleReturnRes?.json?.eventName} stocke=${cycleAfterReturn?.status}/${cycleAfterReturn?.eventId} mat=${JSON.stringify(cycleMaterielsAfterReturn)} stock=${matAfterReturn.quantity} rows=${cycleRowsAfterReturn.length}/${cycleAllocReturn?.status}/${cycleAllocReturn?.quantity} header=${cycleHeaderReturn?.loanId}`,
    );

    // =====================================================================
    // 11. Cycle de vie — annulation : projection retirée, aucune orpheline
    // =====================================================================
    const cancelCreateRes = await createAsBorrower({
      eventId: eventParticipant.id,
      notes: "cycle-annulation",
      materiels: [
        { materielId: matLink.id, materielName: "Faux", quantity: 1 },
      ],
    });
    const cancelLoan = (cancelCreateRes.json ?? {}) as Record<string, any>;
    const cancelRowsBefore = cancelLoan.id
      ? await rowsByLoanInEvent(cancelLoan.id, eventParticipant.id)
      : [];
    const cancelAllocBefore = cancelRowsBefore.find((row) => row.groupId);
    const cancelRes = cancelLoan.id
      ? await callCancel({
          loanId: cancelLoan.id,
          entryId: "cycle-annulation-0001",
        })
      : null;
    const cancelStored = cancelLoan.id ? await adminLoan(cancelLoan.id) : null;
    const cancelRowsAfter = cancelLoan.id
      ? await rowsByLoan(cancelLoan.id)
      : [];
    const eventParticipantRowsAfterCancel = await rowsByEvent(
      eventParticipant.id,
    );
    check(
      failures,
      "cycle-annulation-retire-projection-sans-orpheline",
      (cancelCreateRes.status === 200 || cancelCreateRes.status === 201) &&
        !!cancelLoan.id &&
        cancelRowsBefore.length === 2 &&
        cancelAllocBefore?.status === "to_check" &&
        !!cancelRes &&
        cancelRes.status === 200 &&
        cancelRes.json?.status === "canceled" &&
        cancelRes.json?.eventId === eventParticipant.id &&
        cancelRes.json?.eventName === eventParticipant.name &&
        cancelStored?.status === "canceled" &&
        cancelRowsAfter.length === 0 &&
        eventParticipantRowsAfterCancel.length === 0,
      `→ create=${cancelCreateRes.status}:${messageOf(cancelCreateRes)} avant=${cancelRowsBefore.length}/${cancelAllocBefore?.status} cancel=${cancelRes?.status}:${cancelRes ? messageOf(cancelRes) : "n/a"} reponse=${cancelRes?.json?.status}/${cancelRes?.json?.eventId}/${cancelRes?.json?.eventName} stocke=${cancelStored?.status} rows=${cancelRowsAfter.length} event=${eventParticipantRowsAfterCancel.length}`,
    );

    // =====================================================================
    // 12. Préparation révocation + espace active : événements à participation filtrés et
    //     prêts porteurs d'eventId/eventName
    // =====================================================================
    const revLoanACreate = await createAsBorrower({
      eventId: eventLife.id,
      notes: "revocation-a",
      materiels: [
        { materielId: matLink.id, materielName: "Faux", quantity: 1 },
      ],
    });
    const revLoanA = (revLoanACreate.json ?? {}) as Record<string, any>;
    const revLoanBCreate = await createAsBorrower({
      eventId: eventParticipant.id,
      notes: "revocation-b",
      materiels: [
        { materielId: matLink.id, materielName: "Faux", quantity: 1 },
      ],
    });
    const revLoanB = (revLoanBCreate.json ?? {}) as Record<string, any>;
    const keptCreateRes = await createAsBorrower({
      eventId: eventLife.id,
      notes: "conserve-apres-revocation",
      materiels: [
        { materielId: matLink.id, materielName: "Faux", quantity: 1 },
      ],
    });
    const keptLoan = (keptCreateRes.json ?? {}) as Record<string, any>;
    const keptAcceptRes = keptLoan.id
      ? await patchLoan(keptLoan.id, { status: "accepted" })
      : null;

    const spaceActiveRes = await callSpace();
    const activeEvents = Array.isArray(spaceActiveRes.json?.events)
      ? (spaceActiveRes.json.events as any[])
      : [];
    const activeEventIds = activeEvents
      .map((event) => String(event?.id ?? ""))
      .sort();
    const expectedEventIds = [
      eventParticipant.id,
      eventLife.id,
      eventLifeTeams.id,
    ].sort();
    const excludedEventIds = [
      eventParticipantTeams.id,
      eventCanceled.id,
      eventArchive.id,
      eventPast.id,
      eventNonParticipant.id,
    ];
    const activeLoans = Array.isArray(spaceActiveRes.json?.loans)
      ? (spaceActiveRes.json.loans as any[])
      : [];
    const activeLoanById = (id: string) =>
      activeLoans.find((loan) => loan?.id === id);
    check(
      failures,
      "space-active-events-p1-et-prets-evenement",
      spaceActiveRes.status === 200 &&
        spaceActiveRes.json?.status === "active" &&
        Object.prototype.hasOwnProperty.call(
          spaceActiveRes.json ?? {},
          "events",
        ) &&
        activeEventIds.length === expectedEventIds.length &&
        activeEventIds.every((id, index) => id === expectedEventIds[index]) &&
        activeEvents.every(
          (event) => keysOf(event) === EVENT_KEYS && !!event?.name,
        ) &&
        excludedEventIds.every((id) => !activeEventIds.includes(id)) &&
        activeEvents.find((event) => event.id === eventLife.id)?.name ===
          eventLife.name &&
        !JSON.stringify(activeEvents).includes("teamsMembers") &&
        !JSON.stringify(activeEvents).includes("guestUsers") &&
        activeLoans.length > 0 &&
        activeLoans.every(
          (loan) =>
            Object.prototype.hasOwnProperty.call(loan, "eventId") &&
            Object.prototype.hasOwnProperty.call(loan, "eventName") &&
            typeof loan.eventId === "string" &&
            typeof loan.eventName === "string",
        ) &&
        activeLoanById(cycleLoan.id)?.eventId === eventLife.id &&
        activeLoanById(cycleLoan.id)?.eventName === eventLife.name &&
        activeLoanById(keptLoan.id)?.eventId === eventLife.id &&
        activeLoanById(keptLoan.id)?.eventName === eventLife.name &&
        activeLoanById(loanNoEvent.id)?.eventId === "" &&
        activeLoanById(loanNoEvent.id)?.eventName === "",
      `→ ${spaceActiveRes.status}:${messageOf(spaceActiveRes)} status=${spaceActiveRes.json?.status} events=${JSON.stringify(activeEvents.map((e) => [e.id, e.name]))} attendus=${JSON.stringify(expectedEventIds)} loans=${activeLoans.length} cycle=${activeLoanById(cycleLoan.id)?.eventId}/${activeLoanById(cycleLoan.id)?.eventName} sansEvt=${activeLoanById(loanNoEvent.id)?.eventId}/${activeLoanById(loanNoEvent.id)?.eventName}`,
    );

    // =====================================================================
    // 13. Révocation : prêts asked annulés, projection retirée pour chacun
    // =====================================================================
    const revokeRes = await callRevoke(
      { borrowerId: borrowerLine.id },
      actors.owner.token,
    );
    const revLoanAAfter = revLoanA.id ? await adminLoan(revLoanA.id) : null;
    const revLoanBAfter = revLoanB.id ? await adminLoan(revLoanB.id) : null;
    const keptAfterRevoke = keptLoan.id ? await adminLoan(keptLoan.id) : null;
    const revRowsA = revLoanA.id ? await rowsByLoan(revLoanA.id) : [];
    const revRowsB = revLoanB.id ? await rowsByLoan(revLoanB.id) : [];
    const eventParticipantRowsAfterRevoke = await rowsByEvent(
      eventParticipant.id,
    );
    const eventLifeRowsAfterRevoke = await rowsByEvent(eventLife.id);
    const keptRowsAfterRevoke = keptLoan.id
      ? await rowsByLoanInEvent(keptLoan.id, eventLife.id)
      : [];
    const cycleRowsAfterRevoke = cycleLoan.id
      ? await rowsByLoanInEvent(cycleLoan.id, eventLife.id)
      : [];
    check(
      failures,
      "revocation-annule-asked-et-retire-projections",
      revokeRes.status === 200 &&
        revokeRes.json?.status === "revoked" &&
        !!revLoanA.id &&
        revLoanAAfter?.status === "canceled" &&
        !!revLoanB.id &&
        revLoanBAfter?.status === "canceled" &&
        keptAfterRevoke?.status === "accepted" &&
        revRowsA.length === 0 &&
        revRowsB.length === 0 &&
        eventParticipantRowsAfterRevoke.length === 0 &&
        eventLifeRowsAfterRevoke.length === 3 &&
        !eventLifeRowsAfterRevoke.some((row) => row.loanId === revLoanA.id) &&
        keptRowsAfterRevoke.length === 1 &&
        keptRowsAfterRevoke[0]?.status === "confirmed" &&
        cycleRowsAfterRevoke.length === 2 &&
        cycleRowsAfterRevoke.find((row) => row.groupId)?.status === "confirmed",
      `→ revoke=${revokeRes.status}:${messageOf(revokeRes)}:${revokeRes.json?.status} revA=${revLoanAAfter?.status} revB=${revLoanBAfter?.status} kept=${keptAfterRevoke?.status} rowsA=${revRowsA.length} rowsB=${revRowsB.length} eventParticipant=${eventParticipantRowsAfterRevoke.length} eventLife=${eventLifeRowsAfterRevoke.length} keptRows=${keptRowsAfterRevoke.length}/${keptRowsAfterRevoke[0]?.status} cycleRows=${cycleRowsAfterRevoke.length}/${cycleRowsAfterRevoke.find((row) => row.groupId)?.status}`,
    );

    // =====================================================================
    // 14. Espace revoked : pas de clé events, prêts porteurs d'eventId/eventName
    // =====================================================================
    const spaceRevokedRes = await callSpace();
    const revokedLoans = Array.isArray(spaceRevokedRes.json?.loans)
      ? (spaceRevokedRes.json.loans as any[])
      : [];
    const revokedLoanById = (id: string) =>
      revokedLoans.find((loan) => loan?.id === id);
    check(
      failures,
      "space-revoked-sans-events-prets-evenement",
      spaceRevokedRes.status === 200 &&
        spaceRevokedRes.json?.status === "revoked" &&
        !Object.prototype.hasOwnProperty.call(
          spaceRevokedRes.json ?? {},
          "events",
        ) &&
        !Object.prototype.hasOwnProperty.call(
          spaceRevokedRes.json ?? {},
          "catalogue",
        ) &&
        revokedLoans.length === 2 &&
        revokedLoans.every(
          (loan) =>
            Object.prototype.hasOwnProperty.call(loan, "eventId") &&
            Object.prototype.hasOwnProperty.call(loan, "eventName") &&
            typeof loan.eventId === "string" &&
            typeof loan.eventName === "string",
        ) &&
        revokedLoanById(keptLoan.id)?.eventId === eventLife.id &&
        revokedLoanById(keptLoan.id)?.eventName === eventLife.name &&
        revokedLoanById(startedLoan.id)?.eventId === "" &&
        revokedLoanById(startedLoan.id)?.eventName === "",
      `→ ${spaceRevokedRes.status}:${messageOf(spaceRevokedRes)} status=${spaceRevokedRes.json?.status} keys=${keysOf(spaceRevokedRes.json)} loans=${JSON.stringify(revokedLoans.map((loan) => [loan.id, loan.status, loan.eventId, loan.eventName]))}`,
    );

    // =====================================================================
    // 15. Superuser : routes inchangées
    // =====================================================================
    const adminSpaceRes = await callSpace({}, adminToken);
    const adminCancelRes = keptLoan.id
      ? await ctx.request("/api/enka/borrower-loan-cancel", {
          method: "POST",
          token: adminToken,
          json: {
            loanId: keptLoan.id,
            clientToday: today,
            entryId: "cycle-admin-cancel",
          },
        })
      : null;
    const adminReturnRes = keptLoan.id
      ? await ctx.request("/api/enka/borrower-loan-return", {
          method: "POST",
          token: adminToken,
          json: {
            loanId: keptLoan.id,
            clientToday: today,
            entryId: "cycle-admin-return",
            return: [{ materielId: matLink.id, lostQuantity: 0 }],
          },
        })
      : null;
    const adminRevokeRes = await ctx.request("/api/enka/borrower-revoke", {
      method: "POST",
      token: adminToken,
      json: { borrowerId: borrowerLine.id },
    });
    const keptAfterAdmin = keptLoan.id ? await adminLoan(keptLoan.id) : null;
    const keptRowsAfterAdmin = keptLoan.id
      ? await rowsByLoanInEvent(keptLoan.id, eventLife.id)
      : [];
    check(
      failures,
      "superuser-routes-inchangees",
      adminSpaceRes.status === 200 &&
        adminSpaceRes.json?.status === "none" &&
        !Object.prototype.hasOwnProperty.call(
          adminSpaceRes.json ?? {},
          "events",
        ) &&
        adminCancelRes?.status === 403 &&
        messageOf(adminCancelRes) === "Accès emprunteur requis." &&
        adminReturnRes?.status === 403 &&
        messageOf(adminReturnRes) === "Accès emprunteur requis." &&
        adminRevokeRes.status === 403 &&
        messageOf(adminRevokeRes) === "Réservé aux responsables de l'équipe." &&
        keptAfterAdmin?.status === "accepted" &&
        keptRowsAfterAdmin.length === 1 &&
        keptRowsAfterAdmin[0]?.status === "confirmed",
      `space=${adminSpaceRes.status}:${adminSpaceRes.json?.status ?? messageOf(adminSpaceRes)}, cancel=${adminCancelRes?.status}:${adminCancelRes ? messageOf(adminCancelRes) : "n/a"}, return=${adminReturnRes?.status}:${adminReturnRes ? messageOf(adminReturnRes) : "n/a"}, revoke=${adminRevokeRes.status}:${messageOf(adminRevokeRes)}, kept=${keptAfterAdmin?.status}, rows=${keptRowsAfterAdmin.length}`,
    );
  } finally {
    await ctx.stop();
  }

  console.log(
    failures.length === 0
      ? "VERDICT global: ok — lien emprunteur vers evenement (creation avec participation, refus, edition A vers B, inchange, hors fenetre, detachement, cycle acceptation/retour/annulation/revocation, space active/revoked, superuser)"
      : `VERDICT global: FAIL — ${failures.length} vérification(s) en échec`,
  );
  if (failures.length > 0) {
    for (const failure of failures) {
      console.error(`FAILED ${failure.tag}: ${failure.detail}`);
    }
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`probe failed: ${err}`);
  process.exitCode = 1;
});

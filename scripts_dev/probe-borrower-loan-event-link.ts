/**
 * Sonde 04 — lien emprunteur → événement sur les routes de création et
 * d'édition (`POST /api/collections/materiel_loan/records` par un emprunteur,
 * `POST /api/enka/borrower-loan-update`) contre une instance PocketBase
 * jetable (harnais partagé `probe-borrower-harness.ts`).
 *
 * Vérifie le branchement réel :
 *   - création emprunteur avec `eventId` où il est participant P1 :
 *     prêt créé, `eventName` forcé serveur (valeur client ignorée),
 *     projection `event_materiel` créée (`asked` → allocation `to_check`) ;
 *   - création avec événement non P1 / `canceled` / `archive` / passé :
 *     refusée sans aucune écriture ; création sans `eventId` : `eventName`
 *     vide, aucune projection ;
 *   - édition : `eventId` changé vers un événement P1 (`clientToday` résolu) →
 *     projection déplacée A→B (A retiré, B projeté) ; `eventId` inchangé avec
 *     d'autres champs modifiés → accepté sans revalidation ; changement hors
 *     fenêtre `canEditEvent` → refusé ; détachement (`eventId` vide) →
 *     projection retirée ; changement vers non P1 / passé refusé ; la réponse
 *     `borrower-loan-update` porte `eventId` et `eventName`.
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

  try {
    // --- Équipe, matériel, ligne emprunteur et événements dédiés ---------
    const teamLink = await ctx.createTeam({
      name: `Equipe lien ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id],
    });
    await ctx.createBorrowerLine({
      team: teamLink.id,
      user: actors.borrower.id,
      status: "active",
      source: "link",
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

    const eventP1 = await createEvent({
      name: `Evenement P1 ${suffix}`,
      createdBy: actors.owner.id,
      status: "confirmed",
      guestUsers: [actors.borrower.id],
      dateStart: day(0),
      dateEnd: day(5),
    });
    const eventP1Teams = await createEvent({
      name: `Evenement P1 equipes ${suffix}`,
      createdBy: actors.owner.id,
      status: "proposition",
      teams: [eventTeam.id],
      dateStart: day(1),
      dateEnd: day(6),
    });
    const eventNonP1 = await createEvent({
      name: `Evenement non P1 ${suffix}`,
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
    // 1. Création avec eventId P1 : eventName forcé serveur + projection
    // =====================================================================
    const createP1Res = await createAsBorrower({
      eventId: eventP1.id,
      eventName: "Nom client piege",
      notes: "creation-p1",
    });
    const loan1 = (createP1Res.json ?? {}) as Record<string, any>;
    const loan1Stored = loan1.id ? await adminLoan(loan1.id) : null;
    const loan1Rows = loan1.id ? await rowsByLoan(loan1.id) : [];
    const loan1Alloc = loan1Rows.find((row) => row.groupId);
    const loan1Header = loan1Rows.find((row) => !row.groupId);
    check(
      failures,
      "creation-p1-eventname-serveur-projection-to_check",
      (createP1Res.status === 200 || createP1Res.status === 201) &&
        !!loan1.id &&
        loan1Stored?.status === "asked" &&
        loan1Stored?.eventId === eventP1.id &&
        loan1Stored?.eventName === eventP1.name &&
        loan1Stored?.eventName !== "Nom client piege" &&
        loan1Rows.length === 2 &&
        !!loan1Header &&
        loan1Header.loanId === loan1.id &&
        loan1Header.eventId === eventP1.id &&
        loan1Header.name === matLink.name &&
        loan1Header.status === "to_find" &&
        !!loan1Alloc &&
        loan1Alloc.loanId === loan1.id &&
        loan1Alloc.eventId === eventP1.id &&
        loan1Alloc.groupId === loan1Header.id &&
        loan1Alloc.sourceMaterielId === matLink.id &&
        loan1Alloc.name === matLink.name &&
        loan1Alloc.type === "other" &&
        loan1Alloc.quantity === 2 &&
        loan1Alloc.status === "to_check" &&
        loan1Alloc.who === actors.borrower.name &&
        loan1Alloc.fromTeamName === teamLink.name &&
        loan1Alloc.createdBy === actors.borrower.id,
      `→ ${createP1Res.status}:${messageOf(createP1Res)} eventId=${loan1Stored?.eventId} eventName=${loan1Stored?.eventName} rows=${loan1Rows.length} alloc=${loan1Alloc?.status}/${loan1Alloc?.quantity}/${loan1Alloc?.name} header=${loan1Header?.status}/${loan1Header?.loanId}`,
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
    // 3. Créations refusées : non P1, canceled, archive, passé (zéro écriture)
    // =====================================================================
    const loansBeforeInvalid = (await loansForTeam(teamLink.id)).length;
    const rowsBeforeInvalid = (
      await ctx.listRecords("event_materiel", {
        perPage: 500,
        token: adminToken,
      })
    ).json?.items?.length;
    const createNonP1 = await createAsBorrower({
      eventId: eventNonP1.id,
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
      createNonP1.status === 403 &&
        messageOf(createNonP1) === "Vous ne participez pas à cet événement." &&
        createCanceled.status === 400 &&
        messageOf(createCanceled) === "Événement non réservable." &&
        createArchive.status === 400 &&
        messageOf(createArchive) === "Événement non réservable." &&
        createPast.status === 400 &&
        messageOf(createPast) === "Événement passé." &&
        loansAfterInvalid === loansBeforeInvalid &&
        rowsAfterInvalid === rowsBeforeInvalid,
      `nonP1=${createNonP1.status}:${messageOf(createNonP1)}, annulé=${createCanceled.status}:${messageOf(createCanceled)}, archivé=${createArchive.status}:${messageOf(createArchive)}, passé=${createPast.status}:${messageOf(createPast)}, prets=${loansBeforeInvalid}→${loansAfterInvalid}, event_materiel=${rowsBeforeInvalid}→${rowsAfterInvalid}`,
    );

    // =====================================================================
    // 4. Édition : changement A→B (P1) → A retiré, B projeté, réponse porteur
    // =====================================================================
    const aToBRes = await callUpdate({
      loanId: loan1.id,
      entryId: "probe-a-vers-b-01",
      eventId: eventP1Teams.id,
    });
    const loan1AfterMove = await adminLoan(loan1.id);
    const rowsA = await rowsByLoanInEvent(loan1.id, eventP1.id);
    const rowsB = await rowsByLoanInEvent(loan1.id, eventP1Teams.id);
    const allocB = rowsB.find((row) => row.groupId);
    const headerB = rowsB.find((row) => !row.groupId);
    check(
      failures,
      "edition-changement-a-vers-b-projection-deplacee-reponse-evenement",
      aToBRes.status === 200 &&
        aToBRes.json?.eventId === eventP1Teams.id &&
        aToBRes.json?.eventName === eventP1Teams.name &&
        loan1AfterMove.eventId === eventP1Teams.id &&
        loan1AfterMove.eventName === eventP1Teams.name &&
        rowsA.length === 0 &&
        rowsB.length === 2 &&
        !!allocB &&
        allocB.eventId === eventP1Teams.id &&
        allocB.status === "to_check" &&
        allocB.quantity === 2 &&
        allocB.sourceMaterielId === matLink.id &&
        !!headerB &&
        headerB.eventId === eventP1Teams.id &&
        headerB.loanId === loan1.id &&
        (await rowsByLoan(loan1.id)).length === 2,
      `→ ${aToBRes.status}:${messageOf(aToBRes)} response=${aToBRes.json?.eventId}/${aToBRes.json?.eventName} stored=${loan1AfterMove.eventId}/${loan1AfterMove.eventName} rowsA=${rowsA.length} rowsB=${rowsB.length} allocB=${allocB?.status}/${allocB?.quantity} total=${(await rowsByLoan(loan1.id)).length}`,
    );

    // =====================================================================
    // 5. eventId inchangé + autres champs modifiés : accepté sans revalidation
    // =====================================================================
    const archiveB = await patchEvent(eventP1Teams.id, { status: "archive" });
    const unchangedRes = await callUpdate({
      loanId: loan1.id,
      entryId: "probe-inchange-01",
      eventId: eventP1Teams.id,
      notes: "notes-evenement-archive",
    });
    const loan1AfterUnchanged = await adminLoan(loan1.id);
    const rowsBAfterUnchanged = await rowsByLoanInEvent(
      loan1.id,
      eventP1Teams.id,
    );
    check(
      failures,
      "edition-eventid-inchange-accepte-sans-revalidation",
      archiveB.status === 200 &&
        unchangedRes.status === 200 &&
        unchangedRes.json?.eventId === eventP1Teams.id &&
        unchangedRes.json?.eventName === eventP1Teams.name &&
        unchangedRes.json?.notes === "notes-evenement-archive" &&
        loan1AfterUnchanged.eventId === eventP1Teams.id &&
        loan1AfterUnchanged.eventName === eventP1Teams.name &&
        loan1AfterUnchanged.notes === "notes-evenement-archive" &&
        rowsBAfterUnchanged.length === 2,
      `archive=${archiveB.status}, update=${unchangedRes.status}:${messageOf(unchangedRes)} response=${unchangedRes.json?.eventId}/${unchangedRes.json?.eventName}/${unchangedRes.json?.notes} stored=${loan1AfterUnchanged.eventId}/${loan1AfterUnchanged.eventName}/${loan1AfterUnchanged.notes} rowsB=${rowsBAfterUnchanged.length}`,
    );

    // =====================================================================
    // 6. Changement d'eventId vers non P1 / passé : refusé sans écriture
    // =====================================================================
    const changeNonP1 = await callUpdate({
      loanId: loanNoEvent.id,
      entryId: "probe-changement-non-p1",
      eventId: eventNonP1.id,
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
      changeNonP1.status === 403 &&
        messageOf(changeNonP1) === "Vous ne participez pas à cet événement." &&
        changePast.status === 400 &&
        messageOf(changePast) === "Événement passé." &&
        loanNoEventAfterRefus.eventId === "" &&
        loanNoEventAfterRefus.eventName === "" &&
        (await rowsByLoan(loanNoEvent.id)).length === 0,
      `nonP1=${changeNonP1.status}:${messageOf(changeNonP1)}, passé=${changePast.status}:${messageOf(changePast)}, stored=${loanNoEventAfterRefus.eventId}/${loanNoEventAfterRefus.eventName}, rows=${(await rowsByLoan(loanNoEvent.id)).length}`,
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
      eventId: eventP1.id,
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
        (await rowsByEvent(eventP1Teams.id)).filter(
          (row) => row.loanId === loan1.id,
        ).length === 0,
      `→ ${detachRes.status}:${messageOf(detachRes)} response=${detachRes.json?.eventId}/${detachRes.json?.eventName} stored=${loan1AfterDetach.eventId}/${loan1AfterDetach.eventName} rows=${loan1RowsAfterDetach.length}`,
    );
  } finally {
    await ctx.stop();
  }

  console.log(
    failures.length === 0
      ? "VERDICT global: ok — lien emprunteur vers evenement (creation P1, refus, edition A vers B, inchange, hors fenetre, detachement)"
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

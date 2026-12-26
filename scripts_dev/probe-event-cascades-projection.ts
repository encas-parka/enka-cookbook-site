/**
 * Sonde 07 — cascades serveur (événement, équipe) et `event-loan-reduce` sur
 * le planificateur, contre une instance PocketBase jetable (harnais partagé
 * `probe-borrower-harness.ts`).
 *
 * Vérifie le branchement réel :
 *   - suppression d'événement : aucun prêt supprimé ; `asked` (toute date,
 *     y compris `startDate` dépassée) et `accepted` à venir (`startDate`
 *     absente ou > jour serveur UTC) → `canceled` tamponné sans entrée
 *     `modifications` ; `accepted` commencé (jour ≥ `startDate`, en retard ou
 *     aujourd'hui) et `completed`/`returned`/`archived` conservés avec
 *     `eventId` vidé et `eventName` gardé ; `canceled`/`refused` inchangés ;
 *     `event_materiel` enfants supprimés ;
 *   - suppression d'équipe : ids des prêts capturés avant leur suppression ;
 *     projections retirées uniquement pour les événements non passés
 *     (`dateEnd` vide ou ≥ jour serveur UTC, `dateEnd` au format PB
 *     `YYYY-MM-DD 00:00:00.000Z`), lignes conservées pour un événement passé
 *     (`loanId` mort toléré), lignes manuelles intactes, header auto vide
 *     balayé (D5) ;
 *   - `event-loan-reduce` : réduction via le planificateur (allocation cible
 *     mise à jour, allocation 0 et header auto vidé supprimés, header manuel
 *     intact), entrée `event_reduced`, gardes (baisse seule, phase,
 *     participant, idempotence).
 *
 * Rejouable : `bun run scripts_dev/probe-event-cascades-projection.ts`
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

function messageOf(response: { json?: any }): string {
  return String(response.json?.message ?? "");
}

async function main(): Promise<void> {
  const failures: CheckFailure[] = [];
  const suffix = Date.now().toString(36);
  const ctx: BorrowerProbeContext = await createBorrowerProbe({ suffix });
  const { actors, adminToken } = ctx;
  const today = day(0);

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
    return {
      status: res.status,
      record: (res.json ?? {}) as Record<string, any>,
    };
  };

  const createEvent = (input: {
    name: string;
    createdBy: string;
    status?: string;
    teams?: string[];
    dateStart?: string;
    dateEnd?: string;
  }) =>
    ctx.fixture("events", {
      name: input.name,
      createdBy: input.createdBy,
      status: input.status ?? "confirmed",
      teams: input.teams ?? [],
      dateStart: input.dateStart ?? day(0),
      dateEnd: input.dateEnd ?? day(5),
    });

  const createRawRow = (body: Record<string, unknown>) =>
    ctx.fixture("event_materiel", body);

  const makeLoan = (overrides: Record<string, unknown> = {}) =>
    ctx.createLoan({
      ownerId: ctx.team.id,
      ownerName: ctx.team.name,
      borrowerUser: actors.borrower.id,
      responsibleId: actors.borrower.id,
      responsibleName: actors.borrower.name,
      createdBy: actors.owner.id,
      status: "asked",
      startDate: day(2),
      endDate: day(4),
      materiels: [],
      notes: "",
      modifications: [],
      ...overrides,
    });

  try {
    // =====================================================================
    // 1. Cascade d'événement : prêts annulés ou détachés, jamais supprimés
    // =====================================================================
    const teamCascade = await ctx.createTeam({
      name: `Equipe cascade evenement ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id],
    });
    const eventDel = await createEvent({
      name: `Evenement a supprimer ${suffix}`,
      createdBy: actors.owner.id,
      teams: [teamCascade.id],
      dateStart: day(0),
      dateEnd: day(5),
    });
    const loanForEvent = (overrides: Record<string, unknown>) =>
      makeLoan({
        ownerId: teamCascade.id,
        ownerName: teamCascade.name,
        eventId: eventDel.id,
        eventName: eventDel.name,
        ...overrides,
      });

    const loanAskedPast = await loanForEvent({
      status: "asked",
      startDate: day(-3),
      endDate: day(-1),
    });
    const loanAcceptedUpcoming = await loanForEvent({
      status: "accepted",
      startDate: day(2),
      endDate: day(4),
    });
    const loanAcceptedNoStart = await loanForEvent({
      status: "accepted",
      startDate: "",
      endDate: day(4),
    });
    const loanAcceptedLate = await loanForEvent({
      status: "accepted",
      startDate: day(-2),
      endDate: day(4),
    });
    const loanAcceptedToday = await loanForEvent({
      status: "accepted",
      startDate: day(0),
      endDate: day(4),
    });
    const loanCompleted = await loanForEvent({
      status: "completed",
      startDate: day(-4),
      endDate: day(-2),
      completedAt: "2026-01-03 00:00:00.000Z",
      completedByName: "Sonde",
    });
    const loanReturned = await loanForEvent({
      status: "returned",
      startDate: day(-4),
      endDate: day(-2),
    });
    const loanArchived = await loanForEvent({
      status: "archived",
      startDate: day(-4),
      endDate: day(-2),
    });
    const loanCanceled = await loanForEvent({
      status: "canceled",
      startDate: day(-4),
      endDate: day(-2),
      completedAt: "2026-01-04 00:00:00.000Z",
      completedByName: "Ancien",
    });
    const loanRefused = await loanForEvent({
      status: "refused",
      startDate: day(-4),
      endDate: day(-2),
    });

    // Enfant event_materiel (dont une ligne liée au prêt) : supprimé par la cascade.
    await createRawRow({
      eventId: eventDel.id,
      name: `Enfant manuel ${suffix}`,
      quantity: 1,
      type: "other",
      status: "to_find",
      createdBy: actors.owner.id,
    });
    await createRawRow({
      eventId: eventDel.id,
      name: `Enfant pret ${suffix}`,
      quantity: 2,
      type: "other",
      status: "to_check",
      loanId: loanAskedPast.id,
      sourceMaterielId: ctx.materials.ballon.id,
      createdBy: actors.owner.id,
    });

    const delEventRes = await ctx.deleteRecord(
      "events",
      eventDel.id,
      adminToken,
    );
    const delEventStatus = delEventRes.status;

    const afterAskedPast = await adminLoan(loanAskedPast.id);
    const afterAcceptedUpcoming = await adminLoan(loanAcceptedUpcoming.id);
    const afterAcceptedNoStart = await adminLoan(loanAcceptedNoStart.id);
    const afterAcceptedLate = await adminLoan(loanAcceptedLate.id);
    const afterAcceptedToday = await adminLoan(loanAcceptedToday.id);
    const afterCompleted = await adminLoan(loanCompleted.id);
    const afterReturned = await adminLoan(loanReturned.id);
    const afterArchived = await adminLoan(loanArchived.id);
    const afterCanceled = await adminLoan(loanCanceled.id);
    const afterRefused = await adminLoan(loanRefused.id);
    const delEventRows = await rowsByEvent(eventDel.id);

    const canceledOk = (outcome: {
      status: number;
      record: Record<string, any>;
    }) =>
      outcome.status === 200 &&
      outcome.record.status === "canceled" &&
      typeof outcome.record.completedAt === "string" &&
      outcome.record.completedAt !== "" &&
      outcome.record.completedById === "" &&
      outcome.record.completedByName === "" &&
      jsonArray(outcome.record.modifications).length === 0;
    const detachedOk = (
      outcome: { status: number; record: Record<string, any> },
      expectedStatus: string,
    ) =>
      outcome.status === 200 &&
      outcome.record.status === expectedStatus &&
      outcome.record.eventId === "" &&
      outcome.record.eventName === eventDel.name &&
      jsonArray(outcome.record.modifications).length === 0;

    check(
      failures,
      "cascade-evenement-prets-non-supprimes",
      delEventStatus === 204 &&
        afterAskedPast.status === 200 &&
        afterAcceptedUpcoming.status === 200 &&
        afterAcceptedNoStart.status === 200 &&
        afterAcceptedLate.status === 200 &&
        afterAcceptedToday.status === 200 &&
        afterCompleted.status === 200 &&
        afterReturned.status === 200 &&
        afterArchived.status === 200 &&
        afterCanceled.status === 200 &&
        afterRefused.status === 200 &&
        delEventRows.length === 0,
      `delete=${delEventStatus} rowStatus=${[
        afterAskedPast.status,
        afterAcceptedUpcoming.status,
        afterAcceptedNoStart.status,
        afterAcceptedLate.status,
        afterAcceptedToday.status,
        afterCompleted.status,
        afterReturned.status,
        afterArchived.status,
        afterCanceled.status,
        afterRefused.status,
      ].join(",")} event_materiel=${delEventRows.length}`,
    );

    check(
      failures,
      "cascade-evenement-asked-et-accepted-a-venir-annules-tamponnes",
      canceledOk(afterAskedPast) &&
        canceledOk(afterAcceptedUpcoming) &&
        canceledOk(afterAcceptedNoStart),
      `asked=${afterAskedPast.record.status}/${afterAskedPast.record.completedAt}/${afterAskedPast.record.completedById}/${afterAskedPast.record.completedByName}/mods=${jsonArray(afterAskedPast.record.modifications).length} upcoming=${afterAcceptedUpcoming.record.status}/${afterAcceptedUpcoming.record.completedAt} noStart=${afterAcceptedNoStart.record.status}/${afterAcceptedNoStart.record.completedAt}`,
    );

    check(
      failures,
      "cascade-evenement-accepted-commence-et-terminaux-conserves-detaches",
      detachedOk(afterAcceptedLate, "accepted") &&
        detachedOk(afterAcceptedToday, "accepted") &&
        detachedOk(afterCompleted, "completed") &&
        afterCompleted.record.completedAt === "2026-01-03 00:00:00.000Z" &&
        afterCompleted.record.completedByName === "Sonde" &&
        detachedOk(afterReturned, "returned") &&
        detachedOk(afterArchived, "archived"),
      `late=${afterAcceptedLate.record.status}/${afterAcceptedLate.record.eventId}/${afterAcceptedLate.record.eventName} today=${afterAcceptedToday.record.status}/${afterAcceptedToday.record.eventId} completed=${afterCompleted.record.status}/${afterCompleted.record.eventId}/${afterCompleted.record.completedByName} returned=${afterReturned.record.status}/${afterReturned.record.eventId} archived=${afterArchived.record.status}/${afterArchived.record.eventId}`,
    );

    check(
      failures,
      "cascade-evenement-canceled-refused-inchanges",
      afterCanceled.status === 200 &&
        afterCanceled.record.status === "canceled" &&
        afterCanceled.record.completedAt === "2026-01-04 00:00:00.000Z" &&
        afterCanceled.record.completedByName === "Ancien" &&
        jsonArray(afterCanceled.record.modifications).length === 0 &&
        afterRefused.status === 200 &&
        afterRefused.record.status === "refused" &&
        jsonArray(afterRefused.record.modifications).length === 0,
      `canceled=${afterCanceled.record.status}/${afterCanceled.record.completedAt}/${afterCanceled.record.completedByName} refused=${afterRefused.record.status}/mods=${jsonArray(afterRefused.record.modifications).length}`,
    );

    // =====================================================================
    // 2. Cascade d'équipe : projections retirées pour les événements non
    //    passés seulement, loanId mort toléré sur un événement passé
    // =====================================================================
    const teamDel = await ctx.createTeam({
      name: `Equipe a supprimer ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id],
    });
    const matDel = await ctx.createMateriel({
      name: `Materiel cascade equipe ${suffix}`,
      teamId: teamDel.id,
      quantity: 3,
      repairQuantity: 0,
    });
    const eventFuture = await createEvent({
      name: `Evenement futur ${suffix}`,
      createdBy: actors.owner.id,
      dateStart: day(0),
      dateEnd: day(4),
    });
    const eventNoEnd = await ctx.fixture("events", {
      name: `Evenement sans fin ${suffix}`,
      createdBy: actors.owner.id,
      status: "confirmed",
      dateStart: day(0),
    });
    const pastEndRaw = `${day(-1)} 00:00:00.000Z`;
    const eventPast = await ctx.fixture("events", {
      name: `Evenement passe ${suffix}`,
      createdBy: actors.owner.id,
      status: "confirmed",
      dateStart: `${day(-5)} 00:00:00.000Z`,
      dateEnd: pastEndRaw,
    });
    const pastStored = await ctx.getRecord("events", eventPast.id, adminToken);
    const pastStoredEnd = String(pastStored.json?.dateEnd ?? "");

    const teamLoan = (eventId: string, eventName: string, status: string) =>
      ctx.createLoan({
        ownerId: teamDel.id,
        ownerName: teamDel.name,
        borrowerUser: actors.borrower.id,
        responsibleId: actors.borrower.id,
        responsibleName: actors.borrower.name,
        createdBy: actors.owner.id,
        status,
        startDate: day(1),
        endDate: day(3),
        eventId,
        eventName,
        materiels: [
          {
            materielId: matDel.id,
            materielName: matDel.name,
            quantity: 1,
          },
        ],
        notes: "",
        modifications: [],
      });
    const loanFuture = await teamLoan(
      eventFuture.id,
      eventFuture.name,
      "accepted",
    );
    const loanNoEnd = await teamLoan(eventNoEnd.id, eventNoEnd.name, "asked");
    const loanPast = await teamLoan(eventPast.id, eventPast.name, "accepted");

    const seedProjection = async (
      eventId: string,
      loanId: string,
      status: string,
    ) => {
      const header = await createRawRow({
        eventId,
        name: matDel.name,
        quantity: 1,
        type: "other",
        status: "to_find",
        loanId,
        createdBy: actors.owner.id,
      });
      const alloc = await createRawRow({
        eventId,
        name: matDel.name,
        quantity: 1,
        type: "other",
        status,
        groupId: header.id,
        loanId,
        sourceMaterielId: matDel.id,
        createdBy: actors.owner.id,
      });
      return { headerId: header.id as string, allocId: alloc.id as string };
    };
    const futureSeed = await seedProjection(
      eventFuture.id,
      loanFuture.id,
      "confirmed",
    );
    const noEndSeed = await seedProjection(
      eventNoEnd.id,
      loanNoEnd.id,
      "to_check",
    );
    const pastSeed = await seedProjection(
      eventPast.id,
      loanPast.id,
      "confirmed",
    );
    // Lignes manuelles de l'événement futur : jamais touchées par le nettoyage.
    const manualHeader = await createRawRow({
      eventId: eventFuture.id,
      name: `Besoin manuel ${suffix}`,
      quantity: 2,
      type: "other",
      status: "to_find",
      createdBy: actors.owner.id,
    });
    const manualAlloc = await createRawRow({
      eventId: eventFuture.id,
      name: `Besoin manuel ${suffix}`,
      quantity: 2,
      type: "other",
      status: "confirmed",
      groupId: manualHeader.id,
      sourceMaterielId: matDel.id,
      createdBy: actors.owner.id,
    });

    const delTeamRes = await ctx.deleteRecord("teams", teamDel.id, adminToken);
    const futureRowsAfter = await rowsByEvent(eventFuture.id);
    const noEndRowsAfter = await rowsByEvent(eventNoEnd.id);
    const pastRowsAfter = await rowsByEvent(eventPast.id);
    const futureRowIds = futureRowsAfter.map((row) => row.id);
    const pastRowIds = pastRowsAfter.map((row) => row.id);
    const teamLoansAfter = await Promise.all([
      adminLoan(loanFuture.id),
      adminLoan(loanNoEnd.id),
      adminLoan(loanPast.id),
    ]);

    check(
      failures,
      "cascade-equipe-prets-supprimes-et-projection-future-nettoyee",
      delTeamRes.status === 204 &&
        teamLoansAfter.every((outcome) => outcome.status === 404) &&
        !futureRowIds.includes(futureSeed.headerId) &&
        !futureRowIds.includes(futureSeed.allocId) &&
        futureRowIds.includes(manualHeader.id) &&
        futureRowIds.includes(manualAlloc.id) &&
        futureRowsAfter.length === 2,
      `delete=${delTeamRes.status} prets=${teamLoansAfter
        .map((outcome) => outcome.status)
        .join(",")} future=${futureRowsAfter.length}/${futureRowIds.join("|")}`,
    );

    check(
      failures,
      "cascade-equipe-dateend-vide-nettoye-evenement-passe-conserve",
      pastStoredEnd === pastEndRaw &&
        !noEndRowsAfter.some((row) => row.id === noEndSeed.headerId) &&
        !noEndRowsAfter.some((row) => row.id === noEndSeed.allocId) &&
        noEndRowsAfter.length === 0 &&
        pastRowIds.includes(pastSeed.headerId) &&
        pastRowIds.includes(pastSeed.allocId) &&
        pastRowsAfter.find((row) => row.id === pastSeed.allocId)?.loanId ===
          loanPast.id &&
        pastRowsAfter.length === 2,
      `pastDateEnd=${pastStoredEnd} (attendu ${pastEndRaw}) noEnd=${noEndRowsAfter.length} past=${pastRowsAfter.length}/${pastRowIds.join("|")} loanIdMort=${pastRowsAfter.find((row) => row.id === pastSeed.allocId)?.loanId}`,
    );

    // =====================================================================
    // 3. event-loan-reduce : réduction via le planificateur + gardes
    // =====================================================================
    const eventReduce = await createEvent({
      name: `Evenement reduction ${suffix}`,
      createdBy: actors.owner.id,
      teams: [ctx.team.id],
      dateStart: day(0),
      dateEnd: day(5),
    });
    const reduceLoan = await makeLoan({
      ownerId: ctx.team.id,
      ownerName: ctx.team.name,
      status: "accepted",
      startDate: day(2),
      endDate: day(4),
      eventId: eventReduce.id,
      eventName: eventReduce.name,
      materiels: [
        {
          materielId: ctx.materials.ballon.id,
          materielName: ctx.materials.ballon.name,
          quantity: 3,
        },
        {
          materielId: ctx.materials.tente.id,
          materielName: ctx.materials.tente.name,
          quantity: 2,
        },
      ],
    });
    const ballonHeader = await createRawRow({
      eventId: eventReduce.id,
      name: ctx.materials.ballon.name,
      quantity: 3,
      type: "other",
      status: "to_find",
      loanId: reduceLoan.id,
      createdBy: actors.owner.id,
    });
    const ballonAlloc = await createRawRow({
      eventId: eventReduce.id,
      name: ctx.materials.ballon.name,
      quantity: 3,
      type: "other",
      status: "confirmed",
      groupId: ballonHeader.id,
      loanId: reduceLoan.id,
      sourceMaterielId: ctx.materials.ballon.id,
      who: actors.owner.name,
      fromTeamName: ctx.team.name,
      createdBy: actors.owner.id,
    });
    const tenteHeader = await createRawRow({
      eventId: eventReduce.id,
      name: ctx.materials.tente.name,
      quantity: 2,
      type: "other",
      status: "to_find",
      loanId: reduceLoan.id,
      createdBy: actors.owner.id,
    });
    const tenteAlloc = await createRawRow({
      eventId: eventReduce.id,
      name: ctx.materials.tente.name,
      quantity: 2,
      type: "other",
      status: "confirmed",
      groupId: tenteHeader.id,
      loanId: reduceLoan.id,
      sourceMaterielId: ctx.materials.tente.id,
      who: actors.owner.name,
      fromTeamName: ctx.team.name,
      createdBy: actors.owner.id,
    });
    const reduceManualHeader = await createRawRow({
      eventId: eventReduce.id,
      name: `Manuel reduction ${suffix}`,
      quantity: 4,
      type: "other",
      status: "to_find",
      createdBy: actors.owner.id,
    });
    const reduceManualAlloc = await createRawRow({
      eventId: eventReduce.id,
      name: `Manuel reduction ${suffix}`,
      quantity: 4,
      type: "other",
      status: "confirmed",
      groupId: reduceManualHeader.id,
      createdBy: actors.owner.id,
    });

    const callReduce = (
      body: Record<string, unknown>,
      token = actors.owner.token,
    ) =>
      ctx.request("/api/enka/event-loan-reduce", {
        method: "POST",
        token,
        json: { clientToday: today, ...body },
      });
    const reducePayload = (overrides: Record<string, unknown> = {}) => ({
      eventId: eventReduce.id,
      loanId: reduceLoan.id,
      items: [
        { materielId: ctx.materials.ballon.id, quantity: 1 },
        { materielId: ctx.materials.tente.id, quantity: 0 },
      ],
      ...overrides,
    });

    const reduceRes = await callReduce(reducePayload());
    const reducedLoan = await adminLoan(reduceLoan.id);
    const reducedRows = await rowsByEvent(eventReduce.id);
    const reducedIds = reducedRows.map((row) => row.id);
    const ballonAllocAfter = reducedRows.find(
      (row) => row.id === ballonAlloc.id,
    );
    const reducedMateriels = jsonArray(reducedLoan.record.materiels);
    const reducedMods = jsonArray(reducedLoan.record.modifications);

    check(
      failures,
      "reduce-planificateur-allocation-maj-header-auto-vide-supprime",
      reduceRes.status === 200 &&
        reduceRes.json?.ok === true &&
        reducedLoan.record.status === "accepted" &&
        reducedMateriels.length === 1 &&
        reducedMateriels[0]?.materielId === ctx.materials.ballon.id &&
        reducedMateriels[0]?.quantity === 1 &&
        reducedMods.length === 1 &&
        reducedMods[0]?.action === "event_reduced" &&
        reducedMods[0]?.actorId === actors.owner.id &&
        !!ballonAllocAfter &&
        ballonAllocAfter.quantity === 1 &&
        ballonAllocAfter.status === "confirmed" &&
        reducedIds.includes(ballonHeader.id) &&
        !reducedIds.includes(tenteAlloc.id as string) &&
        !reducedIds.includes(tenteHeader.id as string) &&
        reducedIds.includes(reduceManualHeader.id) &&
        reducedIds.includes(reduceManualAlloc.id) &&
        reducedRows.length === 4,
      `→ ${reduceRes.status}:${messageOf(reduceRes)} items=${JSON.stringify(reducedMateriels)} mods=${reducedMods.length}/${reducedMods[0]?.action}/${reducedMods[0]?.actorId} ballon=${ballonAllocAfter?.quantity}/${ballonAllocAfter?.status} rows=${reducedRows.length}/${reducedIds.join("|")}`,
    );

    // Idempotence : rejeu d'une cible encore présente à la même quantité
    // (égalité) → no-op accepté, aucune écriture ni entrée en double.
    const replayRes = await callReduce(
      reducePayload({
        items: [{ materielId: ctx.materials.ballon.id, quantity: 1 }],
      }),
    );
    const replayLoan = await adminLoan(reduceLoan.id);
    const replayRows = await rowsByEvent(eventReduce.id);
    const replayMods = jsonArray(replayLoan.record.modifications);
    check(
      failures,
      "reduce-idempotence-rejeu-no-op",
      replayRes.status === 200 &&
        replayRes.json?.ok === true &&
        replayMods.length === 1 &&
        replayRows.length === 4,
      `→ ${replayRes.status}:${messageOf(replayRes)} mods=${replayMods.length} rows=${replayRows.length}`,
    );

    // Garde décroissance seule.
    const increaseRes = await callReduce(
      reducePayload({
        items: [{ materielId: ctx.materials.ballon.id, quantity: 3 }],
      }),
    );
    check(
      failures,
      "reduce-garde-baisse-seule",
      increaseRes.status === 400 &&
        messageOf(increaseRes) ===
          "Réduction seule : la quantité ne peut pas augmenter.",
      `→ ${increaseRes.status}:${messageOf(increaseRes)}`,
    );

    // Garde participant : un tiers n'est pas participant → 403.
    const outsiderRes = await callReduce(
      reducePayload(),
      actors.outsider.token,
    );
    check(
      failures,
      "reduce-garde-participant",
      outsiderRes.status === 403 &&
        messageOf(outsiderRes) === "Vous ne participez pas à cet événement.",
      `→ ${outsiderRes.status}:${messageOf(outsiderRes)}`,
    );

    // Garde phase : prêt accepté déjà commencé → refusé.
    const startedLoan = await makeLoan({
      ownerId: ctx.team.id,
      ownerName: ctx.team.name,
      status: "accepted",
      startDate: day(-1),
      endDate: day(4),
      eventId: eventReduce.id,
      eventName: eventReduce.name,
      materiels: [
        {
          materielId: ctx.materials.ballon.id,
          materielName: ctx.materials.ballon.name,
          quantity: 2,
        },
      ],
    });
    const phaseRes = await callReduce({
      eventId: eventReduce.id,
      loanId: startedLoan.id,
      items: [{ materielId: ctx.materials.ballon.id, quantity: 1 }],
    });
    check(
      failures,
      "reduce-garde-phase-editable",
      phaseRes.status === 400 &&
        messageOf(phaseRes) ===
          "Ce prêt n'est plus modifiable depuis l'événement.",
      `→ ${phaseRes.status}:${messageOf(phaseRes)}`,
    );
  } finally {
    await ctx.stop();
  }

  console.log(
    failures.length === 0
      ? "VERDICT global: ok — cascades evenement/equipe et event-loan-reduce sur le planificateur"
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

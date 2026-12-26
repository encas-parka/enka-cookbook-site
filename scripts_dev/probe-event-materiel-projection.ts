/**
 * Sonde 02 — hook requête membre `materiel-loan-projection.pb.js` + trace
 * `materiel-loan-trace.pb.js` contre une instance PocketBase jetable
 * (harnais partagé `probe-borrower-harness.ts`).
 *
 * Vérifie le branchement réel des hooks de requête `materiel_loan` :
 *   - création/édition/suppression par un membre (API directe et `/api/batch`)
 *     → projection `event_materiel` créée/mise à jour/retirée dans la même
 *     transaction, lignes manuelles intactes ;
 *   - statuts d'allocation dérivés du prêt : `asked` → `to_check`,
 *     `accepted` → `confirmed`, édition d'items d'un `asked` → `to_check`,
 *     `completed`/`returned`/`archived` → `confirmed` conservé,
 *     `canceled`/`refused` → lignes retirées ;
 *   - `/api/batch` : projection et trace dans la même transaction, journal
 *     `modifications` reconstruit par le hook trace ;
 *   - changement d'événement A→B (retrait dans A puis projection dans B) et
 *     détachement (`eventId` vide → retrait par `loanId`) ;
 *   - membre non participant de l'événement lié : édition d'items (lot OK),
 *     retour, refus/annulation sans échec ni projection orpheline ;
 *   - garde du lien événement : `eventId` créé ou changé vers événement
 *     sans participation / `canceled` /
 *     `archive` / passé refusé (aucune écriture), `eventId` inchangé jamais
 *     revalidé ;
 *   - superuser et chemin emprunteur : aucune projection automatique ;
 *   - tolérance API : PATCH puis DELETE directs d'une allocation de prêt par
 *     un participant, réconciliés par la planification suivante du prêt ;
 *   - trace (`modifications`, `completedAt`/`completedBy*`) toujours posée par
 *     le hook trace.
 *
 * Rejouable : `bun run scripts_dev/probe-event-materiel-projection.ts`
 * (instance jetable sur port 18099, supprimée en sortie).
 */

import {
  check,
  createBorrowerProbe,
  type BorrowerProbeContext,
  type CheckFailure,
} from "./probe-borrower-harness";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function day(offset: number): string {
  const base = new Date();
  base.setUTCHours(0, 0, 0, 0);
  return new Date(base.getTime() + offset * 86400000)
    .toISOString()
    .slice(0, 10);
}

function probeId(prefix: string, suffix: string): string {
  return `${prefix}${suffix}`.slice(0, 15).padEnd(15, "0");
}

function sortRows(rows: any[]): any[] {
  return rows.slice().sort((a, b) => {
    const left = String(a?.id ?? "");
    const right = String(b?.id ?? "");
    return left < right ? -1 : left > right ? 1 : 0;
  });
}

function modificationsOf(record: Record<string, any> | undefined): any[] {
  const raw = record?.modifications;
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string" && raw) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function emptyString(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

async function main(): Promise<void> {
  const failures: CheckFailure[] = [];
  const suffix = Date.now().toString(36);
  const ctx: BorrowerProbeContext = await createBorrowerProbe({ suffix });
  const { actors, team, materials } = ctx;
  const member = actors.member;
  const owner = actors.owner;
  const adminToken = ctx.adminToken;
  const memberToken = member.token;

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

  const getLoan = async (loanId: string) =>
    ctx.getRecord("materiel_loan", loanId, adminToken);

  const patchLoan = (
    loanId: string,
    body: Record<string, unknown>,
    token = memberToken,
  ) =>
    ctx.request(`/api/collections/materiel_loan/records/${loanId}`, {
      method: "PATCH",
      token,
      json: body,
    });

  const batch = async (
    token: string,
    requests: Array<{
      method: string;
      url: string;
      body?: Record<string, unknown>;
    }>,
  ) => {
    const res = await ctx.request("/api/batch", {
      method: "POST",
      token,
      json: { requests },
    });
    // Rate-limit PB local : /api/batch = 3 requêtes / 1 s.
    await sleep(1100);
    return res;
  };

  const memberLoanBody = (overrides: Record<string, unknown> = {}) => ({
    ownerId: team.id,
    ownerName: team.name,
    borrowerUser: member.id,
    responsibleId: member.id,
    responsibleName: member.name,
    createdBy: member.id,
    startDate: day(2),
    endDate: day(4),
    status: "asked",
    materiels: [
      {
        materielId: materials.ballon.id,
        materielName: materials.ballon.name,
        quantity: 1,
      },
    ],
    notes: "",
    ...overrides,
  });

  const createLoanAsMember = (overrides: Record<string, unknown> = {}) =>
    ctx.request("/api/collections/materiel_loan/records", {
      method: "POST",
      token: memberToken,
      json: memberLoanBody(overrides),
    });

  try {
    // =====================================================================
    // Fixtures : événements, matériels dédiés, lignes manuelles
    // =====================================================================
    const eventMain = await createEvent({
      name: `Event main ${suffix}`,
      createdBy: member.id,
      dateStart: day(0),
      dateEnd: day(5),
    });
    const eventB = await createEvent({
      name: `Event B ${suffix}`,
      createdBy: owner.id,
      teams: [team.id],
      dateStart: day(0),
      dateEnd: day(6),
    });
    const eventGuest = await createEvent({
      name: `Event guest ${suffix}`,
      createdBy: owner.id,
      guestUsers: [member.id],
      dateStart: day(0),
      dateEnd: day(6),
    });
    const eventNp = await createEvent({
      name: `Event np ${suffix}`,
      createdBy: owner.id,
      teams: [team.id],
      dateStart: day(0),
      dateEnd: day(6),
    });
    const eventTol = await createEvent({
      name: `Event tol ${suffix}`,
      createdBy: member.id,
      dateStart: day(0),
      dateEnd: day(6),
    });
    const eventCanceled = await createEvent({
      name: `Event canceled ${suffix}`,
      createdBy: member.id,
      status: "canceled",
      dateStart: day(0),
      dateEnd: day(6),
    });
    const eventArchive = await createEvent({
      name: `Event archive ${suffix}`,
      createdBy: member.id,
      status: "archive",
      dateStart: day(0),
      dateEnd: day(6),
    });
    const eventPast = await createEvent({
      name: `Event past ${suffix}`,
      createdBy: member.id,
      status: "confirmed",
      dateStart: day(-5),
      dateEnd: day(-1),
    });
    const eventAtomic = await createEvent({
      name: `Event atomic ${suffix}`,
      createdBy: member.id,
      dateStart: day(0),
      dateEnd: day(6),
    });
    const eventShareA = await createEvent({
      name: `Event share A ${suffix}`,
      createdBy: member.id,
      dateStart: day(0),
      dateEnd: day(6),
    });
    const eventShareB = await createEvent({
      name: `Event share B ${suffix}`,
      createdBy: member.id,
      dateStart: day(0),
      dateEnd: day(6),
    });

    const extraA = await ctx.createMateriel({
      name: `Casserole nord ${suffix}`,
      teamId: team.id,
      quantity: 5,
      repairQuantity: 0,
    });
    const extraB = await ctx.createMateriel({
      name: `Samovar sud ${suffix}`,
      teamId: team.id,
      quantity: 5,
      repairQuantity: 0,
    });
    const extraD = await ctx.createMateriel({
      name: `Theiere est ${suffix}`,
      teamId: team.id,
      quantity: 5,
      repairQuantity: 0,
    });
    const extraShare = await ctx.createMateriel({
      name: `Marmite partagee ${suffix}`,
      teamId: team.id,
      quantity: 5,
      repairQuantity: 0,
    });

    const manualHeader = await ctx.fixture("event_materiel", {
      eventId: eventMain.id,
      name: `Besoin manuel ${suffix}`,
      quantity: 1,
      type: "other",
      status: "to_find",
      who: "Manuel",
      notes: "ligne manuelle",
      createdBy: owner.id,
    });
    const manualAllocation = await ctx.fixture("event_materiel", {
      eventId: eventMain.id,
      name: `Besoin manuel ${suffix}`,
      quantity: 1,
      type: "other",
      status: "to_find",
      groupId: manualHeader.id,
      who: "Manuel",
      notes: "allocation manuelle",
      createdBy: owner.id,
    });

    const manualRowsIntact = async (): Promise<boolean> => {
      const headerRes = await ctx.getRecord(
        "event_materiel",
        manualHeader.id as string,
        adminToken,
      );
      const allocationRes = await ctx.getRecord(
        "event_materiel",
        manualAllocation.id as string,
        adminToken,
      );
      return (
        headerRes.status === 200 &&
        allocationRes.status === 200 &&
        emptyString(headerRes.json?.loanId) &&
        emptyString(headerRes.json?.groupId) &&
        headerRes.json?.quantity === 1 &&
        headerRes.json?.status === "to_find" &&
        headerRes.json?.name === manualHeader.name &&
        emptyString(allocationRes.json?.loanId) &&
        allocationRes.json?.groupId === manualHeader.id &&
        allocationRes.json?.quantity === 1 &&
        allocationRes.json?.status === "to_find" &&
        allocationRes.json?.notes === "allocation manuelle"
      );
    };

    // =====================================================================
    // 1. Création membre liée (créateur participant) : header + allocation to_check
    // =====================================================================
    const createAsked = await createLoanAsMember({
      status: "asked",
      eventId: eventMain.id,
      eventName: eventMain.name,
      materiels: [
        {
          materielId: materials.ballon.id,
          materielName: materials.ballon.name,
          quantity: 2,
        },
      ],
    });
    const askedLoanId = createAsked.json?.id as string;
    const askedRows = await rowsByLoan(askedLoanId);
    const askedHeader = askedRows.find((row) => !row.groupId);
    const askedAlloc = askedRows.find((row) => !!row.groupId);
    const askedLoanRecord = await getLoan(askedLoanId);
    check(
      failures,
      "membre-creation-liee-header-allocation-to_check",
      (createAsked.status === 200 || createAsked.status === 201) &&
        askedRows.length === 2 &&
        !!askedHeader &&
        !!askedAlloc &&
        askedHeader.loanId === askedLoanId &&
        askedHeader.eventId === eventMain.id &&
        askedHeader.name === materials.ballon.name &&
        askedHeader.quantity === 2 &&
        askedHeader.status === "to_find" &&
        emptyString(askedHeader.groupId) &&
        askedHeader.createdBy === member.id &&
        askedAlloc.loanId === askedLoanId &&
        askedAlloc.eventId === eventMain.id &&
        askedAlloc.name === materials.ballon.name &&
        askedAlloc.sourceMaterielId === materials.ballon.id &&
        askedAlloc.quantity === 2 &&
        askedAlloc.status === "to_check" &&
        askedAlloc.who === member.name &&
        askedAlloc.fromTeamName === team.name &&
        emptyString(askedAlloc.where) &&
        askedAlloc.groupId === askedHeader.id &&
        askedAlloc.createdBy === member.id &&
        modificationsOf(askedLoanRecord.json).length === 0,
      `create=${createAsked.status}, rows=${askedRows.length}, header=${JSON.stringify(askedHeader ?? null)}, alloc=${JSON.stringify(askedAlloc ?? null)}, mods=${modificationsOf(askedLoanRecord.json).length}`,
    );

    // =====================================================================
    // 2. Création membre liée (participant via guestUsers), accepté → confirmed
    // =====================================================================
    const createAccepted = await createLoanAsMember({
      status: "accepted",
      eventId: eventGuest.id,
      eventName: eventGuest.name,
      materiels: [
        {
          materielId: materials.tente.id,
          materielName: materials.tente.name,
          quantity: 3,
        },
      ],
    });
    const acceptedLoanId = createAccepted.json?.id as string;
    const acceptedRows = await rowsByLoan(acceptedLoanId);
    const acceptedHeader = acceptedRows.find((row) => !row.groupId);
    const acceptedAlloc = acceptedRows.find((row) => !!row.groupId);
    check(
      failures,
      "membre-creation-guest-accepted-confirmed",
      (createAccepted.status === 200 || createAccepted.status === 201) &&
        acceptedRows.length === 2 &&
        !!acceptedHeader &&
        !!acceptedAlloc &&
        acceptedHeader.status === "to_find" &&
        acceptedHeader.eventId === eventGuest.id &&
        acceptedAlloc.eventId === eventGuest.id &&
        acceptedAlloc.quantity === 3 &&
        acceptedAlloc.status === "confirmed" &&
        acceptedAlloc.sourceMaterielId === materials.tente.id &&
        acceptedAlloc.groupId === acceptedHeader.id,
      `create=${createAccepted.status}, rows=${acceptedRows.length}, header=${JSON.stringify(acceptedHeader ?? null)}, alloc=${JSON.stringify(acceptedAlloc ?? null)}`,
    );

    // =====================================================================
    // 3. /api/batch : acceptation + trace dans la même transaction
    // =====================================================================
    const batchEntryId = "batchacc0000001";
    const batchAccept = await batch(memberToken, [
      {
        method: "PATCH",
        url: `/api/collections/materiel_loan/records/${askedLoanId}`,
        body: {
          status: "accepted",
          modifications: [
            {
              entryId: batchEntryId,
              at: "client-at",
              actorId: "client",
              actorName: "client",
              action: "amended",
            },
          ],
        },
      },
    ]);
    await sleep(50);
    const askedLoanAfterBatch = await getLoan(askedLoanId);
    const askedRowsAfterBatch = await rowsByLoan(askedLoanId);
    const batchAlloc = askedRowsAfterBatch.find((row) => !!row.groupId);
    const batchMods = modificationsOf(askedLoanAfterBatch.json);
    const batchHeader = askedRowsAfterBatch.find((row) => !row.groupId);
    check(
      failures,
      "batch-acceptation-projection-et-trace",
      batchAccept.status === 200 &&
        askedLoanAfterBatch.json?.status === "accepted" &&
        batchMods.length === 1 &&
        batchMods[0]?.entryId === batchEntryId &&
        batchMods[0]?.action === "accepted" &&
        batchMods[0]?.actorId === member.id &&
        batchMods[0]?.actorName === member.name &&
        typeof batchMods[0]?.at === "string" &&
        batchMods[0].at !== "client-at" &&
        askedRowsAfterBatch.length === 2 &&
        batchAlloc?.status === "confirmed" &&
        batchAlloc?.quantity === 2 &&
        batchHeader?.status === "to_find" &&
        batchHeader?.id === askedHeader?.id &&
        emptyString(askedLoanAfterBatch.json?.completedAt),
      `batch=${batchAccept.status}, loan=${askedLoanAfterBatch.json?.status}, mods=${JSON.stringify(batchMods)}, alloc=${JSON.stringify(batchAlloc ?? null)}, header=${JSON.stringify(batchHeader ?? null)}`,
    );

    // =====================================================================
    // 3b. /api/batch en échec : prêt, trace et projection annulés ensemble
    // =====================================================================
    const createAtomic = await createLoanAsMember({
      status: "asked",
      eventId: eventAtomic.id,
      eventName: eventAtomic.name,
      materiels: [
        {
          materielId: materials.ballon.id,
          materielName: materials.ballon.name,
          quantity: 1,
        },
      ],
    });
    const atomicLoanId = createAtomic.json?.id as string;
    const atomicRowsBefore = await rowsByLoan(atomicLoanId);
    const batchRollback = await batch(memberToken, [
      {
        method: "PATCH",
        url: `/api/collections/materiel_loan/records/${atomicLoanId}`,
        body: {
          status: "accepted",
          modifications: [
            {
              entryId: "batchrb000000001",
              at: "client-at",
              actorId: "client",
              actorName: "client",
              action: "amended",
            },
          ],
        },
      },
      {
        method: "POST",
        url: "/api/collections/event_materiel/records",
        body: {
          eventId: "evenement000000",
          name: "Ligne invalide",
          quantity: 1,
          type: "other",
          status: "to_find",
          createdBy: member.id,
        },
      },
    ]);
    const atomicLoanAfter = await getLoan(atomicLoanId);
    const atomicRowsAfter = await rowsByLoan(atomicLoanId);
    check(
      failures,
      "batch-echec-rollback-projection-trace",
      (createAtomic.status === 200 || createAtomic.status === 201) &&
        atomicRowsBefore.length === 2 &&
        atomicRowsBefore.find((row) => !!row.groupId)?.status === "to_check" &&
        batchRollback.status >= 400 &&
        atomicLoanAfter.json?.status === "asked" &&
        modificationsOf(atomicLoanAfter.json).length === 0 &&
        atomicRowsAfter.length === 2 &&
        atomicRowsAfter.find((row) => !!row.groupId)?.status === "to_check" &&
        emptyString(atomicLoanAfter.json?.completedAt),
      `create=${createAtomic.status}, rowsBefore=${atomicRowsBefore.length}, batch=${batchRollback.status}:${batchRollback.text.slice(0, 120)}, loan=${atomicLoanAfter.json?.status}, mods=${modificationsOf(atomicLoanAfter.json).length}, rowsAfter=${atomicRowsAfter.length}:${atomicRowsAfter.find((row) => !!row.groupId)?.status}`,
    );

    // =====================================================================
    // 4. Édition d'items d'un asked : reste to_check
    // =====================================================================
    const createEdit = await createLoanAsMember({
      status: "asked",
      eventId: eventMain.id,
      eventName: eventMain.name,
      materiels: [
        {
          materielId: materials.tente.id,
          materielName: materials.tente.name,
          quantity: 1,
        },
      ],
    });
    const editLoanId = createEdit.json?.id as string;
    const editRes = await patchLoan(editLoanId, {
      materiels: [
        {
          materielId: materials.tente.id,
          materielName: materials.tente.name,
          quantity: 2,
        },
      ],
    });
    const editRows = await rowsByLoan(editLoanId);
    const editHeader = editRows.find((row) => !row.groupId);
    const editAlloc = editRows.find((row) => !!row.groupId);
    check(
      failures,
      "edition-items-asked-reste-to_check",
      (createEdit.status === 200 || createEdit.status === 201) &&
        editRes.status === 200 &&
        editRows.length === 2 &&
        !!editHeader &&
        !!editAlloc &&
        editHeader.status === "to_find" &&
        editAlloc.quantity === 2 &&
        editAlloc.status === "to_check",
      `create=${createEdit.status}, update=${editRes.status}, rows=${editRows.length}, header=${JSON.stringify(editHeader ?? null)}, alloc=${JSON.stringify(editAlloc ?? null)}`,
    );

    // =====================================================================
    // 5. completed / returned / archived conservent confirmed
    // =====================================================================
    const completedRes = await patchLoan(acceptedLoanId, {
      status: "completed",
    });
    const completedLoan = await getLoan(acceptedLoanId);
    const completedRows = await rowsByLoan(acceptedLoanId);
    const returnedRes = await patchLoan(acceptedLoanId, {
      status: "returned",
    });
    const returnedRows = await rowsByLoan(acceptedLoanId);
    const archivedRes = await patchLoan(acceptedLoanId, {
      status: "archived",
    });
    const archivedRows = await rowsByLoan(acceptedLoanId);
    const archivedLoan = await getLoan(acceptedLoanId);
    check(
      failures,
      "statuts-completed-returned-archived-confirmed",
      completedRes.status === 200 &&
        returnedRes.status === 200 &&
        archivedRes.status === 200 &&
        completedLoan.json?.status === "completed" &&
        typeof completedLoan.json?.completedAt === "string" &&
        completedLoan.json.completedAt.length > 0 &&
        completedLoan.json?.completedById === member.id &&
        completedRows.length === 2 &&
        completedRows.find((row) => !!row.groupId)?.status === "confirmed" &&
        returnedRows.length === 2 &&
        returnedRows.find((row) => !!row.groupId)?.status === "confirmed" &&
        archivedRows.length === 2 &&
        archivedRows.find((row) => !!row.groupId)?.status === "confirmed" &&
        archivedLoan.json?.status === "archived" &&
        archivedLoan.json?.completedById === member.id,
      `completed=${completedRes.status}:${completedLoan.json?.status}/${completedLoan.json?.completedAt}/${completedLoan.json?.completedById}, rows=${completedRows.length}/${returnedRows.length}/${archivedRows.length}, statuses=${completedRows.find((row) => !!row.groupId)?.status}/${returnedRows.find((row) => !!row.groupId)?.status}/${archivedRows.find((row) => !!row.groupId)?.status}, archived=${archivedRes.status}:${archivedLoan.json?.status}`,
    );

    // =====================================================================
    // 6. canceled / refused retirent les lignes (header auto-créé partagé inclus)
    // =====================================================================
    const createCancel = await createLoanAsMember({
      status: "accepted",
      eventId: eventMain.id,
      eventName: eventMain.name,
      materiels: [
        {
          materielId: materials.ballon.id,
          materielName: materials.ballon.name,
          quantity: 1,
        },
      ],
    });
    const cancelLoanId = createCancel.json?.id as string;
    const cancelRowsBefore = await rowsByLoan(cancelLoanId);
    const cancelRes = await patchLoan(cancelLoanId, { status: "canceled" });
    const cancelRowsAfter = await rowsByLoan(cancelLoanId);
    const cancelLoanStored = await getLoan(cancelLoanId);
    const sharedHeaderRes = await ctx.getRecord(
      "event_materiel",
      askedHeader?.id as string,
      adminToken,
    );
    const createRefuse = await createLoanAsMember({
      status: "accepted",
      eventId: eventMain.id,
      eventName: eventMain.name,
      materiels: [
        {
          materielId: materials.casse.id,
          materielName: materials.casse.name,
          quantity: 1,
        },
      ],
    });
    const refuseLoanId = createRefuse.json?.id as string;
    const refuseRowsBefore = await rowsByLoan(refuseLoanId);
    const refuseRes = await patchLoan(refuseLoanId, { status: "refused" });
    const refuseRowsAfter = await rowsByLoan(refuseLoanId);
    const refuseLoanStored = await getLoan(refuseLoanId);
    check(
      failures,
      "statuts-canceled-refused-retirent-lignes-et-header-partage",
      cancelRes.status === 200 &&
        cancelRowsBefore.length === 1 &&
        cancelRowsBefore[0]?.groupId === askedHeader?.id &&
        cancelRowsAfter.length === 0 &&
        cancelLoanStored.json?.status === "canceled" &&
        typeof cancelLoanStored.json?.completedAt === "string" &&
        cancelLoanStored.json.completedAt.length > 0 &&
        cancelLoanStored.json?.completedById === member.id &&
        sharedHeaderRes.status === 200 &&
        sharedHeaderRes.json?.loanId === askedLoanId &&
        emptyString(sharedHeaderRes.json?.groupId) &&
        refuseRes.status === 200 &&
        refuseRowsBefore.length === 2 &&
        refuseRowsAfter.length === 0 &&
        refuseLoanStored.json?.status === "refused" &&
        refuseLoanStored.json?.completedById === member.id &&
        (await manualRowsIntact()),
      `cancel=${cancelRes.status}, rows=${cancelRowsBefore.length}→${cancelRowsAfter.length}, sharedHeader=${sharedHeaderRes.status}/${sharedHeaderRes.json?.loanId === askedLoanId}, loan=${cancelLoanStored.json?.status}/${cancelLoanStored.json?.completedById}, refuse=${refuseRes.status}, rows=${refuseRowsBefore.length}→${refuseRowsAfter.length}, loan=${refuseLoanStored.json?.status}/${refuseLoanStored.json?.completedById}, manual=${await manualRowsIntact()}`,
    );

    // =====================================================================
    // 7. Changement d'événement A→B puis détachement
    // =====================================================================
    const createMove = await createLoanAsMember({
      status: "accepted",
      eventId: eventMain.id,
      eventName: eventMain.name,
      materiels: [
        {
          materielId: extraA.id,
          materielName: extraA.name,
          quantity: 2,
        },
      ],
    });
    const moveLoanId = createMove.json?.id as string;
    const createOther = await createLoanAsMember({
      status: "accepted",
      eventId: eventMain.id,
      eventName: eventMain.name,
      materiels: [
        {
          materielId: extraB.id,
          materielName: extraB.name,
          quantity: 1,
        },
      ],
    });
    const otherLoanId = createOther.json?.id as string;
    const moveRowsBefore = await rowsByLoan(moveLoanId);
    const moveRes = await patchLoan(moveLoanId, { eventId: eventB.id });
    const moveRowsAfter = await rowsByLoan(moveLoanId);
    const moveLoanStored = await getLoan(moveLoanId);
    const otherRowsAfterMove = await rowsByLoan(otherLoanId);
    const moveHeaderB = moveRowsAfter.find((row) => !row.groupId);
    const moveAllocB = moveRowsAfter.find((row) => !!row.groupId);
    const moveEventIds = new Set(moveRowsAfter.map((row) => row.eventId));
    const moveDetach = await patchLoan(moveLoanId, { eventId: "" });
    const moveRowsDetached = await rowsByLoan(moveLoanId);
    const moveLoanDetached = await getLoan(moveLoanId);
    const otherRowsAfterDetach = await rowsByLoan(otherLoanId);
    check(
      failures,
      "changement-evenement-a-b-et-detachement",
      (createMove.status === 200 || createMove.status === 201) &&
        (createOther.status === 200 || createOther.status === 201) &&
        moveRowsBefore.length === 2 &&
        moveRes.status === 200 &&
        moveRowsAfter.length === 2 &&
        moveEventIds.size === 1 &&
        moveEventIds.has(eventB.id) &&
        moveHeaderB?.eventId === eventB.id &&
        moveHeaderB?.loanId === moveLoanId &&
        moveHeaderB?.status === "to_find" &&
        moveAllocB?.eventId === eventB.id &&
        moveAllocB?.quantity === 2 &&
        moveAllocB?.status === "confirmed" &&
        moveAllocB?.sourceMaterielId === extraA.id &&
        moveAllocB?.groupId === moveHeaderB?.id &&
        moveLoanStored.json?.eventId === eventB.id &&
        otherRowsAfterMove.length === 2 &&
        otherRowsAfterMove.every((row) => row.eventId === eventMain.id) &&
        moveDetach.status === 200 &&
        moveRowsDetached.length === 0 &&
        emptyString(moveLoanDetached.json?.eventId) &&
        otherRowsAfterDetach.length === 2 &&
        otherRowsAfterDetach.every((row) => row.eventId === eventMain.id) &&
        (await manualRowsIntact()),
      `move=${createMove.status}, before=${moveRowsBefore.length}, patch=${moveRes.status}:${moveRes.text.slice(0, 200)}, after=${moveRowsAfter.length} events=${Array.from(moveEventIds).join(",")}, headerB=${JSON.stringify(moveHeaderB ?? null)}, allocB=${JSON.stringify(moveAllocB ?? null)}, other=${otherRowsAfterMove.length}, detach=${moveDetach.status}, detachedRows=${moveRowsDetached.length}, storedEventId="${moveLoanDetached.json?.eventId ?? ""}", otherAfterDetach=${otherRowsAfterDetach.length}, manual=${await manualRowsIntact()}`,
    );

    // =====================================================================
    // 7b. Header auto-créé partagé conservé + changement d'événement A→B
    // =====================================================================
    const createShare1 = await createLoanAsMember({
      status: "accepted",
      eventId: eventShareA.id,
      eventName: eventShareA.name,
      materiels: [
        {
          materielId: extraShare.id,
          materielName: extraShare.name,
          quantity: 2,
        },
      ],
    });
    const share1Id = createShare1.json?.id as string;
    const share1RowsBefore = await rowsByLoan(share1Id);
    const shareHeader = share1RowsBefore.find((row) => !row.groupId);
    const createShare2 = await createLoanAsMember({
      status: "accepted",
      eventId: eventShareA.id,
      eventName: eventShareA.name,
      materiels: [
        {
          materielId: extraShare.id,
          materielName: extraShare.name,
          quantity: 1,
        },
      ],
    });
    const share2Id = createShare2.json?.id as string;
    const share2RowsBefore = await rowsByLoan(share2Id);
    const shareMove = await patchLoan(share1Id, { eventId: eventShareB.id });
    const share1RowsAfter = await rowsByLoan(share1Id);
    const share1RowsAfterB = await rowsByLoanInEvent(share1Id, eventShareB.id);
    const share1RowsAfterA = await rowsByLoanInEvent(share1Id, eventShareA.id);
    const share1HeaderB = share1RowsAfterB.find((row) => !row.groupId);
    const share1AllocB = share1RowsAfterB.find((row) => !!row.groupId);
    const share2RowsAfter = await rowsByLoan(share2Id);
    const share2AllocAfter = share2RowsAfter.find((row) => !!row.groupId);
    const shareHeaderStill = await ctx.getRecord(
      "event_materiel",
      shareHeader?.id as string,
      adminToken,
    );
    const shareAEventsRows = await rowsByEvent(eventShareA.id);
    const shareBEventsRows = await rowsByEvent(eventShareB.id);
    const shareDetach = await patchLoan(share1Id, { eventId: "" });
    const share1RowsDetached = await rowsByLoan(share1Id);
    const share1RowsDetachedB = await rowsByLoanInEvent(
      share1Id,
      eventShareB.id,
    );
    const share2RowsAfterDetach = await rowsByLoan(share2Id);
    const shareAEventsRowsAfter = await rowsByEvent(eventShareA.id);
    const shareBEventsRowsAfter = await rowsByEvent(eventShareB.id);
    check(
      failures,
      "header-partage-conserve-et-changement-evenement",
      (createShare1.status === 200 || createShare1.status === 201) &&
        (createShare2.status === 200 || createShare2.status === 201) &&
        share1RowsBefore.length === 2 &&
        !!shareHeader &&
        share2RowsBefore.length === 1 &&
        share2RowsBefore[0]?.groupId === shareHeader?.id &&
        share2RowsBefore[0]?.loanId === share2Id &&
        shareMove.status === 200 &&
        share1RowsAfter.length === 3 &&
        share1RowsAfterA.length === 1 &&
        share1RowsAfterA[0]?.id === shareHeader?.id &&
        emptyString(share1RowsAfterA[0]?.groupId) &&
        share1RowsAfterB.length === 2 &&
        !!share1HeaderB &&
        share1HeaderB.id !== shareHeader?.id &&
        share1HeaderB.loanId === share1Id &&
        share1HeaderB.status === "to_find" &&
        share1AllocB?.eventId === eventShareB.id &&
        share1AllocB?.quantity === 2 &&
        share1AllocB?.status === "confirmed" &&
        share1AllocB?.groupId === share1HeaderB?.id &&
        share2RowsAfter.length === 1 &&
        share2AllocAfter?.eventId === eventShareA.id &&
        share2AllocAfter?.groupId === shareHeader?.id &&
        shareHeaderStill.status === 200 &&
        shareHeaderStill.json?.eventId === eventShareA.id &&
        shareHeaderStill.json?.loanId === share1Id &&
        emptyString(shareHeaderStill.json?.groupId) &&
        shareAEventsRows.length === 2 &&
        shareBEventsRows.length === 2 &&
        shareDetach.status === 200 &&
        share1RowsDetached.length === 1 &&
        share1RowsDetached[0]?.id === shareHeader?.id &&
        share1RowsDetached[0]?.eventId === eventShareA.id &&
        share1RowsDetachedB.length === 0 &&
        share2RowsAfterDetach.length === 1 &&
        share2RowsAfterDetach[0]?.groupId === shareHeader?.id &&
        shareAEventsRowsAfter.length === 2 &&
        shareBEventsRowsAfter.length === 0,
      `create=${createShare1.status}/${createShare2.status}, rows1=${share1RowsBefore.length}, header=${JSON.stringify(shareHeader ?? null)}, rows2=${share2RowsBefore.length}:${share2RowsBefore[0]?.groupId}, move=${shareMove.status}, rows1After=${share1RowsAfter.length}:A=${share1RowsAfterA.length}:B=${share1RowsAfterB.length}, headerB=${JSON.stringify(share1HeaderB ?? null)}, allocB=${JSON.stringify(share1AllocB ?? null)}, rows2After=${share2RowsAfter.length}:${JSON.stringify(share2AllocAfter ?? null)}, headerStill=${shareHeaderStill.status}:${JSON.stringify(shareHeaderStill.json ?? null)}, rowsA=${shareAEventsRows.length}, rowsB=${shareBEventsRows.length}, detach=${shareDetach.status}, rows1Detached=${share1RowsDetached.length}:B=${share1RowsDetachedB.length}, rows2Detached=${share2RowsAfterDetach.length}, rowsA2=${shareAEventsRowsAfter.length}, rowsB2=${shareBEventsRowsAfter.length}`,
    );

    // =====================================================================
    // 8. Membre non participant : édition d'items, retour, refus/annulation
    // =====================================================================
    const createNp = await createLoanAsMember({
      status: "accepted",
      eventId: eventNp.id,
      eventName: eventNp.name,
      materiels: [
        {
          materielId: materials.ballon.id,
          materielName: materials.ballon.name,
          quantity: 2,
        },
      ],
    });
    const npLoanId = createNp.json?.id as string;
    const createNpRefuse = await createLoanAsMember({
      status: "accepted",
      eventId: eventNp.id,
      eventName: eventNp.name,
      materiels: [
        {
          materielId: materials.tente.id,
          materielName: materials.tente.name,
          quantity: 1,
        },
      ],
    });
    const npRefuseLoanId = createNpRefuse.json?.id as string;
    const createNpCancel = await createLoanAsMember({
      status: "accepted",
      eventId: eventNp.id,
      eventName: eventNp.name,
      materiels: [
        {
          materielId: materials.casse.id,
          materielName: materials.casse.name,
          quantity: 1,
        },
      ],
    });
    const npCancelLoanId = createNpCancel.json?.id as string;
    const npRowsBefore = await rowsByEvent(eventNp.id);
    const removeMemberFromEvent = await ctx.adminRequest(
      `/api/collections/events/records/${eventNp.id}`,
      { method: "PATCH", json: { teams: [] } },
    );
    const npBatch = await batch(memberToken, [
      {
        method: "PATCH",
        url: `/api/collections/materiel_loan/records/${npLoanId}`,
        body: {
          materiels: [
            {
              materielId: materials.ballon.id,
              materielName: materials.ballon.name,
              quantity: 3,
            },
          ],
          notes: "Édité hors participation",
        },
      },
    ]);
    const npLoanAfterBatch = await getLoan(npLoanId);
    const npRowsAfterBatch = await rowsByLoan(npLoanId);
    const npAllocAfterBatch = npRowsAfterBatch.find((row) => !!row.groupId);
    const npReturn = await patchLoan(npLoanId, {
      status: "completed",
      modifications: [
        {
          entryId: "npreturn0000001",
          at: "client-at",
          actorId: "client",
          actorName: "client",
          action: "amended",
        },
      ],
    });
    const npLoanReturned = await getLoan(npLoanId);
    const npRowsReturned = await rowsByLoan(npLoanId);
    const npRefuse = await patchLoan(npRefuseLoanId, { status: "refused" });
    const npRefuseRows = await rowsByLoan(npRefuseLoanId);
    const npCancel = await patchLoan(npCancelLoanId, {
      status: "canceled",
      modifications: [
        {
          entryId: "npcancel0000001",
          at: "client-at",
          actorId: "client",
          actorName: "client",
          action: "amended",
        },
      ],
    });
    const npCancelRows = await rowsByLoan(npCancelLoanId);
    const npCancelLoan = await getLoan(npCancelLoanId);
    const npEventRows = await rowsByEvent(eventNp.id);
    check(
      failures,
      "membre-non-participant-edition-retour-refus-annulation",
      (createNp.status === 200 || createNp.status === 201) &&
        (createNpRefuse.status === 200 || createNpRefuse.status === 201) &&
        (createNpCancel.status === 200 || createNpCancel.status === 201) &&
        npRowsBefore.length === 6 &&
        removeMemberFromEvent.status === 200 &&
        npBatch.status === 200 &&
        npLoanAfterBatch.json?.notes === "Édité hors participation" &&
        npRowsAfterBatch.length === 2 &&
        npAllocAfterBatch?.quantity === 3 &&
        npAllocAfterBatch?.status === "confirmed" &&
        npReturn.status === 200 &&
        npLoanReturned.json?.status === "completed" &&
        npLoanReturned.json?.completedById === member.id &&
        npRowsReturned.length === 2 &&
        npRowsReturned.find((row) => !!row.groupId)?.status === "confirmed" &&
        npRefuse.status === 200 &&
        npRefuseRows.length === 0 &&
        npCancel.status === 200 &&
        npCancelRows.length === 0 &&
        npCancelLoan.json?.status === "canceled" &&
        typeof npCancelLoan.json?.completedAt === "string" &&
        npCancelLoan.json.completedAt.length > 0 &&
        npEventRows.length === 2 &&
        npEventRows.every((row) => row.loanId === npLoanId),
      `create=${createNp.status}/${createNpRefuse.status}/${createNpCancel.status}, rowsBefore=${npRowsBefore.length}, teamsPatch=${removeMemberFromEvent.status}, batch=${npBatch.status}, notes="${npLoanAfterBatch.json?.notes}", rowsAfterBatch=${npRowsAfterBatch.length}, alloc=${JSON.stringify(npAllocAfterBatch ?? null)}, return=${npReturn.status}:${npLoanReturned.json?.status}/${npLoanReturned.json?.completedById}, rowsReturned=${npRowsReturned.length}, refuse=${npRefuse.status}:${npRefuseRows.length}, cancel=${npCancel.status}:${npCancelRows.length}:${npCancelLoan.json?.status}, eventRows=${npEventRows.length}:${npEventRows.map((row) => String(row.loanId)).join(",")}`,
    );

    // =====================================================================
    // 9. Garde du lien événement : eventId créé ou changé vers événement interdit
    // =====================================================================
    const attemptGuard = async (id: string, eventId: string) => {
      const res = await ctx.request("/api/collections/materiel_loan/records", {
        method: "POST",
        token: memberToken,
        json: memberLoanBody({ id, eventId, eventName: "Cible" }),
      });
      await sleep(30);
      const loanRes = await getLoan(id);
      const rows = await rowsByLoan(id);
      return { res, loanRes, rows };
    };
    const guardNonParticipantId = probeId("gdnp", suffix);
    const guardCanceledId = probeId("gdcanc", suffix);
    const guardArchiveId = probeId("gdarch", suffix);
    const guardPastId = probeId("gdpast", suffix);
    const guardNonParticipant = await attemptGuard(
      guardNonParticipantId,
      eventNp.id,
    );
    const guardCanceled = await attemptGuard(guardCanceledId, eventCanceled.id);
    const guardArchive = await attemptGuard(guardArchiveId, eventArchive.id);
    const guardPast = await attemptGuard(guardPastId, eventPast.id);
    check(
      failures,
      "garde-d8-creation-refus-sans-ecriture",
      guardNonParticipant.res.status === 403 &&
        guardNonParticipant.loanRes.status === 404 &&
        guardNonParticipant.rows.length === 0 &&
        guardCanceled.res.status === 400 &&
        guardCanceled.loanRes.status === 404 &&
        guardCanceled.rows.length === 0 &&
        guardArchive.res.status === 400 &&
        guardArchive.loanRes.status === 404 &&
        guardArchive.rows.length === 0 &&
        guardPast.res.status === 400 &&
        guardPast.loanRes.status === 404 &&
        guardPast.rows.length === 0,
      `nonParticipant=${guardNonParticipant.res.status}/${guardNonParticipant.loanRes.status}/${guardNonParticipant.rows.length}, canceled=${guardCanceled.res.status}/${guardCanceled.loanRes.status}/${guardCanceled.rows.length}, archive=${guardArchive.res.status}/${guardArchive.loanRes.status}/${guardArchive.rows.length}, past=${guardPast.res.status}/${guardPast.loanRes.status}/${guardPast.rows.length}`,
    );

    const createGuard = await createLoanAsMember({
      status: "accepted",
      eventId: eventGuest.id,
      eventName: eventGuest.name,
      materiels: [
        {
          materielId: materials.ballon.id,
          materielName: materials.ballon.name,
          quantity: 1,
        },
      ],
    });
    const guardLoanId = createGuard.json?.id as string;
    const guardRowsBefore = await rowsByLoan(guardLoanId);
    const guardChangeNonParticipant = await patchLoan(guardLoanId, {
      eventId: eventNp.id,
    });
    const guardLoanAfterNonParticipant = await getLoan(guardLoanId);
    const guardRowsAfterNonParticipant = await rowsByLoan(guardLoanId);
    const guardChangePast = await patchLoan(guardLoanId, {
      eventId: eventPast.id,
    });
    const guardLoanAfterPast = await getLoan(guardLoanId);
    const guardRowsAfterPast = await rowsByLoan(guardLoanId);
    const guardNoLeakInNp = await rowsByLoan(guardLoanId);
    check(
      failures,
      "garde-d8-changement-refus-et-rollback",
      (createGuard.status === 200 || createGuard.status === 201) &&
        guardRowsBefore.length === 2 &&
        guardChangeNonParticipant.status === 403 &&
        guardLoanAfterNonParticipant.json?.eventId === eventGuest.id &&
        guardRowsAfterNonParticipant.length === 2 &&
        guardRowsAfterNonParticipant.every(
          (row) => row.eventId === eventGuest.id,
        ) &&
        guardChangePast.status === 400 &&
        guardLoanAfterPast.json?.eventId === eventGuest.id &&
        guardRowsAfterPast.length === 2 &&
        guardRowsAfterPast.every((row) => row.eventId === eventGuest.id) &&
        guardNoLeakInNp.every((row) => row.eventId !== eventNp.id),
      `create=${createGuard.status}, rows=${guardRowsBefore.length}, nonParticipant=${guardChangeNonParticipant.status}:${guardLoanAfterNonParticipant.json?.eventId}, rowsNonParticipant=${guardRowsAfterNonParticipant.length}, past=${guardChangePast.status}:${guardLoanAfterPast.json?.eventId}, rowsPast=${guardRowsAfterPast.length}, leak=${guardNoLeakInNp.filter((row) => row.eventId === eventNp.id).length}`,
    );

    // =====================================================================
    // 10. Superuser et chemin emprunteur : aucune projection automatique
    // =====================================================================
    const adminLoanId = probeId("gdadmin", suffix);
    const adminCreate = await ctx.request(
      "/api/collections/materiel_loan/records",
      {
        method: "POST",
        token: adminToken,
        json: memberLoanBody({
          id: adminLoanId,
          status: "accepted",
          eventId: eventMain.id,
          eventName: eventMain.name,
          materiels: [
            {
              materielId: materials.ballon.id,
              materielName: materials.ballon.name,
              quantity: 1,
            },
          ],
        }),
      },
    );
    const adminRowsAfterCreate = await rowsByLoan(adminLoanId);
    const adminUpdate = await patchLoan(
      adminLoanId,
      { status: "completed" },
      adminToken,
    );
    const adminRowsAfterUpdate = await rowsByLoan(adminLoanId);

    const borrowerLoanId = probeId("gdbow", suffix);
    const borrowerCreate = await ctx.request(
      "/api/collections/materiel_loan/records",
      {
        method: "POST",
        token: actors.borrower.token,
        json: {
          id: borrowerLoanId,
          ownerId: team.id,
          ownerName: team.name,
          borrowerUser: actors.borrower.id,
          responsibleId: actors.borrower.id,
          responsibleName: actors.borrower.name,
          createdBy: actors.borrower.id,
          startDate: day(2),
          endDate: day(4),
          status: "asked",
          eventId: eventMain.id,
          eventName: eventMain.name,
          materiels: [
            {
              materielId: materials.ballon.id,
              materielName: materials.ballon.name,
              quantity: 1,
            },
          ],
          notes: "",
        },
      },
    );
    const borrowerLoanStored = await getLoan(borrowerLoanId);
    const borrowerRows = await rowsByLoan(borrowerLoanId);
    check(
      failures,
      "superuser-et-chemin-emprunteur-sans-projection",
      (adminCreate.status === 200 || adminCreate.status === 201) &&
        adminRowsAfterCreate.length === 0 &&
        adminUpdate.status === 200 &&
        adminRowsAfterUpdate.length === 0 &&
        borrowerCreate.status === 400 &&
        borrowerLoanStored.status === 404 &&
        borrowerRows.length === 0,
      `adminCreate=${adminCreate.status}, adminRows=${adminRowsAfterCreate.length}/${adminRowsAfterUpdate.length}, adminUpdate=${adminUpdate.status}, borrower=${borrowerCreate.status}, borrowerLoan=${borrowerLoanStored.status}, borrowerRows=${borrowerRows.length}`,
    );

    // =====================================================================
    // 11. Tolérance API : PATCH puis DELETE directs d'une allocation
    //     réconciliés par la planification suivante
    // =====================================================================
    const createTol = await createLoanAsMember({
      status: "accepted",
      eventId: eventTol.id,
      eventName: eventTol.name,
      materiels: [
        {
          materielId: materials.ballon.id,
          materielName: materials.ballon.name,
          quantity: 2,
        },
      ],
    });
    const tolLoanId = createTol.json?.id as string;
    const tolRowsBefore = await rowsByLoan(tolLoanId);
    const tolHeader = tolRowsBefore.find((row) => !row.groupId);
    const tolAlloc = tolRowsBefore.find((row) => !!row.groupId);
    const directPatch = await ctx.request(
      `/api/collections/event_materiel/records/${tolAlloc?.id}`,
      {
        method: "PATCH",
        token: memberToken,
        json: { quantity: 7, status: "to_find" },
      },
    );
    const tolAllocAfterPatch = await ctx.getRecord(
      "event_materiel",
      tolAlloc?.id as string,
      adminToken,
    );
    const reconcileAfterPatch = await patchLoan(tolLoanId, {
      notes: "Réconciliation après PATCH direct",
    });
    const tolRowsAfterPatchReconcile = await rowsByLoan(tolLoanId);
    const tolAllocReconciled = tolRowsAfterPatchReconcile.find(
      (row) => !!row.groupId,
    );
    const directDelete = await ctx.request(
      `/api/collections/event_materiel/records/${tolAlloc?.id}`,
      { method: "DELETE", token: memberToken },
    );
    const tolAllocDeleted = await ctx.getRecord(
      "event_materiel",
      tolAlloc?.id as string,
      adminToken,
    );
    const reconcileAfterDelete = await patchLoan(tolLoanId, {
      notes: "Réconciliation après DELETE direct",
    });
    const tolRowsAfterDeleteReconcile = await rowsByLoan(tolLoanId);
    const tolAllocRecreated = tolRowsAfterDeleteReconcile.find(
      (row) => !!row.groupId,
    );
    const tolHeaderAfter = await ctx.getRecord(
      "event_materiel",
      tolHeader?.id as string,
      adminToken,
    );
    check(
      failures,
      "tolerance-api-patch-delete-reconcilies",
      (createTol.status === 200 || createTol.status === 201) &&
        tolRowsBefore.length === 2 &&
        !!tolAlloc &&
        directPatch.status === 200 &&
        tolAllocAfterPatch.json?.quantity === 7 &&
        tolAllocAfterPatch.json?.status === "to_find" &&
        reconcileAfterPatch.status === 200 &&
        tolRowsAfterPatchReconcile.length === 2 &&
        tolAllocReconciled?.id === tolAlloc?.id &&
        tolAllocReconciled?.quantity === 2 &&
        tolAllocReconciled?.status === "confirmed" &&
        (directDelete.status === 200 || directDelete.status === 204) &&
        tolAllocDeleted.status === 404 &&
        reconcileAfterDelete.status === 200 &&
        tolRowsAfterDeleteReconcile.length === 2 &&
        !!tolAllocRecreated &&
        tolAllocRecreated?.id === tolAlloc?.id &&
        tolAllocRecreated?.quantity === 2 &&
        tolAllocRecreated?.status === "confirmed" &&
        tolAllocRecreated?.sourceMaterielId === materials.ballon.id &&
        tolAllocRecreated?.groupId === tolHeader?.id &&
        tolHeaderAfter.status === 200 &&
        tolHeaderAfter.json?.quantity === 2,
      `create=${createTol.status}, alloc=${JSON.stringify(tolAlloc ?? null)}, patch=${directPatch.status}:${tolAllocAfterPatch.json?.quantity}/${tolAllocAfterPatch.json?.status}, reconcile=${reconcileAfterPatch.status}:${JSON.stringify(tolAllocReconciled ?? null)}, delete=${directDelete.status}/${tolAllocDeleted.status}, reconcile2=${reconcileAfterDelete.status}:${JSON.stringify(tolAllocRecreated ?? null)}, header=${tolHeaderAfter.status}:${tolHeaderAfter.json?.quantity}`,
    );

    // =====================================================================
    // 12. Lignes manuelles intactes + suppression membre (directe et batch)
    // =====================================================================
    const createBatchLoanId = probeId("gdbatch", suffix);
    const batchCreate = await batch(memberToken, [
      {
        method: "POST",
        url: "/api/collections/materiel_loan/records",
        body: memberLoanBody({
          id: createBatchLoanId,
          status: "accepted",
          eventId: eventMain.id,
          eventName: eventMain.name,
          materiels: [
            {
              materielId: extraD.id,
              materielName: extraD.name,
              quantity: 2,
            },
          ],
        }),
      },
    ]);
    await sleep(50);
    const batchCreatedLoan = await getLoan(createBatchLoanId);
    const batchCreatedRows = await rowsByLoan(createBatchLoanId);
    const batchDelete = await batch(memberToken, [
      {
        method: "DELETE",
        url: `/api/collections/materiel_loan/records/${createBatchLoanId}`,
      },
    ]);
    await sleep(50);
    const batchDeletedLoan = await getLoan(createBatchLoanId);
    const batchDeletedRows = await rowsByLoan(createBatchLoanId);

    const createDirectDelete = await createLoanAsMember({
      status: "accepted",
      eventId: eventGuest.id,
      eventName: eventGuest.name,
      materiels: [
        {
          materielId: extraD.id,
          materielName: extraD.name,
          quantity: 1,
        },
      ],
    });
    const directDeleteLoanId = createDirectDelete.json?.id as string;
    const directDeleteRowsBefore = await rowsByLoan(directDeleteLoanId);
    const directLoanDelete = await ctx.request(
      `/api/collections/materiel_loan/records/${directDeleteLoanId}`,
      { method: "DELETE", token: memberToken },
    );
    await sleep(50);
    const directDeletedLoan = await getLoan(directDeleteLoanId);
    const directDeleteRowsAfter = await rowsByLoan(directDeleteLoanId);
    check(
      failures,
      "batch-create-delete-et-suppression-directe-lignes-manuelles",
      batchCreate.status === 200 &&
        batchCreatedLoan.json?.id === createBatchLoanId &&
        batchCreatedRows.length === 2 &&
        batchCreatedRows.find((row) => !!row.groupId)?.status === "confirmed" &&
        batchDelete.status === 200 &&
        batchDeletedLoan.status === 404 &&
        batchDeletedRows.length === 0 &&
        (createDirectDelete.status === 200 ||
          createDirectDelete.status === 201) &&
        directDeleteRowsBefore.length === 2 &&
        (directLoanDelete.status === 200 || directLoanDelete.status === 204) &&
        directDeletedLoan.status === 404 &&
        directDeleteRowsAfter.length === 0 &&
        (await manualRowsIntact()),
      `batchCreate=${batchCreate.status}:loan=${batchCreatedLoan.status}:rows=${batchCreatedRows.length}:alloc=${batchCreatedRows.find((row) => !!row.groupId)?.status}, batchDelete=${batchDelete.status}:${batchDelete.text.slice(0, 200)}:loan=${batchDeletedLoan.status}:rows=${batchDeletedRows.length}, directCreate=${createDirectDelete.status}, before=${directDeleteRowsBefore.length}, delete=${directLoanDelete.status}:loan=${directDeletedLoan.status}:rows=${directDeleteRowsAfter.length}, manual=${await manualRowsIntact()}`,
    );

    // --- Tout est réconcilié : lignes manuelles encore présentes ---------
    check(
      failures,
      "lignes-manuelles-intactes-fin-de-sonde",
      await manualRowsIntact(),
      "header et allocation manuels inchangés après toute la séquence",
    );
  } finally {
    await ctx.stop();
  }

  console.log(
    failures.length === 0
      ? "VERDICT global: ok — hook membre projection, statuts, A→B, garde du lien événement, batch, tolérance API et trace vérifiés"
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
  process.exit(1);
});

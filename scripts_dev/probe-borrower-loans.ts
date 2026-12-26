/**
 * Sonde 05–06 — édition, annulation et déclaration de retour d'un prêt par
 * l'emprunteur (`POST /api/enka/borrower-loan-update`,
 * `POST /api/enka/borrower-loan-cancel`, `POST /api/enka/borrower-loan-return`)
 * contre une instance PocketBase jetable (harnais partagé
 * `probe-borrower-harness.ts`, gelé).
 *
 * Vérifie le branchement réel :
 *   - enveloppes (401 sans session, 404 prêt inconnu, 400 sans entryId ou
 *     avec un champ interdit `ownerId`/`status`/`borrowerUser`/`responsibleId` ;
 *     `eventName` ignoré, forcé serveur) ;
 *   - édition `asked`, `accepted` avant/au jour de début (champs restreints le
 *     jour de début), refus après le jour de début et sur terminal/retourné ;
 *   - validation dates/catalogue/quantités/stock exploitable frais/notes et
 *     plafond de 5 demandes `asked` en excluant le prêt courant ;
 *   - journal `modifications` fusionné (`amended`, acteur de session,
 *     horodatage), tampon de clôture, projection de réponse minimale ;
 *   - idempotence `entryId` (update encore dans la fenêtre → no-op, hors
 *     fenêtre → 400 ; cancel `entryId` + `canceled` → no-op, autre état → 400,
 *     terminal sans `entryId` → 400 « Prêt déjà clos. ») ;
 *   - autorisations : emprunteur actif/révoqué par équipe du prêt,
 *     multi-équipes, autre emprunteur / outsider / membre / équipe sans ligne ;
 *   - annulation active (`asked`/`accepted` jusqu'au jour de début inclus) et
 *     révoquée (`accepted` seulement) — prêts sans événement lié : aucune
 *     projection d'événement créée ni retirée ;
 *   - déclaration de retour : réglage `allowBorrowerReturn` requis (403 sinon,
 *     actif comme révoqué), validation des déclarations bornées, stock frais
 *     décrémenté / `repairQuantity` incrémenté, refus perte > stock frais,
 *     clôture `completed` tamponnée + journal `amended`, idempotence/rejeu
 *     sans double décrément — prêts sans événement lié : aucune projection
 *     d'événement créée ni retirée ;
 *   - SSE reçu par un membre abonné et bump `updated` (update, cancel et
 *     retour, prêt et matériels).
 *
 * Rejouable : `bun run scripts_dev/probe-borrower-loans.ts`.
 * L'instance est jetable (copie temporaire) et supprimée à la sortie.
 */
import {
  check,
  createBorrowerProbe,
  type BorrowerProbeContext,
  type CheckFailure,
  type ProbeActor,
  type ProbeResponse,
} from "./probe-borrower-harness";

const UPDATE_ROUTE = "/api/enka/borrower-loan-update";
const CANCEL_ROUTE = "/api/enka/borrower-loan-cancel";
const RETURN_ROUTE = "/api/enka/borrower-loan-return";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function day(offset: number): string {
  const base = new Date();
  base.setUTCHours(0, 0, 0, 0);
  return new Date(base.getTime() + offset * 86400000)
    .toISOString()
    .slice(0, 10);
}

interface SseEvent {
  event: string;
  data: string;
}

/** Client SSE minimal pour `/api/realtime` (fetch streaming Bun). */
class RealtimeSse {
  #controller = new AbortController();
  #events: SseEvent[] = [];

  async connect(base: string): Promise<void> {
    const res = await fetch(`${base}/api/realtime`, {
      headers: { Accept: "text/event-stream" },
      signal: this.#controller.signal,
    });
    if (res.status !== 200 || !res.body) {
      throw new Error(`realtime connect failed: ${res.status}`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    (async () => {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let idx: number;
          while ((idx = buffer.indexOf("\n\n")) !== -1) {
            const raw = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            let event = "";
            let data = "";
            for (const line of raw.split("\n")) {
              if (line.startsWith("event:")) event = line.slice(6).trim();
              else if (line.startsWith("data:")) data += line.slice(5).trim();
            }
            if (event || data) this.#events.push({ event, data });
          }
        }
      } catch {
        // abort attendu en sortie
      }
    })();
  }

  async waitFor(
    predicate: (event: SseEvent) => boolean,
    timeoutMs: number,
  ): Promise<SseEvent | null> {
    const deadline = Date.now() + timeoutMs;
    let index = 0;
    for (;;) {
      for (; index < this.#events.length; index++) {
        if (predicate(this.#events[index])) return this.#events[index];
      }
      if (Date.now() > deadline) return null;
      await sleep(50);
    }
  }

  close(): void {
    this.#controller.abort();
  }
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

function materielsOf(record: Record<string, any> | undefined): any[] {
  const raw = record?.materiels;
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

function keysOf(value: unknown): string {
  return JSON.stringify(
    Object.keys((value ?? {}) as Record<string, unknown>).sort(),
  );
}

function messageOf(response: ProbeResponse): string {
  return String(response.json?.message ?? "");
}

function messageIncludes(response: ProbeResponse, part: string): boolean {
  return messageOf(response).toLowerCase().includes(part.toLowerCase());
}

const PROJECTED_KEYS = keysOf({
  id: "",
  status: "",
  startDate: "",
  endDate: "",
  expectedReturnDate: "",
  eventId: "",
  eventName: "",
  materiels: [],
  notes: "",
  returnNotes: "",
  returnedAt: "",
  completedAt: "",
  completedByName: "",
  modifications: [],
});

const PROJECTED_MODIFICATION_KEYS = keysOf({
  at: "",
  actorName: "",
  action: "",
});

async function main(): Promise<void> {
  const failures: CheckFailure[] = [];
  const suffix = Date.now().toString(36);
  const ctx: BorrowerProbeContext = await createBorrowerProbe({ suffix });
  const sse = new RealtimeSse();

  const today = day(0);
  const callUpdate = (
    token: string | undefined,
    body: Record<string, unknown>,
  ) => ctx.request(UPDATE_ROUTE, { method: "POST", token, json: body });
  const callCancel = (
    token: string | undefined,
    body: Record<string, unknown>,
  ) => ctx.request(CANCEL_ROUTE, { method: "POST", token, json: body });
  const callReturn = (
    token: string | undefined,
    body: Record<string, unknown>,
  ) => ctx.request(RETURN_ROUTE, { method: "POST", token, json: body });
  const adminLoan = async (id: string) => {
    const res = await ctx.getRecord("materiel_loan", id, ctx.adminToken);
    return res.json as Record<string, any>;
  };
  const adminMateriel = async (id: string) => {
    const res = await ctx.getRecord("materiel", id, ctx.adminToken);
    return res.json as Record<string, any>;
  };
  const patchLoan = (id: string, body: Record<string, unknown>) =>
    ctx.request(`/api/collections/materiel_loan/records/${id}`, {
      method: "PATCH",
      token: ctx.adminToken,
      json: body,
    });

  try {
    const { actors, adminToken } = ctx;

    // --- Équipe A et catalogue dédiés -------------------------------------
    const teamA = await ctx.createTeam({
      name: `Equipe prets ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id, actors.member.id],
    });
    await ctx.createBorrowerLine({
      team: teamA.id,
      user: actors.borrower.id,
      status: "active",
      source: "link",
    });
    await ctx.createBorrowerLine({
      team: teamA.id,
      user: actors.revoked.id,
      status: "revoked",
      source: "link",
      revokedAt: new Date().toISOString(),
      revokedBy: actors.owner.id,
    });
    const otherBorrower = await ctx.createUser("otherb");
    await ctx.createBorrowerLine({
      team: teamA.id,
      user: otherBorrower.id,
      status: "active",
      source: "invitation",
    });

    const ballon = await ctx.createMateriel({
      name: `Ballon prets ${suffix}`,
      teamId: teamA.id,
      quantity: 10,
      repairQuantity: 0,
    });
    const tente = await ctx.createMateriel({
      name: `Tente prets ${suffix}`,
      teamId: teamA.id,
      quantity: 4,
      repairQuantity: 1,
    });
    const casse = await ctx.createMateriel({
      name: `Casse prets ${suffix}`,
      teamId: teamA.id,
      quantity: 1,
      repairQuantity: 1,
    });

    const makeLoanA = (
      input: Record<string, unknown>,
      borrower: ProbeActor = actors.borrower,
    ) =>
      ctx.createLoan({
        ownerId: teamA.id,
        ownerName: teamA.name,
        borrowerUser: borrower.id,
        responsibleId: borrower.id,
        responsibleName: borrower.name,
        createdBy: borrower.id,
        notes: "",
        modifications: [],
        ...input,
      });

    // =====================================================================
    // 1. Enveloppes : 401, 404, 400 sans entryId / champ interdit
    // =====================================================================
    const envelopeLoan = await makeLoanA({
      status: "asked",
      startDate: day(4),
      endDate: day(6),
      materiels: [{ materielId: ballon.id, materielName: "Faux", quantity: 1 }],
    });
    const noAuth = await callUpdate(undefined, {
      loanId: envelopeLoan.id,
      clientToday: today,
      entryId: "envelope-noauth",
      notes: "x",
    });
    const unknownLoan = await callUpdate(actors.borrower.token, {
      loanId: "loan-inconnu-0001",
      clientToday: today,
      entryId: "envelope-unknown",
      notes: "x",
    });
    const noEntry = await callUpdate(actors.borrower.token, {
      loanId: envelopeLoan.id,
      clientToday: today,
      notes: "x",
    });
    const noLoanId = await callUpdate(actors.borrower.token, {
      clientToday: today,
      entryId: "envelope-noloan",
      notes: "x",
    });
    const forbiddenStatuses: number[] = [];
    for (const field of [
      "ownerId",
      "status",
      "borrowerUser",
      "responsibleId",
    ]) {
      const res = await callUpdate(actors.borrower.token, {
        loanId: envelopeLoan.id,
        clientToday: today,
        entryId: `envelope-${field}`,
        [field]: field === "status" ? "asked" : "valeur",
        notes: "x",
      });
      forbiddenStatuses.push(res.status);
    }
    const envelopeAfter = await adminLoan(envelopeLoan.id);
    check(
      failures,
      "enveloppes-401-404-400-champs-interdits",
      noAuth.status === 401 &&
        unknownLoan.status === 404 &&
        noEntry.status === 400 &&
        noLoanId.status === 400 &&
        forbiddenStatuses.length === 4 &&
        forbiddenStatuses.every((status) => status === 400) &&
        modificationsOf(envelopeAfter).length === 0,
      `sansAuth=${noAuth.status}, inconnu=${unknownLoan.status}, sansEntry=${noEntry.status}, sansLoan=${noLoanId.status}, interdits=${forbiddenStatuses.join(",")}`,
    );

    // =====================================================================
    // 2. Update asked : succès, champs, journal, projection minimale
    // =====================================================================
    const updAskedEntryId = "upd-asked-000001";
    const updateRes = await callUpdate(actors.borrower.token, {
      loanId: envelopeLoan.id,
      clientToday: today,
      entryId: updAskedEntryId,
      startDate: day(5),
      endDate: day(7),
      materiels: [
        { materielId: ballon.id, materielName: "Faux nom", quantity: 3 },
      ],
      notes: "Note modifiée",
      eventName: "Nom client piege",
    });
    const updStored = await adminLoan(envelopeLoan.id);
    const updStoredMods = modificationsOf(updStored);
    check(
      failures,
      "update-asked-succes-journal-projection",
      updateRes.status === 200 &&
        updateRes.json?.status === "asked" &&
        String(updateRes.json?.startDate ?? "").startsWith(day(5)) &&
        String(updateRes.json?.endDate ?? "").startsWith(day(7)) &&
        updateRes.json?.notes === "Note modifiée" &&
        updateRes.json?.eventId === "" &&
        updateRes.json?.eventName === "" &&
        Array.isArray(updateRes.json?.materiels) &&
        updateRes.json.materiels[0]?.materielName === ballon.name &&
        updateRes.json.materiels[0]?.quantity === 3 &&
        keysOf(updateRes.json) === PROJECTED_KEYS &&
        JSON.stringify(updateRes.json).indexOf(updAskedEntryId) === -1 &&
        JSON.stringify(updateRes.json).indexOf('"actorId"') === -1 &&
        Array.isArray(updateRes.json?.modifications) &&
        updateRes.json.modifications.length === 1 &&
        keysOf(updateRes.json.modifications[0]) ===
          PROJECTED_MODIFICATION_KEYS &&
        updateRes.json.modifications[0]?.action === "amended" &&
        updateRes.json.modifications[0]?.actorName === actors.borrower.name &&
        updStoredMods.length === 1 &&
        updStoredMods[0]?.entryId === updAskedEntryId &&
        updStoredMods[0]?.actorId === actors.borrower.id &&
        updStoredMods[0]?.actorName === actors.borrower.name &&
        updStoredMods[0]?.action === "amended" &&
        typeof updStoredMods[0]?.at === "string" &&
        updStoredMods[0].at.length > 0 &&
        updStored.status === "asked" &&
        updStored.borrowerUser === actors.borrower.id &&
        updStored.ownerId === teamA.id &&
        updStored.createdBy === actors.borrower.id &&
        updStored.eventId === "" &&
        updStored.eventName === "" &&
        updStored.completedAt === "" &&
        updStored.completedById === "",
      `→ ${updateRes.status} ${JSON.stringify({
        keys: keysOf(updateRes.json),
        status: updateRes.json?.status,
        dates: [updateRes.json?.startDate, updateRes.json?.endDate],
        notes: updateRes.json?.notes,
        materiels: updateRes.json?.materiels,
        mods: updStoredMods,
      })}`,
    );

    // =====================================================================
    // 3. Fenêtres accepted : avant début, jour de début, après début
    // =====================================================================
    const beforeLoan = await makeLoanA({
      status: "accepted",
      startDate: day(2),
      endDate: day(4),
      materiels: [
        { materielId: ballon.id, materielName: "Ancien", quantity: 2 },
      ],
      notes: "Avant",
    });
    const beforeRes = await callUpdate(actors.borrower.token, {
      loanId: beforeLoan.id,
      clientToday: today,
      entryId: "upd-before-000001",
      notes: "Avant modifié",
    });
    const beforeStored = await adminLoan(beforeLoan.id);

    const startDayLoan = await makeLoanA({
      status: "accepted",
      startDate: day(0),
      endDate: day(2),
      materiels: [
        { materielId: ballon.id, materielName: "Ancien", quantity: 2 },
      ],
      notes: "Jour début",
    });
    const startRefused = await callUpdate(actors.borrower.token, {
      loanId: startDayLoan.id,
      clientToday: today,
      entryId: "upd-startday-refus",
      startDate: day(1),
    });
    const notesRefused = await callUpdate(actors.borrower.token, {
      loanId: startDayLoan.id,
      clientToday: today,
      entryId: "upd-startday-notes",
      notes: "Interdit",
    });
    const startEndRes = await callUpdate(actors.borrower.token, {
      loanId: startDayLoan.id,
      clientToday: today,
      entryId: "upd-startday-end",
      endDate: day(4),
    });
    const startItemsRes = await callUpdate(actors.borrower.token, {
      loanId: startDayLoan.id,
      clientToday: today,
      entryId: "upd-startday-items",
      materiels: [{ materielId: ballon.id, materielName: "Faux", quantity: 4 }],
    });
    const startDayStored = await adminLoan(startDayLoan.id);

    const afterStartLoan = await makeLoanA({
      status: "accepted",
      startDate: day(-2),
      endDate: day(1),
      materiels: [
        { materielId: ballon.id, materielName: "Ancien", quantity: 2 },
      ],
      notes: "Après",
    });
    const afterEndRefused = await callUpdate(actors.borrower.token, {
      loanId: afterStartLoan.id,
      clientToday: today,
      entryId: "upd-after-end",
      endDate: day(5),
    });
    const afterNotesRefused = await callUpdate(actors.borrower.token, {
      loanId: afterStartLoan.id,
      clientToday: today,
      entryId: "upd-after-notes",
      notes: "Interdit",
    });
    const afterStored = await adminLoan(afterStartLoan.id);

    const terminalLoan = await makeLoanA({
      status: "completed",
      startDate: day(2),
      endDate: day(4),
      returnedAt: `${day(0)}T09:00:00.000Z`,
      materiels: [
        { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
      ],
    });
    const terminalUpdate = await callUpdate(actors.borrower.token, {
      loanId: terminalLoan.id,
      clientToday: today,
      entryId: "upd-terminal",
      notes: "x",
    });
    const returnedLoan = await makeLoanA({
      status: "accepted",
      startDate: day(2),
      endDate: day(4),
      returnedAt: `${day(0)}T09:00:00.000Z`,
      materiels: [
        { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
      ],
    });
    const returnedUpdate = await callUpdate(actors.borrower.token, {
      loanId: returnedLoan.id,
      clientToday: today,
      entryId: "upd-returned",
      notes: "x",
    });
    check(
      failures,
      "update-fenetres-accepted-terminal",
      beforeRes.status === 200 &&
        beforeStored.notes === "Avant modifié" &&
        String(beforeStored.startDate ?? "").startsWith(day(2)) &&
        startRefused.status === 400 &&
        notesRefused.status === 400 &&
        startEndRes.status === 200 &&
        startItemsRes.status === 200 &&
        String(startDayStored.endDate ?? "").startsWith(day(4)) &&
        String(startDayStored.startDate ?? "").startsWith(day(0)) &&
        startDayStored.notes === "Jour début" &&
        materielsOf(startDayStored)[0]?.quantity === 4 &&
        materielsOf(startDayStored)[0]?.materielName === ballon.name &&
        afterEndRefused.status === 400 &&
        afterNotesRefused.status === 400 &&
        String(afterStored.endDate ?? "").startsWith(day(1)) &&
        afterStored.notes === "Après" &&
        terminalUpdate.status === 400 &&
        messageOf(terminalUpdate) === "Prêt déjà clos." &&
        returnedUpdate.status === 400,
      `avant=${beforeRes.status}:${beforeStored.notes}, début startDate=${startRefused.status}, notes=${notesRefused.status}, end=${startEndRes.status}, items=${startItemsRes.status} stock=${startDayStored.endDate}/${startDayStored.notes}/${materielsOf(startDayStored)[0]?.quantity}, après=${afterEndRefused.status}/${afterNotesRefused.status} end=${afterStored.endDate}, terminal=${terminalUpdate.status}:${messageOf(terminalUpdate)}, retourné=${returnedUpdate.status}`,
    );

    // =====================================================================
    // 4. Validation dates, items, stock frais, notes et plafond
    // =====================================================================
    const validationLoan = await makeLoanA({
      status: "asked",
      startDate: day(7),
      endDate: day(8),
      materiels: [
        { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
      ],
    });
    const badDate = await callUpdate(actors.borrower.token, {
      loanId: validationLoan.id,
      clientToday: today,
      entryId: "val-bad-date",
      startDate: "2026-02-30",
    });
    const badOrder = await callUpdate(actors.borrower.token, {
      loanId: validationLoan.id,
      clientToday: today,
      entryId: "val-order",
      startDate: day(9),
    });
    const emptyItems = await callUpdate(actors.borrower.token, {
      loanId: validationLoan.id,
      clientToday: today,
      entryId: "val-empty",
      materiels: [],
    });
    const unknownItem = await callUpdate(actors.borrower.token, {
      loanId: validationLoan.id,
      clientToday: today,
      entryId: "val-unknown",
      materiels: [{ materielId: "mat-inconnu", quantity: 1 }],
    });
    const duplicateItem = await callUpdate(actors.borrower.token, {
      loanId: validationLoan.id,
      clientToday: today,
      entryId: "val-duplicate",
      materiels: [
        { materielId: ballon.id, quantity: 1 },
        { materielId: ballon.id, quantity: 2 },
      ],
    });
    const zeroQuantity = await callUpdate(actors.borrower.token, {
      loanId: validationLoan.id,
      clientToday: today,
      entryId: "val-zero",
      materiels: [{ materielId: ballon.id, quantity: 0 }],
    });
    const overStock = await callUpdate(actors.borrower.token, {
      loanId: validationLoan.id,
      clientToday: today,
      entryId: "val-overstock",
      materiels: [{ materielId: tente.id, quantity: 4 }],
    });
    const zeroStock = await callUpdate(actors.borrower.token, {
      loanId: validationLoan.id,
      clientToday: today,
      entryId: "val-zerostock",
      materiels: [{ materielId: casse.id, quantity: 1 }],
    });
    const notesTooLong = await callUpdate(actors.borrower.token, {
      loanId: validationLoan.id,
      clientToday: today,
      entryId: "val-notes",
      notes: "a".repeat(501),
    });
    const validationStored = await adminLoan(validationLoan.id);
    check(
      failures,
      "update-validation-dates-items-stock-notes",
      badDate.status === 400 &&
        messageIncludes(badDate, "Date") &&
        badOrder.status === 400 &&
        messageIncludes(badOrder, "postérieure") &&
        emptyItems.status === 400 &&
        unknownItem.status === 400 &&
        duplicateItem.status === 400 &&
        zeroQuantity.status === 400 &&
        overStock.status === 400 &&
        messageIncludes(overStock, tente.name) &&
        zeroStock.status === 400 &&
        messageIncludes(zeroStock, casse.name) &&
        notesTooLong.status === 400 &&
        messageIncludes(notesTooLong, "500") &&
        modificationsOf(validationStored).length === 0,
      `date=${badDate.status}:${messageOf(badDate)}, ordre=${badOrder.status}:${messageOf(badOrder)}, vide=${emptyItems.status}, inconnu=${unknownItem.status}, double=${duplicateItem.status}, zéro=${zeroQuantity.status}, stock=${overStock.status}:${messageOf(overStock)}, casse=${zeroStock.status}:${messageOf(zeroStock)}, notes=${notesTooLong.status}:${messageOf(notesTooLong)}, mods=${modificationsOf(validationStored).length}`,
    );

    // Plafond 5 `asked` du couple, prêt courant exclu : 5 autres refusent,
    // 4 autres laissent passer.
    const capTeam = await ctx.createTeam({
      name: `Equipe plafond ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id],
    });
    await ctx.createBorrowerLine({
      team: capTeam.id,
      user: actors.borrower.id,
      status: "active",
      source: "link",
    });
    const capBallon = await ctx.createMateriel({
      name: `Ballon plafond ${suffix}`,
      teamId: capTeam.id,
      quantity: 10,
      repairQuantity: 0,
    });
    const capLoan = await ctx.createLoan({
      ownerId: capTeam.id,
      ownerName: capTeam.name,
      status: "asked",
      borrowerUser: actors.borrower.id,
      responsibleId: actors.borrower.id,
      responsibleName: actors.borrower.name,
      createdBy: actors.borrower.id,
      startDate: day(10),
      endDate: day(11),
      materiels: [
        { materielId: capBallon.id, materielName: capBallon.name, quantity: 1 },
      ],
      notes: "",
      modifications: [],
    });
    const capOthers: Record<string, any>[] = [];
    for (let i = 0; i < 5; i++) {
      capOthers.push(
        await ctx.createLoan({
          ownerId: capTeam.id,
          ownerName: capTeam.name,
          status: "asked",
          borrowerUser: actors.borrower.id,
          responsibleId: actors.borrower.id,
          responsibleName: actors.borrower.name,
          createdBy: actors.borrower.id,
          startDate: day(12 + i * 2),
          endDate: day(13 + i * 2),
          materiels: [
            {
              materielId: capBallon.id,
              materielName: capBallon.name,
              quantity: 1,
            },
          ],
          notes: "",
          modifications: [],
        }),
      );
    }
    const capRefused = await callUpdate(actors.borrower.token, {
      loanId: capLoan.id,
      clientToday: today,
      entryId: "val-cap-5",
      notes: "Trop de demandes",
    });
    await patchLoan(capOthers[0].id, { status: "canceled" });
    const capAllowed = await callUpdate(actors.borrower.token, {
      loanId: capLoan.id,
      clientToday: today,
      entryId: "val-cap-4",
      notes: "Sous le plafond",
    });
    check(
      failures,
      "update-plafond-5-asked-exclut-pret-courant",
      capRefused.status === 400 &&
        messageIncludes(capRefused, "Limite de 5") &&
        capAllowed.status === 200 &&
        capAllowed.json?.notes === "Sous le plafond",
      `5 autres=${capRefused.status}:${messageOf(capRefused)}, 4 autres=${capAllowed.status}:${capAllowed.json?.notes}`,
    );

    // =====================================================================
    // 5. Idempotence update : rejeu dans la fenêtre, hors fenêtre, terminal
    // =====================================================================
    const replayRes = await callUpdate(actors.borrower.token, {
      loanId: envelopeLoan.id,
      clientToday: today,
      entryId: updAskedEntryId,
      notes: "Ne doit pas changer",
    });
    const replayStored = await adminLoan(envelopeLoan.id);
    const outWindowLoan = await makeLoanA({
      status: "accepted",
      startDate: day(-2),
      endDate: day(1),
      materiels: [
        { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
      ],
      modifications: [
        {
          entryId: "upd-hors-fenetre",
          at: new Date().toISOString(),
          actorId: actors.borrower.id,
          actorName: actors.borrower.name,
          action: "amended",
        },
      ],
    });
    const outWindowReplay = await callUpdate(actors.borrower.token, {
      loanId: outWindowLoan.id,
      clientToday: today,
      entryId: "upd-hors-fenetre",
      endDate: day(5),
    });
    const terminalReplayLoan = await makeLoanA({
      status: "completed",
      startDate: day(2),
      endDate: day(4),
      returnedAt: `${day(0)}T09:00:00.000Z`,
      materiels: [
        { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
      ],
      modifications: [
        {
          entryId: "upd-terminal-replay",
          at: new Date().toISOString(),
          actorId: actors.borrower.id,
          actorName: actors.borrower.name,
          action: "amended",
        },
      ],
    });
    const terminalReplay = await callUpdate(actors.borrower.token, {
      loanId: terminalReplayLoan.id,
      clientToday: today,
      entryId: "upd-terminal-replay",
      notes: "x",
    });
    check(
      failures,
      "update-idempotence-rejeu-et-hors-fenetre",
      replayRes.status === 200 &&
        replayRes.json?.notes === "Note modifiée" &&
        modificationsOf(replayStored).length === 1 &&
        replayStored.notes === "Note modifiée" &&
        outWindowReplay.status === 400 &&
        terminalReplay.status === 400 &&
        messageOf(terminalReplay) === "Prêt déjà clos.",
      `rejeu=${replayRes.status}:notes=${replayRes.json?.notes} mods=${modificationsOf(replayStored).length}, horsFenetre=${outWindowReplay.status}:${messageOf(outWindowReplay)}, terminal=${terminalReplay.status}:${messageOf(terminalReplay)}`,
    );

    // =====================================================================
    // 6. Autorisations update : révoqué, outsider, membre, autre emprunteur,
    //    équipe sans ligne
    // =====================================================================
    const revokedLoan = await makeLoanA(
      {
        status: "accepted",
        startDate: day(2),
        endDate: day(4),
        materiels: [
          { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
        ],
      },
      actors.revoked,
    );
    const revokedUpdate = await callUpdate(actors.revoked.token, {
      loanId: revokedLoan.id,
      clientToday: today,
      entryId: "auth-revoked",
      notes: "x",
    });
    const outsiderUpdate = await callUpdate(actors.outsider.token, {
      loanId: envelopeLoan.id,
      clientToday: today,
      entryId: "auth-outsider",
      notes: "x",
    });
    const memberUpdate = await callUpdate(actors.member.token, {
      loanId: envelopeLoan.id,
      clientToday: today,
      entryId: "auth-member",
      notes: "x",
    });
    const otherLoan = await makeLoanA(
      {
        status: "asked",
        startDate: day(2),
        endDate: day(4),
        materiels: [
          { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
        ],
      },
      otherBorrower,
    );
    const otherUpdate = await callUpdate(actors.borrower.token, {
      loanId: otherLoan.id,
      clientToday: today,
      entryId: "auth-other",
      notes: "x",
    });
    const teamC = await ctx.createTeam({
      name: `Equipe sans ligne ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id],
    });
    const loanNoLine = await ctx.createLoan({
      ownerId: teamC.id,
      ownerName: teamC.name,
      status: "asked",
      borrowerUser: actors.borrower.id,
      responsibleId: actors.borrower.id,
      responsibleName: actors.borrower.name,
      createdBy: actors.borrower.id,
      startDate: day(2),
      endDate: day(4),
      materiels: [
        { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
      ],
      notes: "",
      modifications: [],
    });
    const noLineUpdate = await callUpdate(actors.borrower.token, {
      loanId: loanNoLine.id,
      clientToday: today,
      entryId: "auth-noline",
      notes: "x",
    });
    const authResponses = [
      revokedUpdate,
      outsiderUpdate,
      memberUpdate,
      otherUpdate,
      noLineUpdate,
    ];
    check(
      failures,
      "update-403-autorisations-par-equipe",
      authResponses.every(
        (res) =>
          res.status === 403 && messageOf(res) === "Accès emprunteur requis.",
      ) &&
        modificationsOf(await adminLoan(revokedLoan.id)).length === 0 &&
        modificationsOf(await adminLoan(otherLoan.id)).length === 0,
      authResponses.map((res) => `${res.status}:${messageOf(res)}`).join(" | "),
    );

    // =====================================================================
    // 7. Annulation active : asked / accepted avant et au jour de début,
    //    refus après début, terminal, projections d'événement inchangées
    // =====================================================================
    const eventRowsBefore = await ctx.listRecords("event_materiel", {
      perPage: 500,
      token: adminToken,
    });
    const eventCountBefore = Array.isArray(eventRowsBefore.json?.items)
      ? eventRowsBefore.json.items.length
      : -1;

    const cancelAskedLoan = await makeLoanA({
      status: "asked",
      startDate: day(2),
      endDate: day(4),
      materiels: [
        { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
      ],
    });
    const cancelAskedRes = await callCancel(actors.borrower.token, {
      loanId: cancelAskedLoan.id,
      clientToday: today,
      entryId: "cancel-asked-0001",
    });
    const cancelAskedStored = await adminLoan(cancelAskedLoan.id);

    const cancelBeforeLoan = await makeLoanA({
      status: "accepted",
      startDate: day(3),
      endDate: day(5),
      materiels: [
        { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
      ],
    });
    const cancelBeforeRes = await callCancel(actors.borrower.token, {
      loanId: cancelBeforeLoan.id,
      clientToday: today,
      entryId: "cancel-before-0001",
    });
    const cancelStartLoan = await makeLoanA({
      status: "accepted",
      startDate: day(0),
      endDate: day(2),
      materiels: [
        { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
      ],
    });
    const cancelStartRes = await callCancel(actors.borrower.token, {
      loanId: cancelStartLoan.id,
      clientToday: today,
      entryId: "cancel-start-0001",
    });
    const cancelAfterLoan = await makeLoanA({
      status: "accepted",
      startDate: day(-2),
      endDate: day(1),
      materiels: [
        { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
      ],
    });
    const cancelAfterRes = await callCancel(actors.borrower.token, {
      loanId: cancelAfterLoan.id,
      clientToday: today,
      entryId: "cancel-after-0001",
    });
    const cancelAfterStored = await adminLoan(cancelAfterLoan.id);
    const cancelTerminalLoan = await makeLoanA({
      status: "completed",
      startDate: day(2),
      endDate: day(4),
      returnedAt: `${day(0)}T09:00:00.000Z`,
      materiels: [
        { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
      ],
    });
    const cancelTerminalRes = await callCancel(actors.borrower.token, {
      loanId: cancelTerminalLoan.id,
      clientToday: today,
      entryId: "cancel-terminal-0001",
    });
    const cancelUnknown = await callCancel(actors.borrower.token, {
      loanId: "loan-inconnu-0002",
      clientToday: today,
      entryId: "cancel-unknown-0001",
    });
    const cancelNoEntry = await callCancel(actors.borrower.token, {
      loanId: cancelAfterLoan.id,
      clientToday: today,
    });
    const cancelNoAuth = await callCancel(undefined, {
      loanId: cancelAfterLoan.id,
      clientToday: today,
      entryId: "cancel-noauth-0001",
    });
    const eventRowsAfter = await ctx.listRecords("event_materiel", {
      perPage: 500,
      token: adminToken,
    });
    const eventCountAfter = Array.isArray(eventRowsAfter.json?.items)
      ? eventRowsAfter.json.items.length
      : -2;
    const cancelAskedMods = modificationsOf(cancelAskedStored);
    check(
      failures,
      "cancel-actif-fenetres-journal-projection",
      cancelAskedRes.status === 200 &&
        cancelAskedRes.json?.status === "canceled" &&
        typeof cancelAskedRes.json?.completedAt === "string" &&
        cancelAskedRes.json.completedAt.length > 0 &&
        cancelAskedRes.json?.completedByName === actors.borrower.name &&
        cancelAskedStored.status === "canceled" &&
        cancelAskedStored.completedById === actors.borrower.id &&
        cancelAskedStored.completedByName === actors.borrower.name &&
        typeof cancelAskedStored.completedAt === "string" &&
        cancelAskedStored.completedAt.length > 0 &&
        cancelAskedMods.length === 1 &&
        cancelAskedMods[0]?.entryId === "cancel-asked-0001" &&
        cancelAskedMods[0]?.actorId === actors.borrower.id &&
        cancelAskedMods[0]?.action === "amended" &&
        cancelAskedStored.returnNotes === "" &&
        cancelAskedStored.eventId === "" &&
        keysOf(cancelAskedRes.json) === PROJECTED_KEYS &&
        JSON.stringify(cancelAskedRes.json).indexOf('"actorId"') === -1 &&
        JSON.stringify(cancelAskedRes.json).indexOf("cancel-asked-0001") ===
          -1 &&
        cancelBeforeRes.status === 200 &&
        cancelBeforeRes.json?.status === "canceled" &&
        cancelStartRes.status === 200 &&
        cancelStartRes.json?.status === "canceled" &&
        cancelAfterRes.status === 400 &&
        cancelAfterStored.status === "accepted" &&
        cancelTerminalRes.status === 400 &&
        messageOf(cancelTerminalRes) === "Prêt déjà clos." &&
        cancelUnknown.status === 404 &&
        cancelNoEntry.status === 400 &&
        cancelNoAuth.status === 401 &&
        eventCountBefore === eventCountAfter,
      `asked=${cancelAskedRes.status}:${cancelAskedRes.json?.status} stamp=${cancelAskedStored.completedAt}/${cancelAskedStored.completedById} mods=${JSON.stringify(cancelAskedMods)}, avant=${cancelBeforeRes.status}, jourDébut=${cancelStartRes.status}, après=${cancelAfterRes.status}/${cancelAfterStored.status}, terminal=${cancelTerminalRes.status}:${messageOf(cancelTerminalRes)}, inconnu=${cancelUnknown.status}, sansEntry=${cancelNoEntry.status}, sansAuth=${cancelNoAuth.status}, event_materiel=${eventCountBefore}→${eventCountAfter}`,
    );

    // =====================================================================
    // 8. Annulation révoquée : accepted jusqu'au jour de début, pas asked
    // =====================================================================
    const revokedAcceptedLoan = await makeLoanA(
      {
        status: "accepted",
        startDate: day(2),
        endDate: day(4),
        materiels: [
          { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
        ],
      },
      actors.revoked,
    );
    const revokedCancelRes = await callCancel(actors.revoked.token, {
      loanId: revokedAcceptedLoan.id,
      clientToday: today,
      entryId: "cancel-revoked-0001",
    });
    const revokedCancelStored = await adminLoan(revokedAcceptedLoan.id);
    const revokedStartLoan = await makeLoanA(
      {
        status: "accepted",
        startDate: day(0),
        endDate: day(2),
        materiels: [
          { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
        ],
      },
      actors.revoked,
    );
    const revokedStartCancel = await callCancel(actors.revoked.token, {
      loanId: revokedStartLoan.id,
      clientToday: today,
      entryId: "cancel-revoked-start",
    });
    const revokedAskedLoan = await makeLoanA(
      {
        status: "asked",
        startDate: day(2),
        endDate: day(4),
        materiels: [
          { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
        ],
      },
      actors.revoked,
    );
    const revokedAskedCancel = await callCancel(actors.revoked.token, {
      loanId: revokedAskedLoan.id,
      clientToday: today,
      entryId: "cancel-revoked-asked",
    });
    const revokedAskedStored = await adminLoan(revokedAskedLoan.id);
    const revokedAfterLoan = await makeLoanA(
      {
        status: "accepted",
        startDate: day(-2),
        endDate: day(1),
        materiels: [
          { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
        ],
      },
      actors.revoked,
    );
    const revokedAfterCancel = await callCancel(actors.revoked.token, {
      loanId: revokedAfterLoan.id,
      clientToday: today,
      entryId: "cancel-revoked-after",
    });
    const revokedOtherCancel = await callCancel(actors.revoked.token, {
      loanId: cancelAfterLoan.id,
      clientToday: today,
      entryId: "cancel-revoked-other",
    });
    const outsiderCancel = await callCancel(actors.outsider.token, {
      loanId: cancelAfterLoan.id,
      clientToday: today,
      entryId: "cancel-outsider",
    });
    check(
      failures,
      "cancel-revoque-et-403",
      revokedCancelRes.status === 200 &&
        revokedCancelRes.json?.status === "canceled" &&
        revokedCancelStored.completedById === actors.revoked.id &&
        revokedCancelStored.completedByName === actors.revoked.name &&
        revokedStartCancel.status === 200 &&
        revokedAskedCancel.status === 400 &&
        revokedAskedStored.status === "asked" &&
        revokedAfterCancel.status === 400 &&
        revokedOtherCancel.status === 403 &&
        messageOf(revokedOtherCancel) === "Accès emprunteur requis." &&
        outsiderCancel.status === 403 &&
        messageOf(outsiderCancel) === "Accès emprunteur requis.",
      `révoqué=${revokedCancelRes.status}:${revokedCancelRes.json?.status}:${revokedCancelStored.completedById}, jourDébut=${revokedStartCancel.status}, asked=${revokedAskedCancel.status}/${revokedAskedStored.status}, après=${revokedAfterCancel.status}, autre=${revokedOtherCancel.status}:${messageOf(revokedOtherCancel)}, outsider=${outsiderCancel.status}:${messageOf(outsiderCancel)}`,
    );

    // =====================================================================
    // 9. Idempotence annulation : rejeu no-op, entryId autre état, terminal
    // =====================================================================
    const cancelReplayLoanStoredBefore = await adminLoan(cancelBeforeLoan.id);
    const cancelReplay = await callCancel(actors.borrower.token, {
      loanId: cancelBeforeLoan.id,
      clientToday: today,
      entryId: "cancel-before-0001",
    });
    const cancelReplayStored = await adminLoan(cancelBeforeLoan.id);
    const cancelEntryOtherLoan = await makeLoanA({
      status: "accepted",
      startDate: day(3),
      endDate: day(5),
      materiels: [
        { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
      ],
      modifications: [
        {
          entryId: "cancel-entry-other",
          at: new Date().toISOString(),
          actorId: actors.borrower.id,
          actorName: actors.borrower.name,
          action: "amended",
        },
      ],
    });
    const cancelEntryOther = await callCancel(actors.borrower.token, {
      loanId: cancelEntryOtherLoan.id,
      clientToday: today,
      entryId: "cancel-entry-other",
    });
    const canceledNoEntryLoan = await makeLoanA({
      status: "canceled",
      startDate: day(3),
      endDate: day(5),
      materiels: [
        { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
      ],
      modifications: [],
    });
    const cancelTerminalNoEntry = await callCancel(actors.borrower.token, {
      loanId: canceledNoEntryLoan.id,
      clientToday: today,
      entryId: "cancel-terminal-noentry",
    });
    const cancelNewOnCanceled = await callCancel(actors.borrower.token, {
      loanId: cancelBeforeLoan.id,
      clientToday: today,
      entryId: "cancel-new-on-canceled",
    });
    check(
      failures,
      "cancel-idempotence-rejeu-et-terminal",
      cancelReplay.status === 200 &&
        cancelReplay.json?.status === "canceled" &&
        cancelReplayStored.completedAt ===
          cancelReplayLoanStoredBefore.completedAt &&
        modificationsOf(cancelReplayStored).length ===
          modificationsOf(cancelReplayLoanStoredBefore).length &&
        cancelEntryOther.status === 400 &&
        cancelTerminalNoEntry.status === 400 &&
        messageOf(cancelTerminalNoEntry) === "Prêt déjà clos." &&
        cancelNewOnCanceled.status === 400 &&
        messageOf(cancelNewOnCanceled) === "Prêt déjà clos.",
      `rejeu=${cancelReplay.status}:${cancelReplay.json?.status} stamp=${
        cancelReplayStored.completedAt ===
        cancelReplayLoanStoredBefore.completedAt
      } mods=${modificationsOf(cancelReplayLoanStoredBefore).length}→${modificationsOf(cancelReplayStored).length}, entryAutreÉtat=${cancelEntryOther.status}:${messageOf(cancelEntryOther)}, terminalSansEntry=${cancelTerminalNoEntry.status}:${messageOf(cancelTerminalNoEntry)}, nouveauSurAnnulé=${cancelNewOnCanceled.status}:${messageOf(cancelNewOnCanceled)}`,
    );

    // =====================================================================
    // 10. Multi-équipes : ligne résolue par l'équipe du prêt
    // =====================================================================
    const teamB = await ctx.createTeam({
      name: `Equipe B ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id],
    });
    await ctx.createBorrowerLine({
      team: teamB.id,
      user: actors.borrower.id,
      status: "active",
      source: "link",
    });
    const ballonB = await ctx.createMateriel({
      name: `Ballon B ${suffix}`,
      teamId: teamB.id,
      quantity: 5,
      repairQuantity: 0,
    });
    const teamBLoan = await ctx.createLoan({
      ownerId: teamB.id,
      ownerName: teamB.name,
      status: "asked",
      borrowerUser: actors.borrower.id,
      responsibleId: actors.borrower.id,
      responsibleName: actors.borrower.name,
      createdBy: actors.borrower.id,
      startDate: day(2),
      endDate: day(4),
      materiels: [
        { materielId: ballonB.id, materielName: ballonB.name, quantity: 1 },
      ],
      notes: "",
      modifications: [],
    });
    const teamBUpdate = await callUpdate(actors.borrower.token, {
      loanId: teamBLoan.id,
      clientToday: today,
      entryId: "multi-teamB-update",
      notes: "Équipe B modifiée",
    });
    const teamBCancelLoan = await ctx.createLoan({
      ownerId: teamB.id,
      ownerName: teamB.name,
      status: "accepted",
      borrowerUser: actors.borrower.id,
      responsibleId: actors.borrower.id,
      responsibleName: actors.borrower.name,
      createdBy: actors.borrower.id,
      startDate: day(2),
      endDate: day(4),
      materiels: [
        { materielId: ballonB.id, materielName: ballonB.name, quantity: 1 },
      ],
      notes: "",
      modifications: [],
    });
    const teamBCancel = await callCancel(actors.borrower.token, {
      loanId: teamBCancelLoan.id,
      clientToday: today,
      entryId: "multi-teamB-cancel",
    });
    const teamBStored = await adminLoan(teamBLoan.id);
    const dual = await ctx.createUser("dual");
    await ctx.createBorrowerLine({
      team: teamA.id,
      user: dual.id,
      status: "revoked",
      source: "link",
      revokedAt: new Date().toISOString(),
      revokedBy: actors.owner.id,
    });
    await ctx.createBorrowerLine({
      team: teamB.id,
      user: dual.id,
      status: "active",
      source: "link",
    });
    const dualTeamBLoan = await ctx.createLoan({
      ownerId: teamB.id,
      ownerName: teamB.name,
      status: "asked",
      borrowerUser: dual.id,
      responsibleId: dual.id,
      responsibleName: dual.name,
      createdBy: dual.id,
      startDate: day(2),
      endDate: day(4),
      materiels: [
        { materielId: ballonB.id, materielName: ballonB.name, quantity: 1 },
      ],
      notes: "",
      modifications: [],
    });
    const dualTeamBUpdate = await callUpdate(dual.token, {
      loanId: dualTeamBLoan.id,
      clientToday: today,
      entryId: "multi-dual-teamB",
      notes: "Actif sur B",
    });
    const dualTeamALoan = await ctx.createLoan({
      ownerId: teamA.id,
      ownerName: teamA.name,
      status: "accepted",
      borrowerUser: dual.id,
      responsibleId: dual.id,
      responsibleName: dual.name,
      createdBy: dual.id,
      startDate: day(2),
      endDate: day(4),
      materiels: [
        { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
      ],
      notes: "",
      modifications: [],
    });
    const dualTeamAUpdate = await callUpdate(dual.token, {
      loanId: dualTeamALoan.id,
      clientToday: today,
      entryId: "multi-dual-teamA-update",
      notes: "Révoqué sur A",
    });
    const dualTeamACancel = await callCancel(dual.token, {
      loanId: dualTeamALoan.id,
      clientToday: today,
      entryId: "multi-dual-teamA-cancel",
    });
    check(
      failures,
      "multi-equipes-ligne-par-equipe-du-pret",
      teamBUpdate.status === 200 &&
        teamBStored.notes === "Équipe B modifiée" &&
        teamBCancel.status === 200 &&
        teamBCancel.json?.status === "canceled" &&
        dualTeamBUpdate.status === 200 &&
        dualTeamAUpdate.status === 403 &&
        messageOf(dualTeamAUpdate) === "Accès emprunteur requis." &&
        dualTeamACancel.status === 200 &&
        dualTeamACancel.json?.status === "canceled",
      `teamB update=${teamBUpdate.status}:${teamBStored.notes}, cancel=${teamBCancel.status}, dual B update=${dualTeamBUpdate.status}, dual A update=${dualTeamAUpdate.status}:${messageOf(dualTeamAUpdate)}, dual A cancel=${dualTeamACancel.status}`,
    );

    // =====================================================================
    // 11. SSE reçu par un membre + bump `updated` (update puis cancel)
    // =====================================================================
    const sseLoan = await makeLoanA({
      status: "asked",
      startDate: day(20),
      endDate: day(21),
      materiels: [
        { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
      ],
      notes: "Avant SSE",
    });
    const beforeSse = await adminLoan(sseLoan.id);
    await sse.connect(ctx.base);
    const connectEvent = await sse.waitFor(
      (event) => event.event === "PB_CONNECT",
      5000,
    );
    const clientId = connectEvent
      ? ((JSON.parse(connectEvent.data) as { clientId?: string }).clientId ??
        "")
      : "";
    const subscribe = await ctx.request("/api/realtime", {
      method: "POST",
      token: actors.member.token,
      json: { clientId, subscriptions: ["materiel_loan/*", "materiel/*"] },
    });
    await sleep(300);
    await sleep(25);
    const sseUpdateRes = await callUpdate(actors.borrower.token, {
      loanId: sseLoan.id,
      clientToday: today,
      entryId: "sse-update-000001",
      notes: "SSE update",
    });
    const sseEvent = await sse.waitFor(
      (event) =>
        event.event === "materiel_loan/*" &&
        event.data.includes(`"id":"${sseLoan.id}"`),
      8000,
    );
    let ssePayload: any = null;
    try {
      ssePayload = sseEvent ? JSON.parse(sseEvent.data) : null;
    } catch {
      ssePayload = null;
    }
    const afterSseUpdate = await adminLoan(sseLoan.id);
    await sleep(25);
    const sseCancelRes = await callCancel(actors.borrower.token, {
      loanId: sseLoan.id,
      clientToday: today,
      entryId: "sse-cancel-000001",
    });
    const sseCancelEvent = await sse.waitFor(
      (event) =>
        event.event === "materiel_loan/*" &&
        event.data.includes(`"id":"${sseLoan.id}"`) &&
        event.data.includes('"status":"canceled"'),
      8000,
    );
    let sseCancelPayload: any = null;
    try {
      sseCancelPayload = sseCancelEvent
        ? JSON.parse(sseCancelEvent.data)
        : null;
    } catch {
      sseCancelPayload = null;
    }
    const afterSseCancel = await adminLoan(sseLoan.id);
    const memberRead = await ctx.getRecord(
      "materiel_loan",
      sseLoan.id,
      actors.member.token,
    );
    check(
      failures,
      "sse-membre-et-bump-updated",
      connectEvent !== null &&
        subscribe.status === 204 &&
        sseUpdateRes.status === 200 &&
        sseEvent !== null &&
        ssePayload?.action === "update" &&
        ssePayload?.record?.id === sseLoan.id &&
        ssePayload?.record?.notes === "SSE update" &&
        afterSseUpdate.notes === "SSE update" &&
        afterSseUpdate.updated !== beforeSse.updated &&
        sseCancelRes.status === 200 &&
        sseCancelEvent !== null &&
        sseCancelPayload?.action === "update" &&
        sseCancelPayload?.record?.status === "canceled" &&
        afterSseCancel.status === "canceled" &&
        afterSseCancel.updated !== afterSseUpdate.updated &&
        memberRead.status === 200 &&
        memberRead.json?.notes === "SSE update",
      `connect=${connectEvent !== null}, subscribe=${subscribe.status}, update=${sseUpdateRes.status} event=${ssePayload?.action}/${ssePayload?.record?.notes} updated=${beforeSse.updated}→${afterSseUpdate.updated}, cancel=${sseCancelRes.status} event=${sseCancelPayload?.action}/${sseCancelPayload?.record?.status} updated=${afterSseUpdate.updated}→${afterSseCancel.updated}, lectureMembre=${memberRead.status}`,
    );

    // =====================================================================
    // 12. Retour réussi : stock relatif, réparation, journal, clôture, SSE
    // =====================================================================
    await ctx.createBorrowerSettings({
      team: teamA.id,
      token: `returnset${suffix}a`.padEnd(48, "r"),
      linkEnabled: true,
      allowBorrowerReturn: true,
    });
    const returnBallon = await ctx.createMateriel({
      name: `Ballon retour ${suffix}`,
      teamId: teamA.id,
      quantity: 5,
      repairQuantity: 0,
    });
    const returnTente = await ctx.createMateriel({
      name: `Tente retour ${suffix}`,
      teamId: teamA.id,
      quantity: 2,
      repairQuantity: 1,
    });
    const returnCasse = await ctx.createMateriel({
      name: `Casse retour ${suffix}`,
      teamId: teamA.id,
      quantity: 1,
      repairQuantity: 0,
    });
    const revokedReturnMat = await ctx.createMateriel({
      name: `Materiel revoque retour ${suffix}`,
      teamId: teamA.id,
      quantity: 3,
      repairQuantity: 0,
    });

    const eventRowsBeforeReturn = await ctx.listRecords("event_materiel", {
      perPage: 500,
      token: adminToken,
    });
    const eventCountBeforeReturn = Array.isArray(
      eventRowsBeforeReturn.json?.items,
    )
      ? eventRowsBeforeReturn.json.items.length
      : -1;

    const returnSuccessEntry = "return-ok-000001";
    const returnLoan = await makeLoanA({
      status: "accepted",
      startDate: day(-1),
      endDate: day(1),
      materiels: [
        {
          materielId: returnBallon.id,
          materielName: returnBallon.name,
          quantity: 3,
        },
        {
          materielId: returnTente.id,
          materielName: returnTente.name,
          quantity: 1,
        },
      ],
      notes: "Emprunt a retourner",
    });
    const beforeReturnLoan = await adminLoan(returnLoan.id);
    const beforeBallon = await adminMateriel(returnBallon.id);
    const beforeTente = await adminMateriel(returnTente.id);
    await sleep(25);
    const returnSuccessRes = await callReturn(actors.borrower.token, {
      loanId: returnLoan.id,
      clientToday: today,
      entryId: returnSuccessEntry,
      return: [
        { materielId: returnBallon.id, lostQuantity: 1, brokenQuantity: 1 },
        { materielId: returnTente.id, brokenQuantity: 1 },
      ],
      returnNotes: "Une perte, deux a reparer",
    });
    const returnLoanEvent = await sse.waitFor(
      (event) =>
        event.event === "materiel_loan/*" &&
        event.data.includes(`"id":"${returnLoan.id}"`) &&
        event.data.includes('"status":"completed"'),
      8000,
    );
    const returnMaterielEvent = await sse.waitFor(
      (event) =>
        event.event === "materiel/*" &&
        event.data.includes('"action":"update"') &&
        event.data.includes(`"id":"${returnBallon.id}"`),
      8000,
    );
    let returnLoanPayload: any = null;
    let returnMaterielPayload: any = null;
    try {
      returnLoanPayload = returnLoanEvent
        ? JSON.parse(returnLoanEvent.data)
        : null;
      returnMaterielPayload = returnMaterielEvent
        ? JSON.parse(returnMaterielEvent.data)
        : null;
    } catch {
      returnLoanPayload = null;
      returnMaterielPayload = null;
    }
    const afterReturnLoan = await adminLoan(returnLoan.id);
    const afterBallon = await adminMateriel(returnBallon.id);
    const afterTente = await adminMateriel(returnTente.id);
    const afterReturnMods = modificationsOf(afterReturnLoan);
    const afterReturnMateriels = materielsOf(afterReturnLoan);
    const eventRowsAfterReturn = await ctx.listRecords("event_materiel", {
      perPage: 500,
      token: adminToken,
    });
    const eventCountAfterReturn = Array.isArray(
      eventRowsAfterReturn.json?.items,
    )
      ? eventRowsAfterReturn.json.items.length
      : -2;
    check(
      failures,
      "retour-succes-stock-reparation-journal-cloture-sse",
      returnSuccessRes.status === 200 &&
        returnSuccessRes.json?.status === "completed" &&
        typeof returnSuccessRes.json?.returnedAt === "string" &&
        returnSuccessRes.json.returnedAt.length > 0 &&
        returnSuccessRes.json?.completedByName === actors.borrower.name &&
        returnSuccessRes.json?.returnNotes === "Une perte, deux a reparer" &&
        keysOf(returnSuccessRes.json) === PROJECTED_KEYS &&
        JSON.stringify(returnSuccessRes.json).indexOf(returnSuccessEntry) ===
          -1 &&
        JSON.stringify(returnSuccessRes.json).indexOf('"actorId"') === -1 &&
        afterReturnLoan.status === "completed" &&
        typeof afterReturnLoan.returnedAt === "string" &&
        afterReturnLoan.returnedAt.length > 0 &&
        typeof afterReturnLoan.completedAt === "string" &&
        afterReturnLoan.completedAt.length > 0 &&
        afterReturnLoan.completedById === actors.borrower.id &&
        afterReturnLoan.completedByName === actors.borrower.name &&
        afterReturnLoan.returnNotes === "Une perte, deux a reparer" &&
        afterReturnLoan.eventId === "" &&
        afterReturnMods.length === 1 &&
        afterReturnMods[0]?.entryId === returnSuccessEntry &&
        afterReturnMods[0]?.actorId === actors.borrower.id &&
        afterReturnMods[0]?.actorName === actors.borrower.name &&
        afterReturnMods[0]?.action === "amended" &&
        typeof afterReturnMods[0]?.at === "string" &&
        afterReturnMods[0].at.length > 0 &&
        afterReturnMateriels.length === 2 &&
        afterReturnMateriels[0]?.materielId === returnBallon.id &&
        afterReturnMateriels[0]?.quantity === 3 &&
        afterReturnMateriels[0]?.lostQuantity === 1 &&
        afterReturnMateriels[0]?.brokenQuantity === 1 &&
        afterReturnMateriels[1]?.materielId === returnTente.id &&
        afterReturnMateriels[1]?.lostQuantity === 0 &&
        afterReturnMateriels[1]?.brokenQuantity === 1 &&
        afterBallon.quantity === 4 &&
        afterBallon.repairQuantity === 1 &&
        afterTente.quantity === 2 &&
        afterTente.repairQuantity === 2 &&
        afterBallon.updated !== beforeBallon.updated &&
        afterTente.updated !== beforeTente.updated &&
        afterReturnLoan.updated !== beforeReturnLoan.updated &&
        returnLoanEvent !== null &&
        returnLoanPayload?.action === "update" &&
        returnLoanPayload?.record?.status === "completed" &&
        returnMaterielEvent !== null &&
        returnMaterielPayload?.action === "update" &&
        returnMaterielPayload?.record?.id === returnBallon.id &&
        returnMaterielPayload?.record?.quantity === 4 &&
        returnMaterielPayload?.record?.repairQuantity === 1 &&
        eventCountBeforeReturn === eventCountAfterReturn,
      `→ ${returnSuccessRes.status}:${messageOf(returnSuccessRes)} status=${afterReturnLoan.status} stamp=${afterReturnLoan.completedAt}/${afterReturnLoan.completedById} mods=${JSON.stringify(afterReturnMods)} mat=${JSON.stringify(afterReturnMateriels)}, ballon=${beforeBallon.quantity}/${beforeBallon.repairQuantity}→${afterBallon.quantity}/${afterBallon.repairQuantity}, tente=${beforeTente.quantity}/${beforeTente.repairQuantity}→${afterTente.quantity}/${afterTente.repairQuantity}, updated=${beforeReturnLoan.updated}→${afterReturnLoan.updated}, ssePret=${returnLoanPayload?.action}/${returnLoanPayload?.record?.status}, sseMateriel=${returnMaterielPayload?.action}/${returnMaterielPayload?.record?.quantity}/${returnMaterielPayload?.record?.repairQuantity}, event_materiel=${eventCountBeforeReturn}→${eventCountAfterReturn}`,
    );

    // =====================================================================
    // 13. Refus perte > stock frais (nomme le matériel, aucun effet)
    // =====================================================================
    const overStockLoan = await makeLoanA({
      status: "accepted",
      startDate: day(-1),
      endDate: day(1),
      materiels: [
        {
          materielId: returnCasse.id,
          materielName: returnCasse.name,
          quantity: 2,
        },
      ],
    });
    const overStockBeforeLoan = await adminLoan(overStockLoan.id);
    const overStockBeforeMat = await adminMateriel(returnCasse.id);
    const overStockRes = await callReturn(actors.borrower.token, {
      loanId: overStockLoan.id,
      clientToday: today,
      entryId: "return-overstock-1",
      return: [{ materielId: returnCasse.id, lostQuantity: 2 }],
    });
    const overStockAfterLoan = await adminLoan(overStockLoan.id);
    const overStockAfterMat = await adminMateriel(returnCasse.id);
    check(
      failures,
      "retour-refus-perte-superieure-stock-frais",
      overStockRes.status === 400 &&
        messageOf(overStockRes) ===
          `Déclaration supérieure au stock pour ${returnCasse.name}.` &&
        overStockAfterMat.quantity === overStockBeforeMat.quantity &&
        overStockAfterMat.repairQuantity ===
          overStockBeforeMat.repairQuantity &&
        overStockAfterMat.updated === overStockBeforeMat.updated &&
        overStockAfterLoan.status === "accepted" &&
        overStockAfterLoan.updated === overStockBeforeLoan.updated &&
        modificationsOf(overStockAfterLoan).length === 0 &&
        overStockAfterLoan.returnNotes === "",
      `→ ${overStockRes.status}:${messageOf(overStockRes)}, stock=${overStockBeforeMat.quantity}/${overStockBeforeMat.repairQuantity}→${overStockAfterMat.quantity}/${overStockAfterMat.repairQuantity}, pret=${overStockAfterLoan.status} mods=${modificationsOf(overStockAfterLoan).length}`,
    );

    // =====================================================================
    // 14. Réglage désactivé (403), autorisations, révoqué autorisé
    // =====================================================================
    const teamReturnOff = await ctx.createTeam({
      name: `Equipe retour off ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id, actors.member.id],
    });
    await ctx.createBorrowerSettings({
      team: teamReturnOff.id,
      token: `returnset${suffix}off`.padEnd(48, "o"),
      linkEnabled: true,
      allowBorrowerReturn: false,
    });
    await ctx.createBorrowerLine({
      team: teamReturnOff.id,
      user: actors.borrower.id,
      status: "active",
      source: "link",
    });
    await ctx.createBorrowerLine({
      team: teamReturnOff.id,
      user: actors.revoked.id,
      status: "revoked",
      source: "link",
      revokedAt: new Date().toISOString(),
      revokedBy: actors.owner.id,
    });
    const offMat = await ctx.createMateriel({
      name: `Materiel retour off ${suffix}`,
      teamId: teamReturnOff.id,
      quantity: 5,
      repairQuantity: 0,
    });
    const offLoanActive = await ctx.createLoan({
      ownerId: teamReturnOff.id,
      ownerName: teamReturnOff.name,
      status: "accepted",
      borrowerUser: actors.borrower.id,
      responsibleId: actors.borrower.id,
      responsibleName: actors.borrower.name,
      createdBy: actors.borrower.id,
      startDate: day(2),
      endDate: day(4),
      materiels: [
        { materielId: offMat.id, materielName: offMat.name, quantity: 1 },
      ],
      notes: "",
      modifications: [],
    });
    const offLoanRevoked = await ctx.createLoan({
      ownerId: teamReturnOff.id,
      ownerName: teamReturnOff.name,
      status: "accepted",
      borrowerUser: actors.revoked.id,
      responsibleId: actors.revoked.id,
      responsibleName: actors.revoked.name,
      createdBy: actors.revoked.id,
      startDate: day(2),
      endDate: day(4),
      materiels: [
        { materielId: offMat.id, materielName: offMat.name, quantity: 1 },
      ],
      notes: "",
      modifications: [],
    });
    const offActiveRes = await callReturn(actors.borrower.token, {
      loanId: offLoanActive.id,
      clientToday: today,
      entryId: "return-off-active",
      return: [{ materielId: offMat.id, lostQuantity: 0 }],
    });
    const offRevokedRes = await callReturn(actors.revoked.token, {
      loanId: offLoanRevoked.id,
      clientToday: today,
      entryId: "return-off-revoked",
      return: [{ materielId: offMat.id, lostQuantity: 0 }],
    });
    const offMatAfter = await adminMateriel(offMat.id);
    check(
      failures,
      "retour-403-reglage-desactive-actif-et-revoque",
      offActiveRes.status === 403 &&
        messageOf(offActiveRes) ===
          "Réglage de retour emprunteur désactivé pour cette équipe." &&
        offRevokedRes.status === 403 &&
        messageOf(offRevokedRes) ===
          "Réglage de retour emprunteur désactivé pour cette équipe." &&
        offMatAfter.quantity === 5 &&
        offMatAfter.repairQuantity === 0 &&
        modificationsOf(await adminLoan(offLoanActive.id)).length === 0 &&
        modificationsOf(await adminLoan(offLoanRevoked.id)).length === 0,
      `actif=${offActiveRes.status}:${messageOf(offActiveRes)}, révoqué=${offRevokedRes.status}:${messageOf(offRevokedRes)}, stock=${offMatAfter.quantity}/${offMatAfter.repairQuantity}`,
    );

    const authReturnLoan = await makeLoanA({
      status: "accepted",
      startDate: day(2),
      endDate: day(4),
      materiels: [
        {
          materielId: returnBallon.id,
          materielName: returnBallon.name,
          quantity: 1,
        },
      ],
    });
    const outsiderReturn = await callReturn(actors.outsider.token, {
      loanId: authReturnLoan.id,
      clientToday: today,
      entryId: "return-auth-outsider",
      return: [{ materielId: returnBallon.id }],
    });
    const memberReturn = await callReturn(actors.member.token, {
      loanId: authReturnLoan.id,
      clientToday: today,
      entryId: "return-auth-member",
      return: [{ materielId: returnBallon.id }],
    });
    const otherReturn = await callReturn(otherBorrower.token, {
      loanId: authReturnLoan.id,
      clientToday: today,
      entryId: "return-auth-other",
      return: [{ materielId: returnBallon.id }],
    });
    const loanNoLineReturnLoan = await ctx.createLoan({
      ownerId: teamC.id,
      ownerName: teamC.name,
      status: "accepted",
      borrowerUser: actors.borrower.id,
      responsibleId: actors.borrower.id,
      responsibleName: actors.borrower.name,
      createdBy: actors.borrower.id,
      startDate: day(2),
      endDate: day(4),
      materiels: [
        { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
      ],
      notes: "",
      modifications: [],
    });
    const noLineReturn = await callReturn(actors.borrower.token, {
      loanId: loanNoLineReturnLoan.id,
      clientToday: today,
      entryId: "return-auth-noline",
      return: [{ materielId: ballon.id }],
    });
    const authReturnResponses = [
      outsiderReturn,
      memberReturn,
      otherReturn,
      noLineReturn,
    ];
    check(
      failures,
      "retour-403-autorisations-par-equipe",
      authReturnResponses.every(
        (res) =>
          res.status === 403 && messageOf(res) === "Accès emprunteur requis.",
      ) && modificationsOf(await adminLoan(authReturnLoan.id)).length === 0,
      authReturnResponses
        .map((res) => `${res.status}:${messageOf(res)}`)
        .join(" | "),
    );

    const revokedReturnLoan = await makeLoanA(
      {
        status: "accepted",
        startDate: day(-1),
        endDate: day(1),
        materiels: [
          {
            materielId: revokedReturnMat.id,
            materielName: revokedReturnMat.name,
            quantity: 2,
          },
        ],
      },
      actors.revoked,
    );
    const revokedReturnRes = await callReturn(actors.revoked.token, {
      loanId: revokedReturnLoan.id,
      clientToday: today,
      entryId: "return-revoked-0001",
      return: [
        {
          materielId: revokedReturnMat.id,
          lostQuantity: 1,
          brokenQuantity: 1,
        },
      ],
    });
    const revokedReturnStored = await adminLoan(revokedReturnLoan.id);
    const revokedReturnMatAfter = await adminMateriel(revokedReturnMat.id);
    check(
      failures,
      "retour-revoque-autorise-quand-reglage-actif",
      revokedReturnRes.status === 200 &&
        revokedReturnRes.json?.status === "completed" &&
        revokedReturnStored.status === "completed" &&
        revokedReturnStored.completedById === actors.revoked.id &&
        revokedReturnStored.completedByName === actors.revoked.name &&
        revokedReturnMatAfter.quantity === 2 &&
        revokedReturnMatAfter.repairQuantity === 1 &&
        modificationsOf(revokedReturnStored).length === 1 &&
        modificationsOf(revokedReturnStored)[0]?.entryId ===
          "return-revoked-0001",
      `→ ${revokedReturnRes.status}:${messageOf(revokedReturnRes)} status=${revokedReturnStored.status} acteur=${revokedReturnStored.completedById} stock=${revokedReturnMatAfter.quantity}/${revokedReturnMatAfter.repairQuantity}`,
    );

    // =====================================================================
    // 15. Idempotence, rejeu, enveloppes et validation déclaration
    // =====================================================================
    const replayReturnRes = await callReturn(actors.borrower.token, {
      loanId: returnLoan.id,
      clientToday: today,
      entryId: returnSuccessEntry,
      return: [
        { materielId: returnBallon.id, lostQuantity: 2, brokenQuantity: 1 },
        { materielId: returnTente.id, brokenQuantity: 1 },
      ],
      returnNotes: "Rejeu different",
    });
    const replayReturnStored = await adminLoan(returnLoan.id);
    const replayBallon = await adminMateriel(returnBallon.id);
    const replayTente = await adminMateriel(returnTente.id);
    check(
      failures,
      "retour-idempotence-rejeu-sans-double-decrement",
      replayReturnRes.status === 200 &&
        replayReturnRes.json?.status === "completed" &&
        replayReturnRes.json?.returnNotes === "Une perte, deux a reparer" &&
        keysOf(replayReturnRes.json) === PROJECTED_KEYS &&
        replayBallon.quantity === 4 &&
        replayBallon.repairQuantity === 1 &&
        replayTente.quantity === 2 &&
        replayTente.repairQuantity === 2 &&
        replayBallon.updated === afterBallon.updated &&
        replayTente.updated === afterTente.updated &&
        replayReturnStored.updated === afterReturnLoan.updated &&
        replayReturnStored.returnedAt === afterReturnLoan.returnedAt &&
        replayReturnStored.completedAt === afterReturnLoan.completedAt &&
        replayReturnStored.returnNotes === "Une perte, deux a reparer" &&
        modificationsOf(replayReturnStored).length === 1,
      `rejeu=${replayReturnRes.status}:${replayReturnRes.json?.status} notes=${replayReturnRes.json?.returnNotes}, ballon=${replayBallon.quantity}/${replayBallon.repairQuantity} updated=${afterBallon.updated}→${replayBallon.updated}, tente=${replayTente.quantity}/${replayTente.repairQuantity}, pretUpdated=${replayReturnStored.updated === afterReturnLoan.updated} mods=${modificationsOf(replayReturnStored).length}`,
    );

    const entryOtherStateLoan = await makeLoanA({
      status: "accepted",
      startDate: day(2),
      endDate: day(4),
      materiels: [
        {
          materielId: returnBallon.id,
          materielName: returnBallon.name,
          quantity: 1,
        },
      ],
      modifications: [
        {
          entryId: "return-entry-other",
          at: new Date().toISOString(),
          actorId: actors.borrower.id,
          actorName: actors.borrower.name,
          action: "amended",
        },
      ],
    });
    const entryOtherStateRes = await callReturn(actors.borrower.token, {
      loanId: entryOtherStateLoan.id,
      clientToday: today,
      entryId: "return-entry-other",
      return: [{ materielId: returnBallon.id }],
    });
    const terminalNoEntryLoan = await makeLoanA({
      status: "completed",
      startDate: day(2),
      endDate: day(4),
      returnedAt: `${day(0)}T09:00:00.000Z`,
      materiels: [
        {
          materielId: returnBallon.id,
          materielName: returnBallon.name,
          quantity: 1,
        },
      ],
      modifications: [],
    });
    const terminalNoEntryRes = await callReturn(actors.borrower.token, {
      loanId: terminalNoEntryLoan.id,
      clientToday: today,
      entryId: "return-terminal-noentry",
      return: [{ materielId: returnBallon.id }],
    });
    const askedReturnLoan = await makeLoanA({
      status: "asked",
      startDate: day(2),
      endDate: day(4),
      materiels: [
        {
          materielId: returnBallon.id,
          materielName: returnBallon.name,
          quantity: 1,
        },
      ],
    });
    const askedReturnRes = await callReturn(actors.borrower.token, {
      loanId: askedReturnLoan.id,
      clientToday: today,
      entryId: "return-asked-0001",
      return: [{ materielId: returnBallon.id }],
    });
    check(
      failures,
      "retour-idempotence-autres-etats-terminal",
      entryOtherStateRes.status === 400 &&
        messageOf(entryOtherStateRes) ===
          "Ce geste a déjà été enregistré dans un autre état." &&
        terminalNoEntryRes.status === 400 &&
        messageOf(terminalNoEntryRes) === "Prêt déjà clos." &&
        askedReturnRes.status === 400 &&
        messageOf(askedReturnRes) === "Ce prêt ne peut pas être retourné." &&
        modificationsOf(await adminLoan(entryOtherStateLoan.id)).length === 1 &&
        modificationsOf(await adminLoan(askedReturnLoan.id)).length === 0,
      `entryAutreÉtat=${entryOtherStateRes.status}:${messageOf(entryOtherStateRes)}, terminalSansEntry=${terminalNoEntryRes.status}:${messageOf(terminalNoEntryRes)}, asked=${askedReturnRes.status}:${messageOf(askedReturnRes)}`,
    );

    const validationReturnLoan = await makeLoanA({
      status: "accepted",
      startDate: day(2),
      endDate: day(4),
      materiels: [
        {
          materielId: returnBallon.id,
          materielName: returnBallon.name,
          quantity: 2,
        },
      ],
    });
    const noAuthReturn = await callReturn(undefined, {
      loanId: validationReturnLoan.id,
      clientToday: today,
      entryId: "return-envelope-noauth",
      return: [{ materielId: returnBallon.id }],
    });
    const unknownReturn = await callReturn(actors.borrower.token, {
      loanId: "loan-inconnu-0003",
      clientToday: today,
      entryId: "return-envelope-unknown",
      return: [{ materielId: returnBallon.id }],
    });
    const noEntryReturn = await callReturn(actors.borrower.token, {
      loanId: validationReturnLoan.id,
      clientToday: today,
      return: [{ materielId: returnBallon.id }],
    });
    const notArrayReturn = await callReturn(actors.borrower.token, {
      loanId: validationReturnLoan.id,
      clientToday: today,
      entryId: "return-envelope-notarray",
      return: "pas un tableau",
    });
    const missingItemReturn = await callReturn(actors.borrower.token, {
      loanId: validationReturnLoan.id,
      clientToday: today,
      entryId: "return-val-missing",
      return: [],
    });
    const unknownItemReturn = await callReturn(actors.borrower.token, {
      loanId: validationReturnLoan.id,
      clientToday: today,
      entryId: "return-val-unknown",
      return: [{ materielId: "mat-inconnu-retour" }],
    });
    const overLoanedReturn = await callReturn(actors.borrower.token, {
      loanId: validationReturnLoan.id,
      clientToday: today,
      entryId: "return-val-overloaned",
      return: [
        { materielId: returnBallon.id, lostQuantity: 2, brokenQuantity: 1 },
      ],
    });
    const negativeReturn = await callReturn(actors.borrower.token, {
      loanId: validationReturnLoan.id,
      clientToday: today,
      entryId: "return-val-negative",
      return: [{ materielId: returnBallon.id, lostQuantity: -1 }],
    });
    const notesTooLongReturn = await callReturn(actors.borrower.token, {
      loanId: validationReturnLoan.id,
      clientToday: today,
      entryId: "return-val-notes",
      return: [{ materielId: returnBallon.id }],
      returnNotes: "a".repeat(501),
    });
    const validationReturnStored = await adminLoan(validationReturnLoan.id);
    const validationReturnBallon = await adminMateriel(returnBallon.id);
    check(
      failures,
      "retour-enveloppes-et-validation-declaration",
      noAuthReturn.status === 401 &&
        unknownReturn.status === 404 &&
        noEntryReturn.status === 400 &&
        notArrayReturn.status === 400 &&
        missingItemReturn.status === 400 &&
        unknownItemReturn.status === 400 &&
        overLoanedReturn.status === 400 &&
        messageIncludes(overLoanedReturn, "quantité prêtée") &&
        negativeReturn.status === 400 &&
        notesTooLongReturn.status === 400 &&
        messageIncludes(notesTooLongReturn, "500") &&
        validationReturnStored.status === "accepted" &&
        modificationsOf(validationReturnStored).length === 0 &&
        validationReturnBallon.quantity === 4 &&
        validationReturnBallon.repairQuantity === 1,
      `sansAuth=${noAuthReturn.status}, inconnu=${unknownReturn.status}, sansEntry=${noEntryReturn.status}, pasTableau=${notArrayReturn.status}, manquant=${missingItemReturn.status}, inconnuItem=${unknownItemReturn.status}, surQuantité=${overLoanedReturn.status}:${messageOf(overLoanedReturn)}, négatif=${negativeReturn.status}, notes=${notesTooLongReturn.status}:${messageOf(notesTooLongReturn)}, stock=${validationReturnBallon.quantity}/${validationReturnBallon.repairQuantity}`,
    );
  } finally {
    sse.close();
    await ctx.stop();
  }

  console.log(
    failures.length === 0
      ? "VERDICT global: ok — edition, annulation et retour emprunteur (fenetres, validation, stock relatif, journal, idempotence, multi-equipes, SSE et bump updated)"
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

/**
 * Sonde 04 — catalogue et disponibilité sur période de l'Espace emprunteur,
 * dépôt de la Demande d'emprunt (création `asked` par l'endpoint collection)
 * et visibilité de la demande côté équipe (sync liste + SSE), contre une
 * instance PocketBase jetable (harnais partagé `probe-borrower-harness.ts`,
 * gelé).
 *
 * Vérifie le branchement réel :
 *   - disponibilité serveur (`borrower-space`) sur un scénario `asked` /
 *     `accepted` / retourné / annulé / refusé / échéance non rendue /
 *     `asked` sans fin / `expectedReturnDate` prolongée / réparation ;
 *   - `catalogue` présent pour `active` avec dates valides seulement (clé
 *     absente sans période, période incomplète ou invalide, statut `member`
 *     ou `revoked`), clés `{id, name, available}` seulement, filtre > 0 ;
 *   - création réussie par l'emprunteur via l'endpoint collection
 *     `materiel_loan` (champs identité forcés, sans événement, item au nom
 *     du catalogue, disponibilité recalculée ensuite) malgré le chevauchement
 *     de disponibilité (non refusé côté serveur) ;
 *   - refus serveur : stock exploitable dépassé, date invalide, ordre des
 *     dates, non-emprunteur (403), plafond de 5 demandes `asked` du couple ;
 *   - visibilité dashboard via le sync : un membre/owner lit la demande
 *     `asked` par la liste (`materiel_loan`), un outsider ne la lit pas, et
 *     un abonnement SSE `materiel_loan/*` du responsable reçoit l'événement
 *     de création.
 *
 * Rejouable : `bun run scripts_dev/probe-borrower-space-catalogue.ts`.
 * L'instance est jetable (copie temporaire) et supprimée à la sortie.
 */
import {
  check,
  createBorrowerProbe,
  type BorrowerProbeContext,
  type CheckFailure,
  type ProbeResponse,
} from "./probe-borrower-harness";

const SPACE_ROUTE = "/api/enka/borrower-space";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function day(offset: number): string {
  const base = new Date();
  base.setUTCHours(0, 0, 0, 0);
  return new Date(base.getTime() + offset * 86400000)
    .toISOString()
    .slice(0, 10);
}

function hasKey(value: unknown, key: string): boolean {
  return (
    !!value &&
    typeof value === "object" &&
    Object.prototype.hasOwnProperty.call(value, key)
  );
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

function catalogueMap(res: ProbeResponse): Record<string, number> {
  const items = res.json?.catalogue;
  if (!Array.isArray(items)) return {};
  const map: Record<string, number> = {};
  for (const item of items) {
    map[String(item?.id ?? "")] = item?.available;
  }
  return map;
}

async function main(): Promise<void> {
  const failures: CheckFailure[] = [];
  const suffix = Date.now().toString(36);
  const ctx: BorrowerProbeContext = await createBorrowerProbe({ suffix });
  const sse = new RealtimeSse();

  const callSpace = (
    token: string | undefined,
    body: Record<string, unknown>,
  ) => ctx.request(SPACE_ROUTE, { method: "POST", token, json: body });

  try {
    const { actors, adminToken } = ctx;
    const today = day(0);

    // --- Équipe et catalogue dédiés (isole le scénario) -------------------
    const team = await ctx.createTeam({
      name: `Equipe catalogue ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id, actors.member.id],
    });
    await ctx.createBorrowerLine({
      team: team.id,
      user: actors.borrower.id,
      status: "active",
      source: "link",
    });
    await ctx.createBorrowerLine({
      team: team.id,
      user: actors.revoked.id,
      status: "revoked",
      source: "link",
      revokedAt: new Date().toISOString(),
      revokedBy: actors.owner.id,
    });

    const ballon = await ctx.createMateriel({
      name: `Ballon cat ${suffix}`,
      teamId: team.id,
      quantity: 10,
      repairQuantity: 0,
    });
    const tente = await ctx.createMateriel({
      name: `Tente cat ${suffix}`,
      teamId: team.id,
      quantity: 4,
      repairQuantity: 1,
    });
    const casse = await ctx.createMateriel({
      name: `Casse cat ${suffix}`,
      teamId: team.id,
      quantity: 1,
      repairQuantity: 1,
    });
    const ub = await ctx.createMateriel({
      name: `Echu cat ${suffix}`,
      teamId: team.id,
      quantity: 5,
      repairQuantity: 0,
    });
    const anneau = await ctx.createMateriel({
      name: `Anneau cat ${suffix}`,
      teamId: team.id,
      quantity: 4,
      repairQuantity: 0,
    });
    const retour = await ctx.createMateriel({
      name: `Retour cat ${suffix}`,
      teamId: team.id,
      quantity: 6,
      repairQuantity: 0,
    });
    const annule = await ctx.createMateriel({
      name: `Annule cat ${suffix}`,
      teamId: team.id,
      quantity: 3,
      repairQuantity: 0,
    });
    const refuse = await ctx.createMateriel({
      name: `Refuse cat ${suffix}`,
      teamId: team.id,
      quantity: 3,
      repairQuantity: 0,
    });

    const makeLoan = (input: Record<string, unknown>) =>
      ctx.createLoan({
        ownerId: team.id,
        ownerName: team.name,
        responsibleName: "Sonde 04",
        createdBy: actors.owner.id,
        ...input,
      });

    const askedBallon = await makeLoan({
      status: "asked",
      borrowerUser: actors.borrower.id,
      responsibleId: actors.borrower.id,
      responsibleName: actors.borrower.name,
      startDate: day(1),
      endDate: day(3),
      materiels: [
        { materielId: ballon.id, materielName: ballon.name, quantity: 2 },
      ],
      notes: "Demande en attente sonde",
    });
    await makeLoan({
      status: "accepted",
      borrowerUser: actors.member.id,
      responsibleId: actors.member.id,
      responsibleName: actors.member.name,
      startDate: day(2),
      endDate: day(4),
      expectedReturnDate: day(5),
      materiels: [
        { materielId: tente.id, materielName: tente.name, quantity: 2 },
      ],
    });
    await makeLoan({
      status: "accepted",
      borrowerUser: actors.member.id,
      responsibleId: actors.member.id,
      responsibleName: actors.member.name,
      startDate: day(-5),
      endDate: day(-2),
      materiels: [{ materielId: ub.id, materielName: ub.name, quantity: 2 }],
    });
    await makeLoan({
      status: "asked",
      borrowerUser: actors.member.id,
      responsibleId: actors.member.id,
      responsibleName: actors.member.name,
      startDate: day(1),
      endDate: "",
      materiels: [
        { materielId: anneau.id, materielName: anneau.name, quantity: 3 },
      ],
    });
    await makeLoan({
      status: "completed",
      borrowerUser: actors.member.id,
      responsibleId: actors.member.id,
      responsibleName: actors.member.name,
      startDate: day(-3),
      endDate: day(20),
      returnedAt: `${day(0)}T12:00:00.000Z`,
      materiels: [
        { materielId: retour.id, materielName: retour.name, quantity: 1 },
      ],
    });
    await makeLoan({
      status: "canceled",
      borrowerUser: actors.member.id,
      responsibleId: actors.member.id,
      responsibleName: actors.member.name,
      startDate: day(1),
      endDate: day(3),
      materiels: [
        { materielId: annule.id, materielName: annule.name, quantity: 2 },
      ],
    });
    await makeLoan({
      status: "refused",
      borrowerUser: actors.member.id,
      responsibleId: actors.member.id,
      responsibleName: actors.member.name,
      startDate: day(1),
      endDate: day(3),
      materiels: [
        { materielId: refuse.id, materielName: refuse.name, quantity: 2 },
      ],
    });

    // --- Catalogue : période [J+2, J+4] -----------------------------------
    const periodA = await callSpace(actors.borrower.token, {
      teamId: team.id,
      clientToday: today,
      startDate: day(2),
      endDate: day(4),
    });
    const mapA = catalogueMap(periodA);
    const expectedA: Record<string, number> = {
      [ballon.id]: 8,
      [tente.id]: 1,
      [ub.id]: 3,
      [anneau.id]: 4,
      [retour.id]: 6,
      [annule.id]: 3,
      [refuse.id]: 3,
    };
    const keysA = Object.keys(mapA).sort();
    const expectedKeys = Object.keys(expectedA).sort();
    check(
      failures,
      "space-catalogue-periode-asked-accepted-retour",
      periodA.status === 200 &&
        periodA.json?.status === "active" &&
        JSON.stringify(keysA) === JSON.stringify(expectedKeys) &&
        expectedKeys.every((id) => mapA[id] === expectedA[id]) &&
        !keysA.includes(casse.id),
      `statut=${periodA.status} carte=${JSON.stringify(mapA)} attendu=${JSON.stringify(expectedA)}`,
    );
    const itemsA: any[] = Array.isArray(periodA.json?.catalogue)
      ? periodA.json.catalogue
      : [];
    check(
      failures,
      "space-catalogue-cles-minimales",
      itemsA.length > 0 &&
        itemsA.every(
          (item) =>
            JSON.stringify(Object.keys(item).sort()) ===
            JSON.stringify(["available", "id", "name"]),
        ) &&
        !JSON.stringify(periodA.json?.catalogue ?? []).includes("quantity") &&
        !JSON.stringify(periodA.json?.catalogue ?? []).includes(
          "repairQuantity",
        ) &&
        !JSON.stringify(periodA.json?.catalogue ?? []).includes('"type"'),
      `entrées=${ITEMS_PREVIEW(itemsA)}`,
    );

    // Période [J+6, J+7] : la fenêtre bornée libère ballon et tente,
    // l'accepté échu non rendu reste bloquant (`unbounded`).
    const periodB = await callSpace(actors.borrower.token, {
      teamId: team.id,
      clientToday: today,
      startDate: day(6),
      endDate: day(7),
    });
    const mapB = catalogueMap(periodB);
    const expectedB: Record<string, number> = {
      [ballon.id]: 10,
      [tente.id]: 3,
      [ub.id]: 3,
      [anneau.id]: 4,
      [retour.id]: 6,
      [annule.id]: 3,
      [refuse.id]: 3,
    };
    const keysB = Object.keys(mapB).sort();
    check(
      failures,
      "space-catalogue-borne-effective-et-unbounded",
      periodB.status === 200 &&
        JSON.stringify(keysB) ===
          JSON.stringify(Object.keys(expectedB).sort()) &&
        Object.keys(expectedB).every((id) => mapB[id] === expectedB[id]),
      `carte=${JSON.stringify(mapB)} attendu=${JSON.stringify(expectedB)}`,
    );

    // Bornes : expectedReturnDate prolonge jusqu'à J+5 ; returnedAt libère
    // le jour du retour et laisse la veille bloquée.
    const periodDay5 = await callSpace(actors.borrower.token, {
      teamId: team.id,
      clientToday: today,
      startDate: day(5),
      endDate: day(5),
    });
    const monthDay5 = catalogueMap(periodDay5);
    const periodToday = await callSpace(actors.borrower.token, {
      teamId: team.id,
      clientToday: today,
      startDate: day(0),
      endDate: day(0),
    });
    const mapToday = catalogueMap(periodToday);
    const periodYesterday = await callSpace(actors.borrower.token, {
      teamId: team.id,
      clientToday: today,
      startDate: day(-1),
      endDate: day(-1),
    });
    const mapYesterday = catalogueMap(periodYesterday);
    check(
      failures,
      "space-catalogue-fin-effective-et-retour-jour",
      monthDay5[tente.id] === 1 &&
        monthDay5[ballon.id] === 10 &&
        mapToday[retour.id] === 6 &&
        mapYesterday[retour.id] === 5 &&
        mapYesterday[ub.id] === 3 &&
        mapYesterday[ballon.id] === 10 &&
        mapYesterday[tente.id] === 3,
      `J+5 tente=${monthDay5[tente.id]} ballon=${monthDay5[ballon.id]} ; J0 retour=${mapToday[retour.id]} ; J-1 retour=${mapYesterday[retour.id]} ub=${mapYesterday[ub.id]} ballon=${mapYesterday[ballon.id]} tente=${mapYesterday[tente.id]}`,
    );

    // `clientToday` invalide ou décalé (±1) : même disponibilité résolue.
    const sameCatalogue = (
      left: ProbeResponse,
      right: ProbeResponse,
    ): boolean =>
      JSON.stringify(catalogueMap(left)) ===
      JSON.stringify(catalogueMap(right));
    const invalidToday = await callSpace(actors.borrower.token, {
      teamId: team.id,
      clientToday: "invalid",
      startDate: day(2),
      endDate: day(4),
    });
    const shiftedToday = await callSpace(actors.borrower.token, {
      teamId: team.id,
      clientToday: day(1),
      startDate: day(2),
      endDate: day(4),
    });
    const farToday = await callSpace(actors.borrower.token, {
      teamId: team.id,
      clientToday: day(30),
      startDate: day(2),
      endDate: day(4),
    });
    check(
      failures,
      "space-catalogue-clientToday-resolu",
      sameCatalogue(invalidToday, periodA) &&
        sameCatalogue(shiftedToday, periodA) &&
        sameCatalogue(farToday, periodA) &&
        invalidToday.status === 200 &&
        shiftedToday.status === 200 &&
        farToday.status === 200,
      `invalide=${JSON.stringify(catalogueMap(invalidToday))} decale=${JSON.stringify(catalogueMap(shiftedToday))} lointain=${JSON.stringify(catalogueMap(farToday))} base=${JSON.stringify(mapA)}`,
    );

    // --- Absence de `catalogue` hors période valide ou hors statut active --
    const noDates = await callSpace(actors.borrower.token, {
      teamId: team.id,
      clientToday: today,
    });
    const startOnly = await callSpace(actors.borrower.token, {
      teamId: team.id,
      clientToday: today,
      startDate: day(2),
    });
    const endOnly = await callSpace(actors.borrower.token, {
      teamId: team.id,
      clientToday: today,
      endDate: day(4),
    });
    const invalidDay = await callSpace(actors.borrower.token, {
      teamId: team.id,
      clientToday: today,
      startDate: day(2),
      endDate: "2099-02-30",
    });
    check(
      failures,
      "space-catalogue-absent-periodes-absentes-ou-invalides",
      [noDates, startOnly, endOnly, invalidDay].every(
        (res) => res.status === 200 && !hasKey(res.json, "catalogue"),
      ),
      `clés=${[noDates, startOnly, endOnly, invalidDay]
        .map(
          (res) =>
            `${res.status}:${JSON.stringify(Object.keys(res.json ?? {}).sort())}`,
        )
        .join(" | ")}`,
    );

    const memberSpace = await callSpace(actors.member.token, {
      teamId: team.id,
      clientToday: today,
      startDate: day(2),
      endDate: day(4),
    });
    const revokedSpace = await callSpace(actors.revoked.token, {
      teamId: team.id,
      clientToday: today,
      startDate: day(2),
      endDate: day(4),
    });
    check(
      failures,
      "space-catalogue-absent-member-et-revoked",
      memberSpace.status === 200 &&
        memberSpace.json?.status === "member" &&
        !hasKey(memberSpace.json, "catalogue") &&
        revokedSpace.status === 200 &&
        revokedSpace.json?.status === "revoked" &&
        !hasKey(revokedSpace.json, "catalogue"),
      `member=${memberSpace.status}:${memberSpace.json?.status} catalogue=${hasKey(memberSpace.json, "catalogue")}, revoked=${revokedSpace.status}:${revokedSpace.json?.status} catalogue=${hasKey(revokedSpace.json, "catalogue")}`,
    );

    // --- Création de la Demande d'emprunt par l'emprunteur -----------------
    const createRes = await ctx.createRecord(
      "materiel_loan",
      {
        ownerId: team.id,
        status: "asked",
        startDate: day(2),
        endDate: day(4),
        materiels: [{ materielId: ballon.id, quantity: 1 }],
        notes: "Demande sonde 04",
      },
      actors.borrower.token,
    );
    const createdId = String(createRes.json?.id ?? "");
    const createdItems: any[] = Array.isArray(createRes.json?.materiels)
      ? createRes.json.materiels
      : [];
    check(
      failures,
      "creation-demande-reussie-champs-forces",
      (createRes.status === 200 || createRes.status === 201) &&
        createdId.length > 0 &&
        createRes.json?.status === "asked" &&
        createRes.json?.borrowerUser === actors.borrower.id &&
        createRes.json?.createdBy === actors.borrower.id &&
        createRes.json?.responsibleId === actors.borrower.id &&
        createRes.json?.responsibleName === actors.borrower.name &&
        createRes.json?.ownerName === team.name &&
        createRes.json?.eventId === "" &&
        createRes.json?.eventName === "" &&
        createdItems.length === 1 &&
        createdItems[0]?.materielId === ballon.id &&
        createdItems[0]?.materielName === ballon.name &&
        createdItems[0]?.quantity === 1,
      `→ ${createRes.status} ${JSON.stringify({
        id: createdId,
        status: createRes.json?.status,
        borrowerUser: createRes.json?.borrowerUser,
        responsibleName: createRes.json?.responsibleName,
        ownerName: createRes.json?.ownerName,
        eventId: createRes.json?.eventId,
        items: createdItems,
      })}`,
    );

    const afterCreate = await callSpace(actors.borrower.token, {
      teamId: team.id,
      clientToday: today,
      startDate: day(2),
      endDate: day(4),
    });
    const mapAfter = catalogueMap(afterCreate);
    const ownLoanIds: string[] = Array.isArray(afterCreate.json?.loans)
      ? afterCreate.json.loans.map((loan: any) => String(loan?.id ?? ""))
      : [];
    check(
      failures,
      "creation-demande-disponibilite-et-liste-recaculees",
      afterCreate.status === 200 &&
        mapAfter[ballon.id] === 7 &&
        ownLoanIds.includes(createdId) &&
        ownLoanIds.includes(askedBallon.id),
      `ballon=${mapAfter[ballon.id]} (attendu 7), prêts propres=${ownLoanIds.sort().join(",")}`,
    );

    // --- Refus serveur de la création --------------------------------------
    const overStock = await ctx.createRecord(
      "materiel_loan",
      {
        ownerId: team.id,
        status: "asked",
        startDate: day(2),
        endDate: day(4),
        materiels: [{ materielId: tente.id, quantity: 4 }],
      },
      actors.borrower.token,
    );
    const zeroStock = await ctx.createRecord(
      "materiel_loan",
      {
        ownerId: team.id,
        status: "asked",
        startDate: day(2),
        endDate: day(4),
        materiels: [{ materielId: casse.id, quantity: 1 }],
      },
      actors.borrower.token,
    );
    const badDate = await ctx.createRecord(
      "materiel_loan",
      {
        ownerId: team.id,
        status: "asked",
        startDate: "2099-02-30",
        endDate: day(4),
        materiels: [{ materielId: ballon.id, quantity: 1 }],
      },
      actors.borrower.token,
    );
    const badOrder = await ctx.createRecord(
      "materiel_loan",
      {
        ownerId: team.id,
        status: "asked",
        startDate: day(4),
        endDate: day(2),
        materiels: [{ materielId: ballon.id, quantity: 1 }],
      },
      actors.borrower.token,
    );
    check(
      failures,
      "creation-refus-stock-dates",
      overStock.status === 400 &&
        String(overStock.json?.message ?? "")
          .toLowerCase()
          .includes("stock") &&
        zeroStock.status === 400 &&
        badDate.status === 400 &&
        badOrder.status === 400 &&
        String(badDate.json?.message ?? "").includes("Date") &&
        String(badOrder.json?.message ?? "").includes("postérieure"),
      `stock=${overStock.status}:${overStock.json?.message} / ${zeroStock.status}:${zeroStock.json?.message}, date=${badDate.status}:${badDate.json?.message}, ordre=${badOrder.status}:${badOrder.json?.message}`,
    );

    const outsiderCreate = await ctx.createRecord(
      "materiel_loan",
      {
        ownerId: team.id,
        status: "asked",
        startDate: day(2),
        endDate: day(4),
        materiels: [{ materielId: ballon.id, quantity: 1 }],
      },
      actors.outsider.token,
    );
    const revokedCreate = await ctx.createRecord(
      "materiel_loan",
      {
        ownerId: team.id,
        status: "asked",
        startDate: day(2),
        endDate: day(4),
        materiels: [{ materielId: ballon.id, quantity: 1 }],
      },
      actors.revoked.token,
    );
    check(
      failures,
      "creation-refus-non-emprunteur-403",
      outsiderCreate.status === 403 &&
        revokedCreate.status === 403 &&
        outsiderCreate.json?.message === "Accès emprunteur requis." &&
        revokedCreate.json?.message === "Accès emprunteur requis.",
      `outsider=${outsiderCreate.status}:${outsiderCreate.json?.message}, révoqué=${revokedCreate.status}:${revokedCreate.json?.message}`,
    );

    // --- Plafond de 5 demandes `asked` du couple ---------------------------
    const askedRows = await ctx.listRecords("materiel_loan", {
      filter: `ownerId = '${team.id}' && borrowerUser = '${actors.borrower.id}' && status = 'asked'`,
      perPage: 100,
      token: adminToken,
    });
    let askedCount = (askedRows.json?.items ?? []).length;
    let extraIndex = 0;
    while (askedCount < 5) {
      extraIndex++;
      await makeLoan({
        status: "asked",
        borrowerUser: actors.borrower.id,
        responsibleId: actors.borrower.id,
        responsibleName: actors.borrower.name,
        startDate: day(40 + extraIndex),
        endDate: day(41 + extraIndex),
        materiels: [
          { materielId: ballon.id, materielName: ballon.name, quantity: 1 },
        ],
      });
      askedCount++;
    }
    const beyondCap = await ctx.createRecord(
      "materiel_loan",
      {
        ownerId: team.id,
        status: "asked",
        startDate: day(50),
        endDate: day(51),
        materiels: [{ materielId: ballon.id, quantity: 1 }],
      },
      actors.borrower.token,
    );
    check(
      failures,
      "creation-refus-plafond-5-asked",
      askedCount === 5 &&
        beyondCap.status === 400 &&
        String(beyondCap.json?.message ?? "").includes("Limite de 5"),
      `demandes en attente=${askedCount}, 6e création=${beyondCap.status}:${beyondCap.json?.message}`,
    );

    // --- Visibilité sync (liste) et SSE de la demande `asked` --------------
    const sseBorrower = await ctx.createUser("sseb");
    await ctx.createBorrowerLine({
      team: team.id,
      user: sseBorrower.id,
      status: "active",
      source: "invitation",
    });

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
      token: actors.owner.token,
      json: { clientId, subscriptions: ["materiel_loan/*"] },
    });
    await sleep(300);

    const sseCreate = await ctx.createRecord(
      "materiel_loan",
      {
        ownerId: team.id,
        status: "asked",
        startDate: day(70),
        endDate: day(72),
        materiels: [{ materielId: ballon.id, quantity: 1 }],
        notes: "Demande visibilité dashboard 04",
      },
      sseBorrower.token,
    );
    const sseLoanId = String(sseCreate.json?.id ?? "");
    const sseEvent = await sse.waitFor(
      (event) =>
        event.event === "materiel_loan/*" &&
        event.data.includes(`"id":"${sseLoanId}"`),
      8000,
    );
    let ssePayload: any = null;
    try {
      ssePayload = sseEvent ? JSON.parse(sseEvent.data) : null;
    } catch {
      ssePayload = null;
    }
    check(
      failures,
      "dashboard-sse-creation-demande-livree-owner",
      (sseCreate.status === 200 || sseCreate.status === 201) &&
        sseLoanId.length > 0 &&
        connectEvent !== null &&
        subscribe.status === 204 &&
        sseEvent !== null &&
        ssePayload?.action === "create" &&
        ssePayload?.record?.id === sseLoanId &&
        ssePayload?.record?.status === "asked" &&
        ssePayload?.record?.borrowerUser === sseBorrower.id,
      `création=${sseCreate.status}, subscribe=${subscribe.status}, événement=${sseEvent ? `${sseEvent.event}:${sseEvent.data.slice(0, 150)}` : "aucun"}`,
    );

    const ownerList = await ctx.listRecords("materiel_loan", {
      filter: `id = '${sseLoanId}'`,
      perPage: 5,
      token: actors.owner.token,
    });
    const memberList = await ctx.listRecords("materiel_loan", {
      filter: `id = '${sseLoanId}'`,
      perPage: 5,
      token: actors.member.token,
    });
    const outsiderList = await ctx.listRecords("materiel_loan", {
      filter: `id = '${sseLoanId}'`,
      perPage: 5,
      token: actors.outsider.token,
    });
    const ownerItem = (ownerList.json?.items ?? [])[0];
    const memberItem = (memberList.json?.items ?? [])[0];
    check(
      failures,
      "dashboard-sync-liste-demande-membres-et-owner",
      ownerList.status === 200 &&
        (ownerList.json?.items ?? []).length === 1 &&
        ownerItem?.status === "asked" &&
        ownerItem?.ownerId === team.id &&
        memberList.status === 200 &&
        (memberList.json?.items ?? []).length === 1 &&
        memberItem?.id === sseLoanId &&
        outsiderList.status === 200 &&
        (outsiderList.json?.items ?? []).length === 0,
      `owner=${ownerList.status}:${(ownerList.json?.items ?? []).length}, membre=${memberList.status}:${(memberList.json?.items ?? []).length}, outsider=${outsiderList.status}:${(outsiderList.json?.items ?? []).length}`,
    );
  } finally {
    sse.close();
    await ctx.stop();
  }

  console.log(
    failures.length === 0
      ? "VERDICT global: ok — catalogue/disponibilité sur période, création et refus de Demande d'emprunt, visibilité sync/SSE"
      : `VERDICT global: FAIL — ${failures.length} vérification(s) en échec`,
  );
  if (failures.length > 0) {
    for (const failure of failures) {
      console.error(`FAILED ${failure.tag}: ${failure.detail}`);
    }
    process.exitCode = 1;
  }
}

function ITEMS_PREVIEW(items: any[]): string {
  return items
    .map((item) => `${item?.name ?? item?.id}=${item?.available}` /* clés= */)
    .join(", ");
}

main().catch((err) => {
  console.error(`probe failed: ${err}`);
  process.exitCode = 1;
});

/**
 * Sonde des routes `POST /api/enka/borrower-join` et
 * `POST /api/enka/borrower-space` (adhésion par Lien emprunteur et état /
 * projection de l'Espace emprunteur), contre une instance PocketBase jetable
 * (harnais partagé `probe-borrower-harness.ts`, gelé).
 *
 * Vérifie le branchement réel des routes, des règles et des filtres :
 *   - gardes : 401 sans session, 404 équipe inconnue, 400 payload invalide,
 *     écritures directes `team_borrowers`/`team_borrower_settings` en 403
 *     (règles null), lecture owner seule ;
 *   - `borrower-join` : toutes les issues (`invalid_token` sans `teamId` ni
 *     `teamName`, `link_disabled` sans écriture, `already_member` sans ligne,
 *     `revoked` sans réactivation, `already_borrower` idempotent, `joined` en
 *     `active`/`link`), `teamId`/`teamName` présents dès que le jeton résout
 *     une équipe, course d'unicité concurrente rattrapée sans 400, effet des
 *     réglages du lien (lien désactivé, jeton régénéré) ;
 *   - `borrower-space` : statuts `member`/`active`/`revoked`/`none` (`team`
 *     absent pour `none`), `settings` et `loans` présents pour
 *     `active`/`revoked` seulement, défaut `false` sans ligne de réglages,
 *     filtre serveur (`active` = tous statuts du seul `borrowerUser = auth` ;
 *     `revoked` = `accepted` seuls), projection minimale sans `actorId`,
 *     `contactUrl` `/cantines/{slug}` seulement pour `revoked` avec page
 *     publiée et formulaire actif ;
 *   - un client forgé ne voit aucun prêt d'autrui et un visiteur sans ligne
 *     ne reçoit ni équipe ni prêts ; un membre retiré de l'équipe ré-adhère
 *     par lien et retrouve ses anciens prêts dans l'espace actif ;
 *   - `clientToday` absent/invalide/hors fenêtre ne change pas la réponse.
 *
 * Rejouable : `bun run scripts_dev/probe-borrower-join-space.ts`.
 * L'instance est jetable (copie temporaire) et supprimée à la sortie.
 */
import {
  check,
  createBorrowerProbe,
  type BorrowerProbeContext,
  type CheckFailure,
} from "./probe-borrower-harness";

const JOIN_ROUTE = "/api/enka/borrower-join";
const SPACE_ROUTE = "/api/enka/borrower-space";
const SETTINGS_ROUTE = "/api/enka/borrower-settings";

function keysOf(value: unknown): string[] {
  return Object.keys(
    (value && typeof value === "object" ? value : {}) as Record<
      string,
      unknown
    >,
  ).sort();
}

function sortIds(items: any[]): string[] {
  return items.map((item) => String(item?.id ?? "")).sort();
}

function futureDay(offset: number): string {
  return new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
}

async function main(): Promise<void> {
  const failures: CheckFailure[] = [];
  const suffix = Date.now().toString(36);
  const ctx: BorrowerProbeContext = await createBorrowerProbe({ suffix });

  const callJoin = (token: string | undefined, body: Record<string, unknown>) =>
    ctx.request(JOIN_ROUTE, { method: "POST", token, json: body });
  const callSpace = (
    token: string | undefined,
    body: Record<string, unknown>,
  ) => ctx.request(SPACE_ROUTE, { method: "POST", token, json: body });
  const callSettings = (
    token: string | undefined,
    body: Record<string, unknown>,
  ) => ctx.request(SETTINGS_ROUTE, { method: "POST", token, json: body });

  try {
    const { actors, team, materials, adminToken } = ctx;

    // --- Gardes : session, payload, règles des collections -----------------
    const joinNoSession = await callJoin(undefined, { token: "x" });
    const spaceNoSession = await callSpace(undefined, { teamId: team.id });
    check(
      failures,
      "401-sans-session",
      joinNoSession.status === 401 && spaceNoSession.status === 401,
      `join=${joinNoSession.status}, space=${spaceNoSession.status}`,
    );

    const unknownSpace = await callSpace(actors.borrower.token, {
      teamId: `unknown${suffix}`,
    });
    const missingTeam = await callSpace(actors.borrower.token, {});
    check(
      failures,
      "space-404-400",
      unknownSpace.status === 404 && missingTeam.status === 400,
      `équipe inconnue=${unknownSpace.status}, payload vide=${missingTeam.status}`,
    );

    const directBorrowerCreate = await ctx.createRecord(
      "team_borrowers",
      {
        team: team.id,
        user: actors.outsider.id,
        status: "active",
        source: "link",
      },
      actors.owner.token,
    );
    const directSettingsCreate = await ctx.createRecord(
      "team_borrower_settings",
      { team: team.id, token: `direct${suffix}`.padEnd(48, "0") },
      actors.owner.token,
    );
    const ownerBorrowerRead = await ctx.listRecords("team_borrowers", {
      filter: `team = '${team.id}'`,
      perPage: 100,
      token: actors.owner.token,
    });
    const memberBorrowerRead = await ctx.listRecords("team_borrowers", {
      filter: `team = '${team.id}'`,
      perPage: 100,
      token: actors.member.token,
    });
    check(
      failures,
      "regles-collections-ecriture-403-lecture-owner",
      directBorrowerCreate.status === 403 &&
        directSettingsCreate.status === 403 &&
        ownerBorrowerRead.status === 200 &&
        (ownerBorrowerRead.json?.items ?? []).length >= 2 &&
        memberBorrowerRead.status === 200 &&
        (memberBorrowerRead.json?.items ?? []).length === 0,
      `créations directes=${directBorrowerCreate.status}/${directSettingsCreate.status}, lecture owner=${(ownerBorrowerRead.json?.items ?? []).length}, membre=${(memberBorrowerRead.json?.items ?? []).length}`,
    );

    // --- borrower-join : invalid_token ------------------------------------
    const invalidMissing = await callJoin(actors.outsider.token, {});
    const invalidUnknown = await callJoin(actors.outsider.token, {
      token: `inconnu-${suffix}`,
    });
    const invalidNonString = await callJoin(actors.outsider.token, {
      token: 123,
    });
    check(
      failures,
      "join-invalid_token-sans-equipe",
      [invalidMissing, invalidUnknown, invalidNonString].every(
        (res) =>
          res.status === 200 &&
          res.json?.result === "invalid_token" &&
          JSON.stringify(keysOf(res.json)) === JSON.stringify(["result"]),
      ),
      `réponses=${[invalidMissing, invalidUnknown, invalidNonString]
        .map((res) => `${res.status}:${JSON.stringify(res.json)}`)
        .join(" | ")}`,
    );

    // --- Réglages de l'équipe de référence (jeton via route 02) ----------
    const ensureRef = await callSettings(actors.owner.token, {
      teamId: team.id,
      action: "ensure",
    });
    const refToken = String(ensureRef.json?.token ?? "");
    check(
      failures,
      "settings-ensure-jeton",
      ensureRef.status === 200 && refToken.length === 48,
      `ensure=${ensureRef.status} jeton=${refToken.length} car.`,
    );

    // --- borrower-join : issues sur l'équipe de référence -----------------
    const alreadyBorrower = await callJoin(actors.borrower.token, {
      token: refToken,
    });
    const borrowerLinesAfter = await ctx.listRecords("team_borrowers", {
      filter: `team = '${team.id}' && user = '${actors.borrower.id}'`,
      token: adminToken,
    });
    check(
      failures,
      "join-already_borrower",
      alreadyBorrower.status === 200 &&
        alreadyBorrower.json?.result === "already_borrower" &&
        alreadyBorrower.json?.teamId === team.id &&
        alreadyBorrower.json?.teamName === team.name &&
        (borrowerLinesAfter.json?.items ?? []).length === 1,
      `→ ${alreadyBorrower.status} ${JSON.stringify(alreadyBorrower.json)}, lignes=${(borrowerLinesAfter.json?.items ?? []).length}`,
    );

    const revokedBefore = await ctx.listRecords("team_borrowers", {
      filter: `team = '${team.id}' && user = '${actors.revoked.id}'`,
      token: adminToken,
    });
    const revokedLineBefore = (revokedBefore.json?.items ?? [])[0];
    const joinRevoked = await callJoin(actors.revoked.token, {
      token: refToken,
    });
    const revokedAfter = await ctx.listRecords("team_borrowers", {
      filter: `team = '${team.id}' && user = '${actors.revoked.id}'`,
      token: adminToken,
    });
    const revokedLineAfter = (revokedAfter.json?.items ?? [])[0];
    check(
      failures,
      "join-revoked-sans-reactivation",
      joinRevoked.status === 200 &&
        joinRevoked.json?.result === "revoked" &&
        joinRevoked.json?.teamId === team.id &&
        joinRevoked.json?.teamName === team.name &&
        revokedLineAfter?.status === "revoked" &&
        revokedLineAfter?.updated === revokedLineBefore?.updated,
      `→ ${joinRevoked.status} ${JSON.stringify(joinRevoked.json)}, statut=${revokedLineAfter?.status}, updated inchangé=${revokedLineAfter?.updated === revokedLineBefore?.updated}`,
    );

    const joinMember = await callJoin(actors.member.token, {
      token: refToken,
    });
    const joinOwner = await callJoin(actors.owner.token, { token: refToken });
    const memberLines = await ctx.listRecords("team_borrowers", {
      filter: `team = '${team.id}' && user = '${actors.member.id}'`,
      token: adminToken,
    });
    const ownerLines = await ctx.listRecords("team_borrowers", {
      filter: `team = '${team.id}' && user = '${actors.owner.id}'`,
      token: adminToken,
    });
    check(
      failures,
      "join-already_member-sans-ligne",
      joinMember.status === 200 &&
        joinMember.json?.result === "already_member" &&
        joinOwner.status === 200 &&
        joinOwner.json?.result === "already_member" &&
        (memberLines.json?.items ?? []).length === 0 &&
        (ownerLines.json?.items ?? []).length === 0,
      `membre=${JSON.stringify(joinMember.json)}, owner=${JSON.stringify(joinOwner.json)}, lignes=${(memberLines.json?.items ?? []).length}/${(ownerLines.json?.items ?? []).length}`,
    );

    // --- borrower-join : création, idempotence, lien désactivé, rotation --
    const joinTeam = await ctx.createTeam({
      name: `Equipe join sonde ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id, actors.member.id],
    });
    const joinTokenRes = await callSettings(actors.owner.token, {
      teamId: joinTeam.id,
      action: "ensure",
    });
    const joinToken = String(joinTokenRes.json?.token ?? "");

    const outsiderJoin = await callJoin(actors.outsider.token, {
      token: joinToken,
    });
    const outsiderLines = await ctx.listRecords("team_borrowers", {
      filter: `team = '${joinTeam.id}' && user = '${actors.outsider.id}'`,
      token: adminToken,
    });
    const outsiderLine = (outsiderLines.json?.items ?? [])[0];
    check(
      failures,
      "join-joined-creation-active-link",
      outsiderJoin.status === 200 &&
        outsiderJoin.json?.result === "joined" &&
        outsiderJoin.json?.teamId === joinTeam.id &&
        outsiderJoin.json?.teamName === joinTeam.name &&
        JSON.stringify(keysOf(outsiderJoin.json)) ===
          JSON.stringify(["result", "teamId", "teamName"]) &&
        (outsiderLines.json?.items ?? []).length === 1 &&
        outsiderLine?.status === "active" &&
        outsiderLine?.source === "link",
      `→ ${outsiderJoin.status} ${JSON.stringify(outsiderJoin.json)}, ligne=${JSON.stringify({ status: outsiderLine?.status, source: outsiderLine?.source })}`,
    );

    const outsiderRepeat = await callJoin(actors.outsider.token, {
      token: joinToken,
    });
    const outsiderLinesAgain = await ctx.listRecords("team_borrowers", {
      filter: `team = '${joinTeam.id}' && user = '${actors.outsider.id}'`,
      token: adminToken,
    });
    check(
      failures,
      "join-joined-idempotent",
      outsiderRepeat.status === 200 &&
        outsiderRepeat.json?.result === "already_borrower" &&
        (outsiderLinesAgain.json?.items ?? []).length === 1,
      `→ ${outsiderRepeat.status} ${JSON.stringify(outsiderRepeat.json)}, lignes=${(outsiderLinesAgain.json?.items ?? []).length}`,
    );

    const disabledUser = await ctx.createUser("disabled");
    const disableLink = await callSettings(actors.owner.token, {
      teamId: joinTeam.id,
      action: "update",
      linkEnabled: false,
    });
    const joinDisabled = await callJoin(disabledUser.token, {
      token: joinToken,
    });
    const disabledLines = await ctx.listRecords("team_borrowers", {
      filter: `team = '${joinTeam.id}' && user = '${disabledUser.id}'`,
      token: adminToken,
    });
    check(
      failures,
      "join-link_disabled-sans-ecriture",
      disableLink.status === 200 &&
        disableLink.json?.linkEnabled === false &&
        joinDisabled.status === 200 &&
        joinDisabled.json?.result === "link_disabled" &&
        joinDisabled.json?.teamId === joinTeam.id &&
        joinDisabled.json?.teamName === joinTeam.name &&
        (disabledLines.json?.items ?? []).length === 0,
      `update=${disableLink.status}, join=${joinDisabled.status} ${JSON.stringify(joinDisabled.json)}, lignes=${(disabledLines.json?.items ?? []).length}`,
    );
    await callSettings(actors.owner.token, {
      teamId: joinTeam.id,
      action: "update",
      linkEnabled: true,
    });

    const rotateRes = await callSettings(actors.owner.token, {
      teamId: joinTeam.id,
      action: "rotate",
    });
    const rotatedToken = String(rotateRes.json?.token ?? "");
    const rotatedUser = await ctx.createUser("rotated");
    const oldTokenJoin = await callJoin(rotatedUser.token, {
      token: joinToken,
    });
    const newTokenJoin = await callJoin(rotatedUser.token, {
      token: rotatedToken,
    });
    check(
      failures,
      "join-jeton-rotate-ancien-invalide",
      rotateRes.status === 200 &&
        rotatedToken !== joinToken &&
        oldTokenJoin.status === 200 &&
        oldTokenJoin.json?.result === "invalid_token" &&
        oldTokenJoin.json?.teamId === undefined &&
        newTokenJoin.status === 200 &&
        newTokenJoin.json?.result === "joined" &&
        newTokenJoin.json?.teamId === joinTeam.id,
      `rotation=${rotateRes.status}, ancien=${JSON.stringify(oldTokenJoin.json)}, nouveau=${JSON.stringify(newTokenJoin.json)}`,
    );

    // --- borrower-join : course d'unicité concurrente ---------------------
    const raceTeam = await ctx.createTeam({
      name: `Equipe course join ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id],
    });
    const raceTokenRes = await callSettings(actors.owner.token, {
      teamId: raceTeam.id,
      action: "ensure",
    });
    const raceToken = String(raceTokenRes.json?.token ?? "");
    const racer = await ctx.createUser("racer");
    const raceResults = await Promise.all(
      Array.from({ length: 4 }, () =>
        callJoin(racer.token, { token: raceToken }),
      ),
    );
    const raceRows = await ctx.listRecords("team_borrowers", {
      filter: `team = '${raceTeam.id}' && user = '${racer.id}'`,
      token: adminToken,
    });
    const joinedCount = raceResults.filter(
      (res) => res.json?.result === "joined",
    ).length;
    const alreadyCount = raceResults.filter(
      (res) => res.json?.result === "already_borrower",
    ).length;
    check(
      failures,
      "join-course-unicite-sans-400",
      raceResults.every((res) => res.status === 200) &&
        joinedCount === 1 &&
        alreadyCount === 3 &&
        (raceRows.json?.items ?? []).length === 1,
      `statuts=${raceResults.map((r) => r.status).join(",")}, joined=${joinedCount}, already=${alreadyCount}, lignes=${(raceRows.json?.items ?? []).length}`,
    );

    // --- Membre retiré : ré-adhésion par lien et anciens prêts retrouvés --
    const former = await ctx.createUser("former");
    const formerTeam = await ctx.createTeam({
      name: `Equipe ancien membre ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id, former.id],
    });
    const formerTokenRes = await callSettings(actors.owner.token, {
      teamId: formerTeam.id,
      action: "ensure",
    });
    const formerToken = String(formerTokenRes.json?.token ?? "");
    const historicalLoan = await ctx.createLoan({
      status: "accepted",
      startDate: futureDay(2),
      endDate: futureDay(4),
      ownerId: formerTeam.id,
      ownerName: formerTeam.name,
      borrowerUser: former.id,
      responsibleId: former.id,
      responsibleName: former.name,
      createdBy: actors.owner.id,
      materiels: [
        {
          materielId: materials.ballon.id,
          materielName: materials.ballon.name,
          quantity: 1,
        },
      ],
    });
    const removeMember = await ctx.adminRequest(
      `/api/collections/teams/records/${formerTeam.id}`,
      { method: "PATCH", json: { members: [actors.owner.id] } },
    );
    const formerJoin = await callJoin(former.token, { token: formerToken });
    const formerSpace = await callSpace(former.token, {
      teamId: formerTeam.id,
      clientToday: futureDay(0),
    });
    check(
      failures,
      "ancien-membre-readhere-et-retrouve-prets",
      removeMember.status === 200 &&
        formerJoin.status === 200 &&
        formerJoin.json?.result === "joined" &&
        formerSpace.status === 200 &&
        formerSpace.json?.status === "active" &&
        sortIds(formerSpace.json?.loans ?? []).includes(historicalLoan.id),
      `retrait=${removeMember.status}, join=${JSON.stringify(formerJoin.json)}, space=${formerSpace.json?.status}, prêts=${sortIds(formerSpace.json?.loans ?? []).join(",")}`,
    );

    // --- borrower-space : jeux de prêts de l'équipe de référence ----------
    const makeLoan = (input: Record<string, unknown>) =>
      ctx.createLoan({
        ownerId: team.id,
        ownerName: team.name,
        responsibleName: "Compte sonde",
        createdBy: actors.owner.id,
        startDate: futureDay(1),
        endDate: futureDay(3),
        ...input,
      });
    const loanAsked = await makeLoan({
      status: "asked",
      borrowerUser: actors.borrower.id,
      responsibleId: actors.borrower.id,
      responsibleName: actors.borrower.name,
      notes: "Demande en attente",
    });
    const loanAccepted = await makeLoan({
      status: "accepted",
      borrowerUser: actors.borrower.id,
      responsibleId: actors.borrower.id,
      responsibleName: actors.borrower.name,
      notes: "Emprunt accepté",
      materiels: [
        {
          materielId: materials.tente.id,
          materielName: materials.tente.name,
          quantity: 2,
          lostQuantity: 1,
          brokenQuantity: 0,
        },
      ],
      modifications: [
        {
          entryId: `entry${suffix}accepted`,
          at: new Date().toISOString(),
          actorId: actors.owner.id,
          actorName: actors.owner.name,
          action: "amended",
        },
      ],
    });
    const loanCompleted = await makeLoan({
      status: "completed",
      borrowerUser: actors.borrower.id,
      responsibleId: actors.borrower.id,
      responsibleName: actors.borrower.name,
      returnedAt: new Date().toISOString(),
    });
    const loanCanceled = await makeLoan({
      status: "canceled",
      borrowerUser: actors.borrower.id,
      responsibleId: actors.borrower.id,
      responsibleName: actors.borrower.name,
    });
    const loanOther = await makeLoan({
      status: "accepted",
      borrowerUser: actors.member.id,
      responsibleId: actors.member.id,
      responsibleName: actors.member.name,
      notes: "Prêt d'un autre usager",
    });
    const loanTeam = await makeLoan({
      status: "accepted",
      responsibleId: actors.owner.id,
      responsibleName: actors.owner.name,
      notes: "Prêt membre sans borrowerUser",
    });

    const revokedAsked = await makeLoan({
      status: "asked",
      borrowerUser: actors.revoked.id,
      responsibleId: actors.revoked.id,
      responsibleName: actors.revoked.name,
    });
    const revokedAccepted = await makeLoan({
      status: "accepted",
      borrowerUser: actors.revoked.id,
      responsibleId: actors.revoked.id,
      responsibleName: actors.revoked.name,
    });
    const revokedCompleted = await makeLoan({
      status: "completed",
      borrowerUser: actors.revoked.id,
      responsibleId: actors.revoked.id,
      responsibleName: actors.revoked.name,
      returnedAt: new Date().toISOString(),
    });

    // --- borrower-space : member -----------------------------------------
    const ownerSpace = await callSpace(actors.owner.token, {
      teamId: team.id,
      clientToday: futureDay(0),
    });
    const memberSpace = await callSpace(actors.member.token, {
      teamId: team.id,
      clientToday: futureDay(0),
    });
    check(
      failures,
      "space-member-sans-reglages-ni-prets",
      ownerSpace.status === 200 &&
        ownerSpace.json?.status === "member" &&
        ownerSpace.json?.team?.id === team.id &&
        ownerSpace.json?.team?.name === team.name &&
        ownerSpace.json?.settings === undefined &&
        ownerSpace.json?.loans === undefined &&
        memberSpace.status === 200 &&
        memberSpace.json?.status === "member" &&
        memberSpace.json?.team?.id === team.id &&
        memberSpace.json?.settings === undefined &&
        memberSpace.json?.loans === undefined,
      `owner=${ownerSpace.json?.status}/${keysOf(ownerSpace.json).join(",")}, membre=${memberSpace.json?.status}/${keysOf(memberSpace.json).join(",")}`,
    );

    // --- borrower-space : active -----------------------------------------
    const borrowerSpace = await callSpace(actors.borrower.token, {
      teamId: team.id,
      clientToday: futureDay(0),
    });
    const borrowerLoanIds = sortIds(borrowerSpace.json?.loans ?? []);
    const expectedBorrowerLoanIds = [
      loanAsked.id,
      loanAccepted.id,
      loanCompleted.id,
      loanCanceled.id,
    ].sort();
    const projectedAccepted = (borrowerSpace.json?.loans ?? []).find(
      (loan: any) => loan.id === loanAccepted.id,
    );
    const projectedModification = projectedAccepted?.modifications?.[0];
    check(
      failures,
      "space-active-statut-reglages-prets",
      borrowerSpace.status === 200 &&
        borrowerSpace.json?.status === "active" &&
        borrowerSpace.json?.team?.id === team.id &&
        borrowerSpace.json?.team?.name === team.name &&
        borrowerSpace.json?.settings?.allowBorrowerReturn === false &&
        JSON.stringify(borrowerLoanIds) ===
          JSON.stringify(expectedBorrowerLoanIds) &&
        borrowerSpace.json?.contactUrl === "",
      `statut=${borrowerSpace.json?.status}, settings=${JSON.stringify(borrowerSpace.json?.settings)}, prêts=${borrowerLoanIds.join(",")} attendus=${expectedBorrowerLoanIds.join(",")}`,
    );
    check(
      failures,
      "space-projection-minimale",
      projectedAccepted !== undefined &&
        JSON.stringify(Object.keys(projectedAccepted).sort()) ===
          JSON.stringify(
            [
              "completedAt",
              "completedByName",
              "endDate",
              "eventId",
              "eventName",
              "expectedReturnDate",
              "id",
              "materiels",
              "modifications",
              "notes",
              "returnNotes",
              "returnedAt",
              "startDate",
              "status",
            ].sort(),
          ) &&
        JSON.stringify(Object.keys(projectedAccepted.materiels[0]).sort()) ===
          JSON.stringify(
            [
              "brokenQuantity",
              "lostQuantity",
              "materielId",
              "materielName",
              "quantity",
            ].sort(),
          ) &&
        projectedAccepted.materiels[0].lostQuantity === 1 &&
        projectedAccepted.materiels[0].brokenQuantity === 0 &&
        projectedModification !== undefined &&
        JSON.stringify(keysOf(projectedModification)) ===
          JSON.stringify(["action", "actorName", "at"]) &&
        !JSON.stringify(borrowerSpace.json).includes(actors.owner.id + '"') &&
        !JSON.stringify(projectedModification).includes("actorId"),
      `prêt projeté=${JSON.stringify(projectedAccepted)}, modif=${JSON.stringify(projectedModification)}`,
    );

    // --- borrower-space : revoked ----------------------------------------
    const revokedSpace = await callSpace(actors.revoked.token, {
      teamId: team.id,
      clientToday: futureDay(0),
    });
    const revokedLoanIds = sortIds(revokedSpace.json?.loans ?? []);
    check(
      failures,
      "space-revoked-filtre-accepted-contact-vide",
      revokedSpace.status === 200 &&
        revokedSpace.json?.status === "revoked" &&
        revokedSpace.json?.team?.id === team.id &&
        revokedSpace.json?.settings?.allowBorrowerReturn === false &&
        JSON.stringify(revokedLoanIds) ===
          JSON.stringify([revokedAccepted.id]) &&
        !revokedLoanIds.includes(revokedAsked.id) &&
        !revokedLoanIds.includes(revokedCompleted.id) &&
        revokedSpace.json?.contactUrl === "",
      `statut=${revokedSpace.json?.status}, réglages=${JSON.stringify(revokedSpace.json?.settings)}, prêts=${revokedLoanIds.join(",")} (attendu ${revokedAccepted.id}), contactUrl="${revokedSpace.json?.contactUrl}"`,
    );

    // --- borrower-space : page publique (contactUrl) ----------------------
    const pageRes = await ctx.fixture("team_pages", {
      team: team.id,
      name: `Cantine sonde ${suffix}`,
      city: "Brest",
      contactEmail: `cantine-sonde-${suffix}@example.test`,
    });
    const pageId = String(pageRes.id ?? "");
    const pageBefore = await ctx.getRecord("team_pages", pageId);
    const pageSlug = String(pageBefore.json?.slug ?? "");
    const revokedDraft = await callSpace(actors.revoked.token, {
      teamId: team.id,
      clientToday: futureDay(0),
    });
    const publishPage = await ctx.adminRequest(
      `/api/collections/team_pages/records/${pageId}`,
      { method: "PATCH", json: { published: true } },
    );
    const revokedPublished = await callSpace(actors.revoked.token, {
      teamId: team.id,
      clientToday: futureDay(0),
    });
    const borrowerPublished = await callSpace(actors.borrower.token, {
      teamId: team.id,
      clientToday: futureDay(0),
    });
    const disableForm = await ctx.adminRequest(
      `/api/collections/team_pages/records/${pageId}`,
      { method: "PATCH", json: { contactFormEnabled: false } },
    );
    const revokedFormOff = await callSpace(actors.revoked.token, {
      teamId: team.id,
      clientToday: futureDay(0),
    });
    check(
      failures,
      "space-contactUrl-page-publiee-formulaire-actif",
      pageBefore.status === 200 &&
        pageBefore.json?.published === false &&
        pageBefore.json?.contactFormEnabled === true &&
        pageSlug.length > 0 &&
        revokedDraft.json?.contactUrl === "" &&
        publishPage.status === 200 &&
        revokedPublished.json?.contactUrl === `/cantines/${pageSlug}` &&
        borrowerPublished.json?.contactUrl === "" &&
        disableForm.status === 200 &&
        revokedFormOff.json?.contactUrl === "",
      `brouillon="${revokedDraft.json?.contactUrl}", publié="${revokedPublished.json?.contactUrl}" (attendu /cantines/${pageSlug}), actif="${borrowerPublished.json?.contactUrl}", formulaire off="${revokedFormOff.json?.contactUrl}"`,
    );

    // --- borrower-space : défaut et lecture des réglages -----------------
    const noSettingsTeam = await ctx.createTeam({
      name: `Equipe sans reglages ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id],
    });
    const noSettingsBorrower = await ctx.createUser("nosettings");
    await ctx.createBorrowerLine({
      team: noSettingsTeam.id,
      user: noSettingsBorrower.id,
      status: "active",
      source: "invitation",
    });
    const defaultSpace = await callSpace(noSettingsBorrower.token, {
      teamId: noSettingsTeam.id,
      clientToday: futureDay(0),
    });
    await ctx.createBorrowerSettings({
      team: noSettingsTeam.id,
      allowBorrowerReturn: true,
    });
    const enabledSpace = await callSpace(noSettingsBorrower.token, {
      teamId: noSettingsTeam.id,
      clientToday: futureDay(0),
    });
    check(
      failures,
      "space-settings-defaut-false-et-ligne",
      defaultSpace.status === 200 &&
        defaultSpace.json?.status === "active" &&
        defaultSpace.json?.settings?.allowBorrowerReturn === false &&
        JSON.stringify(defaultSpace.json?.loans) === JSON.stringify([]) &&
        enabledSpace.status === 200 &&
        enabledSpace.json?.settings?.allowBorrowerReturn === true,
      `défaut=${JSON.stringify(defaultSpace.json?.settings)} prêts=${JSON.stringify(defaultSpace.json?.loans)}, ligne=${JSON.stringify(enabledSpace.json?.settings)}`,
    );

    // --- borrower-space : none, client forgé, filtre serveur ------------
    const forged = await ctx.createUser("forged");
    const forgedSpace = await callSpace(forged.token, {
      teamId: team.id,
      clientToday: futureDay(0),
      borrowerUser: actors.borrower.id,
      status: "active",
    });
    const forgedBorrowerScope = await callSpace(actors.borrower.token, {
      teamId: team.id,
      clientToday: futureDay(0),
      borrowerUser: actors.member.id,
    });
    const forgedBorrowerIds = sortIds(forgedBorrowerScope.json?.loans ?? []);
    check(
      failures,
      "space-none-sans-fuite-et-client-forge",
      forgedSpace.status === 200 &&
        forgedSpace.json?.status === "none" &&
        forgedSpace.json?.team === undefined &&
        forgedSpace.json?.settings === undefined &&
        forgedSpace.json?.loans === undefined &&
        JSON.stringify(keysOf(forgedSpace.json)) ===
          JSON.stringify(["contactUrl", "status"]) &&
        !JSON.stringify(forgedSpace.json).includes(team.name) &&
        forgedBorrowerScope.status === 200 &&
        JSON.stringify(forgedBorrowerIds) ===
          JSON.stringify(expectedBorrowerLoanIds) &&
        !forgedBorrowerIds.includes(loanOther.id) &&
        !forgedBorrowerIds.includes(loanTeam.id),
      `none=${JSON.stringify(forgedSpace.json)}, borrower forgé=${forgedBorrowerIds.join(",")} (attendu ${expectedBorrowerLoanIds.join(",")})`,
    );

    // --- borrower-space : clientToday invalide → même réponse ------------
    const todayVariants = await Promise.all([
      callSpace(actors.borrower.token, { teamId: team.id }),
      callSpace(actors.borrower.token, {
        teamId: team.id,
        clientToday: "invalid",
      }),
      callSpace(actors.borrower.token, {
        teamId: team.id,
        clientToday: futureDay(30),
      }),
    ]);
    check(
      failures,
      "space-clientToday-repli-serveur",
      todayVariants.every(
        (res) =>
          res.status === 200 &&
          res.json?.status === "active" &&
          JSON.stringify(sortIds(res.json?.loans ?? [])) ===
            JSON.stringify(expectedBorrowerLoanIds),
      ),
      `variantes=${todayVariants.map((res) => `${res.status}:${res.json?.status}:${sortIds(res.json?.loans ?? []).length}`).join(" | ")}`,
    );
  } finally {
    await ctx.stop();
  }

  console.log(
    failures.length === 0
      ? "VERDICT global: ok — borrower-join / borrower-space (issues, unicité, lien désactivé/jeton tourné, projection, filtre serveur, contactUrl)"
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

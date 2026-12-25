/**
 * Sonde 07 — routes `POST /api/enka/borrower-invite` et
 * `POST /api/enka/borrower-revoke` (onglet Emprunteurs du responsable),
 * contre une instance PocketBase jetable (harnais gelé
 * `probe-borrower-harness.ts`).
 *
 * Vérifie le branchement réel des routes, des règles et de la transaction :
 *   - gardes : 401 sans session, 404 équipe/emprunteur inconnus, 403 non-owner
 *     (« Réservé aux responsables de l'équipe. »), 400 payloads invalides ;
 *   - invite : tous les résultats (`not_found`, `already_member`,
 *     `already_borrower`, `reactivated`, `invited`), normalisation/dédoublonnage
 *     et borne à 20, effets d'écriture (réactivation : statut actif,
 *     `revokedAt`/`revokedBy` vidés, source invitation, `invitedBy: owner` ;
 *     création active/invitation) ; comptes résolus côté serveur ;
 *   - invite concurrente : one invited / one already_borrower, une seule ligne,
 *     jamais de 400 d'unicité ;
 *   - revoke : ligne `revoked` + `revokedAt`/`revokedBy` owner, tous les prêts
 *     `asked` du couple passent `canceled` avec tampon de clôture owner et
 *     entrée journal `amended` à `entryId` généré serveur (unique, sans
 *     collision avec le journal stocké), `accepted` et prêts tiers intacts ;
 *   - idempotence : seconde révocation → 200, aucune nouvelle écriture
 *     (`updated` inchangé, prêts intacts) ; réponse = ligne projetée exacte.
 *
 * Rejouable : `bun run scripts_dev/probe-borrower-admin.ts`.
 * L'instance est jetable (copie temporaire) et supprimée à la sortie.
 */
import {
  check,
  createBorrowerProbe,
  type BorrowerProbeContext,
  type CheckFailure,
} from "./probe-borrower-harness";

const INVITE_ROUTE = "/api/enka/borrower-invite";
const REVOKE_ROUTE = "/api/enka/borrower-revoke";
const LINE_KEYS = [
  "created",
  "id",
  "invitedBy",
  "revokedAt",
  "revokedBy",
  "source",
  "status",
  "team",
  "updated",
  "user",
];
const ENTRY_ID_RE = /^[a-z0-9]{15}$/;

async function main(): Promise<void> {
  const failures: CheckFailure[] = [];
  const suffix = Date.now().toString(36);
  const ctx: BorrowerProbeContext = await createBorrowerProbe({ suffix });

  const invite = (token: string | undefined, body: Record<string, unknown>) =>
    ctx.request(INVITE_ROUTE, { method: "POST", token, json: body });
  const revoke = (token: string | undefined, body: Record<string, unknown>) =>
    ctx.request(REVOKE_ROUTE, { method: "POST", token, json: body });
  const lineOf = async (teamId: string, userId: string) => {
    const res = await ctx.listRecords("team_borrowers", {
      filter: `team = '${teamId}' && user = '${userId}'`,
      perPage: 10,
    });
    const items = (res.json?.items ?? []) as Array<Record<string, any>>;
    return items.length === 1 ? items[0] : null;
  };

  try {
    const { actors, team } = ctx;
    const ownerName = actors.owner.name;

    // =======================================================================
    // 1. Gardes des deux routes
    // =======================================================================
    const inviteNoSession = await invite(undefined, {
      teamId: team.id,
      emails: [actors.outsider.email],
    });
    const revokeNoSession = await revoke(undefined, { borrowerId: "x" });
    check(
      failures,
      "401-sans-session",
      inviteNoSession.status === 401 && revokeNoSession.status === 401,
      `invite=${inviteNoSession.status}, revoke=${revokeNoSession.status}`,
    );

    const inviteUnknownTeam = await invite(actors.owner.token, {
      teamId: `unknown${suffix}`,
      emails: [actors.outsider.email],
    });
    const revokeUnknownBorrower = await revoke(actors.owner.token, {
      borrowerId: `unknown${suffix}`,
    });
    check(
      failures,
      "404-inconnu",
      inviteUnknownTeam.status === 404 && revokeUnknownBorrower.status === 404,
      `invite équipe inconnue=${inviteUnknownTeam.status}, revoke emprunteur inconnu=${revokeUnknownBorrower.status}`,
    );

    const borrowerLine = await lineOf(team.id, actors.borrower.id);
    const inviteNonOwner = await invite(actors.member.token, {
      teamId: team.id,
      emails: [actors.outsider.email],
    });
    const inviteOutsider = await invite(actors.outsider.token, {
      teamId: team.id,
      emails: [actors.outsider.email],
    });
    const revokeNonOwner = await revoke(actors.member.token, {
      borrowerId: borrowerLine!.id,
    });
    const revokeOutsider = await revoke(actors.outsider.token, {
      borrowerId: borrowerLine!.id,
    });
    const forbiddenMessage = "Réservé aux responsables de l'équipe.";
    check(
      failures,
      "403-non-owner",
      [inviteNonOwner, inviteOutsider, revokeNonOwner, revokeOutsider].every(
        (res) => res.status === 403 && res.json?.message === forbiddenMessage,
      ),
      `invite membre=${inviteNonOwner.status}, invite hors équipe=${inviteOutsider.status}, revoke membre=${revokeNonOwner.status}, revoke hors équipe=${revokeOutsider.status}`,
    );

    const manyEmails = Array.from(
      { length: 21 },
      (_, i) => `probe-bulk-${i}-${suffix}@example.test`,
    );
    const invalidInvitePayloads = [
      { teamId: team.id, emails: "a@example.test" },
      { teamId: team.id, emails: [] },
      { teamId: team.id, emails: ["   "] },
      { teamId: team.id, emails: manyEmails },
      { emails: [actors.outsider.email] },
    ];
    const invalidInviteStatuses: number[] = [];
    for (const body of invalidInvitePayloads) {
      invalidInviteStatuses.push(
        (await invite(actors.owner.token, body)).status,
      );
    }
    const invalidRevoke = await revoke(actors.owner.token, {});
    check(
      failures,
      "400-payload-invalide",
      invalidInviteStatuses.every((status) => status === 400) &&
        invalidRevoke.status === 400,
      `invite=${invalidInviteStatuses.join(",")}, revoke sans id=${invalidRevoke.status}`,
    );

    // =======================================================================
    // 2. Invite — tous les résultats, normalisation et écritures
    // =======================================================================
    const revokedBefore = await lineOf(team.id, actors.revoked.id);
    const borrowerBefore = await lineOf(team.id, actors.borrower.id);
    const outsiderEmailUpper = ` ${actors.outsider.email.toUpperCase()} `;
    const inviteMixed = await invite(actors.owner.token, {
      teamId: team.id,
      emails: [
        outsiderEmailUpper,
        actors.owner.email, // owner/membre → already_member
        actors.member.email, // membre → already_member
        actors.borrower.email, // ligne active → already_borrower
        actors.revoked.email, // ligne révoquée → reactivated
        `ghost-${suffix}@example.test`, // compte inexistant → not_found
        actors.outsider.email, // doublon de casse → dédoublonné (1 item)
      ],
    });
    const results = (inviteMixed.json?.results ?? []) as Array<{
      email: string;
      result: string;
    }>;
    const byEmail = new Map(results.map((r) => [r.email, r.result]));
    check(
      failures,
      "invite-tous-resultats",
      inviteMixed.status === 200 &&
        results.length === 6 &&
        byEmail.get(actors.outsider.email) === "invited" &&
        byEmail.get(actors.owner.email) === "already_member" &&
        byEmail.get(actors.member.email) === "already_member" &&
        byEmail.get(actors.borrower.email) === "already_borrower" &&
        byEmail.get(actors.revoked.email) === "reactivated" &&
        byEmail.get(`ghost-${suffix}@example.test`) === "not_found",
      `statut=${inviteMixed.status} results=${JSON.stringify(results)}`,
    );
    check(
      failures,
      "invite-forme-reponse",
      Object.keys(inviteMixed.json ?? {}).join(",") === "results" &&
        results.every(
          (r) => Object.keys(r).sort().join(",") === "email,result",
        ) &&
        results.every((r) => r.email === r.email.trim().toLowerCase()),
      `clés=${Object.keys(inviteMixed.json ?? {})} items=${JSON.stringify(results)}`,
    );

    const outsiderLine = await lineOf(team.id, actors.outsider.id);
    check(
      failures,
      "invite-creation-ligne",
      outsiderLine !== null &&
        outsiderLine.status === "active" &&
        outsiderLine.source === "invitation" &&
        outsiderLine.invitedBy === actors.owner.id &&
        String(outsiderLine.revokedAt ?? "") === "" &&
        String(outsiderLine.revokedBy ?? "") === "",
      `ligne outsider=${JSON.stringify(outsiderLine)}`,
    );

    const revokedAfter = await lineOf(team.id, actors.revoked.id);
    check(
      failures,
      "invite-reactivation-ligne",
      revokedAfter !== null &&
        revokedAfter.id === revokedBefore!.id &&
        revokedAfter.status === "active" &&
        revokedAfter.source === "invitation" &&
        revokedAfter.invitedBy === actors.owner.id &&
        String(revokedAfter.revokedAt ?? "") === "" &&
        String(revokedAfter.revokedBy ?? "") === "",
      `ligne réactivée=${JSON.stringify(revokedAfter)}`,
    );

    const borrowerAfter = await lineOf(team.id, actors.borrower.id);
    const ghostLine = await lineOf(team.id, "doesnotexist0001").catch(
      () => null,
    );
    check(
      failures,
      "invite-sans-ecriture-sur-existants",
      borrowerAfter !== null &&
        borrowerAfter.updated === borrowerBefore!.updated &&
        borrowerAfter.status === "active" &&
        ghostLine === null,
      `ligne active updated=${borrowerBefore!.updated}→${borrowerAfter?.updated}, fantôme introuvable=${ghostLine === null}`,
    );

    // =======================================================================
    // 3. Invite concurrente — unicité rattrapée, une seule ligne
    // =======================================================================
    const raceUser = await ctx.createUser("inviterace");
    const concurrent = await Promise.all([
      invite(actors.owner.token, {
        teamId: team.id,
        emails: [raceUser.email],
      }),
      invite(actors.owner.token, {
        teamId: team.id,
        emails: [raceUser.email],
      }),
    ]);
    const raceLines = await ctx.listRecords("team_borrowers", {
      filter: `team = '${team.id}' && user = '${raceUser.id}'`,
      perPage: 10,
    });
    const raceResults = concurrent.map(
      (res) => res.json?.results?.[0]?.result as string,
    );
    check(
      failures,
      "invite-concurrente-unicite",
      concurrent.every((res) => res.status === 200) &&
        raceResults.includes("invited") &&
        raceResults.includes("already_borrower") &&
        (raceLines.json?.items ?? []).length === 1 &&
        raceLines.json.items[0]?.status === "active",
      `statuts=${concurrent.map((r) => r.status).join(",")}, résultats=${raceResults.join(",")}, lignes=${(raceLines.json?.items ?? []).length}`,
    );

    // =======================================================================
    // 4. Revoke — auto-annulation des `asked`, accepted et tiers intacts
    // =======================================================================
    const revokeTeam = await ctx.createTeam({
      name: `Equipe revoke sonde ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id],
    });
    const revokeUser = await ctx.createUser("revoketarget");
    const revokeLine = await ctx.createBorrowerLine({
      team: revokeTeam.id,
      user: revokeUser.id,
      status: "active",
      source: "link",
    });
    const otherBorrower = await ctx.createUser("othertarget");
    await ctx.createBorrowerLine({
      team: revokeTeam.id,
      user: otherBorrower.id,
      status: "active",
      source: "link",
    });

    const loanBase = {
      responsibleId: revokeUser.id,
      responsibleName: revokeUser.name,
      borrowerUser: revokeUser.id,
      ownerId: revokeTeam.id,
      ownerName: revokeTeam.name,
      createdBy: revokeUser.id,
      materiels: [
        {
          materielId: ctx.materials.ballon.id,
          materielName: ctx.materials.ballon.name,
          quantity: 1,
        },
      ],
    };
    const existingEntry = {
      entryId: "existingentry01",
      at: "2026-12-24 08:00:00.000Z",
      actorId: revokeUser.id,
      actorName: revokeUser.name,
      action: "amended",
    };
    const askedLoan1 = await ctx.createLoan({
      ...loanBase,
      status: "asked",
      startDate: "2027-01-10",
      endDate: "2027-01-12",
      modifications: [
        existingEntry,
        { ...existingEntry, entryId: "existingentry02" },
      ],
    });
    const askedLoan2 = await ctx.createLoan({
      ...loanBase,
      status: "asked",
      startDate: "2027-01-15",
      endDate: "2027-01-16",
    });
    const acceptedLoan = await ctx.createLoan({
      ...loanBase,
      status: "accepted",
      startDate: "2027-01-20",
      endDate: "2027-01-22",
    });
    const otherAskedLoan = await ctx.createLoan({
      ...loanBase,
      borrowerUser: otherBorrower.id,
      responsibleId: otherBorrower.id,
      responsibleName: otherBorrower.name,
      createdBy: otherBorrower.id,
      status: "asked",
      startDate: "2027-01-10",
      endDate: "2027-01-12",
    });

    const revokeRes = await revoke(actors.owner.token, {
      borrowerId: revokeLine.id,
    });
    const projected = revokeRes.json ?? {};
    check(
      failures,
      "revoke-reponse-projetee",
      revokeRes.status === 200 &&
        Object.keys(projected).sort().join(",") === LINE_KEYS.join(",") &&
        projected.id === revokeLine.id &&
        projected.team === revokeTeam.id &&
        projected.user === revokeUser.id &&
        projected.status === "revoked" &&
        projected.source === "link" &&
        String(projected.revokedAt ?? "") !== "" &&
        projected.revokedBy === actors.owner.id,
      `statut=${revokeRes.status} réponse=${JSON.stringify(projected)}`,
    );

    const storedLine = await ctx.getRecord("team_borrowers", revokeLine.id);
    check(
      failures,
      "revoke-ligne-persistee",
      storedLine.status === 200 &&
        storedLine.json?.status === "revoked" &&
        storedLine.json?.revokedBy === actors.owner.id &&
        String(storedLine.json?.revokedAt ?? "") !== "",
      `ligne=${JSON.stringify(storedLine.json)}`,
    );

    const readLoan = async (id: string) =>
      (await ctx.getRecord("materiel_loan", id)).json ?? {};
    const fresh1 = await readLoan(askedLoan1.id);
    const fresh2 = await readLoan(askedLoan2.id);
    const entryOf = (loan: Record<string, any>) => {
      const list = Array.isArray(loan.modifications) ? loan.modifications : [];
      return list[list.length - 1];
    };
    const newEntries = [entryOf(fresh1), entryOf(fresh2)];
    const storedIds = new Set(["existingentry01", "existingentry02"]);
    const canceledOk = [fresh1, fresh2].every(
      (loan) =>
        loan.status === "canceled" &&
        String(loan.completedAt ?? "") !== "" &&
        loan.completedById === actors.owner.id &&
        loan.completedByName === ownerName,
    );
    const journalOk =
      fresh1.modifications.length === 3 &&
      fresh2.modifications.length === 1 &&
      fresh1.modifications[0].entryId === "existingentry01" &&
      fresh1.modifications[1].entryId === "existingentry02" &&
      newEntries.every(
        (entry) =>
          entry &&
          ENTRY_ID_RE.test(String(entry.entryId)) &&
          !storedIds.has(entry.entryId) &&
          entry.actorId === actors.owner.id &&
          entry.actorName === ownerName &&
          entry.action === "amended",
      ) &&
      newEntries[0].entryId !== newEntries[1].entryId;
    check(
      failures,
      "revoke-asked-canceled",
      canceledOk,
      `prêt1=${JSON.stringify(fresh1)} prêt2=${JSON.stringify(fresh2)}`,
    );
    check(
      failures,
      "revoke-journal-amended-entryid-unique",
      journalOk,
      `journal1=${JSON.stringify(fresh1.modifications)} journal2=${JSON.stringify(fresh2.modifications)}`,
    );

    const freshAccepted = await readLoan(acceptedLoan.id);
    const freshOtherAsked = await readLoan(otherAskedLoan.id);
    check(
      failures,
      "revoke-accepted-et-tiers-intacts",
      freshAccepted.status === "accepted" &&
        freshAccepted.updated === acceptedLoan.updated &&
        String(freshAccepted.completedAt ?? "") === "" &&
        (freshAccepted.modifications ?? []).length === 0 &&
        freshOtherAsked.status === "asked" &&
        freshOtherAsked.updated === otherAskedLoan.updated &&
        (freshOtherAsked.modifications ?? []).length === 0,
      `accepted=${freshAccepted.status}/${freshAccepted.updated === acceptedLoan.updated}, autre asked=${freshOtherAsked.status}/${freshOtherAsked.updated === otherAskedLoan.updated}`,
    );

    // =======================================================================
    // 5. Idempotence : ligne déjà révoquée → 200 sans nouvelle écriture
    // =======================================================================
    const revokeAgain = await revoke(actors.owner.token, {
      borrowerId: revokeLine.id,
    });
    const storedLineAgain = await ctx.getRecord(
      "team_borrowers",
      revokeLine.id,
    );
    const fresh1Again = await readLoan(askedLoan1.id);
    check(
      failures,
      "revoke-idempotent",
      revokeAgain.status === 200 &&
        revokeAgain.json?.revokedAt === projected.revokedAt &&
        revokeAgain.json?.revokedBy === projected.revokedBy &&
        revokeAgain.json?.updated === projected.updated &&
        storedLineAgain.json?.updated === storedLine.json?.updated &&
        fresh1Again.updated === fresh1.updated &&
        (fresh1Again.modifications ?? []).length ===
          (fresh1.modifications ?? []).length,
      `statut=${revokeAgain.status} updated ligne=${storedLine.json?.updated}→${storedLineAgain.json?.updated}, prêt updated=${fresh1.updated}→${fresh1Again.updated}`,
    );
  } finally {
    await ctx.stop();
  }

  console.log(
    failures.length === 0
      ? "VERDICT global: ok — borrower-admin (invite tous résultats + unicité, revoke transactionnel journal/entryId, idempotence)"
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

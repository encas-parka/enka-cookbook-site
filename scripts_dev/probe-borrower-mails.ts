/**
 * Sonde 09 — notifications email des Emprunteurs d'equipe, contre une
 * instance PocketBase jetable (harnais gelee `probe-borrower-harness.ts`).
 *
 * Instance 1 (dry-run `ENKA_BORROWER_MAIL_DRY_RUN=1`, mailer remplace par un
 * faux mailer de sonde) :
 *   - les quatre emails sont produits sans SMTP : nouvel emprunteur
 *     (`borrower-join` → `joined` seulement) → owners, lien `/dashboard` ;
 *     nouvelle Demande d'emprunt (creation `asked` emprunteur) → owners, lien
 *     `/dashboard/loans/{teamId}/loan/{loanId}` ; invitation/reactivation
 *     (`borrower-invite` → `invited`/`reactivated` seulement) → compte, lien
 *     `/emprunter/{teamId}` ; revocation effective (`borrower-revoke`) →
 *     emprunteur, lien `/emprunter/{teamId}` ;
 *   - aucune notification pour `already_borrower`/`already_member`/`revoked`/
 *     `invalid_token`/`link_disabled`, pour une creation membre, une creation
 *     refusee ou un rollback (transaction annulee : aucun email), ni pour une
 *     ligne deja revoquee ;
 *   - les emails existants (formulaire de contact et invitation d'equipe)
 *     inchanges : la notification de contact garde son format dry-run et
 *     l'invitation d'equipe ses sujets et liens `/dashboard` et `/register`.
 *
 * Instance 2 (envoi reel via le faux mailer, `deletedowner` en echec simule) :
 *   - une revocation/invitation/adhésion dont l'envoi echoue ne fait pas
 *     echouer la route ni la transaction (fail-open, log, aucune ecriture
 *     annulee) ;
 *   - un destinataire supprime entre la resolution (snapshot dans la
 *     transaction) et l'envoi (hook de sonde qui supprime l'owner dans la
 *     transaction) produit un echec avale loge, sans rollback ni rejeu.
 *
 * Rejouable : `bun run scripts_dev/probe-borrower-mails.ts`.
 */

import { readFileSync } from "node:fs";
import {
  check,
  createBorrowerProbe,
  type BorrowerProbeContext,
  type CheckFailure,
} from "./probe-borrower-harness";

const DRY_PREFIX = "[borrower-mail][dry-run]";
const NOTIFY_LOG_PREFIX = "[borrower-notifications]";
const PROBE_MAIL_PREFIX = "[probe-mail]";
const BASE_URL = "https://probe.invalid";

/**
 * Faux mailer de sonde (remplace `lib/mailer.js` dans la copie jetable) :
 * aucun SMTP, log uniforme des envois, echec simule pour les adresses
 * contenant `PROBE_MAIL_FAIL_CONTAINS` (compte supprime ou en erreur).
 */
const FAKE_MAILER_SOURCE = `/// <reference path="../pb_data/types.d.ts" />
function probeMailLog(kind, sender, to, subject, html) {
  console.log(
    ${JSON.stringify(PROBE_MAIL_PREFIX)} +
      " " +
      kind +
      " sender=" +
      (sender || "") +
      " to=" +
      (to || "") +
      " subject=" +
      (subject || "") +
      " html=" +
      (html || ""),
  );
}
module.exports = {
  getSenderAddress: function () {
    return "probe-sender@probe.invalid";
  },
  sendEmail: function (opts) {
    var o = opts || {};
    var to = o.to || (Array.isArray(o.bcc) ? o.bcc.join(",") : "");
    probeMailLog("send", o.senderName || "send-email", to, o.subject || "", o.html || "");
    return { ok: true };
  },
  sendBatch: function (emails, senderName) {
    var list = Array.isArray(emails) ? emails : [];
    var failContains = $os.getenv("PROBE_MAIL_FAIL_CONTAINS") || "";
    var results = [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i] || {};
      var to = String(e.to || "");
      var fail = failContains !== "" && to.indexOf(failContains) !== -1;
      probeMailLog(
        fail ? "fail" : "send",
        senderName || "send-batch",
        to,
        e.subject || "",
        e.html || "",
      );
      results.push({
        to: to,
        ok: !fail,
        error: fail ? "destinataire supprimé" : undefined,
      });
    }
    return results;
  },
};
`;

function day(offset: number): string {
  return new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
}

function readLines(ctx: BorrowerProbeContext): string[] {
  const lines = readFileSync(ctx.logFile, "utf8").split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

async function captureLines<T>(
  ctx: BorrowerProbeContext,
  run: () => Promise<T>,
): Promise<{ result: T; lines: string[] }> {
  const before = readLines(ctx).length;
  const result = await run();
  await Bun.sleep(60);
  return { result, lines: readLines(ctx).slice(before) };
}

function linesWith(lines: string[], needle: string): string[] {
  return lines.filter((line) => line.includes(needle));
}

function dryLines(lines: string[]): string[] {
  return linesWith(lines, DRY_PREFIX);
}

function probeMailLines(lines: string[]): string[] {
  return linesWith(lines, PROBE_MAIL_PREFIX);
}

async function runDryRunInstance(
  failures: CheckFailure[],
  suffix: string,
): Promise<void> {
  const rollbackMarker = `probe-mails-rollback-${suffix}`;
  const rollbackHook = `/// <reference path="../pb_data/types.d.ts" />
onRecordCreate(function (e) {
  if (e.record.getString("notes") === ${JSON.stringify(rollbackMarker)}) {
    throw new BadRequestError("Rollback sonde mails");
  }
  e.next();
}, "materiel_loan");
`;

  const ctx = await createBorrowerProbe({
    suffix,
    env: {
      ENKA_BORROWER_MAIL_DRY_RUN: "1",
      ENKA_BASE_URL: BASE_URL,
      ENKA_PUBLIC_CONTACT_EMAIL: "contact@probe.invalid",
    },
    extraHooks: {
      "lib/mailer.js": FAKE_MAILER_SOURCE,
      "probe-mails-rollback.pb.js": rollbackHook,
    },
  });

  try {
    const { actors, team, materials } = ctx;
    const token = `probe-mails-${suffix}`.padEnd(48, "a").slice(0, 48);
    const settings = await ctx.createBorrowerSettings({
      team: team.id,
      token,
      linkEnabled: true,
    });

    // =======================================================================
    // 1. Nouvel emprunteur (borrower-join → joined seulement) → owners
    // =======================================================================
    check(
      failures,
      "setup-settings",
      typeof settings.id === "string" && settings.linkEnabled === true,
      `settings=${JSON.stringify({ id: settings.id, linkEnabled: settings.linkEnabled })}`,
    );

    const join = await captureLines(ctx, () =>
      ctx.request("/api/enka/borrower-join", {
        method: "POST",
        token: actors.outsider.token,
        json: { token },
      }),
    );
    const joinDry = dryLines(join.lines);
    check(
      failures,
      "join-joined-email-owners",
      join.result.status === 200 &&
        join.result.json?.result === "joined" &&
        joinDry.length === 1 &&
        joinDry[0]!.includes("kind=new-borrower") &&
        joinDry[0]!.includes(`destinataires=${actors.owner.email}`) &&
        joinDry[0]!.includes(
          `sujet=Nouvel emprunteur : ${actors.outsider.name} — ${team.name}`,
        ) &&
        joinDry[0]!.includes(`lien=${BASE_URL}/dashboard`) &&
        !joinDry[0]!.includes(actors.outsider.email) &&
        probeMailLines(join.lines).length === 0,
      `statut=${join.result.status} result=${join.result.json?.result} dry=${JSON.stringify(joinDry)} probeMail=${probeMailLines(join.lines).length}`,
    );

    const joinAgain = await captureLines(ctx, () =>
      ctx.request("/api/enka/borrower-join", {
        method: "POST",
        token: actors.outsider.token,
        json: { token },
      }),
    );
    check(
      failures,
      "join-already-borrower-sans-email",
      joinAgain.result.status === 200 &&
        joinAgain.result.json?.result === "already_borrower" &&
        dryLines(joinAgain.lines).length === 0,
      `result=${joinAgain.result.json?.result} dry=${dryLines(joinAgain.lines).length}`,
    );

    const joinMember = await captureLines(ctx, () =>
      ctx.request("/api/enka/borrower-join", {
        method: "POST",
        token: actors.member.token,
        json: { token },
      }),
    );
    check(
      failures,
      "join-already-member-sans-email",
      joinMember.result.status === 200 &&
        joinMember.result.json?.result === "already_member" &&
        dryLines(joinMember.lines).length === 0,
      `result=${joinMember.result.json?.result} dry=${dryLines(joinMember.lines).length}`,
    );

    const joinRevoked = await captureLines(ctx, () =>
      ctx.request("/api/enka/borrower-join", {
        method: "POST",
        token: actors.revoked.token,
        json: { token },
      }),
    );
    check(
      failures,
      "join-revoked-sans-email",
      joinRevoked.result.status === 200 &&
        joinRevoked.result.json?.result === "revoked" &&
        dryLines(joinRevoked.lines).length === 0,
      `result=${joinRevoked.result.json?.result} dry=${dryLines(joinRevoked.lines).length}`,
    );

    const joinInvalid = await captureLines(ctx, () =>
      ctx.request("/api/enka/borrower-join", {
        method: "POST",
        token: actors.borrower.token,
        json: { token: `invalid-${suffix}` },
      }),
    );
    check(
      failures,
      "join-invalid-token-sans-email",
      joinInvalid.result.status === 200 &&
        joinInvalid.result.json?.result === "invalid_token" &&
        dryLines(joinInvalid.lines).length === 0,
      `result=${joinInvalid.result.json?.result} dry=${dryLines(joinInvalid.lines).length}`,
    );

    const disable = await ctx.request(
      `/api/collections/team_borrower_settings/records/${settings.id}`,
      {
        method: "PATCH",
        token: ctx.adminToken,
        json: { linkEnabled: false },
      },
    );
    const joinDisabled = await captureLines(ctx, () =>
      ctx.request("/api/enka/borrower-join", {
        method: "POST",
        token: actors.member.token,
        json: { token },
      }),
    );
    check(
      failures,
      "join-link-disabled-sans-email",
      disable.status === 200 &&
        joinDisabled.result.status === 200 &&
        joinDisabled.result.json?.result === "link_disabled" &&
        dryLines(joinDisabled.lines).length === 0,
      `disable=${disable.status} result=${joinDisabled.result.json?.result} dry=${dryLines(joinDisabled.lines).length}`,
    );

    // =======================================================================
    // 2. Nouvelle Demande d'emprunt → owners, après le commit seulement
    // =======================================================================
    const validBorrowerLoan = {
      status: "asked",
      ownerId: team.id,
      startDate: day(2),
      endDate: day(4),
      eventId: "",
      materiels: [{ materielId: materials.ballon.id, quantity: 1 }],
      notes: "Demande mails sonde",
    };
    const loanCreate = await captureLines(ctx, () =>
      ctx.createRecord(
        "materiel_loan",
        validBorrowerLoan,
        actors.borrower.token,
      ),
    );
    const loanId = String(loanCreate.result.json?.id ?? "");
    const loanDry = dryLines(loanCreate.lines);
    check(
      failures,
      "demande-emprunt-email-owners-lien-pret",
      (loanCreate.result.status === 200 || loanCreate.result.status === 201) &&
        loanId.length > 0 &&
        loanDry.length === 1 &&
        loanDry[0]!.includes("kind=borrower-loan-request") &&
        loanDry[0]!.includes(`destinataires=${actors.owner.email}`) &&
        loanDry[0]!.includes(
          `sujet=Nouvelle demande d'emprunt : ${actors.borrower.name} — ${team.name}`,
        ) &&
        loanDry[0]!.includes(
          `lien=${BASE_URL}/dashboard/loans/${team.id}/loan/${loanId}`,
        ) &&
        !loanDry[0]!.includes(actors.borrower.email) &&
        probeMailLines(loanCreate.lines).length === 0,
      `statut=${loanCreate.result.status} loanId=${loanId} dry=${JSON.stringify(loanDry)} probeMail=${probeMailLines(loanCreate.lines).length}`,
    );

    const memberLoan = await captureLines(ctx, () =>
      ctx.createRecord(
        "materiel_loan",
        {
          ...validBorrowerLoan,
          responsibleId: actors.owner.id,
          responsibleName: "Membre sonde",
          borrowerUser: actors.member.id,
          createdBy: actors.member.id,
          notes: "Reservation membre sonde",
        },
        actors.member.token,
      ),
    );
    check(
      failures,
      "creation-membre-sans-email",
      (memberLoan.result.status === 200 || memberLoan.result.status === 201) &&
        dryLines(memberLoan.lines).length === 0,
      `statut=${memberLoan.result.status} dry=${dryLines(memberLoan.lines).length}`,
    );

    const rollbackCreate = await captureLines(ctx, () =>
      ctx.createRecord(
        "materiel_loan",
        { ...validBorrowerLoan, notes: rollbackMarker },
        actors.borrower.token,
      ),
    );
    const rollbackResidue = await ctx.listRecords("materiel_loan", {
      filter: `ownerId = '${team.id}' && notes = '${rollbackMarker}'`,
      perPage: 10,
    });
    check(
      failures,
      "rollback-creation-sans-email",
      rollbackCreate.result.status === 400 &&
        dryLines(rollbackCreate.lines).length === 0 &&
        ((rollbackResidue.json?.items ?? []) as any[]).length === 0,
      `statut=${rollbackCreate.result.status} dry=${dryLines(rollbackCreate.lines).length} residu=${(rollbackResidue.json?.items ?? []).length}`,
    );

    const invalidCreate = await captureLines(ctx, () =>
      ctx.createRecord(
        "materiel_loan",
        {
          ...validBorrowerLoan,
          materiels: [{ materielId: materials.ballon.id, quantity: 0 }],
        },
        actors.borrower.token,
      ),
    );
    check(
      failures,
      "creation-refusee-sans-email",
      invalidCreate.result.status === 400 &&
        dryLines(invalidCreate.lines).length === 0,
      `statut=${invalidCreate.result.status} dry=${dryLines(invalidCreate.lines).length}`,
    );

    // =======================================================================
    // 3. Invitation / réactivation → compte concerné seulement
    // =======================================================================
    const invitee = await ctx.createUser("invitee");
    const mixedInvite = await captureLines(ctx, () =>
      ctx.request("/api/enka/borrower-invite", {
        method: "POST",
        token: actors.owner.token,
        json: {
          teamId: team.id,
          emails: [
            invitee.email,
            actors.owner.email,
            actors.member.email,
            actors.borrower.email,
            actors.revoked.email,
            actors.outsider.email,
            `ghost-mails-${suffix}@example.test`,
          ],
        },
      }),
    );
    const inviteResults = (mixedInvite.result.json?.results ?? []) as Array<{
      email: string;
      result: string;
    }>;
    const inviteDry = dryLines(mixedInvite.lines);
    const inviteLine = inviteDry.find((line) =>
      line.includes(`destinataires=${invitee.email}`),
    );
    const reactivatedLine = inviteDry.find((line) =>
      line.includes(`destinataires=${actors.revoked.email}`),
    );
    const inviteOthers = inviteDry.filter(
      (line) =>
        !line.includes(`destinataires=${invitee.email}`) &&
        !line.includes(`destinataires=${actors.revoked.email}`),
    );
    check(
      failures,
      "invitation-et-reactivation-emails-compte",
      mixedInvite.result.status === 200 &&
        inviteResults.find((r) => r.email === invitee.email)?.result ===
          "invited" &&
        inviteResults.find((r) => r.email === actors.revoked.email)?.result ===
          "reactivated" &&
        inviteDry.length === 2 &&
        inviteOthers.length === 0 &&
        !!inviteLine &&
        inviteLine.includes("kind=borrower-invitation") &&
        inviteLine.includes(`sujet=Invitation emprunteur — ${team.name}`) &&
        inviteLine.includes(`lien=${BASE_URL}/emprunter/${team.id}`) &&
        !!reactivatedLine &&
        reactivatedLine.includes("kind=borrower-invitation") &&
        reactivatedLine.includes(
          `sujet=Accès emprunteur réactivé — ${team.name}`,
        ) &&
        reactivatedLine.includes(`lien=${BASE_URL}/emprunter/${team.id}`) &&
        probeMailLines(mixedInvite.lines).length === 0,
      `statut=${mixedInvite.result.status} résultats=${JSON.stringify(inviteResults)} dry=${JSON.stringify(inviteDry)}`,
    );

    const inviteAgain = await captureLines(ctx, () =>
      ctx.request("/api/enka/borrower-invite", {
        method: "POST",
        token: actors.owner.token,
        json: { teamId: team.id, emails: [invitee.email] },
      }),
    );
    check(
      failures,
      "invitation-deja-emprunteur-sans-email",
      inviteAgain.result.status === 200 &&
        (inviteAgain.result.json?.results ?? [])[0]?.result ===
          "already_borrower" &&
        dryLines(inviteAgain.lines).length === 0,
      `results=${JSON.stringify(inviteAgain.result.json?.results)} dry=${dryLines(inviteAgain.lines).length}`,
    );

    // =======================================================================
    // 4. Révocation d'accès emprunteur → emprunteur, jamais déjà révoquée
    // =======================================================================
    const revokeTeam = await ctx.createTeam({
      name: `Equipe revocation mails ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id],
    });
    const toRevoke = await ctx.createUser("torevoke");
    const revokeLine = await ctx.createBorrowerLine({
      team: revokeTeam.id,
      user: toRevoke.id,
      status: "active",
      source: "link",
    });
    const revokeRes = await captureLines(ctx, () =>
      ctx.request("/api/enka/borrower-revoke", {
        method: "POST",
        token: actors.owner.token,
        json: { borrowerId: revokeLine.id },
      }),
    );
    const revokeDry = dryLines(revokeRes.lines);
    check(
      failures,
      "revocation-email-emprunteur",
      revokeRes.result.status === 200 &&
        revokeRes.result.json?.status === "revoked" &&
        revokeDry.length === 1 &&
        revokeDry[0]!.includes("kind=borrower-revocation") &&
        revokeDry[0]!.includes(`destinataires=${toRevoke.email}`) &&
        revokeDry[0]!.includes(
          `sujet=Accès emprunteur retiré — ${revokeTeam.name}`,
        ) &&
        revokeDry[0]!.includes(`lien=${BASE_URL}/emprunter/${revokeTeam.id}`) &&
        !revokeDry[0]!.includes(actors.owner.email) &&
        probeMailLines(revokeRes.lines).length === 0,
      `statut=${revokeRes.result.status} dry=${JSON.stringify(revokeDry)}`,
    );

    const revokeAgain = await captureLines(ctx, () =>
      ctx.request("/api/enka/borrower-revoke", {
        method: "POST",
        token: actors.owner.token,
        json: { borrowerId: revokeLine.id },
      }),
    );
    check(
      failures,
      "revocation-deja-revoquee-sans-email",
      revokeAgain.result.status === 200 &&
        dryLines(revokeAgain.lines).length === 0,
      `statut=${revokeAgain.result.status} dry=${dryLines(revokeAgain.lines).length}`,
    );

    // =======================================================================
    // 5. Emails existants inchangés — contact (dry-run) et invitation équipe
    // =======================================================================
    const page = await ctx.fixture("team_pages", {
      team: team.id,
      name: `Page sonde mails ${suffix}`,
      city: "Rennes",
      region: "bretagne",
      contactEmail: "page-sonde@example.test",
      summary: "Résumé sonde mails",
      body: "Corps sonde mails",
    });
    const publishPage = await ctx.request(
      `/api/collections/team_pages/records/${page.id}`,
      {
        method: "PATCH",
        token: actors.owner.token,
        json: { published: true },
      },
    );
    const pageSlug = String(page.slug ?? "");
    const contactBefore = readLines(ctx).length;
    const contactRes = await fetch(
      `${ctx.base}/cantines/${encodeURIComponent(pageSlug)}/contact`,
      {
        method: "POST",
        redirect: "manual",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          senderName: "Visiteur Sonde",
          senderEmail: "visiteur-sonde@example.test",
          message: "Bonjour sonde mails",
          requestType: "other",
          website: "",
        }).toString(),
      },
    );
    await Bun.sleep(60);
    const contactLines = readLines(ctx).slice(contactBefore);
    const contactDry = linesWith(contactLines, "[contact][dry-run]");
    const contactRequests = await ctx.listRecords("team_contact_requests", {
      filter: `team = '${team.id}'`,
      perPage: 10,
    });
    check(
      failures,
      "email-contact-existant-inchange",
      publishPage.status === 200 &&
        contactRes.status === 303 &&
        pageSlug.length > 0 &&
        contactDry.length === 1 &&
        contactDry[0]!.includes("notification demande=") &&
        contactDry[0]!.includes(`destinataires=${actors.owner.email}`) &&
        contactDry[0]!.includes(
          `sujet=Nouvelle demande de contact — ${team.name}`,
        ) &&
        ((contactRequests.json?.items ?? []) as any[]).length === 1 &&
        probeMailLines(contactLines).length === 0,
      `publish=${publishPage.status} statut=${contactRes.status} slug=${pageSlug} dry=${JSON.stringify(contactDry)} demandes=${(contactRequests.json?.items ?? []).length}`,
    );

    const inviteTeam = await ctx.createTeam({
      name: `Equipe invitation mails ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id],
    });
    const teamInvitee = await ctx.createUser("teaminvitee");
    const ghostEmail = `ghost-invitation-${suffix}@example.test`;
    const teamInvite = await captureLines(ctx, () =>
      ctx.request("/api/enka/invite-to-team", {
        method: "POST",
        token: actors.owner.token,
        json: {
          teamId: inviteTeam.id,
          emails: [teamInvitee.email, ghostEmail],
        },
      }),
    );
    const teamInviteMails = probeMailLines(teamInvite.lines);
    const addedMail = teamInviteMails.find((line) =>
      line.includes(`to=${teamInvitee.email} `),
    );
    const invitedMail = teamInviteMails.find((line) =>
      line.includes(`to=${ghostEmail} `),
    );
    check(
      failures,
      "email-invitation-equipe-existant-inchange",
      teamInvite.result.status === 200 &&
        (teamInvite.result.json?.results ?? []).some(
          (r: any) => r.email === teamInvitee.email && r.action === "added",
        ) &&
        (teamInvite.result.json?.results ?? []).some(
          (r: any) => r.email === ghostEmail && r.action === "invited",
        ) &&
        teamInviteMails.length === 2 &&
        !!addedMail &&
        addedMail.includes(" send ") &&
        addedMail.includes(
          `subject=${actors.owner.name} vous a ajoute a l'equipe : ${inviteTeam.name}`,
        ) &&
        addedMail.includes(`${BASE_URL}/dashboard`) &&
        !!invitedMail &&
        invitedMail.includes(" send ") &&
        invitedMail.includes(
          `subject=${actors.owner.name} vous invite a rejoindre l'equipe : ${inviteTeam.name}`,
        ) &&
        invitedMail.includes(`${BASE_URL}/register`) &&
        dryLines(teamInvite.lines).length === 0,
      `statut=${teamInvite.result.status} résultats=${JSON.stringify(teamInvite.result.json?.results)} mails=${JSON.stringify(teamInviteMails.map((l) => l.slice(0, 160)))}`,
    );
  } finally {
    await ctx.stop();
  }
}

async function runRealSendInstance(
  failures: CheckFailure[],
  suffix: string,
): Promise<void> {
  const suffixB = `${suffix}b`;
  const deletedOwnerEmail = `probe-borrower-deletedowner-${suffixB}@example.test`;
  const loanMarker = `probe-mails-deleted-recipient-${suffix}`;
  const deleteOwnerHook = `/// <reference path="../pb_data/types.d.ts" />
onRecordCreate(function (e) {
  if (e.record.getString("notes") !== ${JSON.stringify(loanMarker)}) {
    e.next();
    return;
  }
  var email = $os.getenv("PROBE_DELETE_USER_EMAIL") || "";
  if (email) {
    try {
      var user = e.app.findFirstRecordByFilter("users", "email = {:email}", {
        email: email,
      });
      e.app.delete(user);
    } catch (err) {
      console.log("[probe-delete-owner] échec: " + err);
    }
  }
  e.next();
}, "materiel_loan");
`;

  const ctx = await createBorrowerProbe({
    port: 18098,
    suffix: suffixB,
    env: {
      ENKA_BORROWER_MAIL_DRY_RUN: "",
      ENKA_BASE_URL: BASE_URL,
      PROBE_MAIL_FAIL_CONTAINS: "deletedowner",
      PROBE_DELETE_USER_EMAIL: deletedOwnerEmail,
    },
    extraHooks: {
      "lib/mailer.js": FAKE_MAILER_SOURCE,
      "probe-mails-delete-owner.pb.js": deleteOwnerHook,
    },
  });

  try {
    const { actors } = ctx;
    const deletedOwner = await ctx.createUser("deletedowner");
    const teamB = await ctx.createTeam({
      name: `Equipe mails reels ${suffixB}`,
      owners: [actors.owner.id, deletedOwner.id],
      members: [actors.owner.id, deletedOwner.id],
    });
    const matB = await ctx.createMateriel({
      name: `Ballon mails reels ${suffixB}`,
      teamId: teamB.id,
      quantity: 5,
      repairQuantity: 0,
    });
    const tokenB = `probe-mails-b-${suffixB}`.padEnd(48, "b").slice(0, 48);
    await ctx.createBorrowerSettings({
      team: teamB.id,
      token: tokenB,
      linkEnabled: true,
    });
    await ctx.createBorrowerLine({
      team: teamB.id,
      user: actors.borrower.id,
      status: "active",
      source: "link",
    });

    // --- Adhésion : un owner en échec (compte supprimé simulé) → fail-open
    const joiner = await ctx.createUser("joiner");
    const join = await captureLines(ctx, () =>
      ctx.request("/api/enka/borrower-join", {
        method: "POST",
        token: joiner.token,
        json: { token: tokenB },
      }),
    );
    const joinLineAfter = await ctx.listRecords("team_borrowers", {
      filter: `team = '${teamB.id}' && user = '${joiner.id}'`,
      perPage: 10,
    });
    const joinFailLogs = linesWith(join.lines, NOTIFY_LOG_PREFIX);
    const joinDeletedFails = probeMailLines(join.lines).filter(
      (l) => l.includes(`to=${deletedOwner.email} `) && l.includes(" fail "),
    );
    check(
      failures,
      "join-echec-envoi-reste-ok-sans-rollback",
      join.result.status === 200 &&
        join.result.json?.result === "joined" &&
        ((joinLineAfter.json?.items ?? []) as any[]).length === 1 &&
        joinFailLogs.some(
          (l) =>
            l.includes("échec envoi") &&
            l.includes("kind=new-borrower") &&
            l.includes(deletedOwner.email),
        ) &&
        joinDeletedFails.length === 1 &&
        dryLines(join.lines).length === 0,
      `statut=${join.result.status} result=${join.result.json?.result} ligne=${(joinLineAfter.json?.items ?? []).length} logs=${JSON.stringify(joinFailLogs)} fails=${joinDeletedFails.length}`,
    );

    // --- Invitation : destinataire en erreur → fail-open, ligne écrite
    const invUser = await ctx.createUser("deletedowner-invite");
    const inv = await captureLines(ctx, () =>
      ctx.request("/api/enka/borrower-invite", {
        method: "POST",
        token: actors.owner.token,
        json: { teamId: teamB.id, emails: [invUser.email] },
      }),
    );
    const invLines = await ctx.listRecords("team_borrowers", {
      filter: `team = '${teamB.id}' && user = '${invUser.id}'`,
      perPage: 10,
    });
    const invFailLogs = linesWith(inv.lines, NOTIFY_LOG_PREFIX);
    check(
      failures,
      "invitation-echec-envoi-reste-ok-sans-rollback",
      inv.result.status === 200 &&
        (inv.result.json?.results ?? [])[0]?.result === "invited" &&
        ((invLines.json?.items ?? []) as any[]).length === 1 &&
        invFailLogs.some(
          (l) =>
            l.includes("échec envoi") &&
            l.includes("kind=borrower-invitation") &&
            l.includes(invUser.email),
        ),
      `statut=${inv.result.status} résultats=${JSON.stringify(inv.result.json?.results)} ligne=${(invLines.json?.items ?? []).length} logs=${JSON.stringify(invFailLogs)}`,
    );

    // --- Révocation : destinataire en erreur → fail-open, ligne révoquée
    const invLine = (invLines.json?.items ?? [])[0] as
      Record<string, any> | undefined;
    const revComp = await captureLines(ctx, () =>
      ctx.request("/api/enka/borrower-revoke", {
        method: "POST",
        token: actors.owner.token,
        json: { borrowerId: invLine?.id },
      }),
    );
    const revokedPersisted = await ctx.getRecord(
      "team_borrowers",
      String(invLine?.id ?? ""),
    );
    const revFailLogs = linesWith(revComp.lines, NOTIFY_LOG_PREFIX);
    check(
      failures,
      "revocation-echec-envoi-reste-ok-sans-rollback",
      revComp.result.status === 200 &&
        revComp.result.json?.status === "revoked" &&
        revokedPersisted.json?.status === "revoked" &&
        revFailLogs.some(
          (l) =>
            l.includes("échec envoi") &&
            l.includes("kind=borrower-revocation") &&
            l.includes(invUser.email),
        ),
      `statut=${revComp.result.status} persistée=${revokedPersisted.json?.status} logs=${JSON.stringify(revFailLogs)}`,
    );

    // --- Demande d'emprunt : destinataire supprimé entre résolution et envoi
    // (hook de sonde deletes l'owner dans la transaction, après le snapshot)
    const deletedCreate = await captureLines(ctx, () =>
      ctx.createRecord(
        "materiel_loan",
        {
          status: "asked",
          ownerId: teamB.id,
          startDate: day(3),
          endDate: day(5),
          eventId: "",
          materiels: [{ materielId: matB.id, quantity: 1 }],
          notes: loanMarker,
        },
        actors.borrower.token,
      ),
    );
    const deletedLoanId = String(deletedCreate.result.json?.id ?? "");
    const storedLoan = deletedLoanId
      ? await ctx.getRecord("materiel_loan", deletedLoanId)
      : null;
    const deletedOwnerAfter = await ctx.getRecord("users", deletedOwner.id);
    const loanFailLogs = linesWith(deletedCreate.lines, NOTIFY_LOG_PREFIX);
    const loanOwnerSends = probeMailLines(deletedCreate.lines).filter(
      (l) => l.includes(`to=${actors.owner.email} `) && l.includes(" send "),
    );
    const loanDeletedFails = probeMailLines(deletedCreate.lines).filter(
      (l) => l.includes(`to=${deletedOwner.email} `) && l.includes(" fail "),
    );
    check(
      failures,
      "destinataire-supprime-entre-resolution-et-envoi-avale",
      (deletedCreate.result.status === 200 ||
        deletedCreate.result.status === 201) &&
        deletedLoanId.length > 0 &&
        storedLoan?.json?.status === "asked" &&
        storedLoan?.json?.notes === loanMarker &&
        deletedOwnerAfter.status === 404 &&
        loanFailLogs.some(
          (l) =>
            l.includes("échec envoi") &&
            l.includes("kind=borrower-loan-request") &&
            l.includes(deletedOwner.email) &&
            l.includes("destinataire supprimé"),
        ) &&
        loanOwnerSends.length === 1 &&
        loanDeletedFails.length === 1,
      `statut=${deletedCreate.result.status} prêt=${storedLoan?.json?.status}/${storedLoan?.json?.notes === loanMarker} compte=${deletedOwnerAfter.status} logs=${JSON.stringify(loanFailLogs)} ownerSend=${loanOwnerSends.length} deletedFail=${loanDeletedFails.length}`,
    );
  } finally {
    await ctx.stop();
  }
}

async function main(): Promise<void> {
  const failures: CheckFailure[] = [];
  const suffix = Date.now().toString(36);

  await runDryRunInstance(failures, suffix);
  await runRealSendInstance(failures, suffix);

  console.log(
    failures.length === 0
      ? "VERDICT global: ok — borrower-mails (4 emails dry-run destinataires/liens, aucun email hors issues, rollback sans email, emails existants inchanges, fail-open et destinataire supprime avale)"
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

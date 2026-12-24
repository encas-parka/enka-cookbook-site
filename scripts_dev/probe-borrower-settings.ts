/**
 * Sonde 02 — route `POST /api/enka/borrower-settings` (réglages du Lien
 * emprunteur côté responsable), contre une instance PocketBase jetable
 * (harnais partagé `probe-borrower-harness.ts`, gelé).
 *
 * Vérifie le branchement réel de la route, des règles de lecture owner et de
 * l'unicité :
 *   - 401 sans session, 404 équipe inconnue, 403 non-owner (« Réservé aux
 *     responsables de l'équipe. »), 400 payload invalide ;
 *   - ensure sur équipe sans ligne : création (jeton 48 alphanumérique,
 *     `linkEnabled: true`, `allowBorrowerReturn: false`), réponse exacte
 *     `{teamId, token, linkEnabled, allowBorrowerReturn, rotatedAt}` ;
 *     ré-ensure idempotent (même jeton, une seule ligne) ;
 *   - update : bascule des booléens (les deux, puis un seul), jeton et
 *     `rotatedAt` intacts ;
 *   - rotate : nouveau jeton, `rotatedAt` posé, ancien jeton absent de la
 *     base ; sur ligne absente crée avec un jeton frais et `rotatedAt` ;
 *   - update sur ligne absente : défauts de création puis bascule ;
 *   - lignes `team_borrowers` et prêts existants intacts après bascule et
 *     rotation (aucune écriture, `updated` inchangé) ;
 *   - collision d'unicité (`team`) : ensures concurrents → tous 200, même
 *     jeton, une seule ligne, jamais de 400 d'unicité ;
 *   - lecture de la collection réservée aux owners (règle API).
 *
 * Rejouable : `bun run scripts_dev/probe-borrower-settings.ts`.
 * L'instance est jetable (copie temporaire) et supprimée à la sortie.
 */
import {
  check,
  createBorrowerProbe,
  type BorrowerProbeContext,
  type CheckFailure,
} from "./probe-borrower-harness";

const ROUTE = "/api/enka/borrower-settings";
const ALNUM = /^[A-Za-z0-9]+$/;
const RESPONSE_KEYS = [
  "allowBorrowerReturn",
  "linkEnabled",
  "rotatedAt",
  "teamId",
  "token",
];

function isToken(value: unknown): boolean {
  return typeof value === "string" && value.length === 48 && ALNUM.test(value);
}

function stable(records: any[]): string {
  return JSON.stringify(
    [...records].sort((a, b) => String(a.id).localeCompare(String(b.id))),
  );
}

async function main(): Promise<void> {
  const failures: CheckFailure[] = [];
  const suffix = Date.now().toString(36);
  const ctx: BorrowerProbeContext = await createBorrowerProbe({ suffix });

  const call = (token: string | undefined, body: Record<string, unknown>) =>
    ctx.request(ROUTE, { method: "POST", token, json: body });

  try {
    const { actors, team, materials, adminToken } = ctx;

    // --- Gardes : auth, équipe, owner, payload ----------------------------
    const noSession = await call(undefined, {
      teamId: team.id,
      action: "ensure",
    });
    check(
      failures,
      "401-sans-session",
      noSession.status === 401,
      `POST sans session → ${noSession.status}`,
    );

    const unknownTeam = await call(actors.owner.token, {
      teamId: `unknown${suffix}`,
      action: "ensure",
    });
    check(
      failures,
      "404-equipe-inconnue",
      unknownTeam.status === 404,
      `équipe inconnue → ${unknownTeam.status} (${unknownTeam.text.slice(0, 120)})`,
    );

    const nonOwner = await call(actors.member.token, {
      teamId: team.id,
      action: "ensure",
    });
    check(
      failures,
      "403-non-owner",
      nonOwner.status === 403 &&
        String(nonOwner.json?.message ?? "") ===
          "Réservé aux responsables de l'équipe.",
      `non-owner → ${nonOwner.status} message="${nonOwner.json?.message}"`,
    );

    const outsider = await call(actors.outsider.token, {
      teamId: team.id,
      action: "ensure",
    });
    check(
      failures,
      "403-outsider",
      outsider.status === 403 &&
        String(outsider.json?.message ?? "") ===
          "Réservé aux responsables de l'équipe.",
      `hors équipe → ${outsider.status} message="${outsider.json?.message}"`,
    );

    const invalidAction = await call(actors.owner.token, {
      teamId: team.id,
      action: "delete",
    });
    const invalidBool = await call(actors.owner.token, {
      teamId: team.id,
      action: "update",
      linkEnabled: "non",
    });
    const emptyUpdate = await call(actors.owner.token, {
      teamId: team.id,
      action: "update",
    });
    check(
      failures,
      "400-payload-invalide",
      invalidAction.status === 400 &&
        invalidBool.status === 400 &&
        emptyUpdate.status === 400,
      `action=${invalidAction.status}, booléen=${invalidBool.status}, update vide=${emptyUpdate.status}`,
    );

    // --- Prêts et lignes existants (à vérifier intacts) -------------------
    const loan = await ctx.createLoan({
      status: "accepted",
      startDate: "2027-01-10",
      endDate: "2027-01-12",
      responsibleId: actors.borrower.id,
      responsibleName: actors.borrower.name,
      borrowerUser: actors.borrower.id,
      ownerId: team.id,
      ownerName: team.name,
      createdBy: actors.owner.id,
      materiels: [
        {
          materielId: materials.ballon.id,
          materielName: materials.ballon.name,
          quantity: 1,
        },
      ],
    });
    const rowsSnapshot = async (teamId: string) => {
      const lines = await ctx.listRecords("team_borrowers", {
        filter: `team = '${teamId}'`,
        perPage: 100,
      });
      const loans = await ctx.listRecords("materiel_loan", {
        filter: `ownerId = '${teamId}'`,
        perPage: 100,
      });
      return {
        lines: stable(lines.status === 200 ? lines.json.items : []),
        loans: stable(loans.status === 200 ? loans.json.items : []),
      };
    };
    // ensure d'abord pour disposer de la ligne de réglages de l'équipe de référence
    const ensureTeam = await call(actors.owner.token, {
      teamId: team.id,
      action: "ensure",
    });
    const teamToken = ensureTeam.json?.token as string;
    const beforeSnapshot = await rowsSnapshot(team.id);
    check(
      failures,
      "ensure-creation",
      ensureTeam.status === 200 &&
        JSON.stringify(Object.keys(ensureTeam.json ?? {}).sort()) ===
          JSON.stringify(RESPONSE_KEYS) &&
        ensureTeam.json?.teamId === team.id &&
        isToken(ensureTeam.json?.token) &&
        ensureTeam.json?.linkEnabled === true &&
        ensureTeam.json?.allowBorrowerReturn === false &&
        String(ensureTeam.json?.rotatedAt ?? "") === "",
      `ensure → ${ensureTeam.status} ${JSON.stringify(ensureTeam.json)}`,
    );

    const storedAfterEnsure = await ctx.listRecords("team_borrower_settings", {
      filter: `team = '${team.id}'`,
      token: adminToken,
    });
    check(
      failures,
      "ensure-ligne-persistee",
      storedAfterEnsure.status === 200 &&
        (storedAfterEnsure.json?.items ?? []).length === 1 &&
        storedAfterEnsure.json.items[0]?.token === teamToken &&
        storedAfterEnsure.json.items[0]?.linkEnabled === true &&
        storedAfterEnsure.json.items[0]?.allowBorrowerReturn === false,
      `lignes=${(storedAfterEnsure.json?.items ?? []).length} token=${storedAfterEnsure.json?.items?.[0]?.token}`,
    );

    const ensureAgain = await call(actors.owner.token, {
      teamId: team.id,
      action: "ensure",
    });
    const storedAfterReEnsure = await ctx.listRecords(
      "team_borrower_settings",
      { filter: `team = '${team.id}'`, token: adminToken },
    );
    check(
      failures,
      "ensure-idempotent",
      ensureAgain.status === 200 &&
        ensureAgain.json?.token === teamToken &&
        (storedAfterReEnsure.json?.items ?? []).length === 1,
      `ré-ensure → ${ensureAgain.status} token identique=${ensureAgain.json?.token === teamToken} lignes=${(storedAfterReEnsure.json?.items ?? []).length}`,
    );

    // --- Lecture bornée aux owners (règle API) ----------------------------
    const ownerRead = await ctx.listRecords("team_borrower_settings", {
      filter: `team = '${team.id}'`,
      token: actors.owner.token,
    });
    const memberRead = await ctx.listRecords("team_borrower_settings", {
      filter: `team = '${team.id}'`,
      token: actors.member.token,
    });
    check(
      failures,
      "lecture-owner-seule",
      ownerRead.status === 200 &&
        (ownerRead.json?.items ?? []).length === 1 &&
        memberRead.status === 200 &&
        (memberRead.json?.items ?? []).length === 0,
      `owner lit ${(ownerRead.json?.items ?? []).length}, membre lit ${(memberRead.json?.items ?? []).length}`,
    );

    // --- update : bascule des booléens, jeton et rotatedAt intacts --------
    const toggleBoth = await call(actors.owner.token, {
      teamId: team.id,
      action: "update",
      linkEnabled: false,
      allowBorrowerReturn: true,
    });
    check(
      failures,
      "update-bascule-deux-booleens",
      toggleBoth.status === 200 &&
        toggleBoth.json?.linkEnabled === false &&
        toggleBoth.json?.allowBorrowerReturn === true &&
        toggleBoth.json?.token === teamToken &&
        String(toggleBoth.json?.rotatedAt ?? "") === "",
      `update → ${toggleBoth.status} ${JSON.stringify(toggleBoth.json)}`,
    );

    const toggleOne = await call(actors.owner.token, {
      teamId: team.id,
      action: "update",
      linkEnabled: true,
    });
    check(
      failures,
      "update-bascule-partielle",
      toggleOne.status === 200 &&
        toggleOne.json?.linkEnabled === true &&
        toggleOne.json?.allowBorrowerReturn === true &&
        toggleOne.json?.token === teamToken,
      `update partiel → ${toggleOne.status} ${JSON.stringify(toggleOne.json)}`,
    );

    // --- rotate : nouveau jeton, rotatedAt, ancien jeton écarté ----------
    const rotate = await call(actors.owner.token, {
      teamId: team.id,
      action: "rotate",
    });
    const rotatedToken = rotate.json?.token as string;
    check(
      failures,
      "rotate-nouveau-jeton",
      rotate.status === 200 &&
        isToken(rotatedToken) &&
        rotate.json?.token !== teamToken &&
        String(rotate.json?.rotatedAt ?? "") !== "" &&
        rotate.json?.linkEnabled === true &&
        rotate.json?.allowBorrowerReturn === true,
      `rotate → ${rotate.status} ${JSON.stringify(rotate.json)}`,
    );

    const oldTokenLookup = await ctx.listRecords("team_borrower_settings", {
      filter: `token = '${teamToken}'`,
      token: adminToken,
    });
    const newTokenLookup = await ctx.listRecords("team_borrower_settings", {
      filter: `token = '${rotatedToken}'`,
      token: adminToken,
    });
    check(
      failures,
      "rotate-ancien-jeton-invalide",
      (oldTokenLookup.json?.items ?? []).length === 0 &&
        (newTokenLookup.json?.items ?? []).length === 1 &&
        newTokenLookup.json.items[0]?.team === team.id,
      `ancien jeton → ${(oldTokenLookup.json?.items ?? []).length} ligne(s), nouveau → ${(newTokenLookup.json?.items ?? []).length}`,
    );

    // --- Lignes emprunteurs et prêts intacts après bascule et rotation ---
    const afterSnapshot = await rowsSnapshot(team.id);
    const untouched = await ctx.getRecord("materiel_loan", loan.id as string);
    check(
      failures,
      "lignes-et-prets-intacts",
      beforeSnapshot.lines === afterSnapshot.lines &&
        beforeSnapshot.loans === afterSnapshot.loans &&
        untouched.status === 200 &&
        untouched.json?.status === "accepted" &&
        untouched.json?.updated === loan.updated,
      `lignes intactes=${beforeSnapshot.lines === afterSnapshot.lines}, prêts intacts=${beforeSnapshot.loans === afterSnapshot.loans}, prêt updated=${loan.updated} → ${untouched.json?.updated}`,
    );

    // --- Non-owner ne peut rien écrire ------------------------------------
    const nonOwnerRotate = await call(actors.member.token, {
      teamId: team.id,
      action: "rotate",
    });
    const storedAfterRefusal = await ctx.listRecords("team_borrower_settings", {
      filter: `team = '${team.id}'`,
      token: adminToken,
    });
    check(
      failures,
      "non-owner-rotation-refusee",
      nonOwnerRotate.status === 403 &&
        storedAfterRefusal.json?.items?.[0]?.token === rotatedToken,
      `rotation membre → ${nonOwnerRotate.status}, jeton inchangé=${storedAfterRefusal.json?.items?.[0]?.token === rotatedToken}`,
    );

    // --- rotate sur ligne absente : crée avec jeton frais et rotatedAt ---
    const rotateTeam = await ctx.createTeam({
      name: `Equipe rotate sonde ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id],
    });
    const rotateAbsent = await call(actors.owner.token, {
      teamId: rotateTeam.id,
      action: "rotate",
    });
    check(
      failures,
      "rotate-ligne-absente",
      rotateAbsent.status === 200 &&
        isToken(rotateAbsent.json?.token) &&
        String(rotateAbsent.json?.rotatedAt ?? "") !== "" &&
        rotateAbsent.json?.linkEnabled === true &&
        rotateAbsent.json?.allowBorrowerReturn === false,
      `rotate absent → ${rotateAbsent.status} ${JSON.stringify(rotateAbsent.json)}`,
    );

    // --- update sur ligne absente : défauts puis bascule ------------------
    const updateTeam = await ctx.createTeam({
      name: `Equipe update sonde ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id],
    });
    const updateAbsent = await call(actors.owner.token, {
      teamId: updateTeam.id,
      action: "update",
      linkEnabled: false,
      allowBorrowerReturn: true,
    });
    check(
      failures,
      "update-ligne-absente",
      updateAbsent.status === 200 &&
        isToken(updateAbsent.json?.token) &&
        updateAbsent.json?.linkEnabled === false &&
        updateAbsent.json?.allowBorrowerReturn === true &&
        String(updateAbsent.json?.rotatedAt ?? "") === "",
      `update absent → ${updateAbsent.status} ${JSON.stringify(updateAbsent.json)}`,
    );

    // --- Collision d'unicité (team) : ensures concurrents ----------------
    const raceTeam = await ctx.createTeam({
      name: `Equipe course sonde ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id],
    });
    const concurrent = await Promise.all(
      Array.from({ length: 4 }, () =>
        call(actors.owner.token, { teamId: raceTeam.id, action: "ensure" }),
      ),
    );
    const raceRows = await ctx.listRecords("team_borrower_settings", {
      filter: `team = '${raceTeam.id}'`,
      token: adminToken,
    });
    const tokens = concurrent.map((res) => res.json?.token);
    check(
      failures,
      "collision-unicite-team-jamais-400",
      concurrent.every((res) => res.status === 200) &&
        tokens.every((token) => token === tokens[0]) &&
        isToken(tokens[0]) &&
        (raceRows.json?.items ?? []).length === 1,
      `statuts=${concurrent.map((r) => r.status).join(",")}, jetons identiques=${tokens.every((t) => t === tokens[0])}, lignes=${(raceRows.json?.items ?? []).length}`,
    );
  } finally {
    await ctx.stop();
  }

  console.log(
    failures.length === 0
      ? "VERDICT global: ok — borrower-settings (gardes, ensure/update/rotate, unicité, lecture owner, lignes/prêts intacts)"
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

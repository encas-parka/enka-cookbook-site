/**
 * Sonde 01 — règles `materiel_loan` durcies, hook de création emprunteur,
 * invariant membre ≠ emprunteur et cascades de suppression, contre une
 * instance PocketBase jetable (harnais partagé `probe-borrower-harness.ts`).
 *
 * Vérifie le branchement réel des migrations, hooks et règles livrés :
 *   - schéma final : règles durcies de `materiel_loan` (plus de droit
 *     implicite `borrowerUser`/`createdBy`/`responsibleId`), collections
 *     `team_borrowers` et `team_borrower_settings` présentes, écritures
 *     directes refusées, lecture réservée aux owners ;
 *   - flux membre inchangé : création/lecture/édition d'un prêt par un
 *     membre (aucun champ forcé) ;
 *   - non-membre non emprunteur : lecture/modification/suppression → 404
 *     règle ; création hors forme `asked` → 400 règle ; création `asked` →
 *     403 « Accès emprunteur requis. » ; emprunteur révoqué : même 403 ;
 *   - aucune lecture élargie : `events`, `teamdocs`, `event_materiel`
 *     inaccessibles à un emprunteur actif ou révoqué ;
 *   - création emprunteur active : champs identité/forme/clôture forcés,
 *     items au nom courant du catalogue, validation 400 (eventId, dates,
 *     catalogue, quantités, stock exploitable, notes, plafond de 5) sans
 *     création résiduelle ; rollback après écriture (hook modèle de sonde)
 *     sans aucun effet partiel ;
 *   - invariant membre ≠ emprunteur : ligne refusée pour un membre, lignes
 *     des membres nouvellement ajoutés supprimées (prêts intacts), membre
 *     retiré sans ligne (visiteur) et prêt conservé ;
 *   - cascades : suppression d'équipe purge `team_borrowers` et
 *     `team_borrower_settings` ; suppression de compte supprime ses lignes et
 *     PocketBase nullifie `invitedBy`/`revokedBy` des lignes d'autres comptes.
 *
 * Rejouable : `bun run scripts_dev/probe-borrower-access.ts`.
 * L'instance est jetable (copie temporaire) et supprimée à la sortie.
 */
import {
  check,
  createBorrowerProbe,
  type BorrowerProbeContext,
  type CheckFailure,
} from "./probe-borrower-harness";

function day(offset: number): string {
  return new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
}

function parseArray(raw: unknown): any[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string" && raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // tombe sur []
    }
  }
  return [];
}

function errorMessage(res: { json: any }): string {
  return String(res.json?.message ?? "");
}

async function main(): Promise<void> {
  const failures: CheckFailure[] = [];
  const suffix = Date.now().toString(36);
  const rollbackMarker = `probe-rollback-trigger-${suffix}`;

  const ctx: BorrowerProbeContext = await createBorrowerProbe({
    suffix,
    extraHooks: {
      // Hook modèle de sonde : uniquement déclenché par une note marquée,
      // pendant le save déclenché par e.next() (donc APRÈS le début de
      // l'écriture dans la transaction du hook de création).
      "probe-rollback.pb.js": `/// <reference path="../pb_data/types.d.ts" />
onRecordCreate(function (e) {
  if (e.record.getString("notes") === ${JSON.stringify(rollbackMarker)}) {
    throw new BadRequestError("Rollback sonde");
  }
  e.next();
}, "materiel_loan");
`,
    },
  });

  try {
    const { actors, team, materials, adminToken } = ctx;
    const validSchema = await ctx.request("/api/collections/materiel_loan", {
      token: adminToken,
    });
    check(
      failures,
      "schema-materiel-loan-regles",
      validSchema.status === 200 &&
        validSchema.json?.listRule ===
          '@request.auth.id != "" && ownerId.members ~ @request.auth.id' &&
        validSchema.json?.viewRule ===
          '@request.auth.id != "" && ownerId.members ~ @request.auth.id' &&
        validSchema.json?.updateRule ===
          '@request.auth.id != "" && ownerId.members ~ @request.auth.id' &&
        validSchema.json?.deleteRule ===
          '@request.auth.id != "" && ownerId.members ~ @request.auth.id' &&
        validSchema.json?.createRule ===
          '@request.auth.id != "" && (@request.body.ownerId.members ~ @request.auth.id || @request.body.status = "asked")',
      `règles materiel_loan : ${JSON.stringify({
        list: validSchema.json?.listRule,
        create: validSchema.json?.createRule,
        update: validSchema.json?.updateRule,
        delete: validSchema.json?.deleteRule,
      })}`,
    );

    const borrowersSchema = await ctx.request(
      "/api/collections/team_borrowers",
      { token: adminToken },
    );
    const borrowerFieldNames = (
      (borrowersSchema.json?.fields ?? []) as any[]
    ).map((field) => field.name);
    const borrowerIndexes = JSON.stringify(borrowersSchema.json?.indexes ?? []);
    check(
      failures,
      "schema-team-borrowers",
      borrowersSchema.status === 200 &&
        [
          "team",
          "user",
          "status",
          "source",
          "invitedBy",
          "revokedAt",
          "revokedBy",
        ].every((name) => borrowerFieldNames.includes(name)) &&
        borrowerIndexes.includes("idx_team_borrowers_team_user") &&
        borrowersSchema.json?.listRule ===
          '@request.auth.id != "" && team.owners ~ @request.auth.id' &&
        borrowersSchema.json?.createRule === null &&
        borrowersSchema.json?.updateRule === null &&
        borrowersSchema.json?.deleteRule === null,
      `team_borrowers champs=${borrowerFieldNames.join(",")} règles list/create/update/delete=${borrowersSchema.json?.listRule}/${borrowersSchema.json?.createRule}/${borrowersSchema.json?.updateRule}/${borrowersSchema.json?.deleteRule}`,
    );

    const settingsSchema = await ctx.request(
      "/api/collections/team_borrower_settings",
      { token: adminToken },
    );
    const settingsFieldNames = (
      (settingsSchema.json?.fields ?? []) as any[]
    ).map((field) => field.name);
    const settingsIndexes = JSON.stringify(settingsSchema.json?.indexes ?? []);
    check(
      failures,
      "schema-team-borrower-settings",
      settingsSchema.status === 200 &&
        [
          "team",
          "token",
          "linkEnabled",
          "allowBorrowerReturn",
          "rotatedAt",
        ].every((name) => settingsFieldNames.includes(name)) &&
        settingsIndexes.includes("idx_team_borrower_settings_team") &&
        settingsIndexes.includes("idx_team_borrower_settings_token"),
      `team_borrower_settings champs=${settingsFieldNames.join(",")} index=${settingsIndexes.includes("idx_team_borrower_settings_team")}/${settingsIndexes.includes("idx_team_borrower_settings_token")}`,
    );

    // --- Fixtures d'accès : événement, document, enfant ---------------------
    const event = await ctx.fixture("events", {
      name: `Evenement sonde ${suffix}`,
      teams: [team.id],
      createdBy: actors.owner.id,
    });
    const teamdoc = await ctx.fixture("teamdocs", {
      teamId: team.id,
      title: `Document sonde ${suffix}`,
      content: "Contenu sonde",
    });
    const eventMateriel = await ctx.fixture("event_materiel", {
      eventId: event.id,
      name: materials.ballon.name,
      quantity: 1,
      type: "other",
      status: "confirmed",
      createdBy: actors.owner.id,
    });

    // --- Flux membre inchangé ---------------------------------------------
    const memberLoanPayload = {
      status: "asked",
      ownerId: team.id,
      ownerName: team.name,
      responsibleId: actors.owner.id,
      responsibleName: "Nom membre choisi",
      borrowerUser: actors.member.id,
      createdBy: actors.member.id,
      startDate: day(2),
      endDate: day(4),
      materiels: [
        {
          materielId: materials.ballon.id,
          materielName: "Nom libre membre",
          quantity: 1,
        },
      ],
      notes: "Demande membre",
      eventId: "",
      eventName: "",
    };
    const memberCreate = await ctx.createRecord(
      "materiel_loan",
      memberLoanPayload,
      actors.member.token,
    );
    const memberLoanId = memberCreate.json?.id as string;
    const memberLoanItems = parseArray(memberCreate.json?.materiels);
    check(
      failures,
      "membre-creation-inchangee",
      (memberCreate.status === 200 || memberCreate.status === 201) &&
        memberCreate.json?.responsibleId === actors.owner.id &&
        memberCreate.json?.responsibleName === "Nom membre choisi" &&
        memberLoanItems[0]?.materielName === "Nom libre membre" &&
        memberCreate.json?.notes === "Demande membre",
      `création membre → ${memberCreate.status}, responsibleName="${memberCreate.json?.responsibleName}", item="${memberLoanItems[0]?.materielName}"`,
    );
    const memberRead = await ctx.getRecord(
      "materiel_loan",
      memberLoanId,
      actors.member.token,
    );
    const memberUpdate = await ctx.request(
      `/api/collections/materiel_loan/records/${memberLoanId}`,
      {
        method: "PATCH",
        token: actors.member.token,
        json: { notes: "Demande membre modifiée" },
      },
    );
    check(
      failures,
      "membre-lecture-edition",
      memberRead.status === 200 &&
        memberUpdate.status === 200 &&
        memberUpdate.json?.notes === "Demande membre modifiée",
      `lecture=${memberRead.status}, edition=${memberUpdate.status}, notes="${memberUpdate.json?.notes}"`,
    );
    check(
      failures,
      "membre-acces-evenement-doc",
      (await ctx.getRecord("events", event.id, actors.member.token)).status ===
        200 &&
        (await ctx.getRecord("teamdocs", teamdoc.id, actors.member.token))
          .status === 200,
      "membre lit events et teamdocs (fixtures valides)",
    );

    // --- Non-membre non emprunteur : 404 règles, 400 hors asked, 403 hook ---
    const outsiderView = await ctx.getRecord(
      "materiel_loan",
      memberLoanId,
      actors.outsider.token,
    );
    const outsiderPatch = await ctx.request(
      `/api/collections/materiel_loan/records/${memberLoanId}`,
      {
        method: "PATCH",
        token: actors.outsider.token,
        json: { notes: "Tentative outsider" },
      },
    );
    const outsiderDelete = await ctx.deleteRecord(
      "materiel_loan",
      memberLoanId,
      actors.outsider.token,
    );
    const memberLoanAfterOutsider = await ctx.getRecord(
      "materiel_loan",
      memberLoanId,
    );
    check(
      failures,
      "non-membre-non-emprunteur-404",
      outsiderView.status === 404 &&
        outsiderPatch.status === 404 &&
        outsiderDelete.status === 404 &&
        memberLoanAfterOutsider.status === 200,
      `view=${outsiderView.status}, patch=${outsiderPatch.status}, delete=${outsiderDelete.status}, prêt toujours présent=${memberLoanAfterOutsider.status}`,
    );
    const outsiderList = await ctx.listRecords("materiel_loan", {
      filter: `ownerId = '${team.id}'`,
      token: actors.outsider.token,
    });
    check(
      failures,
      "non-membre-liste-vide",
      outsiderList.status === 200 &&
        (outsiderList.json?.items ?? []).length === 0,
      `list outsider → ${outsiderList.status}, items=${(outsiderList.json?.items ?? []).length} (attendu 0)`,
    );

    const askedCount = async (userId: string) => {
      const res = await ctx.listRecords("materiel_loan", {
        filter: `ownerId = '${team.id}' && borrowerUser = '${userId}' && status = 'asked'`,
        perPage: 100,
      });
      return ((res.json?.items ?? []) as any[]).length;
    };

    const outsiderAccepted = await ctx.createRecord(
      "materiel_loan",
      {
        ...memberLoanPayload,
        responsibleId: actors.outsider.id,
        responsibleName: actors.outsider.name,
        borrowerUser: actors.outsider.id,
        createdBy: actors.outsider.id,
        status: "accepted",
      },
      actors.outsider.token,
    );
    check(
      failures,
      "non-membre-creation-hors-asked-400-regle",
      outsiderAccepted.status === 400,
      `création accepted par non-membre → ${outsiderAccepted.status} (attendu 400 règle), message="${errorMessage(outsiderAccepted)}"`,
    );

    const outsiderAskedBefore = await askedCount(actors.outsider.id);
    const outsiderAsked = await ctx.createRecord(
      "materiel_loan",
      {
        ...memberLoanPayload,
        responsibleId: actors.outsider.id,
        responsibleName: actors.outsider.name,
        borrowerUser: actors.outsider.id,
        createdBy: actors.outsider.id,
        status: "asked",
      },
      actors.outsider.token,
    );
    const outsiderAskedAfter = await askedCount(actors.outsider.id);
    check(
      failures,
      "non-membre-creation-asked-403-hook",
      outsiderAsked.status === 403 &&
        errorMessage(outsiderAsked) === "Accès emprunteur requis." &&
        outsiderAskedAfter === outsiderAskedBefore,
      `création asked par non-membre → ${outsiderAsked.status}, message="${errorMessage(outsiderAsked)}", prêts asked ${outsiderAskedBefore}→${outsiderAskedAfter}`,
    );

    const revokedAsked = await ctx.createRecord(
      "materiel_loan",
      {
        ...memberLoanPayload,
        responsibleId: actors.revoked.id,
        responsibleName: actors.revoked.name,
        borrowerUser: actors.revoked.id,
        createdBy: actors.revoked.id,
        status: "asked",
      },
      actors.revoked.token,
    );
    check(
      failures,
      "emprunteur-revoque-403-hook",
      revokedAsked.status === 403 &&
        errorMessage(revokedAsked) === "Accès emprunteur requis.",
      `création asked par révoqué → ${revokedAsked.status}, message="${errorMessage(revokedAsked)}"`,
    );

    // --- Aucune lecture élargie (events, teamdocs, enfants) ------------------
    const activeEvent = await ctx.getRecord(
      "events",
      event.id,
      actors.borrower.token,
    );
    const activeDoc = await ctx.getRecord(
      "teamdocs",
      teamdoc.id,
      actors.borrower.token,
    );
    const activeChild = await ctx.getRecord(
      "event_materiel",
      eventMateriel.id,
      actors.borrower.token,
    );
    const revokedEvent = await ctx.getRecord(
      "events",
      event.id,
      actors.revoked.token,
    );
    const revokedDoc = await ctx.getRecord(
      "teamdocs",
      teamdoc.id,
      actors.revoked.token,
    );
    const revokedChild = await ctx.getRecord(
      "event_materiel",
      eventMateriel.id,
      actors.revoked.token,
    );
    check(
      failures,
      "emprunteur-sans-acces-events-docs-enfants",
      activeEvent.status === 404 &&
        activeDoc.status === 404 &&
        activeChild.status === 404 &&
        revokedEvent.status === 404 &&
        revokedDoc.status === 404 &&
        revokedChild.status === 404,
      `actif event/docs/enfant=${activeEvent.status}/${activeDoc.status}/${activeChild.status}, révoqué=${revokedEvent.status}/${revokedDoc.status}/${revokedChild.status} (attendu 404 partout)`,
    );

    // --- Création emprunteur active : forçage des champs ---------------------
    const beforeBorrowerCreate = await askedCount(actors.borrower.id);
    const forgedPayload = {
      status: "asked",
      ownerId: team.id,
      ownerName: "Faux owner",
      responsibleId: actors.owner.id,
      responsibleName: "Faux responsable",
      borrowerUser: actors.owner.id,
      createdBy: actors.owner.id,
      startDate: day(2),
      endDate: day(4),
      eventId: "",
      eventName: "Faux événement",
      expectedReturnDate: day(5),
      returnedAt: "2020-01-01",
      returnNotes: "Faux retour",
      completedAt: "2020-01-01",
      completedById: actors.owner.id,
      completedByName: "Faux clôturant",
      modifications: [
        {
          entryId: "fake0000000001",
          at: "2020-01-01T00:00:00.000Z",
          actorId: actors.owner.id,
          actorName: "Faux",
          action: "accepted",
        },
      ],
      materiels: [
        {
          materielId: materials.ballon.id,
          materielName: "Nom usurpé",
          quantity: 2,
        },
      ],
      notes: "Demande emprunteur sonde",
    };
    const borrowerCreate = await ctx.createRecord(
      "materiel_loan",
      forgedPayload,
      actors.borrower.token,
    );
    const borrowerLoanId = borrowerCreate.json?.id as string;
    const createdItems = parseArray(borrowerCreate.json?.materiels);
    const createdModifications = parseArray(borrowerCreate.json?.modifications);
    const visible = JSON.stringify(borrowerCreate.json ?? {});
    check(
      failures,
      "emprunteur-actif-creation-champs-forces",
      (borrowerCreate.status === 200 || borrowerCreate.status === 201) &&
        typeof borrowerLoanId === "string" &&
        borrowerLoanId.length > 0 &&
        borrowerCreate.json?.status === "asked" &&
        borrowerCreate.json?.borrowerUser === actors.borrower.id &&
        borrowerCreate.json?.createdBy === actors.borrower.id &&
        borrowerCreate.json?.responsibleId === actors.borrower.id &&
        borrowerCreate.json?.responsibleName === actors.borrower.name &&
        borrowerCreate.json?.ownerName === team.name &&
        borrowerCreate.json?.eventId === "" &&
        borrowerCreate.json?.eventName === "" &&
        borrowerCreate.json?.returnedAt === "" &&
        borrowerCreate.json?.returnNotes === "" &&
        borrowerCreate.json?.expectedReturnDate === "" &&
        borrowerCreate.json?.completedAt === "" &&
        borrowerCreate.json?.completedById === "" &&
        borrowerCreate.json?.completedByName === "" &&
        createdModifications.length === 0 &&
        createdItems.length === 1 &&
        createdItems[0]?.materielId === materials.ballon.id &&
        createdItems[0]?.materielName === materials.ballon.name &&
        createdItems[0]?.quantity === 2 &&
        !visible.includes(actors.borrower.email),
      `création emprunteur → ${borrowerCreate.status}, ${JSON.stringify({
        status: borrowerCreate.json?.status,
        borrowerUser: borrowerCreate.json?.borrowerUser,
        responsibleName: borrowerCreate.json?.responsibleName,
        ownerName: borrowerCreate.json?.ownerName,
        eventId: borrowerCreate.json?.eventId,
        eventName: borrowerCreate.json?.eventName,
        returnedAt: borrowerCreate.json?.returnedAt,
        expectedReturnDate: borrowerCreate.json?.expectedReturnDate,
        completedAt: borrowerCreate.json?.completedAt,
        completedById: borrowerCreate.json?.completedById,
        modifications: createdModifications,
        items: createdItems,
      })}`,
    );
    const afterBorrowerCreate = await askedCount(actors.borrower.id);
    check(
      failures,
      "emprunteur-actif-creation-comptee",
      afterBorrowerCreate === beforeBorrowerCreate + 1,
      `asked du couple ${beforeBorrowerCreate}→${afterBorrowerCreate}`,
    );
    const persisted = await ctx.getRecord("materiel_loan", borrowerLoanId);
    const persistedItems = parseArray(persisted.json?.materiels);
    check(
      failures,
      "emprunteur-actif-persistance",
      persisted.status === 200 &&
        persisted.json?.borrowerUser === actors.borrower.id &&
        persisted.json?.responsibleName === actors.borrower.name &&
        persisted.json?.ownerName === team.name &&
        persistedItems[0]?.materielName === materials.ballon.name &&
        persistedItems[0]?.quantity === 2,
      `relu admin → ${persisted.status}, borrower=${persisted.json?.borrowerUser}, responsable="${persisted.json?.responsibleName}", item="${persistedItems[0]?.materielName}"`,
    );
    const borrowerReadOwn = await ctx.getRecord(
      "materiel_loan",
      borrowerLoanId,
      actors.borrower.token,
    );
    check(
      failures,
      "emprunteur-lecture-directe-refusee",
      borrowerReadOwn.status === 404,
      `GET direct par l'emprunteur → ${borrowerReadOwn.status} (attendu 404 : lecture par routes serveur)`,
    );

    // --- Validation du hook (400 sans création résiduelle) -------------------
    const validBorrowerPayload = {
      status: "asked",
      ownerId: team.id,
      startDate: day(2),
      endDate: day(4),
      materiels: [{ materielId: materials.ballon.id, quantity: 1 }],
      notes: "Validation sonde",
      eventId: "",
    };
    const refuseCases: Array<{
      tag: string;
      payload: Record<string, unknown>;
      messagePart?: string;
    }> = [
      {
        tag: "refus-eventId-400",
        payload: { ...validBorrowerPayload, eventId: event.id },
        messagePart: "événement",
      },
      {
        tag: "refus-date-invalide-400",
        payload: { ...validBorrowerPayload, startDate: "2099-02-30" },
        messagePart: "Date",
      },
      {
        tag: "refus-date-ordre-400",
        payload: {
          ...validBorrowerPayload,
          startDate: day(4),
          endDate: day(4),
        },
        messagePart: "postérieure",
      },
      {
        tag: "refus-materiel-inconnu-400",
        payload: {
          ...validBorrowerPayload,
          materiels: [{ materielId: "inconnu0000001", quantity: 1 }],
        },
        messagePart: "catalogue",
      },
      {
        tag: "refus-materiel-double-400",
        payload: {
          ...validBorrowerPayload,
          materiels: [
            { materielId: materials.ballon.id, quantity: 1 },
            { materielId: materials.ballon.id, quantity: 2 },
          ],
        },
        messagePart: "double",
      },
      {
        tag: "refus-quantite-zero-400",
        payload: {
          ...validBorrowerPayload,
          materiels: [{ materielId: materials.ballon.id, quantity: 0 }],
        },
        messagePart: "Quantité",
      },
      {
        tag: "refus-stock-depasse-400",
        payload: {
          ...validBorrowerPayload,
          materiels: [{ materielId: materials.tente.id, quantity: 4 }],
        },
        messagePart: materials.tente.name,
      },
      {
        tag: "refus-stock-exploitable-nul-400",
        payload: {
          ...validBorrowerPayload,
          materiels: [{ materielId: materials.casse.id, quantity: 1 }],
        },
        messagePart: materials.casse.name,
      },
      {
        tag: "refus-notes-trop-longues-400",
        payload: { ...validBorrowerPayload, notes: "x".repeat(501) },
        messagePart: "Note trop longue",
      },
    ];
    for (const refusal of refuseCases) {
      const before = await askedCount(actors.borrower.id);
      const res = await ctx.createRecord(
        "materiel_loan",
        refusal.payload,
        actors.borrower.token,
      );
      const after = await askedCount(actors.borrower.id);
      const message = errorMessage(res);
      check(
        failures,
        refusal.tag,
        res.status === 400 &&
          after === before &&
          (refusal.messagePart === undefined ||
            message.includes(refusal.messagePart)),
        `${refusal.tag} → ${res.status}, message="${message}", asked ${before}→${after}`,
      );
    }

    // --- Rollback après écriture ---------------------------------------------
    const beforeRollback = await askedCount(actors.borrower.id);
    const rollback = await ctx.createRecord(
      "materiel_loan",
      { ...validBorrowerPayload, notes: rollbackMarker },
      actors.borrower.token,
    );
    const afterRollback = await askedCount(actors.borrower.id);
    const rollbackCheck = await ctx.listRecords("materiel_loan", {
      filter: `ownerId = '${team.id}' && borrowerUser = '${actors.borrower.id}' && notes = '${rollbackMarker}'`,
      perPage: 10,
    });
    check(
      failures,
      "rollback-apres-ecriture-sans-effet",
      rollback.status === 400 &&
        afterRollback === beforeRollback &&
        ((rollbackCheck.json?.items ?? []) as any[]).length === 0,
      `création marquée rollback → ${rollback.status}, message="${errorMessage(rollback)}", asked ${beforeRollback}→${afterRollback}, résidu=${(rollbackCheck.json?.items ?? []).length}`,
    );

    // --- Plafond de 5 demandes asked simultanées -----------------------------
    let capOk = true;
    for (let i = 0; i < 4; i++) {
      const res = await ctx.createRecord(
        "materiel_loan",
        {
          ...validBorrowerPayload,
          notes: `Plafond sonde ${i}`,
        },
        actors.borrower.token,
      );
      if (res.status !== 200 && res.status !== 201) capOk = false;
    }
    const atCap = await askedCount(actors.borrower.id);
    const beyondCap = await ctx.createRecord(
      "materiel_loan",
      { ...validBorrowerPayload, notes: "Plafond dépassé" },
      actors.borrower.token,
    );
    const afterCap = await askedCount(actors.borrower.id);
    check(
      failures,
      "plafond-5-demandes-asked",
      capOk &&
        atCap === 5 &&
        beyondCap.status === 400 &&
        errorMessage(beyondCap).includes("Limite de 5") &&
        afterCap === 5,
      `montée au plafond=${capOk} (asked=${atCap}), 6e demande → ${beyondCap.status}, message="${errorMessage(beyondCap)}", asked=${afterCap}`,
    );

    // --- Écritures directes et lecture des deux collections ------------------
    const ownerListBorrowers = await ctx.listRecords("team_borrowers", {
      filter: `team = '${team.id}'`,
      token: actors.owner.token,
    });
    const outsiderListBorrowers = await ctx.listRecords("team_borrowers", {
      filter: `team = '${team.id}'`,
      token: actors.outsider.token,
    });
    const ownerDirectSettings = await ctx.createRecord(
      "team_borrower_settings",
      {
        team: team.id,
        token: `direct${suffix}`.padEnd(48, "0"),
        linkEnabled: true,
        allowBorrowerReturn: false,
      },
      actors.owner.token,
    );
    check(
      failures,
      "collections-hors-sync-lecture-owner-ecritures-nulles",
      ownerListBorrowers.status === 200 &&
        (ownerListBorrowers.json?.items ?? []).length >= 2 &&
        outsiderListBorrowers.status === 200 &&
        (outsiderListBorrowers.json?.items ?? []).length === 0 &&
        ownerDirectSettings.status === 403,
      `owner list=${ownerListBorrowers.status}/${(ownerListBorrowers.json?.items ?? []).length}, outsider list=${outsiderListBorrowers.status}/${(outsiderListBorrowers.json?.items ?? []).length}, écriture directe owner → ${ownerDirectSettings.status} (attendu 403 : règle null)`,
    );

    // --- Invariant membre ≠ emprunteur ---------------------------------------
    const memberLineAttempt = await ctx.createRecord(
      "team_borrowers",
      {
        team: team.id,
        user: actors.member.id,
        status: "active",
        source: "link",
      },
      adminToken,
    );
    check(
      failures,
      "invariant-ligne-membre-refusee",
      memberLineAttempt.status === 400 &&
        errorMessage(memberLineAttempt).includes(
          "Un membre de l'équipe ne peut pas être emprunteur.",
        ),
      `création ligne pour membre → ${memberLineAttempt.status}, message="${errorMessage(memberLineAttempt)}"`,
    );

    const outsiderLine = await ctx.createBorrowerLine({
      team: team.id,
      user: actors.outsider.id,
      status: "active",
      source: "link",
    });
    const outsiderLoan = await ctx.fixture("materiel_loan", {
      status: "asked",
      ownerId: team.id,
      ownerName: team.name,
      responsibleId: actors.outsider.id,
      responsibleName: actors.outsider.name,
      borrowerUser: actors.outsider.id,
      createdBy: actors.outsider.id,
      startDate: day(2),
      endDate: day(4),
      eventId: "",
      eventName: "",
      materiels: [
        {
          materielId: materials.ballon.id,
          materielName: materials.ballon.name,
          quantity: 1,
        },
      ],
      notes: "Pret outsider invariant",
      modifications: [],
      returnedAt: "",
      returnNotes: "",
      expectedReturnDate: "",
      completedAt: "",
      completedById: "",
      completedByName: "",
    });
    const promote = await ctx.request(
      `/api/collections/teams/records/${team.id}`,
      {
        method: "PATCH",
        token: adminToken,
        json: {
          members: [actors.owner.id, actors.member.id, actors.outsider.id],
        },
      },
    );
    const linesAfterPromote = await ctx.listRecords("team_borrowers", {
      filter: `team = '${team.id}' && user = '${actors.outsider.id}'`,
    });
    const outsiderLoanAfterPromote = await ctx.getRecord(
      "materiel_loan",
      outsiderLoan.id as string,
    );
    const memberLineAfterPromote = await ctx.createRecord(
      "team_borrowers",
      {
        team: team.id,
        user: actors.outsider.id,
        status: "active",
        source: "link",
      },
      adminToken,
    );
    check(
      failures,
      "invariant-promotion-membre-supprime-ligne-garde-prets",
      promote.status === 200 &&
        ((linesAfterPromote.json?.items ?? []) as any[]).length === 0 &&
        outsiderLoanAfterPromote.status === 200 &&
        memberLineAfterPromote.status === 400,
      `promotion → ${promote.status}, lignes=${(linesAfterPromote.json?.items ?? []).length} (attendu 0), prêt=${outsiderLoanAfterPromote.status}, recréation ligne membre → ${memberLineAfterPromote.status}`,
    );

    // La ligne révoquée existe déjà (fixture harnais) : relecture par filtre.
    const revokedLinesList = await ctx.listRecords("team_borrowers", {
      filter: `team = '${team.id}' && user = '${actors.revoked.id}'`,
    });
    const revokedLineId = (revokedLinesList.json?.items ?? [])[0]?.id as
      string | undefined;
    const updateToMember = revokedLineId
      ? await ctx.request(
          `/api/collections/team_borrowers/records/${revokedLineId}`,
          {
            method: "PATCH",
            token: adminToken,
            json: { user: actors.member.id },
          },
        )
      : null;
    const revokedAfterUpdateAttempt = revokedLineId
      ? await ctx.getRecord("team_borrowers", revokedLineId)
      : null;
    check(
      failures,
      "invariant-update-ligne-vers-membre-refusee",
      updateToMember !== null &&
        updateToMember.status === 400 &&
        revokedAfterUpdateAttempt?.status === 200 &&
        revokedAfterUpdateAttempt.json?.user === actors.revoked.id,
      `PATCH user→membre : ${updateToMember?.status ?? "?"}, message="${updateToMember ? errorMessage(updateToMember) : ""}", user après="${revokedAfterUpdateAttempt?.json?.user}"`,
    );

    const demote = await ctx.request(
      `/api/collections/teams/records/${team.id}`,
      {
        method: "PATCH",
        token: adminToken,
        json: { members: [actors.owner.id, actors.member.id] },
      },
    );
    const linesAfterDemote = await ctx.listRecords("team_borrowers", {
      filter: `team = '${team.id}' && user = '${actors.outsider.id}'`,
    });
    const outsiderLoanAfterDemote = await ctx.getRecord(
      "materiel_loan",
      outsiderLoan.id as string,
    );
    const outsiderLineAfterDemote = await ctx.createRecord(
      "team_borrowers",
      {
        team: team.id,
        user: actors.outsider.id,
        status: "active",
        source: "link",
      },
      adminToken,
    );
    check(
      failures,
      "invariant-retrait-membre-visiteur-prets-intacts",
      demote.status === 200 &&
        ((linesAfterDemote.json?.items ?? []) as any[]).length === 0 &&
        outsiderLoanAfterDemote.status === 200 &&
        (outsiderLineAfterDemote.status === 200 ||
          outsiderLineAfterDemote.status === 201),
      `rétrogradation → ${demote.status}, lignes=${(linesAfterDemote.json?.items ?? []).length} (attendu 0), prêt=${outsiderLoanAfterDemote.status}, re-création ligne visiteur → ${outsiderLineAfterDemote.status}`,
    );
    void outsiderLine;

    // --- Cascade suppression d'équipe ----------------------------------------
    const cascadeTeam = await ctx.createTeam({
      name: `Equipe cascade sonde ${suffix}`,
      owners: [actors.owner.id],
      members: [actors.owner.id],
    });
    await ctx.createBorrowerLine({
      team: cascadeTeam.id,
      user: actors.outsider.id,
      status: "active",
      source: "invitation",
      invitedBy: actors.owner.id,
    });
    await ctx.createBorrowerSettings({
      team: cascadeTeam.id,
      token: `cascade${suffix}tok`.padEnd(48, "x"),
      linkEnabled: true,
      allowBorrowerReturn: false,
    });
    const teamDelete = await ctx.deleteRecord("teams", cascadeTeam.id);
    const cascadeLines = await ctx.listRecords("team_borrowers", {
      filter: `team = '${cascadeTeam.id}'`,
    });
    const cascadeSettings = await ctx.listRecords("team_borrower_settings", {
      filter: `team = '${cascadeTeam.id}'`,
    });
    check(
      failures,
      "cascade-suppression-equipe",
      (teamDelete.status === 200 || teamDelete.status === 204) &&
        ((cascadeLines.json?.items ?? []) as any[]).length === 0 &&
        ((cascadeSettings.json?.items ?? []) as any[]).length === 0,
      `DELETE team → ${teamDelete.status}, lignes=${(cascadeLines.json?.items ?? []).length}, réglages=${(cascadeSettings.json?.items ?? []).length}`,
    );

    // --- Cascade suppression de compte ---------------------------------------
    const deletable = await ctx.createUser("deletable", {
      authenticate: false,
    });
    const inviteeA = await ctx.createUser("invitee-a", { authenticate: false });
    const inviteeB = await ctx.createUser("invitee-b", { authenticate: false });
    const deletableLine = await ctx.createBorrowerLine({
      team: team.id,
      user: deletable.id,
      status: "active",
      source: "invitation",
      invitedBy: actors.owner.id,
    });
    const inviteeALine = await ctx.createBorrowerLine({
      team: team.id,
      user: inviteeA.id,
      status: "active",
      source: "invitation",
      invitedBy: deletable.id,
    });
    const inviteeBLine = await ctx.createBorrowerLine({
      team: team.id,
      user: inviteeB.id,
      status: "revoked",
      source: "invitation",
      invitedBy: deletable.id,
      revokedAt: new Date().toISOString(),
      revokedBy: deletable.id,
    });
    const accountDelete = await ctx.deleteRecord("users", deletable.id);
    const deletableLinesAfter = await ctx.listRecords("team_borrowers", {
      filter: `team = '${team.id}' && user = '${deletable.id}'`,
    });
    const inviteeAAfter = await ctx.getRecord(
      "team_borrowers",
      inviteeALine.id as string,
    );
    const inviteeBAfter = await ctx.getRecord(
      "team_borrowers",
      inviteeBLine.id as string,
    );
    const deletableAfter = await ctx.getRecord("users", deletable.id);
    check(
      failures,
      "cascade-suppression-compte",
      (accountDelete.status === 200 || accountDelete.status === 204) &&
        deletableAfter.status === 404 &&
        ((deletableLinesAfter.json?.items ?? []) as any[]).length === 0 &&
        inviteeAAfter.status === 200 &&
        String(inviteeAAfter.json?.invitedBy ?? "") === "" &&
        inviteeBAfter.status === 200 &&
        String(inviteeBAfter.json?.invitedBy ?? "") === "" &&
        String(inviteeBAfter.json?.revokedBy ?? "") === "" &&
        String(inviteeBAfter.json?.revokedAt ?? "") !== "",
      `DELETE compte → ${accountDelete.status}, compte=${deletableAfter.status}, ligne supprimée restante=${(deletableLinesAfter.json?.items ?? []).length}, inviteeA.invitedBy="${inviteeAAfter.json?.invitedBy}", inviteeB.invitedBy="${inviteeBAfter.json?.invitedBy}", inviteeB.revokedBy="${inviteeBAfter.json?.revokedBy}", ligne deletable=${deletableLine.id}`,
    );
  } finally {
    await ctx.stop();
  }

  console.log(
    failures.length === 0
      ? "VERDICT global: ok — règles durcies, hook de création (forçage/validation/rollback/plafond), invariant, cascades"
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

/// <reference path="../pb_data/types.d.ts" />

// ==============================================================================
// Route custom : POST /api/enka/invite-to-team
//
// Invitation par userId ou par email a une equipe. Owner-only : la regle
// update de `teams` reserve la gestion des membres aux owners, la route
// verifie donc l'acteur avant d'ecrire (son save passe par $app.save, qui
// contourne les regles API).
//
// Pour chaque userId :
//   - resolution du compte et de son email cote serveur (emailVisibility=false
//     rend l'email des autres utilisateurs illisible cote client)
//   - role "member" (defaut) : ajout dans members[]
//   - role "owner" : ajout dans members[] ET owners[]
// Pour chaque email :
//   - Si l'utilisateur existe dans PB → meme traitement que ci-dessus
//   - Si l'utilisateur n'existe pas → email d'invitation avec lien creation de
//     compte ; le role ne peut pas etre applique sans compte, l'invitation
//     reste member par defaut (pas d'owner avant creation du compte)
//   - Si deja membre → skip (pas de promotion : utiliser updateTeam/owners)
//
// Body : {
//   teamId: string,
//   userIds?: string[],
//   emails?: string[],
//   role?: "owner" | "member"   // defaut "member"
// }
//
// Reponse : {
//   success: true,
//   results: [{ userId?: string, email?: string, ok: boolean, action: "added"|"invited"|"already_member"|"skipped", error?: string }]
// }
// ==============================================================================

routerAdd(
  "POST",
  "/api/enka/invite-to-team",
  function (e) {
    // --- Auth check ---
    if (!e.auth) {
      throw new UnauthorizedError("Authentification requise");
    }

    // --- Lire le body ---
    var body = e.requestInfo().body;
    if (!body) {
      throw new BadRequestError("Body requis");
    }

    var teamId = body.teamId || "";
    var userIds = Array.isArray(body.userIds) ? body.userIds : [];
    var emails = Array.isArray(body.emails) ? body.emails : [];
    var role = body.role || "member";

    // --- Validation ---
    if (!teamId) {
      throw new BadRequestError("teamId requis");
    }

    if (!userIds.length && !emails.length) {
      throw new BadRequestError("Au moins un userId ou un email requis");
    }

    if (role !== "owner" && role !== "member") {
      throw new BadRequestError('role doit etre "owner" ou "member"');
    }

    // --- Verifier que la team existe ---
    var team;
    try {
      team = $app.findRecordById("teams", teamId);
    } catch (err) {
      throw new NotFoundError("Equipe introuvable");
    }

    // Owner-only : members reste le grant de visibilite, owners l'autorite.
    var currentOwners = team.getStringSlice("owners") || [];
    var currentMembers = team.getStringSlice("members") || [];
    var inviterId = e.auth.id;

    if (currentOwners.indexOf(inviterId) === -1) {
      throw new ForbiddenError(
        "Seuls les owners de cette equipe peuvent inviter",
      );
    }

    var inviterName =
      e.auth.getString("name") || e.auth.getString("email") || "Quelqu'un";
    var teamName = team.getString("name") || "Equipe";
    var teamDescription = team.getString("description") || "";

    // --- Charger les modules (DOIT etre DANS le handler) ---
    var mailer = require(__hooks + "/lib/mailer.js");
    var emailTemplates = require(__hooks + "/lib/email-templates.js");

    // Verifier la config SMTP via le mailer (throw si pas configuré)
    mailer.getSenderAddress();

    // --- Traiter chaque userId : resolution + collecte ---
    var results = [];
    var addedUserIds = [];

    var uniqueUserIds = [];
    for (var u = 0; u < userIds.length; u++) {
      var candidateId = String(userIds[u] || "").trim();
      if (candidateId && uniqueUserIds.indexOf(candidateId) === -1) {
        uniqueUserIds.push(candidateId);
      }
    }

    for (var v = 0; v < uniqueUserIds.length; v++) {
      var targetUserId = uniqueUserIds[v];
      var targetUser = null;
      try {
        targetUser = $app.findRecordById("users", targetUserId);
      } catch (err) {
        // userId inconnu (compte supprime, residu de donnees)
      }

      if (!targetUser) {
        results.push({
          userId: targetUserId,
          ok: false,
          action: "skipped",
          error: "Utilisateur introuvable",
        });
        continue;
      }

      var targetEmail = targetUser.getString("email") || "";
      if (!targetEmail) {
        results.push({
          userId: targetUserId,
          ok: false,
          action: "skipped",
          error: "Utilisateur sans email",
        });
        continue;
      }

      if (currentMembers.indexOf(targetUserId) !== -1) {
        results.push({
          userId: targetUserId,
          email: targetEmail,
          ok: true,
          action: "already_member",
        });
      } else {
        addedUserIds.push(targetUserId);
        results.push({
          userId: targetUserId,
          email: targetEmail,
          ok: true,
          action: "added",
        });
      }
    }

    // --- Traiter chaque email : lookup + collecte ---
    for (var i = 0; i < emails.length; i++) {
      var email = (emails[i] || "").trim().toLowerCase();
      if (!email) {
        results.push({
          email: email,
          ok: false,
          action: "skipped",
          error: "Email vide",
        });
        continue;
      }

      // Chercher un user PB avec cet email
      var existingUser = null;
      try {
        existingUser = $app.findFirstRecordByFilter(
          "users",
          "email = {:email}",
          { email: email },
        );
      } catch (err) {
        // User non trouve → pas de compte
      }

      if (existingUser) {
        var userId = existingUser.id;
        if (
          currentMembers.indexOf(userId) !== -1 ||
          addedUserIds.indexOf(userId) !== -1
        ) {
          results.push({ email: email, ok: true, action: "already_member" });
        } else {
          addedUserIds.push(userId);
          results.push({ email: email, ok: true, action: "added" });
        }
      } else {
        // Pas de compte : invitation member par defaut, le role owner ne
        // peut pas etre stocke avant la creation du compte.
        results.push({ email: email, ok: true, action: "invited" });
      }
    }

    // --- Mise a jour atomique de la team ---
    if (addedUserIds.length > 0) {
      var updatedMembers = currentMembers.concat(addedUserIds);

      team.set("members", updatedMembers);
      if (role === "owner") {
        // owners ⊆ members garanti par l'ajout prealable dans members
        team.set("owners", currentOwners.concat(addedUserIds));
      }
      $app.save(team);

      $app
        .logger()
        .info(
          "Members added to team",
          "count",
          String(addedUserIds.length),
          "teamId",
          teamId,
          "teamName",
          teamName,
          "role",
          role,
        );
    }

    // --- Envoyer les emails via le mailer agnostique ---
    var emailsToSend = [];

    for (var k = 0; k < results.length; k++) {
      var result = results[k];
      if (
        !result.ok ||
        result.action === "already_member" ||
        result.action === "skipped"
      ) {
        continue;
      }

      var hasAccount = result.action === "added";

      var html = emailTemplates.buildTeamInvitationEmail(
        inviterName,
        teamName,
        teamDescription,
        hasAccount,
      );

      var subject;
      if (hasAccount) {
        subject = inviterName + " vous a ajoute a l'equipe : " + teamName;
      } else {
        subject =
          inviterName + " vous invite a rejoindre l'equipe : " + teamName;
      }

      emailsToSend.push({ to: result.email, subject: subject, html: html });
    }

    // Envoi batch via le mailer
    var sendResults = mailer.sendBatch(emailsToSend, "invite-to-team");

    // Mettre a jour les results avec les erreurs d'envoi
    var sendIdx = 0;
    for (var m = 0; m < results.length; m++) {
      if (
        results[m].ok &&
        results[m].action !== "already_member" &&
        results[m].action !== "skipped"
      ) {
        if (sendIdx < sendResults.length && !sendResults[sendIdx].ok) {
          results[m].ok = false;
          results[m].error = sendResults[sendIdx].error;
        }
        sendIdx++;
      }
    }

    // --- Reponse ---
    return e.json(200, { success: true, results: results });
  },
  $apis.requireAuth(),
);

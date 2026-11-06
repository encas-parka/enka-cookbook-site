/// <reference path="../pb_data/types.d.ts" />

// ==============================================================================
// Route custom : POST /api/enka/leave-team
//
// Un membre quitte une equipe. Obligatoire cote serveur : updateRule est
// owner-only, donc un membre non-owner ne peut pas se retirer de `members`
// via l'API REST (partiel ou non). La route ecrit avec $app.save, qui
// contourne les regles API, mais la garde `teams-owners-guard.pb.js` valide
// ensuite l'etat (owners ⊆ members, au moins un owner).
//
// Body : { teamId: string }
// Reponse : { success: true, teamId: string }
//
// Logique :
//   1. auth requise (middleware) ;
//   2. equipe introuvable -> 404 ;
//   3. auth.id absent de members -> 403 ;
//   4. dernier owner -> 400 : pas d'auto-promotion, il faut designer un
//      autre owner (update ou invite en owner) avant de partir ;
//   5. retrait de auth.id de owners puis de members, un seul save.
//
// Effets : teams-resync-events.pb.js detecte le retrait dans members et
// envoie `team_left` au topic user_<id> (canal existant, pas de nouveau).
// ==============================================================================

routerAdd(
  "POST",
  "/api/enka/leave-team",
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

    var teamId = body.teamId ? String(body.teamId).trim() : "";
    if (!teamId) {
      throw new BadRequestError("teamId requis");
    }

    // --- Verifier que l'equipe existe ---
    var team;
    try {
      team = $app.findRecordById("teams", teamId);
    } catch (err) {
      throw new NotFoundError("Equipe introuvable");
    }

    var userId = e.auth.id;
    var members = team.getStringSlice("members") || [];

    if (members.indexOf(userId) === -1) {
      throw new ForbiddenError("Vous n'etes pas membre de cette equipe");
    }

    var owners = team.getStringSlice("owners") || [];
    var isOwner = owners.indexOf(userId) !== -1;

    if (isOwner && owners.length === 1) {
      throw new BadRequestError(
        "Vous etes le dernier owner : designez un autre owner avant de quitter l'equipe.",
      );
    }

    // Retrait de owners puis de members (owners ⊆ members a tout instant).
    var updatedOwners = [];
    for (var i = 0; i < owners.length; i++) {
      if (owners[i] !== userId) {
        updatedOwners.push(owners[i]);
      }
    }

    var updatedMembers = [];
    for (var j = 0; j < members.length; j++) {
      if (members[j] !== userId) {
        updatedMembers.push(members[j]);
      }
    }

    team.set("owners", updatedOwners);
    team.set("members", updatedMembers);
    $app.save(team);

    $app
      .logger()
      .info(
        "User left team",
        "teamId",
        teamId,
        "userId",
        userId,
        "wasOwner",
        String(isOwner),
        "remainingMembers",
        String(updatedMembers.length),
      );

    return e.json(200, { success: true, teamId: teamId });
  },
  $apis.requireAuth(),
);

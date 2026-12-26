/**
 * Route `POST /api/enka/borrower-join` — logique pure, sans accès à `$app`.
 *
 * Adhésion d'un compte authentifié comme Emprunteur d'équipe par le Lien
 * emprunteur (jeton secret de l'équipe). Le handler
 * (`borrower-join.pb.js`) résout le jeton, relit l'équipe et la ligne
 * `team_borrowers` fraîches dans sa transaction, puis délègue ici :
 *   - `invalid_token` : jeton absent ou ne résolvant aucune ligne de réglages
 *     (équipe introuvable comprise) — aucune fuite de `teamId`/`teamName` ;
 *   - `link_disabled` : le jeton résout l'équipe mais `linkEnabled` est faux
 *     (aucune écriture) ;
 *   - `already_member` : appelant membre ou owner de l'équipe (aucune ligne —
 *     l'invariant membre ≠ emprunteur d'équipe interdit la ligne) ;
 *   - `revoked` : ligne existante révoquée (aucune réactivation par le lien) ;
 *   - `already_borrower` : ligne existante active (idempotent) ;
 *   - `joined` : création `status: "active"`, `source: "link"`.
 *
 * Le jeton fait foi pour l'équipe : une fois résolu, `teamId`/`teamName`
 * sont présents dans la réponse pour toutes les issues sauf `invalid_token`.
 * Une collision d'unicité sur l'index `(team, user)` est rattrapée par le
 * handler (relecture fraîche de la ligne, issue idempotente de l'existant —
 * jamais une 400 d'unicité exposée). Les notifications aux responsables
 * partiront après le commit de la transaction, hors de cette lib.
 *
 * Chargé par `require(__hooks + "/lib/borrower-join.js")` DANS le handler :
 * les handlers JSVM sont sérialisés puis rejoués isolément. Sans état mutable.
 * Style local `var`/function conservé par cohérence (goja accepte l'ES2020).
 */

function teamIdOf(team) {
  return team && typeof team.id === "string" ? team.id : "";
}

function isTeamMember(team, userId) {
  if (!team || !userId) return false;
  var lists = [team.members, team.owners];
  for (var l = 0; l < lists.length; l++) {
    var list = Array.isArray(lists[l]) ? lists[l] : [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] === userId) return true;
    }
  }
  return false;
}

function makeDecision(result, action, teamId, teamName, fields) {
  return {
    result: result,
    action: action,
    teamId: teamId || "",
    teamName: typeof teamName === "string" ? teamName : "",
    fields: fields || null,
  };
}

/**
 * Décision d'adhésion par lien emprunteur.
 *
 * @param {object} facts
 * @param {{id?: string}} [facts.auth] compte de session
 * @param {*} [facts.token] jeton soumis
 * @param {{linkEnabled?: boolean}|null} [facts.settings] réglages résolus par
 *   le jeton (null si le jeton ne résout rien)
 * @param {{id?: string, name?: string, members?: string[],
 *   owners?: string[]}|null} [facts.team] équipe résolue par les réglages
 * @param {string} [facts.existingStatus] statut de la ligne `team_borrowers`
 *   du couple (équipe, appelant) : `"active"`, `"revoked"` ou vide
 * @returns {{result: string, action: "none"|"create", teamId: string,
 *   teamName: string, fields: Object|null}}
 */
function decideBorrowerJoin(facts) {
  var input = facts || {};
  var userId =
    input.auth && typeof input.auth.id === "string" ? input.auth.id : "";
  var token = typeof input.token === "string" ? input.token : "";
  var settings =
    input.settings && typeof input.settings === "object"
      ? input.settings
      : null;
  var team = input.team && typeof input.team === "object" ? input.team : null;
  var teamId = teamIdOf(team);

  if (!userId || !token || !settings || !teamId) {
    return makeDecision("invalid_token", "none", "", "");
  }

  var teamName = typeof team.name === "string" ? team.name : "";
  if (settings.linkEnabled !== true) {
    return makeDecision("link_disabled", "none", teamId, teamName);
  }
  if (isTeamMember(team, userId)) {
    return makeDecision("already_member", "none", teamId, teamName);
  }

  var existingStatus =
    typeof input.existingStatus === "string" ? input.existingStatus : "";
  if (existingStatus === "revoked") {
    return makeDecision("revoked", "none", teamId, teamName);
  }
  if (existingStatus !== "") {
    return makeDecision("already_borrower", "none", teamId, teamName);
  }

  return makeDecision("joined", "create", teamId, teamName, {
    team: teamId,
    user: userId,
    status: "active",
    source: "link",
  });
}

/**
 * Forme exacte de la réponse 200 : `teamId`/`teamName` absents pour
 * `invalid_token`, présents dès que le jeton résout une équipe.
 *
 * @param {{result?: string, teamId?: string, teamName?: string}} decision
 * @returns {{result: string, teamId?: string, teamName?: string}}
 */
function buildJoinResponse(decision) {
  var d = decision && typeof decision === "object" ? decision : {};
  var result = typeof d.result === "string" ? d.result : "invalid_token";
  if (result === "invalid_token") {
    return { result: "invalid_token" };
  }
  return {
    result: result,
    teamId: typeof d.teamId === "string" ? d.teamId : "",
    teamName: typeof d.teamName === "string" ? d.teamName : "",
  };
}

/**
 * Reconnaît une violation d'index unique (format PocketBase
 * `validation_not_unique` / « Value must be unique »). Le handler rattrape
 * cette collision par relecture de la ligne existante ; toute autre erreur de
 * sauvegarde est propagée telle quelle.
 *
 * @param {*} err
 * @returns {boolean}
 */
function isUniqueViolation(err) {
  var text = "";
  try {
    text = String(err || "");
    if (err && err.message) text += " " + String(err.message);
    if (err && err.value && err.value.message) {
      text += " " + String(err.value.message);
    }
  } catch (ignored) {
    return false;
  }
  return (
    text.indexOf("validation_not_unique") !== -1 ||
    text.indexOf("must be unique") !== -1 ||
    text.indexOf("UNIQUE constraint failed") !== -1
  );
}

// CommonJS export
module.exports = {
  isTeamMember: isTeamMember,
  decideBorrowerJoin: decideBorrowerJoin,
  buildJoinResponse: buildJoinResponse,
  isUniqueViolation: isUniqueViolation,
};

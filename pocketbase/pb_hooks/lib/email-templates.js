/**
 * Templates d'emails PocketBase — modules partagés pour les hooks JSVM.
 *
 * Chaque fonction exportée DOIT être appelée depuis l'intérieur d'un handler
 * (hook ou route), car les handlers JSVM sont isolés dans leur propre scope
 * (cf. docs PocketBase "Caveats and limitations").
 *
 * @usage (depuis un handler .pb.js) :
 *   var emailTemplates = require(__hooks + "/lib/email-templates.js");
 *   var html = emailTemplates.buildInvitationEmail(...);
 */

/**
 * Base URL publique de l'app pour les liens des emails.
 * ENKA_BASE_URL doit etre definie dans l'environnement du serveur PocketBase —
 * sans elle, les liens emails pointent silencieusement vers la prod.
 * Le fallback logge une ERREUR a chaque build d'email : volontairement bruyant,
 * pour que la variable manquante saute aux yeux dans les logs au deploiement.
 * @returns {string} base URL sans slash final
 */
function getBaseUrl() {
  var baseUrl = $os.getenv("ENKA_BASE_URL");
  if (!baseUrl) {
    $app
      .logger()
      .error(
        "ENKA_BASE_URL manquante: fallback https://enka-cookbook.app utilise pour les liens email. " +
          "Definir ENKA_BASE_URL a l'URL publique de l'app dans l'env du serveur PocketBase.",
      );
    return "https://enka-cookbook.app";
  }
  return baseUrl;
}

/**
 * Construit le HTML pour le template "invitation_to_event".
 *
 * @param {string} inviterName - Nom de la personne qui invite
 * @param {string} eventName - Titre de l'événement
 * @param {string} eventDescription - Description (optionnelle, peut etre "")
 * @param {string} dateStart - Date de debut
 * @param {string} dateEnd - Date de fin (si differente du debut)
 * @param {string} shareLinkId - ID du share_link
 * @returns {string} HTML complet de l'email
 */
function buildInvitationEmail(
  inviterName,
  eventName,
  eventDescription,
  dateStart,
  dateEnd,
  shareLinkId,
) {
  var descriptionHtml = "";
  if (eventDescription) {
    descriptionHtml =
      '<p style="color:#555;font-size:15px;margin:16px 0;">' +
      escapeHtml(eventDescription) +
      "</p>";
  }

  var datesHtml = "";
  if (dateEnd && dateEnd !== dateStart) {
    datesHtml =
      '<p style="color:#555;font-size:15px;margin:12px 0;">' +
      "<strong>Du </strong>" +
      escapeHtml(dateStart) +
      " <strong>au</strong> " +
      escapeHtml(dateEnd) +
      "</p>";
  } else {
    datesHtml =
      '<p style="color:#555;font-size:15px;margin:12px 0;">' +
      "<strong>Le </strong>" +
      escapeHtml(dateStart) +
      "</p>";
  }

  var baseUrl = getBaseUrl();
  var joinUrl = baseUrl + "/join/" + shareLinkId;

  var html =
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;padding:24px;">' +
    '<h2 style="color:#2d3748;margin-bottom:8px;">' +
    escapeHtml(inviterName) +
    " vous invite à l'événement :</h2>" +
    '<h1 style="color:#1a365d;font-size:24px;margin-top:0;">' +
    escapeHtml(eventName) +
    "</h1>" +
    datesHtml +
    descriptionHtml +
    '<div style="margin:32px 0;">' +
    '<a href="' +
    joinUrl +
    '" style="background-color:#4299e1;color:white;padding:14px 32px;text-decoration:none;border-radius:6px;font-size:16px;">' +
    "Voir l'événement</a>" +
    "</div>" +
    '<p style="color:#a0aec0;font-size:13px;margin-top:32px;">' +
    "Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br/>" +
    '<a href="' +
    joinUrl +
    '" style="color:#4299e1;">' +
    joinUrl +
    "</a>" +
    "</p>" +
    "</div>";

  return html;
}

/**
 * Construit le HTML pour le template "invitation_to_team".
 *
 * Deux variantes :
 *   - Si hasAccount=true : "Vous avez été ajouté à l'équipe X"
 *   - Si hasAccount=false : "Créez un compte pour rejoindre l'équipe X"
 *
 * @param {string} inviterName - Nom de la personne qui invite
 * @param {string} teamName - Nom de l'équipe
 * @param {string} teamDescription - Description (optionnelle, peut etre "")
 * @param {boolean} hasAccount - Si le destinataire a déjà un compte
 * @returns {string} HTML complet de l'email
 */
function buildTeamInvitationEmail(
  inviterName,
  teamName,
  teamDescription,
  hasAccount,
) {
  var descriptionHtml = "";
  if (teamDescription) {
    descriptionHtml =
      '<p style="color:#555;font-size:15px;margin:16px 0;">' +
      escapeHtml(teamDescription) +
      "</p>";
  }

  var baseUrl = getBaseUrl();

  var heading, bodyText, ctaText, ctaUrl;

  if (hasAccount) {
    heading =
      escapeHtml(inviterName) + " vous a ajout\u00e9 \u00e0 l'\u00e9quipe :";
    bodyText =
      '<p style="color:#555;font-size:15px;margin:16px 0;">' +
      "Vous faites maintenant partie de cette \u00e9quipe. Connectez-vous pour voir les \u00e9v\u00e9nements et documents partag\u00e9s." +
      "</p>";
    ctaText = "Voir mes \u00e9quipes";
    ctaUrl = baseUrl + "/dashboard";
  } else {
    heading =
      escapeHtml(inviterName) + " vous invite \u00e0 rejoindre l'\u00e9quipe :";
    bodyText =
      '<p style="color:#555;font-size:15px;margin:16px 0;">' +
      "Pour rejoindre cette \u00e9quipe, vous devez cr\u00e9er un compte enka-cookbook. " +
      "C'est gratuit et rapide !" +
      "</p>";
    ctaText = "Cr\u00e9er mon compte";
    ctaUrl = baseUrl + "/register";
  }

  var html =
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;padding:24px;">' +
    '<h2 style="color:#2d3748;margin-bottom:8px;">' +
    heading +
    "</h2>" +
    '<h1 style="color:#1a365d;font-size:24px;margin-top:0;">' +
    escapeHtml(teamName) +
    "</h1>" +
    descriptionHtml +
    bodyText +
    '<div style="margin:32px 0;">' +
    '<a href="' +
    ctaUrl +
    '" style="background-color:#4299e1;color:white;padding:14px 32px;text-decoration:none;border-radius:6px;font-size:16px;">' +
    ctaText +
    "</a>" +
    "</div>" +
    '<p style="color:#a0aec0;font-size:13px;margin-top:32px;">' +
    "Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br/>" +
    '<a href="' +
    ctaUrl +
    '" style="color:#4299e1;">' +
    ctaUrl +
    "</a>" +
    "</p>" +
    "</div>";

  return html;
}

/**
 * Echappe les caracteres HTML speciaux pour eviter les injections.
 */
function escapeHtml(str) {
  if (typeof str !== "string") str = String(str || "");
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Jour d'un evenement au format lisible `JJ/MM/AAAA` depuis une date
 * PocketBase (`YYYY-MM-DD HH:mm:ss.SSSZ`) ou une saisie `YYYY-MM-DD`.
 * Chaine vide si illisible.
 */
function formatContactEventDate(value) {
  var match = /^(\d{4})-(\d{2})-(\d{2})/.exec(
    String(value === undefined || value === null ? "" : value).trim(),
  );
  if (!match) return "";
  return match[3] + "/" + match[2] + "/" + match[1];
}

/**
 * Construit le sujet et le HTML de la notification d'une nouvelle demande de
 * contact recue sur une page publique d'equipe (envoyee aux destinataires de
 * l'equipe). Toutes les donnees du visiteur sont echappees ; le lien mene a
 * l'espace de reponse du tableau de bord.
 *
 * `options.baseUrl` est requis (sans slash final) : l'appelant verifie la
 * configuration publique avant d'appeler (echec ferme cote route).
 *
 * @param {Object} options
 * @param {string} options.teamName
 * @param {string} options.senderName
 * @param {string} options.senderEmail
 * @param {string} options.message
 * @param {string} [options.requestType] `event` | `other` (defaut effectif `other`)
 * @param {string} [options.eventDate] date de l'evenement (`YYYY-MM-DD` ou date PocketBase)
 * @param {number} [options.eventCovers] nombre de couverts (> 0 seulement)
 * @param {string} [options.eventLocation] lieu de l'evenement
 * @param {string} options.teamId
 * @param {string} options.requestId
 * @param {string} options.baseUrl
 * @returns {{ subject: string, html: string }}
 */
function buildContactRequestEmail(options) {
  var opts = options || {};
  var baseUrl = String(opts.baseUrl || "").replace(/\/+$/, "");
  if (!baseUrl) {
    throw new Error("buildContactRequestEmail: options.baseUrl est requis");
  }
  var teamName = String(opts.teamName || "").trim();
  var senderName = String(opts.senderName || "").trim();
  var senderEmail = String(opts.senderEmail || "").trim();
  var message = String(opts.message || "").trim();
  var isEvent = String(opts.requestType || "").trim() === "event";
  var eventDate = isEvent ? formatContactEventDate(opts.eventDate) : "";
  var eventCovers = isEvent ? Number(opts.eventCovers) : 0;
  var coversValid =
    Number.isFinite(eventCovers) && eventCovers > 0
      ? Math.floor(eventCovers)
      : 0;
  var eventLocation = isEvent ? String(opts.eventLocation || "").trim() : "";
  var teamId = String(opts.teamId || "");
  var requestId = String(opts.requestId || "");

  var requestUrl =
    baseUrl +
    "/dashboard/teams/" +
    encodeURIComponent(teamId) +
    "/contact/" +
    encodeURIComponent(requestId);
  var subjectTeamName = teamName.replace(/[\r\n]+/g, " ").trim();
  var subject = subjectTeamName
    ? "Nouvelle demande de contact — " + subjectTeamName
    : "Nouvelle demande de contact";

  var messageHtml = escapeHtml(message).replace(/\n/g, "<br>");
  var teamLine = teamName
    ? '<p style="color:#555;font-size:15px;margin:0 0 16px;">Équipe : <strong>' +
      escapeHtml(teamName) +
      "</strong></p>"
    : "";
  var typeLine =
    '<p style="color:#555;font-size:15px;margin:0 0 8px;">Type : <strong>' +
    escapeHtml(isEvent ? "Proposition d'événement" : "Autre demande") +
    "</strong></p>";
  var eventDetails = [];
  if (eventDate) {
    eventDetails.push(
      "Date de l'événement : <strong>" + escapeHtml(eventDate) + "</strong>",
    );
  }
  if (coversValid > 0) {
    eventDetails.push(
      "Couverts : <strong>" + escapeHtml(String(coversValid)) + "</strong>",
    );
  }
  if (eventLocation) {
    eventDetails.push(
      "Lieu : <strong>" + escapeHtml(eventLocation) + "</strong>",
    );
  }
  var eventLines = eventDetails.length
    ? '<p style="color:#555;font-size:15px;margin:0 0 8px;">' +
      eventDetails.join(" · ") +
      "</p>"
    : "";

  var html =
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;padding:24px;">' +
    '<h1 style="color:#1a365d;font-size:24px;margin-top:0;">Nouvelle demande de contact</h1>' +
    teamLine +
    typeLine +
    eventLines +
    '<p style="color:#555;font-size:15px;margin:0 0 8px;">' +
    "De : <strong>" +
    escapeHtml(senderName) +
    "</strong> (" +
    escapeHtml(senderEmail) +
    ")" +
    "</p>" +
    '<div style="background-color:#f8f2eb;border-left:4px solid #b81742;padding:12px 16px;margin:16px 0;">' +
    '<p style="color:#1f1a17;font-size:15px;margin:0;">' +
    messageHtml +
    "</p>" +
    "</div>" +
    '<div style="margin:32px 0;">' +
    '<a href="' +
    requestUrl +
    '" style="background-color:#8e123b;color:white;padding:14px 32px;text-decoration:none;border-radius:6px;font-size:16px;">' +
    "Voir la demande" +
    "</a>" +
    "</div>" +
    '<p style="color:#555;font-size:15px;margin:16px 0;">' +
    "Vous pouvez répondre depuis le tableau de bord : le visiteur recevra votre réponse par email." +
    "</p>" +
    '<p style="color:#a0aec0;font-size:13px;margin-top:32px;">' +
    "Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br/>" +
    '<a href="' +
    requestUrl +
    '" style="color:#4299e1;">' +
    requestUrl +
    "</a>" +
    "</p>" +
    "</div>";

  return { subject: subject, html: html };
}

/**
 * Construit le sujet et le HTML de la reponse d'une equipe a une demande de
 * contact (envoyee au visiteur). Toutes les donnees sont echappees ; le
 * sujet reprend « Re : votre demande à {teamName} ».
 *
 * `options.includeContactEmail` ajoute l'adresse de l'equipe dans le corps
 * (repli quand l'en-tete Reply-To n'est pas transmis par le relais SMTP) ;
 * par defaut l'adresse vit dans l'en-tete Reply-To seulement.
 *
 * @param {Object} options
 * @param {string} options.teamName
 * @param {string} options.senderName
 * @param {string} options.body
 * @param {string} [options.contactEmail]
 * @param {boolean} [options.includeContactEmail]
 * @returns {{ subject: string, html: string }}
 */
function buildContactReplyEmail(options) {
  var opts = options || {};
  var teamName = String(opts.teamName || "").trim();
  var senderName = String(opts.senderName || "").trim();
  var body = String(opts.body || "")
    .replace(/\r\n?/g, "\n")
    .trim();
  var contactEmail = String(opts.contactEmail || "").trim();
  var includeContactEmail = opts.includeContactEmail === true;

  var subjectTeamName = teamName.replace(/[\r\n]+/g, " ").trim();
  var subject = subjectTeamName
    ? "Re : votre demande à " + subjectTeamName
    : "Re : votre demande";

  var bodyHtml = escapeHtml(body).replace(/\n/g, "<br>");
  var greeting = senderName
    ? '<p style="color:#555;font-size:15px;margin:0 0 16px;">Bonjour ' +
      escapeHtml(senderName) +
      ",</p>"
    : "";
  var teamHeading = teamName
    ? "Réponse de l'équipe " + escapeHtml(teamName)
    : "Réponse de l'équipe";
  var contactLine =
    includeContactEmail && contactEmail
      ? '<p style="color:#555;font-size:15px;margin:16px 0;">Pour répondre directement à l&#39;équipe : ' +
        '<a href="mailto:' +
        escapeHtml(contactEmail) +
        '">' +
        escapeHtml(contactEmail) +
        "</a></p>"
      : "";

  var html =
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;padding:24px;">' +
    '<h1 style="color:#1a365d;font-size:24px;margin-top:0;">' +
    teamHeading +
    "</h1>" +
    greeting +
    '<div style="background-color:#f8f2eb;border-left:4px solid #b81742;padding:12px 16px;margin:16px 0;">' +
    '<p style="color:#1f1a17;font-size:15px;margin:0;">' +
    bodyHtml +
    "</p>" +
    "</div>" +
    contactLine +
    '<p style="color:#a0aec0;font-size:13px;margin-top:32px;">' +
    "Vous recevez cette réponse car vous avez envoyé une demande de contact" +
    (teamName ? " à l'équipe " + escapeHtml(teamName) : "") +
    " depuis sa page publique." +
    "</p>" +
    "</div>";

  return { subject: subject, html: html };
}

// CommonJS export
module.exports = {
  getBaseUrl: getBaseUrl,
  buildInvitationEmail: buildInvitationEmail,
  buildTeamInvitationEmail: buildTeamInvitationEmail,
  buildContactRequestEmail: buildContactRequestEmail,
  formatContactEventDate: formatContactEventDate,
  buildContactReplyEmail: buildContactReplyEmail,
  escapeHtml: escapeHtml,
};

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
 * Objet d'email de contact, construit a partir de l'equipe, du type de
 * demande et de l'objet saisi par le visiteur :
 *   - `<equipe> - contact : <objet>` ou `<equipe> - proposition : <objet>`
 *     quand `requestType === "event"` ; `<type> : <objet>` si l'equipe n'a
 *     pas de nom ;
 *   - nom d'equipe borne a `TEAM_SUBJECT_MAX` (30) caracteres, avec un point
 *     de suspension en 30e position ;
 *   - objet vide -> chaine vide (l'appelant garde son repli historique).
 */
var TEAM_SUBJECT_MAX = 30;

/**
 * @param {Object} options
 * @param {string} [options.teamName]
 * @param {string} [options.requestType] `event` | `other`
 * @param {string} [options.subject]
 * @returns {string}
 */
function buildContactSubject(options) {
  var opts = options || {};
  var subject = subjectLabel(opts.subject);
  if (!subject) return "";
  var teamName = subjectLabel(opts.teamName);
  if (teamName.length > TEAM_SUBJECT_MAX) {
    teamName = teamName.slice(0, TEAM_SUBJECT_MAX - 1).trimEnd() + "\u2026";
  }
  var kind =
    String(opts.requestType || "").trim() === "event"
      ? "proposition"
      : "contact";
  return (teamName ? teamName + " - " : "") + kind + " : " + subject;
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
 * @param {string} [options.subject] objet saisi par le visiteur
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
  var subjectText = subjectLabel(opts.subject);

  var requestUrl =
    baseUrl +
    "/dashboard/teams/" +
    encodeURIComponent(teamId) +
    "/contact/" +
    encodeURIComponent(requestId);
  var subjectTeamName = teamName.replace(/[\r\n]+/g, " ").trim();
  var builtSubject = buildContactSubject({
    teamName: teamName,
    requestType: opts.requestType,
    subject: subjectText,
  });
  var subject =
    builtSubject ||
    (subjectTeamName
      ? "Nouvelle demande de contact — " + subjectTeamName
      : "Nouvelle demande de contact");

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
  var subjectLine = subjectText
    ? '<p style="color:#555;font-size:15px;margin:0 0 8px;">Objet : <strong>' +
      escapeHtml(subjectText) +
      "</strong></p>"
    : "";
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
    subjectLine +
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
 * contact (envoyee au visiteur). Toutes les donnees sont echappees.
 *
 * Sujet : `Re : ` + `buildContactSubject(...)` quand un objet existe, sinon
 * repli historique « Re : votre demande à {teamName} ».
 *
 * `options.replyUrl` ajoute le bouton « Répondre à l'équipe » vers la page de
 * conversation du lien a jeton ; `options.replyByEmail` (opt-out par page)
 * retire le bouton et invite a repondre directement a l'email.
 * `options.includeContactEmail` ajoute l'adresse de l'equipe dans le corps
 * (repli quand l'en-tete Reply-To n'est pas transmis par le relais SMTP) ;
 * par defaut l'adresse vit dans l'en-tete Reply-To seulement.
 *
 * @param {Object} options
 * @param {string} options.teamName
 * @param {string} options.senderName
 * @param {string} options.body
 * @param {string} [options.subject] objet saisi par le visiteur
 * @param {string} [options.requestType] `event` | `other`
 * @param {string} [options.contactEmail]
 * @param {boolean} [options.includeContactEmail]
 * @param {string} [options.replyUrl]
 * @param {boolean} [options.replyByEmail]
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
  var replyUrl = String(opts.replyUrl || "").trim();
  var replyByEmail = opts.replyByEmail === true;

  var subjectTeamName = teamName.replace(/[\r\n]+/g, " ").trim();
  var builtSubject = buildContactSubject({
    teamName: teamName,
    requestType: opts.requestType,
    subject: opts.subject,
  });
  var subject = builtSubject
    ? "Re : " + builtSubject
    : subjectTeamName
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
  var replySection = "";
  if (replyByEmail) {
    replySection =
      '<p style="color:#555;font-size:15px;margin:16px 0;">' +
      "Répondez directement à cet email pour joindre l'équipe." +
      "</p>";
  } else if (replyUrl) {
    replySection =
      '<div style="margin:32px 0;">' +
      '<a href="' +
      escapeHtml(replyUrl) +
      '" style="background-color:#8e123b;color:white;padding:14px 32px;text-decoration:none;border-radius:6px;font-size:16px;">' +
      "Répondre à l'équipe" +
      "</a>" +
      "</div>" +
      '<p style="color:#555;font-size:15px;margin:16px 0;">' +
      "Vous pouvez répondre à l'équipe depuis cette page : votre réponse rejoindra la conversation." +
      "</p>";
  }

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
    replySection +
    contactLine +
    '<p style="color:#a0aec0;font-size:13px;margin-top:32px;">' +
    "Vous recevez cette réponse car vous avez envoyé une demande de contact" +
    (teamName ? " à l'équipe " + escapeHtml(teamName) : "") +
    " depuis sa page publique." +
    "</p>" +
    "</div>";

  return { subject: subject, html: html };
}

/**
 * Construit le sujet et le HTML de la notification envoyee a l'equipe quand
 * le visiteur repond depuis la page de conversation du lien a jeton.
 * Le lien mene a la demande dans le tableau de bord ; tout est echappe.
 *
 * @param {Object} options
 * @param {string} options.teamName
 * @param {string} options.senderName
 * @param {string} options.body reponse du visiteur
 * @param {string} [options.subject] objet du message initial
 * @param {string} [options.requestType] `event` | `other`
 * @param {string} options.teamId
 * @param {string} options.requestId
 * @param {string} options.baseUrl
 * @returns {{ subject: string, html: string }}
 */
function buildContactVisitorReplyNotificationEmail(options) {
  var opts = options || {};
  var baseUrl = requireTemplateBaseUrl(
    opts.baseUrl,
    "buildContactVisitorReplyNotificationEmail",
  );
  var teamName = String(opts.teamName || "").trim();
  var senderName = String(opts.senderName || "").trim();
  var body = String(opts.body || "")
    .replace(/\r\n?/g, "\n")
    .trim();
  var subjectText = subjectLabel(opts.subject);
  var builtSubject = buildContactSubject({
    teamName: teamName,
    requestType: opts.requestType,
    subject: subjectText,
  });
  var subjectTeamName = subjectLabel(teamName);
  var subject =
    builtSubject ||
    (subjectTeamName
      ? "Nouvelle réponse à une demande de contact — " + subjectTeamName
      : "Nouvelle réponse à une demande de contact");
  var teamId = String(opts.teamId || "");
  var requestId = String(opts.requestId || "");
  var requestUrl =
    baseUrl +
    "/dashboard/teams/" +
    encodeURIComponent(teamId) +
    "/contact/" +
    encodeURIComponent(requestId);
  var bodyHtml = escapeHtml(body).replace(/\n/g, "<br>");
  var teamLine = teamName
    ? '<p style="color:#555;font-size:15px;margin:0 0 16px;">Équipe : <strong>' +
      escapeHtml(teamName) +
      "</strong></p>"
    : "";
  var senderLine =
    '<p style="color:#555;font-size:15px;margin:0 0 8px;">De : <strong>' +
    escapeHtml(senderName || "Le visiteur") +
    "</strong></p>";
  var subjectLine = subjectText
    ? '<p style="color:#555;font-size:15px;margin:0 0 8px;">Objet : <strong>' +
      escapeHtml(subjectText) +
      "</strong></p>"
    : "";

  var html =
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;padding:24px;">' +
    '<h1 style="color:#1a365d;font-size:24px;margin-top:0;">Le visiteur a répondu</h1>' +
    teamLine +
    subjectLine +
    senderLine +
    '<div style="background-color:#f8f2eb;border-left:4px solid #b81742;padding:12px 16px;margin:16px 0;">' +
    '<p style="color:#1f1a17;font-size:15px;margin:0;">' +
    bodyHtml +
    "</p>" +
    "</div>" +
    '<div style="margin:32px 0;">' +
    '<a href="' +
    escapeHtml(requestUrl) +
    '" style="background-color:#8e123b;color:white;padding:14px 32px;text-decoration:none;border-radius:6px;font-size:16px;">' +
    "Voir la demande" +
    "</a>" +
    "</div>" +
    '<p style="color:#a0aec0;font-size:13px;margin-top:32px;">' +
    "Vous recevez cet email car un visiteur a répondu à une demande de contact" +
    (teamName ? " de l'équipe " + escapeHtml(teamName) : "") +
    "." +
    "</p>" +
    "</div>";

  return { subject: subject, html: html };
}

/**
 * Base URL requise par les constructeurs d'emails emprunteur (sans slash
 * final). Les hooks passent `getBaseUrl()` (repli bruyant vers la prod) ; la
 * lib de notifications saute l'envoi si la chaine est vide avant d'appeler
 * un constructeur.
 */
function requireTemplateBaseUrl(baseUrl, builderName) {
  var value = String(baseUrl || "").replace(/\/+$/, "");
  if (!value) {
    throw new Error(builderName + ": options.baseUrl est requis");
  }
  return value;
}

/**
 * Sujet d'email : retire les retours ligne d'un libelle dynamique.
 */
function subjectLabel(value) {
  return String(value || "")
    .replace(/[\r\n]+/g, " ")
    .trim();
}

/**
 * Coquille commune des emails emprunteur : titre, lignes, bouton CTA et lien
 * de repli. Toutes les valeurs dynamiques sont deja echappees par l'appelant.
 */
function wrapBorrowerEmailHtml(heading, linesHtml, ctaText, link) {
  return (
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;padding:24px;">' +
    '<h1 style="color:#1a365d;font-size:24px;margin-top:0;">' +
    heading +
    "</h1>" +
    linesHtml +
    '<div style="margin:32px 0;">' +
    '<a href="' +
    link +
    '" style="background-color:#4299e1;color:white;padding:14px 32px;text-decoration:none;border-radius:6px;font-size:16px;">' +
    ctaText +
    "</a>" +
    "</div>" +
    '<p style="color:#a0aec0;font-size:13px;margin-top:32px;">' +
    "Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br/>" +
    '<a href="' +
    link +
    '" style="color:#4299e1;">' +
    link +
    "</a>" +
    "</p>" +
    "</div>"
  );
}

/**
 * Construit le sujet, le HTML et le lien de l'email « nouvel emprunteur »
 * envoye aux responsables d'equipe quand un compte rejoint leur equipe par le
 * Lien emprunteur. Seuls le nom du compte et le nom de l'equipe sont
 * mentionnes (jamais d'adresse email) ; le lien mene au tableau de bord.
 *
 * @param {Object} options
 * @param {string} options.teamName
 * @param {string} options.borrowerName nom du compte (jamais son email)
 * @param {string} options.baseUrl
 * @returns {{ subject: string, html: string, link: string }}
 */
function buildNewBorrowerEmail(options) {
  var opts = options || {};
  var baseUrl = requireTemplateBaseUrl(opts.baseUrl, "buildNewBorrowerEmail");
  var teamName = subjectLabel(opts.teamName);
  var borrowerName = subjectLabel(opts.borrowerName);
  var link = baseUrl + "/dashboard";

  var subject =
    "Nouvel emprunteur" +
    (borrowerName ? " : " + borrowerName : "") +
    (teamName ? " — " + teamName : "");
  var teamLine = teamName
    ? '<p style="color:#555;font-size:15px;margin:0 0 16px;">Équipe : <strong>' +
      escapeHtml(teamName) +
      "</strong></p>"
    : "";
  var who = borrowerName
    ? "<strong>" + escapeHtml(borrowerName) + "</strong>"
    : "Un nouveau compte";
  var body =
    '<p style="color:#555;font-size:15px;margin:16px 0;">' +
    who +
    " a rejoint l&#39;équipe" +
    (teamName ? " " + escapeHtml(teamName) : "") +
    " comme Emprunteur d&#39;équipe par le Lien emprunteur." +
    "</p>" +
    '<p style="color:#555;font-size:15px;margin:16px 0;">' +
    "Ses demandes d&#39;emprunt apparaîtront dans les réservations de l&#39;équipe." +
    "</p>";
  var html = wrapBorrowerEmailHtml(
    "Nouvel emprunteur",
    teamLine + body,
    "Voir le tableau de bord",
    link,
  );
  return { subject: subject, html: html, link: link };
}

/**
 * Construit le sujet, le HTML et le lien de l'email « nouvelle Demande
 * d'emprunt » envoye aux responsables quand un Emprunteur d'equipe cree une
 * demande `asked`. Le demandeur est nomme par son nom de compte (jamais son
 * email) ; le lien mene au detail du pret dans les reservations.
 *
 * @param {Object} options
 * @param {string} options.teamName
 * @param {string} options.borrowerName nom du compte (jamais son email)
 * @param {string} options.teamId
 * @param {string} options.loanId
 * @param {string} [options.startDate] jour `YYYY-MM-DD` ou date PocketBase
 * @param {string} [options.endDate]
 * @param {Array<{materielName?: string, quantity?: number}>} [options.materiels]
 * @param {string} [options.notes]
 * @param {string} options.baseUrl
 * @returns {{ subject: string, html: string, link: string }}
 */
function buildBorrowerLoanRequestEmail(options) {
  var opts = options || {};
  var baseUrl = requireTemplateBaseUrl(
    opts.baseUrl,
    "buildBorrowerLoanRequestEmail",
  );
  var teamName = subjectLabel(opts.teamName);
  var borrowerName = subjectLabel(opts.borrowerName);
  var teamId = String(opts.teamId || "");
  var loanId = String(opts.loanId || "");
  var link =
    baseUrl +
    "/dashboard/loans/" +
    encodeURIComponent(teamId) +
    "/loan/" +
    encodeURIComponent(loanId);

  var subject =
    "Nouvelle demande d'emprunt" +
    (borrowerName ? " : " + borrowerName : "") +
    (teamName ? " — " + teamName : "");

  var teamLine = teamName
    ? '<p style="color:#555;font-size:15px;margin:0 0 8px;">Équipe : <strong>' +
      escapeHtml(teamName) +
      "</strong></p>"
    : "";
  var borrowerLine =
    '<p style="color:#555;font-size:15px;margin:0 0 16px;">Demandeur : <strong>' +
    escapeHtml(borrowerName || "Emprunteur d&#39;équipe") +
    "</strong></p>";

  var startDay = formatContactEventDate(opts.startDate);
  var endDay = formatContactEventDate(opts.endDate);
  var periodLine = "";
  if (startDay && endDay) {
    periodLine =
      '<p style="color:#555;font-size:15px;margin:0 0 8px;">Période : <strong>du ' +
      escapeHtml(startDay) +
      " au " +
      escapeHtml(endDay) +
      "</strong></p>";
  } else if (startDay) {
    periodLine =
      '<p style="color:#555;font-size:15px;margin:0 0 8px;">Période : <strong>à partir du ' +
      escapeHtml(startDay) +
      "</strong></p>";
  }

  var items = Array.isArray(opts.materiels) ? opts.materiels : [];
  var itemsHtml = "";
  if (items.length > 0) {
    var rows = [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i] && typeof items[i] === "object" ? items[i] : {};
      var itemName = String(item.materielName || "").trim();
      var quantity = Number(item.quantity);
      if (!itemName) continue;
      var quantityText =
        isFinite(quantity) && quantity > 0 ? String(Math.floor(quantity)) : "?";
      rows.push(
        '<li style="margin:4px 0;"><strong>' +
          escapeHtml(quantityText) +
          " ×</strong> " +
          escapeHtml(itemName) +
          "</li>",
      );
    }
    if (rows.length > 0) {
      itemsHtml =
        '<p style="color:#555;font-size:15px;margin:0 0 8px;">Matériel demandé :</p>' +
        '<ul style="color:#1f1a17;font-size:15px;margin:0 0 16px;padding-left:20px;">' +
        rows.join("") +
        "</ul>";
    }
  }

  var notes = String(opts.notes || "").trim();
  var notesHtml = notes
    ? '<div style="background-color:#f8f2eb;border-left:4px solid #b81742;padding:12px 16px;margin:16px 0;">' +
      '<p style="color:#1f1a17;font-size:15px;margin:0;">' +
      escapeHtml(notes).replace(/\n/g, "<br>") +
      "</p>" +
      "</div>"
    : "";

  var html = wrapBorrowerEmailHtml(
    "Nouvelle demande d'emprunt",
    teamLine + borrowerLine + periodLine + itemsHtml + notesHtml,
    "Voir la demande",
    link,
  );
  return { subject: subject, html: html, link: link };
}

/**
 * Construit le sujet, le HTML et le lien de l'email « Invitation
 * d'emprunteur » envoye au compte invite ou reactive comme Emprunteur
 * d'equipe. Le lien mene a l'Espace emprunteur de l'equipe.
 *
 * @param {Object} options
 * @param {string} options.teamName
 * @param {string} options.teamId
 * @param {boolean} [options.reactivated] true pour une reactivation
 * @param {string} options.baseUrl
 * @returns {{ subject: string, html: string, link: string }}
 */
function buildBorrowerInvitationEmail(options) {
  var opts = options || {};
  var baseUrl = requireTemplateBaseUrl(
    opts.baseUrl,
    "buildBorrowerInvitationEmail",
  );
  var teamName = subjectLabel(opts.teamName);
  var teamId = String(opts.teamId || "");
  var reactivated = opts.reactivated === true;
  var link = baseUrl + "/emprunter/" + encodeURIComponent(teamId);

  var heading = reactivated
    ? "Accès emprunteur réactivé"
    : "Invitation emprunteur";
  var subject =
    (reactivated ? "Accès emprunteur réactivé" : "Invitation emprunteur") +
    (teamName ? " — " + teamName : "");
  var teamLine = teamName
    ? '<p style="color:#555;font-size:15px;margin:0 0 16px;">Équipe : <strong>' +
      escapeHtml(teamName) +
      "</strong></p>"
    : "";
  var bodyText = reactivated
    ? "Votre accès comme Emprunteur d&#39;équipe" +
      (teamName ? " de " + escapeHtml(teamName) : "") +
      " a été réactivé. Vous pouvez de nouveau consulter la disponibilité du matériel et déposer des demandes d&#39;emprunt."
    : "Un responsable vous a ajouté comme Emprunteur d&#39;équipe" +
      (teamName ? " de " + escapeHtml(teamName) : "") +
      ". Depuis l&#39;Espace emprunteur, vous pouvez consulter la disponibilité du matériel et déposer des demandes d&#39;emprunt.";
  var body =
    '<p style="color:#555;font-size:15px;margin:16px 0;">' + bodyText + "</p>";
  var html = wrapBorrowerEmailHtml(
    heading,
    teamLine + body,
    "Ouvrir l'Espace emprunteur",
    link,
  );
  return { subject: subject, html: html, link: link };
}

/**
 * Construit le sujet, le HTML et le lien de l'email « Révocation d'accès
 * emprunteur » envoye a l'emprunteur revoque. Le lien mene a l'Espace
 * emprunteur, qui affiche « Accès retiré » et ses emprunts en cours.
 *
 * @param {Object} options
 * @param {string} options.teamName
 * @param {string} options.teamId
 * @param {string} options.baseUrl
 * @returns {{ subject: string, html: string, link: string }}
 */
function buildBorrowerRevocationEmail(options) {
  var opts = options || {};
  var baseUrl = requireTemplateBaseUrl(
    opts.baseUrl,
    "buildBorrowerRevocationEmail",
  );
  var teamName = subjectLabel(opts.teamName);
  var teamId = String(opts.teamId || "");
  var link = baseUrl + "/emprunter/" + encodeURIComponent(teamId);

  var subject = "Accès emprunteur retiré" + (teamName ? " — " + teamName : "");
  var teamLine = teamName
    ? '<p style="color:#555;font-size:15px;margin:0 0 16px;">Équipe : <strong>' +
      escapeHtml(teamName) +
      "</strong></p>"
    : "";
  var body =
    '<p style="color:#555;font-size:15px;margin:16px 0;">' +
    "Votre accès comme Emprunteur d&#39;équipe" +
    (teamName ? " de " + escapeHtml(teamName) : "") +
    " a été retiré. Vous pouvez encore clore vos emprunts en cours depuis l&#39;Espace emprunteur." +
    "</p>";
  var html = wrapBorrowerEmailHtml(
    "Accès emprunteur retiré",
    teamLine + body,
    "Ouvrir l'Espace emprunteur",
    link,
  );
  return { subject: subject, html: html, link: link };
}

// CommonJS export
module.exports = {
  getBaseUrl: getBaseUrl,
  buildInvitationEmail: buildInvitationEmail,
  buildTeamInvitationEmail: buildTeamInvitationEmail,
  TEAM_SUBJECT_MAX: TEAM_SUBJECT_MAX,
  buildContactSubject: buildContactSubject,
  buildContactRequestEmail: buildContactRequestEmail,
  formatContactEventDate: formatContactEventDate,
  buildContactReplyEmail: buildContactReplyEmail,
  buildContactVisitorReplyNotificationEmail:
    buildContactVisitorReplyNotificationEmail,
  buildNewBorrowerEmail: buildNewBorrowerEmail,
  buildBorrowerLoanRequestEmail: buildBorrowerLoanRequestEmail,
  buildBorrowerInvitationEmail: buildBorrowerInvitationEmail,
  buildBorrowerRevocationEmail: buildBorrowerRevocationEmail,
  escapeHtml: escapeHtml,
};

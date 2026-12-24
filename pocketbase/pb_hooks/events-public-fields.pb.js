/// <reference path="../pb_data/types.d.ts" />

/**
 * Champs publics d'evenement (`events`) — validation de l'opt-in.
 *
 * `listedPublicly = true` exige `publicDateStart` non vide et, si renseignee,
 * `publicDateEnd` posterieure ou egale a `publicDateStart` (journees lues
 * lexicalement, comme la page publique). Les bornes des textes publics
 * (`publicDescription` <= 2000, `publicLocation` <= 200) valent dans tous les
 * cas. Rejet par `BadRequestError` -> HTTP 400 + message (mecanisme mesure
 * sur `team_pages`).
 *
 * Aucune regle API : ces champs suivent `events.updateRule` (createur,
 * invites, membres d'une equipe rattachee). Decocher `listedPublicly`
 * conserve les champs publics.
 *
 * Contraintes JSVM : CommonJS, helper charge DANS le handler par
 * `require(__hooks + "/lib/...")`, pas d'async, `e.next()` sur le hook.
 */

onRecordValidate(function (e) {
  var eventsLib = require(__hooks + "/lib/team-page-events.js");
  var record = e.record;

  var listed = record.getBool("listedPublicly") === true;
  var publicDescription = String(record.getString("publicDescription") || "");
  var publicLocation = String(record.getString("publicLocation") || "");
  var startDay = eventsLib.toDayKey(record.getString("publicDateStart"));
  var endDay = eventsLib.toDayKey(record.getString("publicDateEnd"));

  if (publicDescription.length > 2000) {
    throw new BadRequestError(
      "La description publique ne doit pas dépasser 2000 caractères.",
    );
  }
  if (publicLocation.length > 200) {
    throw new BadRequestError(
      "Le lieu public ne doit pas dépasser 200 caractères.",
    );
  }
  if (listed) {
    if (!startDay) {
      throw new BadRequestError(
        "La date de début publique est requise pour afficher l'événement sur les pages publiques.",
      );
    }
    if (endDay && endDay < startDay) {
      throw new BadRequestError(
        "La date de fin publique doit être postérieure ou égale à la date de début publique.",
      );
    }
  }

  e.next();
}, "events");

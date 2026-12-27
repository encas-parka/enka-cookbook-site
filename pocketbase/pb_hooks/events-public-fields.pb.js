/// <reference path="../pb_data/types.d.ts" />

/**
 * Champs publics d'evenement (`events`) — validation de l'opt-in par equipe.
 *
 * `publicTeams` est un snapshot JSON `[{ id, name }]` : les equipes dont la
 * page publique affiche l'evenement. Le hook le normalise a chaque
 * sauvegarde — entrees `{ id }` texte dedoublonnees, nom **force serveur**
 * depuis le record `teams` (jamais celui du client), equipe introuvable
 * retiree, borne `MAX_PUBLIC_TEAMS` refusee en `BadRequestError`. L'entree
 * n'a pas a appartenir a `events.teams` : un membre publie sur la page de son
 * equipe sans qu'elle soit invitee a l'evenement.
 *
 * `listedPublicly` est un **miroir serveur** de `publicTeams` non vide : la
 * valeur envoyee par le client est ignoree. Il porte le filtre grossier
 * `PUBLISHED_EVENTS_FILTER` (un filtre PB sur JSON n'est pas fiable) ; le
 * rendu public filtre ensuite par `id` present dans `publicTeams`
 * (`lib/team-page-events.js::isPublicTeam`).
 *
 * `listedPublicly = true` exige `publicDateStart` non vide et, si renseignee,
 * `publicDateEnd` posterieure ou egale a `publicDateStart` (journees lues
 * lexicalement, comme la page publique). Les bornes des textes publics vivent
 * dans le schema (`publicDescription` max 2000, `publicLocation` max 200) :
 * PocketBase refuse l'ecriture avant ce hook, rien a dupliquer ici. Rejet par
 * `BadRequestError` -> HTTP 400 + message (mecanisme mesure sur
 * `team_pages`).
 *
 * Aucune regle API : ces champs suivent `events.updateRule` (createur,
 * invites, membres d'une equipe rattachee). Retirer une equipe du public
 * conserve les champs publics.
 *
 * Contraintes JSVM : CommonJS, helpers charges DANS le handler par
 * `require(__hooks + "/lib/...")`, pas d'async, `e.next()` sur le hook.
 */

onRecordValidate(function (e) {
  var eventsLib = require(__hooks + "/lib/team-page-events.js");
  var jsonField = require(__hooks + "/lib/json-field.js");
  var app = e.app || $app;
  var record = e.record;

  var startDay = eventsLib.toDayKey(record.getString("publicDateStart"));
  var endDay = eventsLib.toDayKey(record.getString("publicDateEnd"));

  // --- publicTeams : snapshot normalise, nom force serveur ---
  var rawPublicTeams = jsonField.readJsonArrayField(record, "publicTeams");
  if (rawPublicTeams.length > eventsLib.MAX_PUBLIC_TEAMS) {
    throw new BadRequestError(
      "Un événement ne peut pas être publié sur plus de " +
        eventsLib.MAX_PUBLIC_TEAMS +
        " pages publiques d'équipes.",
    );
  }
  var publicTeams = eventsLib.normalizePublicTeams(
    rawPublicTeams,
    function (teamId) {
      try {
        return (
          app.findRecordById("teams", String(teamId)).getString("name") || ""
        );
      } catch (err) {
        return "";
      }
    },
  );
  record.set("publicTeams", publicTeams);

  // --- listedPublicly : miroir serveur, jamais cru du client ---
  var listed = publicTeams.length > 0;
  record.set("listedPublicly", listed);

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

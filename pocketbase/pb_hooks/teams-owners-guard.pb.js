/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook : garde des invariants d'autorisation de `teams` (spec §2.2).
 *
 * Model hooks (`onRecordCreate` / `onRecordUpdate`) et non request hooks :
 * ils couvrent les ecritures API *et* les `$app.save()` des routes et hooks
 * internes (invite-to-team, leave-team, cascades) — les hooks de requete ne
 * voient que l'HTTP. Les regles API restent la premiere barriere (owner-only
 * pour update/delete) ; ce hook garantit l'etat, pas l'identite de l'acteur.
 *
 * Garanties (cf. `lib/teams-owners.js`) :
 *   - owners ⊆ members ;
 *   - une equipe avec des membres a au moins un owner ;
 *   - le dernier owner ne peut etre ni retire ni retrograde par un update.
 *
 * Limite assumee : une ecriture SQL directe (console superuser) ne passe par
 * aucun hook ; et une ecriture interne sans identite d'acteur reste possible
 * cote code (les routes de ce dossier verifient l'acteur avant de sauver).
 *
 * Style local conservé par cohérence (goja accepte l'ES2020 courant).
 * Réelles contraintes JSVM : CJS, require(__hooks + …) dans le handler,
 * pas d'handler async ni d'état mutable partagé (docs/pocketbase_collections.md).
 */

onRecordCreate(function (e) {
  var guard = require(__hooks + "/lib/teams-owners.js");

  var decision = guard.validateTeamOwners({
    owners: e.record.getStringSlice("owners"),
    members: e.record.getStringSlice("members"),
    previousOwners: [],
    isCreate: true,
  });

  if (!decision.ok) {
    $app
      .logger()
      .warn(
        "Team create refused: owners invariant",
        "teamId",
        e.record.id,
        "reason",
        decision.error,
      );
    throw new BadRequestError(decision.error);
  }

  e.next();
}, "teams");

onRecordUpdate(function (e) {
  var guard = require(__hooks + "/lib/teams-owners.js");

  var original = e.record.original();
  var previousOwners = original ? original.getStringSlice("owners") : [];

  var decision = guard.validateTeamOwners({
    owners: e.record.getStringSlice("owners"),
    members: e.record.getStringSlice("members"),
    previousOwners: previousOwners,
    isCreate: false,
  });

  if (!decision.ok) {
    $app
      .logger()
      .warn(
        "Team update refused: owners invariant",
        "teamId",
        e.record.id,
        "reason",
        decision.error,
      );
    throw new BadRequestError(decision.error);
  }

  e.next();
}, "teams");

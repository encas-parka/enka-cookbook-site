/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook : garde de suppression d'un matériel (avant le delete).
 *
 * PocketBase refuse tout record référencé par une relation, mais le JSON
 * `materiel_loan.materiels` n'est pas une relation : sans garde, un matériel
 * encore prêté disparaîtrait sous un prêt actif. Ce hook est la garantie
 * autoritaire (le mapping client 400 → RecordReferencedError est un
 * best-effort pour le message) :
 *   1. un prêt `asked`/`accepted` dont le JSON `materiels` contient l'id →
 *      400 métier, delete annulé ;
 *   2. des enfants `storeIn` pointant vers ce matériel → détachement
 *      (`storeIn` vidé) + log, tant que la feature rangement n'existe pas ;
 *   3. un prêt `completed`/`refused`/`canceled` ne bloque pas : la trace
 *      reste dans le JSON du prêt et la projection garde son snapshot
 *      (références faibles, ADR 0010).
 *
 * La décision elle-même vit dans `lib/materiel-delete-guard.js` (fonction
 * pure, testée côté app). Le module est chargé DANS le handler : les
 * handlers JSVM sont sérialisés puis rejoués isolément, une fonction
 * déclarée au top-level de ce fichier y serait indéfinie.
 *
 * Limite : 999 prêts actifs / 999 enfants par delete (comme les cascades
 * existantes). Les deletes programmatiques d'une cascade de team ne passent
 * pas par ce hook de requête — comportement préexistant.
 *
 * Style local conservé par cohérence (goja accepte l'ES2020 courant).
 * Réelles contraintes JSVM : CJS, require(__hooks + …) dans le handler,
 * pas d'handler async ni d'état mutable partagé (docs/pocketbase_collections.md).
 */

onRecordDeleteRequest(function (e) {
  var guard = require(__hooks + "/lib/materiel-delete-guard.js");
  var jsonField = require(__hooks + "/lib/json-field.js");
  var materielId = e.record.id;

  // Pré-filtrage des statuts : seuls les actifs peuvent refuser le delete.
  // Le JSON n'étant pas traversable, le balayage des items reste en JS.
  var loans = $app.findRecordsByFilter(
    "materiel_loan",
    "status = {:asked} || status = {:accepted}",
    "",
    999,
    0,
    { asked: "asked", accepted: "accepted" },
  );
  var loanInputs = [];
  for (var i = 0; i < loans.length; i++) {
    loanInputs.push({
      id: loans[i].id,
      status: loans[i].getString("status"),
      materiels: jsonField.readJsonArrayField(loans[i], "materiels"),
    });
  }

  var children = $app.findRecordsByFilter(
    "materiel",
    "storeIn = {:materielId}",
    "",
    999,
    0,
    { materielId: materielId },
  );
  var childInputs = [];
  for (var j = 0; j < children.length; j++) {
    childInputs.push({ id: children[j].id });
  }

  var decision = guard.decideMaterielDelete({
    materielId: materielId,
    loans: loanInputs,
    children: childInputs,
  });

  if (decision.action === "refuse") {
    $app
      .logger()
      .info(
        "Materiel delete refused: active loan",
        "materielId",
        materielId,
        "loanId",
        decision.loanId,
      );
    throw new BadRequestError(
      "Ce matériel est encore prêté (emprunt actif). Terminez le prêt avant de le supprimer.",
    );
  }

  if (decision.action === "detach") {
    for (var d = 0; d < decision.childIds.length; d++) {
      var child = $app.findRecordById("materiel", decision.childIds[d]);
      child.set("storeIn", "");
      $app.save(child);
    }
    $app
      .logger()
      .info(
        "Materiel children detached",
        "materielId",
        materielId,
        "detached",
        String(decision.childIds.length),
      );
  }

  e.next();
}, "materiel");

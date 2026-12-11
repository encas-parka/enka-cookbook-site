/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook : révisions de contenu des recettes (`recipe_revisions`).
 *
 * Une révision par update de contenu : créée sur la REQUÊTE d'update (pas un
 * hook modèle) pour deux raisons — l'identité de session n'est disponible que
 * là (`e.auth`, attribution fiable côté serveur), et les écritures internes
 * (nullification de relation à la suppression d'un compte, cascades) ne
 * doivent pas produire de révision. La convention du snapshot est
 * « état avant remplacement » : l'historique est la timeline des versions
 * écrasées, la version actuelle restant portée par la recette elle-même.
 * La première modification capture donc l'état de création ; un revert
 * stocke l'état qu'il remplace avant de restaurer la version choisie.
 *
 * Le snapshot est le CONTENU SEUL : `createdBy`, `permissionWrite` et
 * `eventIds` sont exclus (un revert ne doit jamais pouvoir restaurer des
 * droits anciens), ainsi que les champs système et autodate (`id`, `created`,
 * `updated`). Il est reconstruit depuis la liste des champs de la collection
 * — pas depuis un export brut : ordre d'insertion stable, valeurs extraites
 * par type (json via getString+parse, date via getString, sinon get()), donc
 * comparaison avant/après sans faux positif d'ordre de clés.
 *
 * Un update limité aux champs de droits (snapshot inchangé) ne crée pas de
 * révision. Le revert étant un update de contenu ordinaire, il crée la
 * sienne. Les updates superuser (Admin UI, imports) ne créent rien :
 * `userId` vise `users`, pas `_superusers`, et la maintenance n'est pas de
 * l'historique applicatif.
 *
 * L'écriture passe par `e.app` ; selon le point où PocketBase ferme la
 * transaction de la requête, la révision est commite avec l'update ou juste
 * après — un échec ne peut jamais créer de révision sans update (e.next()
 * lève), mais peut perdre une révision. L'historique est best-effort :
 * l'échec est journalisé, il ne doit pas refuser l'update de contenu.
 *
 * `userId` est non requis, `cascadeDelete: false` : la suppression de compte
 * nullifie l'attribution sans détruire l'historique (ADR 0014). `recipeId`
 * est requis avec cascade : les révisions meurent avec la recette. Hors sync
 * (pas de registre, pas de tombstone — ADR 0006), lecture à la demande
 * (précédent ADR 0013).
 *
 * Style local conservé par cohérence (goja accepte l'ES2020 courant).
 * Réelles contraintes JSVM : CJS, require(__hooks + …) dans le handler,
 * pas d'handler async ni d'état mutable partagé (docs/pocketbase_collections.md).
 * Les aides vivent DANS le
 * handler (sérialisation/rejeu isolé des handlers).
 */

onRecordUpdateRequest(function (e) {
  // Admin UI / superuser : pas de révision (cf. en-tête).
  if (e.hasSuperuserAuth()) {
    e.next();
    return;
  }

  // Champs exclus du snapshot : droits et partage uniquement.
  var excluded = { createdBy: true, permissionWrite: true, eventIds: true };

  // Contenu seul d'un record : champs de la collection, hors système,
  // hors autodate, hors champs de droits. Valeurs par type :
  // json → getString+JSON.parse (get() renverrait l'export goja du []byte
  // brut), date → getString (format PB "YYYY-MM-DD HH:mm:ss.SSSZ"), sinon
  // get() (texte/select mono → string, relation/select multi → array,
  // number → nombre, bool → booléen).
  var contentSnapshot = function (record) {
    var out = {};
    var fields = record.collection().fields;
    for (var i = 0; i < fields.length; i++) {
      var field = fields[i];
      var name = field.getName();
      var type = field.type();
      if (field.getSystem() || type === "autodate" || excluded[name]) {
        continue;
      }
      if (type === "json") {
        var raw = record.getString(name);
        var parsed = null;
        if (raw) {
          try {
            parsed = JSON.parse(raw);
          } catch (err) {
            parsed = raw;
          }
        }
        out[name] = parsed;
      } else if (type === "date") {
        out[name] = record.getString(name);
      } else {
        out[name] = record.get(name);
      }
    }
    return JSON.stringify(out);
  };

  var before = contentSnapshot(e.record.original());

  e.next();

  // Au-delà de ce point : l'update a réussi (e.next() lève sinon).
  var saved;
  try {
    saved = e.app.findRecordById("recipes", e.record.id);
  } catch (err) {
    return; // suppression concurrente : rien à réviser
  }

  var after = contentSnapshot(saved);
  if (before === after) {
    return; // écriture limitée aux champs de droits : pas de révision
  }

  // On stocke l'état ÉCRASÉ, pas l'état résultant : la révision est la
  // version qui vient d'être remplacée, et la version actuelle reste la
  // recette. `created` est donc l'heure du remplacement et `userId` son
  // auteur.

  try {
    var revision = new Record(
      e.app.findCollectionByNameOrId("recipe_revisions"),
      {
        recipeId: saved.id,
        userId: e.auth ? e.auth.id : "",
        snapshot: JSON.parse(before),
      },
    );
    e.app.save(revision);
    $app
      .logger()
      .info(
        "Recipe revision created",
        "recipeId",
        saved.id,
        "userId",
        e.auth ? e.auth.id : "",
      );
  } catch (err) {
    // Historique best-effort : l'update de contenu ne doit pas échouer
    // parce que la révision a échoué (snapshot trop volumineux, etc.).
    $app
      .logger()
      .error(
        "Recipe revision save failed",
        "recipeId",
        saved.id,
        "error",
        String(err),
      );
  }
}, "recipes");

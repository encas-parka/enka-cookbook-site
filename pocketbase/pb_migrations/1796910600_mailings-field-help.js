/// <reference path="../pb_data/types.d.ts" />

/**
 * Textes d'aide des champs dont le rôle n'est pas lisible au seul nom.
 *
 * Les champs sont créés par `1796900300_mailings.js` ; ce fichier ne fait
 * qu'annoter les champs existants, pour que les instances ayant déjà appliqué
 * la création reçoivent l'aide au boot suivant. Les textes vivent ici et nulle
 * part ailleurs : le schéma reste décrit par la migration de création.
 *
 * Le `help` s'affiche sous le libellé du champ dans la console PocketBase.
 * ES5 (var, pas d'arrow) : contrainte JSVM.
 */

var FIELD_HELP = {
  users: {
    groupes:
      "Audience des campagnes : groupes de ce compte. Masqué : seul le superuser le lit, l'écrit et filtre dessus.",
    mailingOptOut:
      "Exclut ce compte de toutes les campagnes. Réglé par l'utilisateur dans « Mon compte ».",
  },
  mailings: {
    audience:
      "all = tous les comptes avec email ; groups = union des groupes ci-dessous.",
    groups:
      "Groupes ciblés (référentiel users.groupes), dédoublonnés par email. Requis si audience = groups.",
    status:
      "Passer à sending pour envoyer. failed → sending avec dispatched = false pour rejouer les échecs.",
    dispatched:
      "Verrou d'envoi, pas un état : true = transition déjà traitée. Le remettre à false avec status = sending pour rejouer.",
    dispatchCount: "Nombre de transitions d'envoi traitées : 1 + nombre de rejeux.",
    audienceSnapshot:
      "Destinataires résolus au moment de l'envoi (userId, email). Photo figée ; la règle reste audience/groups.",
    results:
      "Issue par destinataire selon le serveur SMTP : ok = accepté par le relais, pas remis. Source du rejeu.",
    sentAt: "Horodatage du dernier envoi, mis à jour à chaque rejeu.",
    lastError:
      "Agrégat des erreurs d'expédition remontées par le serveur SMTP (vide si tout est accepté).",
  },
};

function applyHelp(app, value) {
  for (var name in FIELD_HELP) {
    var collection = null;
    try {
      collection = app.findCollectionByNameOrId(name);
    } catch (err) {
      // Instance antérieure à la collection : rien à annoter.
      continue;
    }
    var changed = false;
    var helps = FIELD_HELP[name];
    for (var fieldName in helps) {
      var field = null;
      try {
        field = collection.fields.getByName(fieldName);
      } catch (errField) {
        // Champ renommé ou absent : le nom reste la seule référence.
        continue;
      }
      var target = value === undefined ? helps[fieldName] : value;
      if (field.help === target) continue;
      field.help = target;
      changed = true;
    }
    if (changed) app.save(collection);
  }
}

migrate(
  function (app) {
    applyHelp(app, undefined);
  },
  function (app) {
    applyHelp(app, "");
  },
);

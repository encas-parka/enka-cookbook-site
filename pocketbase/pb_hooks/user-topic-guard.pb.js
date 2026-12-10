/**
 * Gate des topics SSE custom `user_<id>` : l'identité portée par le topic
 * doit être celle du client authentifié.
 *
 * PocketBase ne contrôle pas les topics custom : sans garde, un client
 * pourrait s'abonner à `user_<cible>` et recevoir les signaux de resync
 * d'un autre compte (team_joined / team_left / team_updated). La garantie
 * est donc portée par le serveur, pas par la convention d'émission.
 *
 * Périmètre : seul le préfixe `user_` est filtré. Les topics de collection
 * (`teams/*`, `deletions/*`, ...) et `PB_CONNECT` restent inchangés.
 *
 * @see docs/pocketbase_collections.md
 */

/// <reference path="../pb_data/types.d.ts" />

onRealtimeSubscribeRequest(function (e) {
  var auth = e.auth;
  var subs = e.subscriptions || [];

  for (var i = 0; i < subs.length; i++) {
    // Le SDK peut ajouter `?options=...` : l'identité est avant le `?`.
    var topic = String(subs[i]).split("?")[0];
    if (topic.indexOf("user_") !== 0) continue;

    var allowed = auth ? "user_" + auth.id : "";
    if (topic === allowed) continue;

    console.log(
      "Refused custom user topic",
      "client=" + e.client.id(),
      "topic=" + topic,
      "auth=" + (auth ? auth.id : "anonymous"),
    );

    throw new ForbiddenError("Forbidden user topic subscription.", {
      topic: topic,
      clientId: e.client.id(),
    });
  }

  e.next();
});

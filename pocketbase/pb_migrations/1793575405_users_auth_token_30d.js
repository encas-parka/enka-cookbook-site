/// <reference path="../pb_data/types.d.ts" />

// users.authToken.duration : 7 j → 30 j (ticket 10, spec §7.1). Un onglet
// ouvert au-delà de l'expiration gelait les données derrière un statut
// « Serveur injoignable » trompeur (session zombie C4) ; 30 j donne à la
// marge de refresh proactif (7 j, app-side) le temps d'opérer sur la durée
// de vie réelle d'un onglet. Idempotent : la migration ne fait que poser la
// durée, sans dépendre de l'état des records. Down = retour au 7 j précédent
// (snapshot 1791277647).

migrate((app) => {
  const collection = app.findCollectionByNameOrId("users")

  collection.authToken.duration = 2592000

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("users")

  collection.authToken.duration = 604800

  return app.save(collection)
})

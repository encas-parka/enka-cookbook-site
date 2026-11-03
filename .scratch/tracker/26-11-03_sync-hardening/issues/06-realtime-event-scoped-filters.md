# 06: Temps réel — filtres event-scoped

Type: task

**What to build:** ouvrir un événement n'abonne le temps réel qu'à cet événement. Les modifications des autres événements n'entrent plus dans le cache local, et changer d'événement réabonne au nouveau périmètre.

**Blocked by:** 05 — Temps réel : cycle de vie, ré-armement et statut.

**Status:** ready-for-agent

**Surfaces :** souscription, stores d'événement, pages événement.

- [ ] Une modification d'un événement non ouvert n'entre pas dans le cache pendant qu'un autre événement est affiché.
- [ ] Le filtre est appliqué côté serveur, avec le même prédicat que le fetch de l'événement.
- [ ] Changer d'événement désabonne l'ancien filtre et enregistre le nouveau ; l'état « enregistrée » reflète l'événement courant.
- [ ] La ré-souscription au changement d'événement ne produit ni doublon de souscription ni fenêtre de réception hors périmètre.

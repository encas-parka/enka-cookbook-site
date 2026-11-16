# Garde d'appartenance sur l'update d'un share_link

> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: quick-win · Urgence: soon · Source: design droits recettes, run 26-11-16 · Ancre: pocketbase/pb_migrations/1791278800_rules_api_hardening.js:27-33

## Constat

La règle update de share_links est strictement `createdBy = auth` : un
participant quelconque de l'event peut désactiver ou réécrire un lien qu'il
n'a pas créé (la régénération elle-même est une update). `target_id` est un
texte, pas une relation : la règle API ne peut pas traverser vers l'event
cible pour vérifier l'appartenance.

## Impact

Limité : ids non devinables, métadonnées d'event non critiques, liens
auto-créés à la création de l'event. Mais la régénération (et la
désactivation) par un tiers reste une altération du partage sans garde.

## Reco

Hook `onRecordUpdateRequest("share_links")`, même style que
teams-owners-guard.pb.js : pour un non-créateur, vérifier le prédicat
participant sur la cible (link_type "event" → guestUsers / teams.members /
createdBy) avant de laisser passer. Le créateur conserve son update complet.
Voisin de 26-10-22_debt_share-link-get-or-create-race (invariant serveur sur
les liens actifs).

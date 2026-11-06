> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: `feat` · Urgence: `!` · Source: run superviseur temps réel (26-11-06), revue finale · Ancre: `docs/adr/0011-realtime-supervisor.md` § Contexte — note de montée de version

# Passe humaine : click-through du superviseur + faits serveur PB 0.41.1

Le run a livré le superviseur temps réel (ADR 0011, `db-sync/realtime-supervisor.ts`)
et la suite de conformité épingle la gestion **client** du SDK 0.28.1. Deux choses
ne sont pas prouvables hors d'un serveur et d'un navigateur :

- **Faits serveur non re-mesurés.** Ils ont été mesurés sur PocketBase 0.37.5 ;
  le runtime est passé à **0.41.1** (SDK inchangé). À re-confirmer : le `204`
  couvre la liste entière du lot ; `isSameAuth` refuse par `403` la
  re-souscription d'un `clientId` lié à une autre auth ; un filtre invalide ne
  produit aucune erreur au submit ; plafonds 1000 topics / 2500 caractères par
  topic. Un écart rouvre la politique de rejeu de l'ADR 0011.
- **Parcours multi-identités à deux navigateurs.** Le scénario de sortie est
  prouvé en test (wipe global → `reconcile()` → tout accusé, une livraison, badge
  serein), pas à l'écran. À rejouer sur le PB local (`bun run dev:pb`, comptes dev
  d'`AGENTS.md`) : boot visiteur → login A → changement d'identité sans logout
  (le chemin qui a produit le bug `user_*` de la revue) → logout → login B ;
  vérifier qu'aucune livraison de A n'atteint le cache de B, que la StatusBar ne
  clignote pas, et que la récupération `403` (socket recyclée) ramène le direct.

Test de sortie : les faits serveur sont re-écrits dans l'ADR 0011 avec leur date
de mesure et la version du runtime, et le parcours passe sans état bloqué.

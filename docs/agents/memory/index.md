# Mémoire projet — index

Carte des connaissances durables à lire avant de travailler. Cette mémoire ne
recopie pas les règles : elle pointe le doc porteur. Un contrat qui change se
met à jour dans son doc, puis la ligne d'index suit.

## Fichiers de mémoire

Aucun fichier propre à ce jour — les faits durables vivent dans les docs
adjacents ci-dessous (créer `architecture.md`, `pitfalls.md` ou
`ui-conventions.md` ici seulement pour ce qu'aucun doc ne porte).

## Docs adjacents

- `AGENTS.md` (racine) — commandes dev/vérification, pièges connus, contrats du
  dépôt ; à lire en premier.
- `GLOSSARY.md` — vocabulaire du domaine (Emprunteur d'équipe, Demande d'emprunt,
  Lien emprunteur, Espace emprunteur, etc.) ; à lire avant de nommer un concept.
- `docs/agents/adr-policy.md` — quand et comment écrire un ADR, et comment le
  citer.
- `docs/agents/issue-tracker.md` — tracker local Markdown, findings, tickets.
- `docs/adr/` — arbitrages ; en particulier 0014 (suppression de compte),
  0016 (garde d'écriture au geste), 0027 (pages publiques hors sync), 0029
  (emprunteurs d'équipe hors sync ; amendé le 26-12-2026 : lien emprunteur →
  événement sous prédicat participant), 0030 (duplication emprunteur : primitives
  extraites, parité ciblée, double-runtime réaffirmé), 0032 (primitive de
  cache mémoire par clé et identité), 0033 (projection `event_materiel` :
  champs dérivés du prêt écrits par le serveur, gestes participants bornés et
  tolérance API — amendé le 26-12-2026).
- `docs/pocketbase_collections.md` — schéma des collections, règles API, hooks
  et routes serveur ; source opérante du backend.
- `docs/pocketbase-flux-metier.md` — flux métier (stock, emprunts, parts,
  emprunteurs d'équipe, suppressions, pages publiques).
- `docs/pocketbase-prod-runbook.md` — cutover, promotion, exploitation prod,
  variables d'environnement (dont les modes dry-run mail) ; source unique de
  la version courante de PocketBase et des dépôt/releases officiels
  (§ *Version courante et sources officielles*).
- `docs/svelte-app.md` — architecture SPA, conventions, pages et espaces hors
  sync (dont l'Espace emprunteur).
- `docs/ui-conventions.md` — conventions UI/UX effectivement en vigueur
  (formulaires d'édition, modales, responsive, chrome).
- `docs/svelte-app-testing.md` — harnais, quelles suites lancer, pièges de test
  (jsdom, sondes PocketBase réelles).
- `docs/agents/domain.md` — comment consommer la documentation de domaine.
- `docs/local/comptes-dev.md` — comptes de démo locaux (non versionné).

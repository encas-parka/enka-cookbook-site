# Spike superviseur temps réel — capture du prototype (06-11)

Source primaire du spike décrit dans `.agents/plans/8_realtime-supervisor-target.md`
(§ « Évaluation du spike (06-11) ») et dans `docs/adr/0011-realtime-supervisor.md`.

- `supervisor.html` : prototype interactif autonome (double-clic, sans serveur
  ni build). Noyau pur du superviseur (~150 lignes, aucune dépendance), faux
  transport PocketBase, 8 scénarios guidés. Verdict : le modèle à cinq notions
  (déclaration, lot, accusé, non accusé, reset) tient au click-through.
- Jetable par convention tracker : supprimable quand implémenté ou rejeté —
  l'historique git est l'archive.

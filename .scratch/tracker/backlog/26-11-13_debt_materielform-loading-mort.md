> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: quick-win · Urgence: light · Source: revue de fin de run audit-suite-tests (13-11) · Ancre: svelte-app/src/lib/components/teamMatos/MaterielForm.svelte

# État `loading` mort dans MaterielForm

**Constat** — `MaterielForm` déclare `let loading = $state(false)` et ne
l'assigne jamais. Tous les `disabled={loading}` du formulaire sont donc
inertes. Les tests `RadioBadge` / `RadioBadgeGroup` ont été supprimés faute de
parent atteignant `disabled = true` ; la suppression a masqué la cause.

**Impact** — la garde d'envoi/disabled est décorative ; aucun test ne peut la
couvrir, et un futur lot pourrait croire la protection active.

**Reco** — trancher : retirer l'état et ses bindings, ou câbler `loading` sur
la soumission (et rouvrir les assertions `disabled`). Si la garde est voulue,
la tester au parent ; sinon, supprimer la surface morte.

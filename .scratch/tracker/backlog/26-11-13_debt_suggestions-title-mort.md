> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: quick-win · Urgence: light · Source: ticket 03 / revue de fin de run audit-suite-tests (13-11) · Ancre: svelte-app/src/lib/components/ui/Suggestions.svelte

# Prop `title` morte dans Suggestions

**Constat** — `Suggestions` déclare et rend une prop `title`, mais aucun parent
de production ne la passe. Le ticket 03 l'a marquée `[!]` et a retiré
l'assertion correspondante ; `maxSuggestions` (défaut 15 et chemin `Infinity`)
et `disabled` sont désormais couverts par des parents réels.

**Impact** — surface API morte ; un test ne peut pas la couvrir sans parent
réel, et la branche reste sans contrat.

**Reco** — supprimer la prop et son rendu, ou la câbler dans un parent qui en
a besoin. Mettre à jour le test parent si elle est câblée.

> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: quick-win · Urgence: light · Source: lot team-dashboard-layout 14-11 · Ancre: svelte-app/src/lib/components/dashboard/TeamDashboardCard.svelte:142, svelte-app/src/lib/components/dashboard/TeamMaterielCard.svelte:126, svelte-app/src/lib/components/dashboard/ExternalEventsCard.svelte:81, svelte-app/src/lib/components/dashboard/LatestRecipesCard.svelte:101, svelte-app/src/lib/components/documents/DocQuickAccess.svelte:68

- **Constat** : la classe de surface N2 du dashboard (`bg-base-200 rounded-box … max-md:border-t …`) est copiée dans cinq composants, avec des variantes de `gap` (3/4).
- **Impact** : toute évolution de la surface N2 doit être répercutée cinq fois ; une divergence silencieuse est déjà possible sur le `gap`.
- **Reco** : extraire une constante `dashboardSectionClass` (ou un `DashboardSection.svelte` si les en-têtes doivent aussi être unifiés) et faire passer les cinq racines par elle. À faire après stabilisation du layout, dans un commit dédié.

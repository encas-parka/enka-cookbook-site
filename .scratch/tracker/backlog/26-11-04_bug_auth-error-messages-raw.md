> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: bug · Lane: quick-win · Urgence: soon · Source: seam d'erreur d'action (04-11) · Ancre: svelte-app/src/lib/components/AuthModal.svelte:129, svelte-app/src/lib/routes/ResetPassword.svelte:100, svelte-app/src/lib/routes/VerifyEmailPage.svelte:43, svelte-app/src/lib/routes/JoinPage.svelte:110, svelte-app/src/lib/stores/GlobalState.svelte.ts:314

# Le canal d'authentification affiche encore le texto anglais du SDK

Le seam `reportActionError` (ADR 0009 §7) a fermé le canal d'action ; les
formulaires d'authentification restent hors périmètre : `AuthModal`,
`ResetPassword`, `VerifyEmailPage`, `JoinPage` et `GlobalState.authError`
posent `error.message` directement à l'écran, donc `Invalid credentials.` ou
`Failed to authenticate.`. Pire, deux sites pilotent sur le texte :
`error.message?.includes("already")` (AuthModal) et
`includes("Invalid") | includes("expired")` (ResetPassword) — un changement de
formulation PB casse la branche en silence.

Impact : même défaut que le ticket d'origine (message technique à l'écran), sur
un parcours où l'utilisateur est déjà bloqué, et branches fragiles non testées.

Reco : un `describeAuthError(err)` à côté de `describeActionError` (statuts et
`response.data.code`, jamais le message), remplacer les `includes(...)` par une
lecture des codes d'erreur PB, et couvrir les trois branches (email déjà pris,
lien expiré, identifiants invalides) par des fixtures du stub. Réutiliser la
règle structurelle existante en étendant son périmètre aux `.message` des
composants d'auth une fois les sites migrés.

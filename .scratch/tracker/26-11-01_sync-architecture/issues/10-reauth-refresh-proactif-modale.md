# 10: Re-auth C4 — refresh proactif, modale bloquante, statut expiré

Type: feat
Status: ready-for-agent
Blocked by: 09

**Ce que ce ticket livre** : la fin de la session zombie. Un onglet ouvert
au-delà de l'expiration du token (30 j après ce ticket) ne gèle plus les
données avec un statut trompeur « Serveur injoignable » : refresh silencieux
tant que c'est possible, modale de réauthentification bloquante en repli,
statut « Session expirée » distinct, et au boot un token expiré est **annoncé**
au lieu d'un downgrade visiteur silencieux.

**Détail** (spec §7, décision ticket 05 posture c) :

- **Migration PB** : durée du token `users` → 30 j (2 592 000 s).
- **Refresh proactif** : préambule de `resync()` et `startSession()` — si
  `isTokenExpired(token, 7 j)` (marge 7 j sur 30 j, détection locale SDK,
  zéro réseau) → `authRefresh()` ; rotation → `onAuthChange` même identité →
  purge idempotente no-op. Timer de sûreté 24 h best-effort côté app
  (throttlé par le navigateur — filet, pas mécanisme principal).
- **Modale bloquante** : `AuthModal` réutilisé avec prop bloquante
  (`dismissible: false` — croix, backdrop, Escape désactivés) + bandeau
  « session expirée » + échappatoire « Continuer sans compte » (logout
  propre → purge → home). Apparition **uniquement sur refus serveur**
  (401/400) ; échec réseau (`status === 0`) → statut `unreachable`, jamais
  de fausse modale. Message générique unique (PB ne distingue pas expiration
  et invalidation par changement de mot de passe).
- **Points d'apparition** : échec d'`authRefresh` au préambule ; 401/400
  remontés par `startSession`/`resync` (callback `onAuthError` de
  l'orchestrateur, l'app écrit le statut et ouvre la modale) ; boot avec
  token expiré — remplace le downgrade silencieux (`pb-auth.ts:53-58`,
  `authStore.isValid` false → aujourd'hui traité « jamais connecté ») :
  identité et cache conservés.
- **Au succès** : même compte → reste sur sa page, resync delta en fond, SSE
  rétabli ; autre compte → purge + hydratation neuve (invariants
  `GlobalState` inchangés).
- **Statut `expired`** ajouté au contrat (spec §6) : priorité d'affichage
  `expired > unreachable > disconnected > connected` dans StatusBar.

**Critères d'acceptance :**

- [x] Token dans la marge 7 j → refresh silencieux au resync, aucune UI
      — `#proactiveAuthRefresh` (`session-orchestrator.ts`), testé
      (« token en marge, refresh ok → phases nominales, issue true »).
- [x] 401/400 → modale bloquante + bandeau ; réseau coupé → « Serveur
      indisponible », jamais de modale — `#isAuthRefusal` (structurel),
      `onAuthError` → `expired` + `openAuthModal({ expired: true })` ;
      échec `status 0` → `unreachable` (testé).
- [x] Boot token expiré → modale, cache conservé ; « Continuer sans
      compte » → purge + home visiteur ; réauth même compte → reste sur sa
      page, données à jour — `getCurrentUser()` rend le record même quand
      `isValid` false ; `handleContinueWithoutAccount` /
      `handleLoginSuccess` (`wasExpired` + même identité → `notifyAuthSafety`,
      pas de redirection).
- [x] Statut « Session expirée » distinct de « Connexion perdue » dans la
      StatusBar — `ServerStatus` + priorité `expired > unreachable >
      disconnected > connected`.
- [ ] Click-through deux navigateurs (session expirée d'un côté, active de
      l'autre) ; `bun run check` + tests verts, une fois (log `/tmp/opencode`)
      — check et suite verte le 02-11 (`/tmp/opencode/check-10-reauth.log`,
      `/tmp/opencode/tests-10-reauth.log`, 110 fichiers / 747 tests) ;
      **passe humaine restante** (`clickthrough.md` § Ticket 10).

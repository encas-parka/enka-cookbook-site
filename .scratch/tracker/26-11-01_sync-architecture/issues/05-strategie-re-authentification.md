# Stratégie de re-authentification après expiration

Type: grilling
Status: resolved
Blocked by: 02

## Question

Quelle posture face à l'expiration du token users — **7 jours** côté serveur (604 800 s ;
l'audit avait initialement lu 24 h en confondant avec la durée `_superusers`, corrigé par
la recherche) — sachant que le mode de défaillance actuel est réel : aucun `authRefresh`
dans l'app, aucun traitement des 401 → onglet ouvert au-delà de 7 j = session zombie
(fetchs/SSE en 401, statut « Serveur injoignable » trompeur, données gelées, aucune
invitation à se reconnecter) ?

Faits cadrants de la recherche « Sémantique auth PocketBase » (résolue) :
- `authRefresh` exige un token **encore valide** → refresh forcément **proactif** ;
  une fois expiré, re-login obligatoire.
- Rotation du JWT à chaque refresh, expiration **glissante** (`now + durée`) ;
  tokens stateless, pas de sessions serveur.
- Changement de password/email → **tous** les appareils invalidés ; aucune liste de
  révocation ni endpoint « sessions ».

Options à peser :
- **(a)** 7 j inchangés + refresh proactif silencieux (au resync / retour de visibilité,
  quand `pb.authStore.isValid` indique une expiration proche — vérifiable localement sans
  réseau) + modale de reconnexion en repli si le refresh est refusé ou le token expiré.
- **(b)** Allonger au-delà de 7 j (14-30 j) pour rendre l'expiration marginale — l'auteur
  penchait a priori pour allonger ; à re-weigher avec la vraie valeur (7 j) en main.
- **(c)** Combinaison.

Décision conjointe (sécurité + UX) — l'exposé pédagogique ouvrira la session.

## Answer

Posture **(c)** : refresh proactif + modale de repli + token allongé. Le refresh et le repli
couvrent des défaillances qu'aucune durée ne supprime (réseau, rotation, invalidation par
changement de mot de passe) ; la durée ne gouverne que la friction du retour d'un absent.

1. **Token `users` : 30 j** (2 592 000 s) — config de la collection côté PocketBase
   (exécution). Arbitrage assumé : données peu sensibles, pas de révocation serveur
   (kill-switch = changement de mot de passe, quelle que soit la durée), retour occasionnel
   sans re-login.
2. **Refresh proactif** : branché sur l'orchestrateur resync existant (visibilitychange /
   online / reconnexion SSE) **+ timer de sûreté** 24 h best-effort (onglets longtemps en
   arrière-plan ; throttlé par le navigateur, d'où le filet modale). Déclenché seulement si
   l'expiration tombe dans la marge — détection **locale sans réseau** : le SDK décode déjà
   `exp` dans `isValid` et exporte `isTokenExpired(token, marge)` (reco : marge 7 j sur 30 j).
   Rotation du token → `onAuthChange` même identité → pas de purge (invariant mono-identité
   idempotent, déjà confirmé dans `GlobalState`).
3. **Repli : modale de réauthentification bloquante avec échappatoire** — `AuthModal`
   réutilisé tel quel avec une prop bloquante (`dismissible: false` : croix, backdrop et
   Escape désactivés) + bandeau « session expirée » ; connexion + mot de passe oublié inclus.
   - **Échappatoire « Continuer sans compte »** : déconnexion propre → purge cache
     mono-identité → redirection home → mode visiteur. Au boot, cette issue rejoint le
     comportement actuel (visiteur + purge), mais annoncé au lieu de silencieux.
   - **Apparition uniquement sur refus serveur** (401/400) ; échec réseau
     (`ClientResponseError.status === 0`) → statut « Serveur indisponible » inchangé,
     jamais de fausse modale. Message générique unique : PocketBase ne permet pas de
     distinguer expiration et invalidation par changement de mot de passe.
   - **Au succès** : `onAuth_success` — l'utilisateur reste sur sa page, resync delta en
     tâche de fond via l'orchestrateur, SSE rétabli ; même compte = cache conservé,
     autre compte (ou inscription) = purge + hydratation neuve, invariants existants.
   - **Boot avec token expiré** : même modale, identité et cache conservés — remplace le
     downgrade visiteur silencieux actuel (`initializeAuth` traite aujourd'hui l'expiration
     comme « jamais connecté »).
4. **Statut StatusBar « session expirée » distinct** de « Connexion perdue » (le remède
   diffère : se ré-authentifier ≠ attendre le réseau) ; contrat exact des callbacks → spec.

Faits établis en route (matière pour le spec) :
- `pb.authStore.isValid` décode le JWT (passe à `false` à l'expiration, sans réseau) ;
  `isTokenExpired(token, marge)` exporté par le SDK ; auto-refresh SDK superusers seulement,
  pattern doc = `isValid && authRefresh()`.
- Mécanique du zombie : `GlobalState.#user` est un snapshot boot/login — l'expiration ne
  déclenche aucun événement, `isAuthenticated` reste true, tout passe en 401 ; écritures =
  rollback Dexie (pas de file d'attente durable) ; SSE mort → « Connexion perdue », label
  réseau pour un problème d'auth ; boot expiré → downgrade visiteur silencieux + purge boot.

Mécanique tranchée par l'agent, ajustable à l'écriture du spec (ticket 06) : marge 7 j,
timer 24 h, wording du bandeau, masquage ou non du lien inscription en mode réauth.

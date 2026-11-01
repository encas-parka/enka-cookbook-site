# Sémantique auth PocketBase

Type: research
Status: resolved

## Question

Quelle est la sémantique exacte de `authRefresh` sur PocketBase et de l'expiration des
tokens users ?

Points à faire tomber (docs officielles + tests probes si utile) :
1. `authRefresh` exige-t-il un token **encore valide** (→ refresh proactif obligatoire,
   impossible une fois expiré) ? Le nouveau token est-il roté ? L'expiration est-elle
   glissante (prolongée depuis maintenant) ou alignée sur la session d'origine ?
2. Invalidation : un changement de mot de passe invalide-t-il les tokens existants ?
   Peut-on invalider les sessions d'autres appareils ? Y a-t-il une liste de révocation ?
3. Durée conseillée pour une app web occasionnelle ; différences users vs superusers ;
   l'auto-refresh du SDK JS (0.28) ne concerne que les superusers — confirmer.

Contexte (audit C4) : token users = 86 400 s
(`pocketbase/pb_migrations/1791277647_collections_snapshot.js` ~L427), aucun `authRefresh`
dans `svelte-app/src/lib/services/pb-auth.ts` → au-delà de 24 h d'onglet ouvert : fetchs et
SSE en 401, resync affiche « Serveur injoignable » (trompeur), données gelées, jamais
d'invitation à se reconnecter.

Livrable : `.scratch/research/26-11-01_semantique-auth-pocketbase.md` — sourcé et daté.

## Answer

Résolu le 01-11 — rapport complet :
[`.scratch/research/26-11-01_semantique-auth-pocketbase.md`](../../.scratch/research/26-11-01_semantique-auth-pocketbase.md)
(sourcé code PB v0.37.5 + master, SDK JS v0.28.1, docs v0.41.1).

Faits saillants :
- **`authRefresh` exige un token non expiré** (middleware `loadAuthToken` ignore les
  tokens expirés → 401). Le refresh est donc forcément **proactif** ; une fois expiré,
  re-login obligatoire.
- **Rotation : oui** — nouveau JWT (`refreshable: true`, même `tokenKey`), expiration
  **glissante** (`exp = now + durée`) ; tokens 100 % stateless, pas de sessions serveur.
- **Invalidation** : changement de **password OU d'email** → rotation du `tokenKey` →
  **tous** les tokens de **tous** les appareils invalidés ; changement d'`AuthRule` →
  rotation du secret de collection → toute la collection invalidée. **Aucune liste de
  révocation, aucun endpoint « sessions »** ; « déconnecter les autres appareils » =
  changer son mot de passe (déconnecte aussi l'appareil courant).
- **Durées** : bornes 10 s → ~3 ans ; défauts install v0.37.5 : users **7 j**,
  `_superusers` **1 j** ; v0.39.0 abaisse le défaut des *nouvelles* collections à 5 j
  (sans effet sur les existantes). Pas de reco officielle.
- **SDK JS 0.28.1 confirmé** : `autoRefreshThreshold` armé uniquement pour superusers,
  mécanisme request-driven ; `pb.authStore.isValid` vérifie `exp` **localement** —
  détection d'expiration imminente sans appel réseau.
- **⚠️ Correction de prémisse d'audit** : dans ce repo, `users` = **604 800 s (7 j)**,
  pas 86 400 s — les 24 h lues lors de l'audit étaient la durée `_superusers` (les deux
  blocs du JSON de snapshot sont triés par clés). Vérifié migration **et** `pb_data`. Le
  mode de défaillance (aucun `authRefresh`, 401 jamais observés) reste exact ; le
  déclencheur devient « onglet ouvert > 7 jours », pas « > 24 h ».
- **Diff 0.37 ↔ 0.40/0.41** : aucune évolution de la sémantique auth ; notables :
  v0.38.1 déconnecte le realtime au changement de secret, v0.39.0 durées par défaut.

Input reporté vers « Stratégie de re-authentification après expiration » (débloquée).

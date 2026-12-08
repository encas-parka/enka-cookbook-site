# Récupération d'accès au cutover — authentification PocketBase

Scope: stratégie d'authentification au cutover Appwrite → PocketBase — détection
de l'identité legacy, contexte cutover dans la modale d'auth, connexion par code
OTP, réinitialisation avec auto-login, marqueur de compte migré. Lire avant de
modifier une surface d'authentification (`pb-auth.ts`, `AuthModal.svelte`,
`ResetPassword.svelte`, `GlobalState`) ou un template d'email PB.
Maintenance: mettre à jour quand une porte d'authentification, une durée de
jeton, un template ou une règle de détection change. Le pipeline d'import et la
promotion prod restent dans [`scripts_dev/doc_migrationPb.md`](../scripts_dev/doc_migrationPb.md)
et [`pocketbase-prod-runbook.md`](pocketbase-prod-runbook.md) ; ce doc décrit le
contrat côté app et la politique de récupération.

## Pourquoi

Les mots de passe Appwrite sont hashés en **argon2** et ne se portent pas dans
PocketBase (**bcrypt**). L'import crée donc des comptes dont le mot de passe est
aléatoire et inconnu de l'utilisateur. Au cutover, chaque compte est déconnecté :
l'utilisateur voit l'accueil visiteur, son ancien mot de passe échoue, et il
conclut que son compte a disparu. La récupération doit expliquer le cutover et
rendre l'accès en un geste, sans dépendre d'un lookup pré-authentification.

## Portes d'authentification

`passwordAuth` et `otp` sont **activés ensemble** sur la collection `users`
(`pocketbase/pb_migrations/1791277647_collections_snapshot.js`). Le mot de passe
reste disponible pour tous ; le code OTP est une seconde porte permanente, pas
un remplacement.

| Paramètre | Valeur | Source |
| --- | --- | --- |
| Identité mot de passe | `email` | options `users` |
| Code OTP | 8 chiffres, durée **180 s** | `otp.length`, `otp.duration` |
| Jeton de reset | 1800 s (30 min) | `passwordResetToken.duration` |
| Jeton de vérification | 259 200 s | `verificationToken.duration` |

L'email OTP contient le code et rien d'autre comme secret : **le code se saisit
dans la modale**, jamais porté par une URL. Le template est en français, à la
marque de l'app, avec `{OTP}` seul.

## Détection de l'identité Appwrite

Le module pur (`svelte-app/src/lib/auth/legacy-appwrite.ts`) expose deux lectures,
sans effet de bord :

- `hasLegacyAppwriteIdentity()` — vrai si `localStorage['appwrite-user-id']` ou
  `localStorage['appwrite-user-email']` porte une valeur non vide (blancs et
  chaînes `"undefined"`/`"null"` comptent comme absentes), ou, à défaut, si
  `localStorage['cookieFallback']` contient une clé `a_session_*` (fallback du
  SDK Appwrite 21.5.0). Un JSON invalide vaut faux.
- `readLegacyAppwriteEmail()` — renvoie `localStorage['appwrite-user-email']`
  ou `null`, pour préremplir les actions de récupération.

**`EnkaDB` ne participe pas à la détection** : les visiteurs non authentifiés y
cachent aussi les recettes publiques. Seule une trace d'identité Appwrite
compte. La détection est en **lecture seule** : les clés legacy restent en place
pendant toute la fenêtre de stabilité, où un onglet legacy peut encore
s'appuyer sur `cookieFallback`.

Un utilisateur ayant explicitement fait « logout » avant le cutover, ou dont la
session date d'avant février 2026, n'a pas de trace : le bloc de récupération
après échec de connexion le couvre.

## Contexte cutover dans la modale

Aucune notice au boot. Le contexte vit dans la **modale d'authentification**,
calculé par `openAuthModal` et `requestAuth` :

```mermaid
flowchart TD
    A[Ouverture de la modale] --> B{cutoverResolved posé ?}
    B -->|oui| Z[Pas de bandeau]
    B -->|non| C{Session PocketBase ?}
    C -->|oui| Z
    C -->|non| D{Trace Appwrite ?}
    D -->|non| Z
    D -->|oui| E[Bandeau cutover]
    E --> F[Lien de définition]
    E --> G[Code de connexion]
    E --> H[Mot de passe existant]
```

Le drapeau `cutover` vaut donc `trace Appwrite && !session PB &&
!enka-cutover-resolved`. Le bandeau est rendu dans les vues **login,
inscription et mot de passe oublié** ; il ne remplace pas le formulaire. Il
explique que la session a été fermée, que les données sont conservées et que
l'ancien mot de passe ne fonctionne plus. L'email est prérempli depuis
`readLegacyAppwriteEmail()` quand il est présent.

Le bandeau se ferme sans `logout()` ni purge. Le mode `expired` (session
refusée) force `cutover = false` et garde son bouton « Continuer sans compte »
avec son `logout()`.

## Marqueur navigateur de résolution

La clé `localStorage['enka-cutover-resolved']` est posée dès qu'une **session
PocketBase est établie** : boot avec session, login mot de passe, reset
auto-login, connexion OTP. Elle n'est pas posée à la fermeture du bandeau et
survit à un logout : le bandeau ne réapparaît pas. Les clés legacy restent
intactes ; c'est ce marqueur qui évite les répétitions.

## Marqueur de compte migré

Le champ booléen `passwordResetRequired` sur `users` signifie « l'utilisateur ne
connaît pas de mot de passe valide ». Défaut faux, non masqué : le client le lit
dans son propre record après authentification.

| Moment | Effet |
| --- | --- |
| Import des users (`3-import-pb.ts`) | passe à `true` pour chaque compte migré |
| Rejeu `--upsert` | **exclu du PATCH**, comme `password`/`passwordConfirm` |
| Reset confirmé (hook `onRecordConfirmPasswordResetRequest`) | repasse à `false` avant sauvegarde |
| Script dev `reset-dev-passwords` | repasse à `false` |
| Connexion OTP | **reste `true`** (aucun mot de passe choisi) |
| Nouvel inscrit | faux par défaut |

Aucune route publique ne consulte ce marqueur pour un email donné : il sert
uniquement après authentification (record du client) ou côté serveur (hook,
scripts, futures audiences). L'anti-énumération de PocketBase reste la règle —
`204` sur un reset inconnu, `otpId` factice sans record.

## Parcours de récupération

### Échec de connexion (400)

La modale affiche un bloc « Compte créé avant le cutover ? » avec deux actions :
recevoir un lien de définition et demander un code. Les deux réutilisent
l'email déjà saisi. **Aucune requête ne part avant le clic.** Le message
d'erreur reste générique (« Email ou mot de passe incorrect. ») ; l'explication
est portée par le bloc.

### Doublon d'inscription

Sur un `400 validation_not_unique`, la modale affiche « Un compte existe déjà
avec cet email » avec trois actions : se connecter, recevoir un lien, recevoir
un code. Aucun email ne part automatiquement — le reset automatique sur doublon
est retiré.

### Connexion par code OTP

1. Vue de demande : `requestOTP(email)`, l'`otpId` est mémorisé, bascule sur la
   saisie.
2. Vue de saisie : `authWithOTP(otpId, code)`. Un code invalide ou expiré
   affiche « Code invalide ou expiré » et permet de recommencer.
3. Un `429` affiche « Trop de tentatives — réessayez plus tard ».
4. L'UI affiche la durée de 180 s et un bouton de renvoi. PocketBase plafonne à
   10 OTP récents et applique son rate limit.
5. Une authentification OTP réussie passe par `onAuth_success`, comme le login
   mot de passe. Le marqueur `passwordResetRequired` ne bouge pas.

L'état OTP (email, `otpId`, code, décompte) et les blocs de récupération
sont réinitialisés à l'ouverture de la modale et au changement de vue ; la vue
d'ouverture est portée par `initialView` (ou `showLogin` à défaut).

Compte à rebours de renvoi : **2 minutes** pour le lien (cooldown PB par
compte), décompte court pour le code (rate limit OTP). Le texte de confirmation
reste générique : « Si un compte existe, un email vient de partir. »

### Réinitialisation avec auto-login

La page `/reset-password` confirme le nouveau mot de passe, puis se connecte
immédiatement avec l'email porté par le jeton et le nouveau mot de passe, et
emprunte la même fin de connexion que la modale
(`completeLoginAfterAuth` : cache local prêt, présence, toast) avant de
naviguer vers le tableau de bord (ou la cible mémorisée). Un reset réussi
invalide les sessions précédentes (comportement PocketBase) ; l'auto-login
évite une seconde connexion.

| Cas | Comportement |
| --- | --- |
| Reset réussi, auto-login réussi | session établie, navigation |
| Reset réussi, auto-login échoué | « Votre mot de passe a bien été modifié. Connectez-vous avec votre nouveau mot de passe. » + modale avec email prérempli |
| Email du jeton illisible | repli sur la modale avec email prérempli quand il est connu, sinon modale simple |
| Lien invalide ou expiré (400/404) | « Ce lien est invalide ou a expiré » + « Recevoir un nouveau lien » ouvre la vue « mot de passe oublié » |

Hygiène d'URL : le jeton est retiré de l'URL après lecture
(`replaceState`), une balise `<meta name="referrer" content="no-referrer">`
est posée, et le jeton n'est jamais loggé.

### Page compte

Marqueur vrai → la section « Modifier le mot de passe » (qui exige l'ancien mot
de passe) devient une action **optionnelle** « Définir un mot de passe » :
`requestPasswordReset` + toast. Marqueur faux → formulaire actuel inchangé. Le
client n'écrit jamais le mot de passe : le lien de reset est la seule voie V1.

## Règle `oldPassword` de PocketBase

À la création d'un record auth, `password` est requis. Sur un update qui change
le mot de passe, `oldPassword` est requis, sauf via `manageRule` ou superuser
(`forms/record_upsert.go`). Conséquence : un client authentifié ne peut pas
redéfinir son mot de passe sans le connaître. La V1 définit donc le mot de passe
**par le lien de reset** ; aucune route custom de définition n'existe. Une route
serveur dédiée reste une option V2, hors de ce contrat.

## Templates et erreurs

Les templates de migration utilisent `{APP_URL}` ; les hooks JSVM continuent
d'utiliser `ENKA_BASE_URL`. Pas de mélange.

| Template | Cible |
| --- | --- |
| Reset | `{APP_URL}/reset-password?token={TOKEN}` |
| Vérification | `{APP_URL}/verify-email?token={TOKEN}` |
| OTP | code `{OTP}` seul, en français, sans lien |

Le vocabulaire d'authentification gagne une nature « code OTP » avec le message
« Code invalide ou expiré ». Le message d'identifiants reste générique ;
l'explication du cutover est portée par les blocs, jamais par le message.

## Limites de population (V1)

- Le contexte cutover n'apparaît qu'avec une trace d'identité Appwrite. Un
  nouvel appareil sans trace est couvert par le bloc après échec de connexion et
  le bloc sur doublon, pas par une bannière.
- Le mode V1 s'arrête là : pas de notice au boot, pas de route serveur de
  définition de mot de passe, pas d'outil d'administration de communication, pas
  de suivi `lastLoginAt`, pas de nettoyage des clés legacy avant la fin de la
  fenêtre de stabilité.
- La métrique de sortie est le count des comptes `passwordResetRequired = true`.
  Elle ne tombe pas à zéro si des utilisateurs restent en OTP permanent ; c'est
  une cible de rappel, pas un critère de panne.

## Comptes dev

Le script `reset-dev-passwords` lit la liste `DEV_USERS` dans
`scripts_dev/.env.local` (gitignoré ; le fichier reflète
`docs/local/comptes-dev.md`, non versionné) et efface `passwordResetRequired`.
Il ne patche que la collection `users`, **jamais `_superusers`** ; le superuser
de production est géré manuellement (runbook). Les comptes dev ne sont pas
dupliqués dans cette doc durable.

## Références

- Modale et parcours : [`svelte-app/src/lib/components/AuthModal.svelte`](../svelte-app/src/lib/components/AuthModal.svelte)
- Service d'auth : [`svelte-app/src/lib/services/pb-auth.ts`](../svelte-app/src/lib/services/pb-auth.ts)
- Page de reset : [`svelte-app/src/lib/routes/ResetPassword.svelte`](../svelte-app/src/lib/routes/ResetPassword.svelte)
- Orchestration de session : [`flux-session.md`](flux-session.md)
- Schéma `users` et règles : [`pocketbase_collections.md`](pocketbase_collections.md)
- Cutover prod, emails et superuser : [`pocketbase-prod-runbook.md`](pocketbase-prod-runbook.md)

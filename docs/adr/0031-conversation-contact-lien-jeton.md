# ADR 0031 — Conversation de contact par lien à jeton : la demande est le fil, page minimale, réponse visiteur

> Statut : accepté (25-12-2026). Complète
> [ADR 0027](0027-pages-publiques-hors-sync.md) (la demande reste hors sync et
> hors temps réel). La règle opérante vit dans
> [`pocketbase_collections.md`](../pocketbase_collections.md) § Collection
> `team_contact_requests`, § Collection `team_pages` et § Routes des pages
> publiques d'équipes ; le flux et la rétention vivent dans
> [`pocketbase-flux-metier.md`](../pocketbase-flux-metier.md) § Pages publiques
> d'équipes — annuaire, formulaire, réponse et rétention.

## Contexte

Une demande de contact (`team_contact_requests`) porte le message initial du
visiteur et un fil `replies` écrit par l'équipe. La réponse part par email au
visiteur, avec `Reply-To = team_pages.contactEmail`. Le visiteur n'a aucun
moyen de répondre dans l'application : soit il écrit à l'adresse publique de
l'équipe — hors application, hors fil, hors rétention — soit il répond à
l'email de l'équipe, qui arrive dans la boîte d'un membre.

Le lot veut une conversation à deux voix sans compte visiteur, sans nouvelle
collection ni moteur de sync : un lien à jeton rendu au visiteur dans l'email
de réponse, une page publique minimale où il voit la chronologie et peut
répondre, et un compte rendu à l'équipe. L'opt-out par page doit laisser une
équipe garder la conversation entièrement dans ses emails.

## Décision

1. **La ligne `team_contact_requests` est la conversation.** `messages` (json,
   ex-`replies`, migration de données explicite) est un fil append-only à deux
   voix : `{ at, author: "team" | "visitor", byName, body, emailOk }`,
   `author` absent ou inconnu vaut `team`, `emailOk` ne vaut que pour un
   message d'équipe. Le message initial reste `message`. Une réponse visiteur
   repasse `status = "new"` (rouvre `archived`) et notifie l'équipe. Le champ
   `subject` (text, max 150, une ligne) porte l'objet saisi au formulaire.
2. **Capability URL minimale pour le visiteur.** Chaque demande porte
   `replyToken` (32 caractères alphanumériques, `$security.randomStringWithAlphabet`
   côté serveur, unique, champ `hidden`). Le lien
   `/cantines/{slug}/conversation/{token}` est la seule porte : la page n'a pas
   besoin d'être publiée, tout échec rend le même 404 (aucune énumération),
   aucun index (`noindex`), aucun cache (`no-store`) et aucun référent
   (`Referrer-Policy: no-referrer`) pour ne pas fuir le jeton. La page
   n'affiche que des dates Europe/Paris et le canal (visiteur / équipe), jamais
   un corps, un nom ou un email ; le formulaire accepte un corps de 1 à 2000
   caractères, l'ajoute au fil et notifie l'équipe.
3. **`Reply-To` par défaut = expédition no-reply + lien.** La réponse de
   l'équipe emporte `Reply-To = mailer.getSenderAddress()` et un bouton vers
   le lien de conversation (`ENKA_BASE_URL` requis, échec fermé). L'opt-out
   par page (`team_pages.replyViaContactEmail = true`, défaut faux) pose
   `Reply-To = contactEmail`, retire le bouton et invite à répondre
   directement à l'email : la conversation quitte l'application.
4. **Sujet d'email construit.** `buildContactSubject` forme
   `<équipe> - contact|proposition : <objet>` (nom d'équipe borné à 30
   caractères avec `…`, `<type> : <objet>` sans nom) ; les sujets historiques
   restent les replis quand l'objet est vide. La notification de nouvelle
   demande et celle d'une réponse visiteur (`notifyContactVisitorReply`)
   partagent destinataires, dry-run et best-effort.

## Alternatives rejetées

- **Ingestion des réponses email** (`reply+token@` ou webhook/IMAP) : exige
  une boîte entrante, un parseur MIME, une authentification d'expéditeur et
  une dépendance fournisseur, pour un besoin qui se satisfait d'un lien rendu
  par l'email de l'équipe. La question des réponses humaines au no-reply
  reste ouverte (voir Conditions de réouverture).
- **Collection `conversations` / `messages` séparée** : un record par message
  ajouterait règles API, cascade, rétention, purge et surfaces à maintenir
  pour un volume faible ; une ligne par conversation porte déjà la rétention
  12 mois et les droits membres.
- **Afficher le fil complet derrière le jeton** : quiconque obtient le lien
  verrait tout l'historique, y compris les emails et noms ; la page minimale
  limite la fuite du jeton aux dates et canaux et ne donne que le droit
  d'ajouter une réponse visiteur.
- **`Reply-To = contactEmail` par défaut** : envoie les réponses humaines
  dans la boîte de l'équipe, hors application ; c'est l'opt-out explicite qui
  garde ce choix, pas le défaut.

## Conséquences

- Le lien est une capacité : sa fuite expose la chronologie (dates + canal) et
  permet d'ajouter des réponses visiteur, jamais de lire les corps, noms ou
  emails. Le jeton n'est pas exposé par l'API (`hidden`) et n'est rendu qu'au
  bouton de l'email de réponse.
- Chaque échange (réponse équipe, réponse visiteur, changement de statut)
  rafraîchit `updated` : la rétention de 12 mois après le dernier échange est
  inchangée et couvre les conversations actives. En opt-out, la conversation
  quitte l'application ; la demande reste jusqu'à la purge calculée sur
  `updated`.
- La page de conversation hérite du préfixe `/cantines/` pour le rate-limit ;
  aucun compteur dédié n'est créé. Le formulaire n'a ni honeypot ni nouveau
  plafond : le jeton rare et la borne de corps suffisent au lancement.
- Les réponses humaines envoyées directement au no-reply quand le visiteur
  ignore le bouton ne sont pas ingérées : seule une modification du canal
  email les rattraperait.

## Conditions de réouverture

- **Ingestion des réponses email nécessaire** : si l'équipe reçoit des
  réponses utiles au no-reply, l'alternative `reply+token@`/webhook redevient
  la première option et un amendement doit couvrir le parsing et l'autorité.
- **Volume ou pagination du fil** : un `messages` json unique devient coûteux
  à lire/écrire ou à purger ; une collection de messages redevient justifiée.
- **Fuite ou abus du jeton** : des signaux de partage de liens ou de
  réponses massives rouvrent la portée de la capacité (expiration, rotation,
  invalidation, rate-limit dédié, limitation d'affichage).
- **Affichage du fil complet au visiteur** : un besoin produit explicite
  rouvre la frontière de confidentialité de la page minimale.

## Références

- Règle opérante : [`pocketbase_collections.md`](../pocketbase_collections.md)
  § Collection `team_contact_requests`, § Collection `team_pages`, § Routes
  des pages publiques d'équipes.
- Flux et rétention : [`pocketbase-flux-metier.md`](../pocketbase-flux-metier.md)
  § Pages publiques d'équipes — annuaire, formulaire, réponse et rétention.
- Exploitation : [`pocketbase-prod-runbook.md`](../pocketbase-prod-runbook.md)
  § 10. Pages publiques d'équipes — routage, cache edge et exploitation.

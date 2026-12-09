# ADR 0021 — Barrière d'identité à jeton opaque et autorité unique d'identité

> Statut : accepté (10-12-2026). Ce ADR enregistre l'arbitrage et son coût.
> La règle opérante vit dans `svelte-app/src/lib/db-sync/README.md`
> § Invariant d'identité du cache, dans `docs/flux-session.md`
> § Transitions d'identité inter-onglets et dans `GLOSSARY.md` — aucune copie
> de ces règles n'est faite ici. L'adoption inter-onglets est portée par
> l'amendement du 09-12 de l'ADR 0011 ; la section de l'ADR 0007 sur la
> suspension reste historique, non réécrite.

## Contexte

Une même question — « cette passe concerne-t-elle encore l'identité affichée ? » —
recevait trois réponses : les règles PocketBase (autorisation et périmètre de
lignes), la génération du moteur de fetch (barrière d'écriture), et des
comparaisons d'identité recopiées dans six stores. Les comparaisons étaient
**post-écriture** : elles ne protégeaient que le verdict d'affichage, jamais la
ligne Dexie que lisent les ponts réactifs. Les confirmations CRUD n'étaient
couverttes par aucune barrière : une réponse confirmée après un changement de
compte réinsérait une ligne du compte sortant dans le cache du suivant.

L'identité était écrite à deux endroits : le record de l'`authStore` PocketBase
(SDK, `localStorage`) et le miroir `$state` de `GlobalState`, à des instants
différents. Le token et IndexedDB étant partagés par tous les onglets du profil,
un changement de compte dans un onglet laissait l'autre écran figé sur
l'identité sortante avec une modale bloquante, alors que la base partagée était
déjà repeuplée.

## Décision

1. **Une seule primitive possède la réponse** : un mandat opaque, capturé avant
   le réseau et revérifié au dernier point avant chaque écriture du périmètre
   déclaré — fetch, livraison realtime, tombstones, confirmations, miroirs
   d'intention et écritures locales privées des stores. Le noyau ne connaît
   aucun identifiant métier : ni utilisateur, ni événement ; l'application lui
   fournit un jeton qu'il ne peut ni deviner ni fabriquer. L'armement est
   synchrône, avant toute opération Dexie et avant publication de la nouvelle
   vue.
2. **Le record d'identité de l'`authStore` est la seule autorité.** L'état
   applicatif en est une vue en lecture, alimentée par la notification du SDK ;
   aucun autre site ne l'écrit. Identité et validité du token sont deux notions
   distinctes : un token localement expiré conserve son record, et c'est le
   refresh proactif qui tranche. Toute transition arme la barrière avant que la
   vue ne bascule, y compris quand elle vient d'un autre onglet.
3. **Une issue locale par passe, observateur obligatoire.** Le vocabulaire
   fermé, ce qui alimente un verdict et ce qui n'en alimente pas vivent dans
   `GLOSSARY.md` et dans le README de la lib — ils ne sont pas recopiés ici.
   L'arbitrage porte sur la contrainte : une passe sans observateur ni valeur
   d'issue inventée n'existe plus, et les signatures d'opérations restent
   inchangées.
4. **Le périmètre est déclaré et testé.** Moteur, deux miroirs, confirmations et
   écritures privées inventoriées sont barrés ; les tables publiques ou
   dérivées en sont exclues avec motif. Un test d'architecture fait échouer
   toute écriture directe non classée et toute collection privée sans jeton
   armé. Le changement d'événement reste une préoccupation locale des stores
   event-scoped : aucun identifiant d'événement n'entre dans le noyau.
5. **La sortie est agrégée.** L'ordre et la condition du marqueur sont portés
   par `docs/flux-session.md`. L'arbitrage est qu'une panne IndexedDB ne doit
   jamais laisser un compte connecté : un participant en échec n'arrête ni les
   suivants ni l'effacement du token.

## Alternatives rejetées

- **Les gardes `uid` post-await des stores.** Elles protégeaient le verdict de
  passe, pas la donnée déjà écrite, et multipliaient la même question sur six
  sites. Supprimées au profit de l'issue de passe portée par la lib ; les
  gardes de geste restent, conformément à l'ADR 0016.
- **Un `AbortSignal` comme garantie.** L'ADR 0008 l'écarte déjà : une réponse
  déjà livrée à la boucle JS n'est pas annulable par un abort ; seul le
  dernier point d'écriture peut trancher.
- **Un jeton d'événement ou la génération de session dans le noyau.** La
  génération de session abandonne des protocoles realtime, elle ne barre pas
  Dexie ; l'epoch d'événement est un changement de scope, pas d'identité.
- **Une seconde identité writable dans l'état applicatif**, doublée du gel et
  d'une modale impérative. L'adoption inter-onglets est tranchée par
  l'amendement du 09-12 de l'ADR 0011 : la base partagée est déjà repeuplée par
  l'onglet qui a changé de compte, l'écran doit la suivre.
- **Un observateur d'issue optionnel avec valeur par défaut.** C'était la
  compatibilité de la phase d'expansion : une passe sans appelant migré ne
  remontait rien, ou remontait un succès fabriqué. Retirée en dernier, une fois
  tous les appelants migrés.

## Conséquences

- Une seule source de vérité pour l'identité affichée et un seul endroit où
  la question de la passe est tranchée : un store nouveau ne peut pas
  réintroduire le bug en recopiant une garde.
- Une application qui adopte db-sync déclare son scope une fois et fournit un
  jeton opaque : elle peut changer d'autorité d'identité sans fourcher la lib.
- Les verdicts d'UI dérivent de l'issue réelle de la passe : « à jour » signifie
  qu'une passe a réellement complété pour l'identité affichée.
- Les commentaires et les docs opérants décrivent ce que le code garantit ; la
  section de l'ADR 0007 sur la suspension est historique et remplacée — la
  corriger serait une supersession déguisée, pas un amendement.

## Conditions de réouverture

- Une nouvelle écriture directe sur une table privée échappe au test
  d'architecture : le périmètre déclaré ne couvre plus le code réel.
- PocketBase cesse de partager le token et IndexedDB entre onglets : la
  contrainte d'adoption immédiate tombe avec la cause qui la justifiait.
- Le jeton doit porter une signification métier (locataire, espace de travail) :
  l'opacité est alors une limite, pas une garantie.
- Le coût mesuré de la revérification au dernier point devient prohibitif sur
  un chemin d'écriture à haut débit — à mesurer, pas à supposer.

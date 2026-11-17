# ADR 0015 — Bail d'édition : primitive partagée et contrat de libération

> Statut : accepté (16-11-2026). Complète l'ADR 0007 (cycle de vie realtime :
> l'exemption `locks` reste ancrée dans le service) et l'ADR 0009 (canaux
> d'erreur : le bail n'emprunte aucun d'entre eux).

> Règle opérante : `docs/ui-conventions.md` § Formulaires d'édition (bail
> d'édition).

## Contexte

Chaque page d'édition (recette, document d'équipe, document d'event,
événement) porte un verrou dont la durée de vie est celle du composant. Cette
duplication a produit plusieurs courses : une acquisition résolue après le
démontage laisse un verrou sans propriétaire et un heartbeat orphelin, une
souscription tardive n'est jamais désinscrite, une panne d'acquisition
déclenche une boucle de reprise, et la garde d'écriture peut être contournée.
Le service `releaseLock`, lui, avalait toute erreur (`console.warn`) : la page
ne savait pas si son verrou était réellement rendu.

Deux durées de vie distinctes coexistent pourtant : celle de la ressource
(qui la détient, jusqu'à quand) et celle de la session d'édition (la page
écrit pendant un bail). Les confondre est la cause des courses observées.

## Décision

1. **Primitive partagée** : `svelte-app/src/lib/locks/edit-lock.svelte.ts`
   (`createEditLock`) possède l'observation et le bail. C'est un module de
   runes sans `$effect` interne : ses horloges sont des `setInterval` possédés
   et nettoyés par la primitive. Tout transport passe par `locksService` —
   jamais le SDK — et l'exemption `locks` du périmètre des souscriptions
   temps réel reste ancrée dans le service, pas dans la primitive. Le module
   ne connaît ni toast, ni status bar, ni routing : les pages décident quand
   ouvrir/fermer une session et quel message afficher.
2. **Deux durées de vie** : l'observation (lecture initiale `getLock`, puis
   souscription `subscribeToLock`) démarre à la création et vit jusqu'à
   `destroy()` ; elle porte l'état (`unknown`, `free`, `mine`, `other`), le
   record et le nom du détenteur, et ne décide jamais d'acquérir. Le bail est
   une session d'édition ouverte par `begin()`, fermée par `end()`, qui
   possède son heartbeat et son jeton. L'observation continue après `end()`
   pour afficher l'état réel de la ressource, mais ne relance jamais le bail.
3. **Générations et comportement terminal** : chaque `begin()` qui ouvre une
   session incrémente une génération. `end()` l'incrémente aussi : une
   acquisition encore en vol ne peut pas rouvrir un bail déjà fermé. Toute
   complétion asynchrone d'une opération de bail capture la génération et le
   drapeau `destroyed` avant son `await`, et ne projette son résultat que s'ils
   sont inchangés après. `destroy()` est terminal et synchrone : drapeau posé,
   génération incrémentée, heartbeat arrêté, désinscription (ou annulation de
   la souscription en vol) et release enfilé sans être attendu. Une acquisition
   obsolète qui a obtenu le verrou le rend en best-effort **dans la même
   opération sérialisée**, sans démarrer de heartbeat.
4. **File sérialisée par instance** : toutes les mutations réseau du verrou
   (acquisition de `begin`, refresh, release) passent par une file propre à
   l'instance. La file garantit l'ordre : un release d'`end()` s'exécute
   après un refresh déjà en vol, un `begin()` suivant attend le release de la
   session qu'il remplace, et une acquisition périmée ne libère jamais le
   verrou d'une session plus récente. La génération, elle, décide de
   l'application de l'état : les deux mécanismes sont complémentaires. Une
   file ne couvre pas deux instances (retour rapide sur la même ressource,
   deux onglets) : c'est le release conditionnel de la règle 8 qui empêche
   une ancienne session d'effacer un verrou rafraîchi depuis.
5. **Garde d'écriture par jeton** : `token()` ne renvoie un `symbol` non nul
   qu'en bail `held` et non détruit ; `holds(token)` devient faux dès `end()`,
   `destroy()` ou takeover. Les pages capturent le jeton avant une écriture
   et le revérifient après tout `await` qui la précède : un chemin d'écriture
   sans bail vivant est ainsi falsifiable, y compris hors UI.
6. **Heartbeat possédé et politique d'erreur** : un seul heartbeat par
   session, intervallé à 240 000 ms (`LOCK_HEARTBEAT_MS`, TTL serveur de
   7 minutes). Une erreur de heartbeat ne ferme pas le bail : le TTL serveur
   est le filet. Un refresh qui ramène le verrou d'autrui, ou une observation
   SSE passant à `other`, ferme le bail (`other`), tue le jeton et arrête le
   heartbeat sans jamais voler le verrou ; une observation passant à `free`
   sans `end()` ferme le bail en `error` (fail-closed). Une acquisition en
   échec ne déclenche qu'une seule réconciliation `getLock` — à nous →
   `held`, à autrui → `other`, sinon → `error` — puis aucune reprise
   automatique : seul un `begin()` explicite retente. `refresh()` est
   idempotent : no-op si le dernier acquire réussi date de moins de
   `LOCK_HEARTBEAT_MS`, sinon il revalide le bail. Les pages l'appellent au
   retour de visibilité et avant une écriture : après une veille plus longue
   que le TTL, un takeover est découvert avant l'écrasement.
7. **Smart lock** : `enabled() === false` déclare une ressource mono-éditeur.
   `begin()` rend alors `held` sans réseau, `refresh()` et `end()` sont des
   no-op réseau et l'observation n'est pas armée : aucun verrou n'existe à
   observer sur cette ressource. `enabled()` est relu à chaque `begin()` ; un
   changement en cours de session ne convertit pas rétroactivement un bail.
   La primitive mémorise si la session courante est réseau
   (`sessionIsRemote`) : `end()` et `destroy()` rendent le verrou sur ce
   drapeau, même si `enabled()` est devenu faux entre-temps (retrait du
   dernier event lié). Dès le premier `begin()` réseau — après un `end()` sur
   une ressource devenue multi-éditeurs — l'observation est armée une seule
   fois (lecture initiale puis souscription) et vit jusqu'à `destroy()`.
   La lecture initiale est sérialisée avec les mutations du bail : une lecture
   partie avant un acquire ne peut plus revenir après lui et tuer un bail
   naissant.
8. **Résultat de libération** : `releaseLock(resourceId, userId,
   expectedUpdated?)` rend `ReleaseOutcome` et ne lève plus. La ligne `locks`
   est lue avant écriture : un verrou absent ou détenu par un autre
   utilisateur → `{ok:true, freed:false}`, sans retry ; un verrou dont
   `updated` diffère de `expectedUpdated` (rafraîchi par une autre instance)
   → `{ok:true, freed:false}` ; succès → `{ok:true, freed:true}` ; réseau et
   5xx → `{ok:false, reason:"network"}` ; 401/403 → `{ok:false,
   reason:"denied"}` ; autre → `{ok:false, reason:"unknown"}`. Le log
   « déjà libéré » passe en niveau debug. Un release réussi vide `userId` et
   remet `expiresAt` à l'époque (`1970-01-01T00:00:00.000Z`) : le record
   `locks` est conservé, pas supprimé. `getLock` et `acquireLock` gardent leur
   contrat.
9. **`end()` ferme d'abord, rend ensuite** : la génération du bail est
   incrémentée et refermée localement (état `idle`, jeton invalidé, heartbeat
   arrêté, `remoteUpdated` consommé) avant l'appel réseau, et le
   `ReleaseOutcome` est rendu à l'appelant. Un release lent ou en échec ne
   laisse jamais la page en état « tenue », et ne déclenche aucune reprise.

## Alternatives rejetées

- **Latch définitif par montage** (réinitialisation interdite après
  `releaseLock` dans l'éditeur de recette) : il confond la fin d'une session
  avec la fin du composant. La génération permet au contraire une reprise
  explicite sans réacquisition fantôme.
- **Reprise automatique après échec d'acquisition** : l'effet qui relit
  l'état d'acquisition rejoue l'acquisition en boucle, affame la boucle
  d'événements et martèle le serveur. L'état `error` explicite et la reprise
  par `begin()` rendent le défaut de la page falsifiable au lieu de le
  masquer.
- **Heartbeat couplé à l'autosave** : la session et le contenu ont des cycles
  distincts ; un bail possède son horloge, l'autosave ne termine jamais la
  session.
- **Release avalé (`console.warn`)** : la page ne pouvait pas distinguer un
  verrou rendu d'une panne réseau. Le `ReleaseOutcome` rend le constat
  explicite sans imposer à la primitive de produire un message utilisateur.
- **File optionnelle**: sans file, un heartbeat en vol peut réacquérir après
  le release et un `begin()` immédiat voir son verrou libéré par une
  acquisition périmée ; la génération seule ne suffit pas à ordonner le
  réseau.

## Conséquences

- Le TTL, le heartbeat (4 min), la collection `locks` et les règles serveur
  sont inchangés : la primitive ne modifie aucun contrat de données.
- Les pages restent responsables de leur politique produit (quand ouvrir et
  fermer une session, quoi afficher) et de migrer vers la primitive ; la
  présente décision ne les modifie pas.
- L'observation sur une ressource mono-éditeur n'est pas armée : un
  basculement de `enabled` (`false` → `true`) exige de la page qu'elle ferme
  puis rouvre un bail ; le premier `begin()` réseau arme l'observation une
  fois, sans remontage.
- Un `end()` ou `destroy()` sur une session réseau déjà rendue ne fait aucun
  appel ; une session tuée par observation (takeover/free) tente un release
  conditionnel au propriétaire et au `updated` connu. Un double release (save
  puis démontage) reste évité, sans latch local à recopier dans chaque page.
- Un refus de droits (`RecordWriteDeniedError`) ferme la session : le
  heartbeat ne renouvelle pas un verrou que l'utilisateur ne peut plus
  utiliser.
- Les tests unitaires de la primitive pilotent le service par promesses
  différées et faux timers ; les tests de course des pages restent la preuve
  de la migration, pas de la primitive.

## Conditions de réouverture

- Besoin d'un deuxième détenteur simultané ou d'une file de demandes
  (plusieurs session par ressource) : la génération et le jeton devraient
  être reconsidérés.
- allongement ou raccourcissement du TTL serveur : `LOCK_HEARTBEAT_MS` et la
  politique « erreur de heartbeat = bail maintenu » doivent être réévalués
  ensemble.
- Migration du transport hors PocketBase : la primitive ne doit pas être
  modifiée, seul le service doit changer ; une exception imposerait de
  revoir la frontière.
- Refus de convertir rétroactivement un bail suite à un `enabled()` devenu
  vrai en cours de session : la règle 7 impose `end()` puis `begin()` ; lever
  cette contrainte demanderait une révision.
- Apparition d'un besoin de reprise automatique après panne réseau : remet
  en cause le fail-closed de la règle 6, avec garde anti-boucle explicite.
- Coût du release conditionnel (une lecture supplémentaire par release) : si
  la latence devient gênante, une file globale par ressource peut le
  remplacer, sans revenir au release inconditionnel.

## Cas exclus

- L'identité (`userId`) est capturée à l'ouverture du bail ; sans identité
  résolue, `begin()` rend `false` (y compris en smart lock) et aucun jeton
  n'est posé. Un changement de compte (purge d'identité) impose un remontage du
  composant, pas une adaptation du bail en cours.
- L'autorisation d'écrire (auteur, `permissionWrite`, RSVP, appartenance à une
  équipe) reste une composition de page : le bail fournit un jeton de session,
  il ne décide pas qui peut écrire.
- Les écritures hors formulaire sur une entité verrouillable (putaside recette
  → event, `ResourceLockedError`, verrou illisible toléré pour une écriture
  online-only) gardent leur propre politique ; elles n'utilisent pas le jeton
  du bail.
- Aucun verrou ajouté aux todos, au matériel ni aux prêts ; aucun store global
  des verrous : la souscription par ressource reste le pattern et l'exemption
  `locks` du registre temps réel reste ancrée dans `locksService`.
- Deux onglets du même compte partagent le verrou : le release conditionnel
  empêche un release tardif d'effacer un verrou rafraîchi, mais un `end()`
  volontaire dans l'un libère la ressource pour l'autre. La fermeture d'onglet
  ne peut pas libérer de façon fiable (pas de requête garantie à l'unload) :
  le TTL reste le filet.
- Ni file d'écriture hors ligne ni suppression de compte.
- `recipes.lockedBy` (vestige d'affichage) et `events.status="locked"`
  (legacy) ne font pas partie du contrat du bail.

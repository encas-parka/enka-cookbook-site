# Superviseur temps réel — spec de run

> **Spec de run (06-11)** — déménagée du plan vivant
> `.agents/plans/8_realtime-supervisor-target.md` après validation du spike
> (§ « Évaluation du spike (06-11) »). Le design fait foi ici ; les marches
> restent à cadrer en tickets (`issues/`). Cette spec décrit une cible, pas
> l'état du code. Ce qui lie dès maintenant (lot comme unité, badge global,
> vocabulaire, faits SDK) vit dans
> [`docs/adr/0011-realtime-supervisor.md`](../../../docs/adr/0011-realtime-supervisor.md).

## Pourquoi c'est différé

La relecture adversariale du 04-11 a établi que trois correctifs minimaux
(écouteur orphelin, observation du submit, récupération sur `403` observé)
couvrent ~80 % des récits membre, sans nouveau module. Le superviseur ne se
justifie au-delà que par les récits **développeur** : un seul propriétaire
des déclarations, un diagnostic listable, un remède unique au wipe, une
testabilité hors singleton. C'est un choix de maintenance, pas une nécessité
produit — il doit être assumé comme tel au moment de l'évaluer.

## Critères de déclenchement (à réévaluer)

- un nouveau participant temps réel doit encore apprendre les **quatre
  registres** (map SDK, map par collection, handles custom, `PB_CONNECT`) ;
- un bug de divergence entre registres se reproduit (le ré-armement muet en
  a été le modèle) ;
- la récupération d'identité demande une troisième heuristique ;
- un besoin de diagnostic (« pourquoi cet événement n'arrive pas ») devient
  récurrent.

Deux critères remplis → rouvrir l'évaluation.

## Évaluation du spike (06-11)

L'évaluation a été rouverte sur deux motivations **assumées** — maintenabilité
(modèle mental) et extraction à moyen terme de la lib — alors que les critères
du § précédent restent sous le seuil (1 sur 4). Verdict : le modèle tient.

- **Spike** : prototype interactif jetable, capturé comme source primaire dans
  `.scratch/tracker/26-11-06_realtime-supervisor/supervisor.html` (l'historique
  git est l'archive ; la copie de travail `.scratch/spike-realtime-supervisor/`
  suit le sort des autres artefacts `.scratch`). Noyau pur d'environ 150
  lignes, aucune dépendance — ni DOM, ni Dexie, ni SDK.
- **Modèle validé au click-through** : cinq notions (déclaration, lot, accusé,
  non accusé, reset), une règle de vivacité (`socket haute && (aucune
  déclaration || toutes accusées ou en vol)`).
- **Interface retenue** : `declare` / `reconcile` / `reset(reason)` /
  `diagnostics()` / `live` ; port à quatre membres seulement — `submit`,
  `withdraw`, `connected` (lecture), `onConnect` (action). `onDisconnect` est
  écarté du noyau : l'accusé est un fait historique (ADR 0011), la perte réseau
  ne repasse pas les déclarations en `unacked`, et le `onDisconnect` réel du
  SDK tire à chaque cycle de backoff — la déconnexion débouncée reste un besoin
  de l'adaptateur et du câblage app, pas du noyau.
- **Apprentissage à intégrer à la marche 1** (trouvé par le spike) :
  coalescence — deux `reconcile()` concurrents partagent le même lot ; seul un
  `declare()` (ajout ou changement de cible) pendant le vol déclenche le second
  lot. Voir « Points de test ».
- **Alignement best-practices realtime** (skill `pocketbase-best-practices`,
  `references/realtime.md`) : trois divergences actées, toutes déjà motivées —
  pas de reconnect maison (le SDK reconnecte, backoff interne), pas de
  heartbeat/canari (ADR 0011), re-souscription par `reset` + `reconcile` (le
  lot est l'unité ; un 4xx de submit ne déconnecte rien).
- **Version du runtime** : les faits de l'ADR 0011 ont été mesurés sur
  PocketBase 0.37.5 / SDK 0.28.1 ; le runtime est passé à **0.41.1** (SDK
  inchangé). Premier livrable de la marche 1 : la suite de conformité contre le
  `RealtimeService` réel, qui re-confirme les faits sur le runtime courant
  avant toute bascule de `pb-collection`.
- **Critère de conception « extraction »** (distinct des critères de
  déclenchement) : le superviseur doit être extractible tel quel — aucun import
  `$lib`, transport injecté, pas de singleton ni d'état module-level,
  `diagnostics()` déduit de l'état sans instrumentation parallèle. Mesurable
  par le test d'architecture.

## La cible, en résumé

**Un module possède les déclarations et les appels** (`subscribe` /
`unsubscribe`) ; collections, topics custom (`teams`, `deletions`,
`user_*`) et signaux de connexion **déclarent** au lieu de souscrire.

- **Durée de vie des déclarations = session, non bornée.** Ajoutée à la
  première visite d'un scope, retirée par un reset seulement. Pas de
  désabonnement à la navigation, pas de plafond (limite serveur : 1000
  topics, 2500 caractères par topic). Ce que ça achète : un **ensemble** que
  le superviseur réconcilie tel quel — les deux bugs corrigés par ailleurs
  (verdict sur souscription en vol, ré-armement muet) ne venaient **pas** de
  la durée de vie par page, mais de l'absence de propriétaire et de
  l'écouteur orphelin.
- **Port étroit + adaptateur.** Le superviseur dépend d'une interface
  minimale (souscrire, se désabonner, socket, connexion, déconnexion stable
  — débounceée dans l'adaptateur, où elle vit aujourd'hui —, résultat d'un
  envoi **avec les topics du lot** lus dans le corps de la requête). La
  résolution de souscription prouve l'enregistrement, jamais l'accusé.
- **Politique de rejeu.** Échec de transport → attendre la reconnexion (le
  SDK re-soumet la map) et réconcilier ; `403` → reset d'identité puis rejeu
  de l'ensemble ; autre `4xx` → lot `unacked`, log, pas de rejeu à
  l'identique.
- **Nettoyage par lot.** Un envoi refusé laisse tous les écouteurs du lot
  dans la map SDK ; les retirer ensemble avant de rejouer.
- **Un seul `reset(reason)`** : `logout`/`identity` vident ; `auth-mismatch`
  conserve et rejoue. Le changement d'event n'est plus un reset.
- **Le registre de synchronisation perd les capacités realtime**
  (`setupRealtime`, `resetRealtime`, `realtimeActive`, `realtimeLive`) ;
  l'orchestrateur appelle `reconcile()`. La présence reçoit la vivacité du
  transport (socket + dernier envoi accusé) du superviseur, en remplacement
  du verdict qu'elle tient aujourd'hui des capacités du registre.

## Périmètre et exemptions

Le périmètre est une décision exécutable, pas un paragraphe : un test
d'architecture (`svelte-app/src/lib/db-sync/__tests__/architecture.test.ts`,
describe « périmètre des souscriptions temps réel ») énumère les sites de
souscription SDK et **rougit dès qu'un site n'est pas dans la liste classée**.
Un site = un appel `(pb|pbClient).(realtime|collection(...)).subscribe(` dans
`svelte-app/src/`, après normalisation des blancs — les appels multilignes
échappent à une regex ligne-à-ligne. Les abonnements de lecture locale
(`liveQuery(...).subscribe(`) et les notifications internes
(`presence.subscribe(`) ne sont pas des sites ; la contre-épreuve du test le
démontre au lieu de le commenter. Chaque entrée de la liste porte son
propriétaire et son motif : une exemption se lit dans le test, elle n'est pas
une ligne d'autorisation muette.

**Possédés par le superviseur** — les données de session, déclarées puis
réconciliées en lot :

| Site                                   | Symbole                   | Motif                                                                                              |
| -------------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------- |
| `db-sync/pb-collection.ts`             | `subscribeToCollection`   | moteur partagé des 12 collections synchronisées ; la map `subscriptions` devient des déclarations   |
| `db-sync/deletions-channel.ts`         | `setupRealtime`           | canal tombstone : le topic `deletions` et son purgeur ont la durée de vie de la session             |
| `stores/NativeTeamsStore.svelte.ts`    | `#setupRealtimeInternal`  | SSE `teams` seulement ; le chargement manuel de l'état reste une dette fichée, hors superviseur     |
| `stores/GlobalState.svelte.ts`         | `#setupUserRealtime`      | topic `user_*` lié à l'identité ; retiré par `reset("identity")` avant l'effacement de l'auth       |

**Porté par l'adaptateur** — pas une déclaration de données :

| Site                     | Symbole              | Motif                                                                                                             |
| ------------------------ | -------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `db-sync/pb-realtime.ts` | `armRealtimeSignals` | signal `PB_CONNECT` : la ré-arme et le debounce de déconnexion vivent dans l'adaptateur, pas dans le noyau        |

**Exempté, avec motif** :

| Site                     | Symbole           | Motif                                                                                                                                                                                                    |
| ------------------------ | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `services/pb-locks.ts`   | `subscribeToLock` | durée de vie = page d'édition, pas session (un topic par record édité) ; forcer une déclaration de session retiendrait le callback du composant et empilerait un topic par record édité                  |

Le test est le carrier durable de ce périmètre : le ticket 11 y réduira la
liste aux émetteurs finaux (superviseur, adaptateur) plus l'exemption `locks`,
et reversera la décision dans l'ADR 0011 et les docs de la lib. Le présent
dossier de run est jetable ; la liste du test ne l'est pas.

## Migration en quatre marches vertes

1. Noyau + `pb-collection` déclare.
2. Topics custom (`teams`, `deletions`, `user_*`).
3. Retrait des capacités du registre, bascule de l'orchestrateur.
4. Suppression des anciens protocoles, mise à jour de l'ADR 0007.

Sorties : (1)–(2) — wipe global → `reconcile()` → toutes les déclarations
accusées, **une livraison arrive**, badge serein ; (3) — test
d'architecture ; (4) — aucun appel de souscription hors du superviseur.

## Points de test

- **Port de transport** (nouveau) : le superviseur piloté par le port —
  envoi accepté/refusé/différé, connexion, déconnexion stable, wipe ; deux
  `reconcile()` concurrents coalescent (un seul lot), un `declare()` pendant
  le vol déclenche le second lot (spike 06-11).
- **Adaptateur** : le faux transport fidèle (récupération 403) étendu —
  accepter/rejeter/différer un envoi, rejouer la map, wipe. **Un faux ne
  prouve pas le SDK** : une suite de conformité mince contre le
  `RealtimeService` réel (fetch et EventSource injectés) épingle les faits
  mesurés.
- **Présence** : table de transitions existante + intégration superviseur →
  statut. **Orchestrateur/registre** : existant, capacités mises à jour.
- **Humain** : passe à deux navigateurs en fin de run.

## Au-delà du chemin minimal : les récits que seul le superviseur livre

Direct immédiat au retour sur un event visité (un POST économisé) ; cache
chaud au retour ; non-contamination garantie par le scoping Dexie (à
re-vérifier si les écritures de fond se multiplient) ; et les quatre récits
développeur (un seul endroit, lister les déclarations et leur état, remède
unique au wipe, testabilité hors singleton).

## Trace

La spec complète (27→25 récits, décisions détaillées, seams) vit dans
l'historique git : commit `30abbaae`, dossier
`.scratch/tracker/26-11-04_realtime-supervisor/`. Les constats des deux
relectures y sont intégrés. Le handoff d'évaluation est l'entrée backlog
`26-11-03_debt_realtime-supervisor-unique.md`.

# ADR 0015 — Bail d'édition : primitive partagée et contrat de libération

> Statut : accepté (16-11-2026). Complète l'ADR 0007 (cycle de vie realtime :
> l'exemption `locks` reste ancrée dans le service) et l'ADR 0009 (canaux
> d'erreur : le bail n'emprunte aucun d'entre eux).

> Règle opérante : `docs/ui-conventions.md` § Formulaires d'édition (bail
> d'édition) — contrat complet de la primitive.

## Contexte

Chaque page d'édition porte un verrou dont la durée de vie est celle du
composant. Cette duplication a produit plusieurs courses : une acquisition
résolue après le démontage laisse un verrou sans propriétaire et un heartbeat
orphelin, une souscription tardive n'est jamais désinscrite, une panne
d'acquisition déclenche une boucle de reprise, et la garde d'écriture peut être
contournée. `releaseLock`, lui, avalait toute erreur : la page ne savait pas si
son verrou était réellement rendu.

Deux durées de vie distinctes coexistent : celle de la ressource (qui la détient,
jusqu'à quand) et celle de la session d'édition (la page écrit pendant un bail).
Les confondre est la cause des courses observées.

## Décision

Cinq arbitrages. Le contrat opérant — observation, générations, file, heartbeat,
smart lock, `ReleaseOutcome`, ordre de `end()` — est intégralement dans
`docs/ui-conventions.md` § Formulaires d'édition.

1. **Primitive partagée, sans `$effect` interne.** `createEditLock` possède
   l'observation et le bail ; ses horloges sont des `setInterval` qu'il nettoie.
   Tout transport passe par `locksService` — jamais le SDK — et l'exemption
   `locks` reste ancrée dans le service. La primitive ne connaît ni toast, ni
   barre de statut, ni routing : les pages décident quoi afficher.
2. **Deux durées de vie.** L'observation vit jusqu'à `destroy()`, le bail est une
   session `begin()`/`end()` qui possède son heartbeat et son jeton. Ne pas les
   confondre est l'arbitrage central.
3. **Génération et file sérialisée, complémentaires.** La génération décide de
   l'application de l'état ; la file ordonne les mutations réseau par instance.
   Ni l'un ni l'autre seul ne suffit : une file ne couvre pas deux instances, et
   la génération seule n'ordonne pas le réseau.
4. **`ReleaseOutcome` ne lève plus.** La page sait si le verrou a été rendu,
   refusé pour raisons de droits ou perdu en réseau ; un release avalé rendait
   le défaut invisible. Le record `locks` est conservé, vidé de son propriétaire.
5. **`end()` ferme d'abord, rend ensuite.** L'état local est refermé avant
   l'appel réseau, si bien qu'un release lent ou en échec ne laisse jamais la
   page en état « tenue » et ne déclenche aucune reprise.

## Alternatives rejetées

- **Latch définitif par montage** : confond la fin d'une session avec la fin du
  composant ; la génération permet une reprise explicite sans réacquisition
  fantôme.
- **Reprise automatique après échec d'acquisition** : l'effet rejoue en boucle,
  affame la boucle d'événements et martèle le serveur. L'état `error` et la
  reprise par `begin()` rendent le défaut falsifiable.
- **Heartbeat couplé à l'autosave** : la session et le contenu ont des cycles
  distincts ; l'autosave ne termine jamais la session.
- **Release avalé (`console.warn`)** : la page ne distinguait pas un verrou rendu
  d'une panne réseau.
- **File optionnelle** : sans file, un heartbeat en vol peut réacquérir après le
  release et une acquisition périmée libérer le verrou d'une session plus
  récente.

## Conséquences

- Le TTL, la collection `locks` et les règles serveur sont inchangés : la
  primitive ne modifie aucun contrat de données.
- Les pages restent responsables de leur politique produit et de leur migration
  vers la primitive.
- Un basculement de `enabled` (`false` → `true`) exige de fermer puis rouvrir un
  bail ; le premier `begin()` réseau arme l'observation une fois, sans remontage.
- Un refus de droits ferme la session : le heartbeat ne renouvelle pas un verrou
  que l'utilisateur ne peut plus utiliser.
- Les tests unitaires pilotent le service par promesses différées et faux timers ;
  les tests de course des pages restent la preuve de la migration.

## Conditions de réouverture

- Besoin d'un deuxième détenteur simultané ou d'une file de demandes : la
  génération et le jeton seraient à reconsidérer.
- Allongement ou raccourcissement du TTL serveur : `LOCK_HEARTBEAT_MS` et la
  politique « erreur de heartbeat = bail maintenu » à réévaluer ensemble.
- Migration du transport hors PocketBase : la primitive ne doit pas changer,
  seul le service doit ; une exception imposerait de revoir la frontière.
- Refus de convertir rétroactivement un bail suite à un `enabled()` devenu vrai
  en cours de session.
- Apparition d'un besoin de reprise automatique après panne réseau : remet en
  cause le fail-closed, avec garde anti-boucle explicite.
- Coût du release conditionnel : si la latence devient gênante, une file globale
  par ressource peut le remplacer, sans revenir au release inconditionnel.

## Cas exclus

- L'identité est capturée à l'ouverture du bail ; sans identité résolue,
  `begin()` rend `false` et aucun jeton n'est posé. Un changement de compte impose
  un remontage du composant.
- L'autorisation d'écrire reste une composition de page : le bail fournit un
  jeton de session, il ne décide pas qui peut écrire.
- Les écritures hors formulaire sur une entité verrouillable gardent leur propre
  politique ; elles n'utilisent pas le jeton du bail.
- Aucun verrou ajouté aux todos, au matériel ni aux prêts ; aucun store global
  des verrous.
- Deux onglets du même compte partagent le verrou ; un `end()` volontaire libère
  la ressource pour l'autre. La fermeture d'onglet ne peut pas libérer de façon
  fiable : le TTL reste le filet.
- Ni file d'écriture hors ligne ni suppression de compte.
- `recipes.lockedBy` et `events.status="locked"` ne font pas partie du contrat.

## Amendement 17-12-2026 — le bail suit le brouillon sur une page d'édition

Sur `EventEditPage`, le bail n'est plus porté par le montage ni par le focus :
il suit le brouillon. Il est pris au premier changement effectif (transition du
brouillon propre vers sale) et rendu dès que le brouillon redevient propre — y
compris après un autosave ou un enregistrement réussi, qui rendent le brouillon
propre. Une perte de bail non volontaire ou un refus d'acquisition abandonne le
brouillon local depuis la valeur persistée, sans reprise automatique.

La primitive `begin()`/`end()`, sa génération, sa file et le contrat de
libération ne changent pas ; seule la politique de page qui décide quand ouvrir
et fermer la session change.

**Reprise partielle de l'alternative rejetée « Heartbeat couplé à l'autosave »** :
le heartbeat reste indépendant du contenu — l'autosave ne pilote pas le
heartbeat — mais un autosave réussi rend le brouillon propre, et c'est cette
propreté qui rend le bail. L'affirmation « l'autosave ne termine jamais la
session » ne vaut donc plus pour `EventEditPage`. La règle opérante vit dans
`docs/ui-conventions.md` § Formulaires d'édition (bail d'édition).

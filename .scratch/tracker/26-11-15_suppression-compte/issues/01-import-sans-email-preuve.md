# Ticket — preuve d'exécution manquante : assertion d'import sans email

Tag: debt · Lane: quick-win · Urgence: light · Source: revue Spec du lot 1 suppression de compte (16-11)

## Constat

L'étape 5 de la spec (`scripts_dev/2-transform-data.ts` : résolution email → nom sur
`who`, retrait de `email` des `contributors` importés) a un critère de fin —
« aucun import produit ne contient d'email dans ces champs » — qu'aucun check
automatisé ne couvre. Le code est correct à la revue (lecture), mais rien ne le
rejoue : ni la probe `probe-account-deletion.ts` (elle cible un PB en marche, pas le
transform), ni un test unitaire (le transform lit des exports Appwrite sur disque).

Les deux autres preuves d'exécution manquantes de la revue (bypass superuser,
join-event sans email) ont été couvertes depuis par des checks de probe
(`superuser-can-anonymize`, `hook-restores-from-original`, `join-entry-has-no-email`).

## Ce qu'il faudrait

Intégrer le contrôle directement au flux de migration, dans
`scripts_dev/validate-migration.ts` (décision 16-11) — plutôt qu'un test unitaire
des helpers : le critère porte sur les **artefacts importés**, et un test isolé ne
prouverait ni que les helpers sont appelés aux 5 sites d'écriture du transform, ni
que les vraies données exportées sont purgées. Le validateur lit déjà `pb-import/`
via `loadImportFile()` et agrège ses résultats avec `addResult()`.

Fonction `checkNoEmailInImportSnapshots()` :

- `events.contributors` : présence de la clé `email` ou d'un texte contenant `@` ;
- `products.who`, `purchases.who`, `event_materiel.who` : tout texte contenant `@` ;
- câblage dans `main()` juste après `checkTextReferences()` ;
- Pas d'entrée dans `expected-verdicts.json` : c'est un invariant, pas un écart
négociable. L'échec passe par le bilan existant (`failed > 0 → exit(1)`).

Note : `skipped-purchases.json` est un fichier diagnostic non importé par
`3-import-pb.ts` ; il est exclu du contrôle.

## Fuite révélée par la mise en oeuvre (16-11)

Le premier run du validateur sur les artefacts locaux du 8 nov a trouvé 7 emails.
Après régénération par le transform courant, 6 disparaissent (`products.who`) mais
1 persiste de façon reproductible :

```
events/aw_69715328003a81b066c9 :: contributors[1].name = dev-qaldek@example.org
                                   contributors[2].name = aldek@vivaldi.net
```

Cause : `remapContributors()` supprimait la clé `email` mais laissait `name` tel quel
alors que l'export Appwrite y stocke parfois une adresse. La spec lot 1 étape 5 ne
couvrait que la clé `email` (décision Q8 : aucun email ne doit être migré).

Traitement : `remapContributors()` applique désormais `resolveWhoName(c.name, userMap)`
— email connu → nom d'affichage (`dev-qaldek@example.org` → `qaldek`), email inconnu → clé
`name` retirée (`aldek@vivaldi.net`, absent de la map), nom ordinaire → conservé.
Le RSVP reste porté par `id` / `status` / dates. Le check signale tous les hits,
pas seulement le premier.

## Acceptation

- `validate-migration.ts` échoue si `who` ou `contributors` des artefacts importés
  contiennent un `@` ;
- les erreurs nomment la collection, le record, le chemin et la valeur — y compris
  pour la branche « clé `email` présente », qui affiche désormais `entry.email` ;
- `namesPreservedInImportSnapshots` échoue si un nom résoluble de la source Appwrite
  (nom simple ou email connu de la map) n'a pas de nom correspondant dans l'artefact
  — ces emails inconnus de la map sont légitimement écartés (décision ADR 0014) ;
- il passe après régénération des artefacts par `2-transform-data.ts`.

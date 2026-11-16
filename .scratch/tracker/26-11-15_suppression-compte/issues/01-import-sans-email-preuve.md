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

Une assertion sur la sortie du transform : soit un test unitaire de
`remapContributors` / `resolveWhoName` / `resolveWhoArray` avec des fixtures inline
(entrées avec email résoluble, email inconnu, nom déjà résolu), soit un check dans un
probe script dédié qui fait tourner le transform sur un export minimal et grep la
sortie. La première option est la plus cheap : les deux helpers sont purs.

## Acceptation

- un test échoue si `who` ou `contributors` importés contiennent un `@` ;
- il passe sur le transform actuel.

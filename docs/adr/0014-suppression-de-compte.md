# ADR 0014 — Suppression de compte : l'historique collectif survit, l'identité disparaît

> Statut : accepté (16-11-2026). Complète l'ADR 0010 (relations vs références
> faibles), l'ADR 0006 (tombstones réservées aux collections synchronisées) et
> l'ADR 0013 (avis ; sa limite « politique de suppression à trancher » est levée).

> Règle opérante : `docs/pocketbase-flux-metier.md` § Suppression de compte, et
> `docs/pocketbase_collections.md` pour le schéma.

## Contexte

L'app n'offre aucun moyen de supprimer son compte : les données d'un compte
parti restent visibles et son email continue de circuler dans des snapshots. Le
parcours est **self-service** depuis la page compte, et la règle de collection
`users.deleteRule = id = @request.auth.id` autorise déjà l'appel direct.

Trois contraintes bornent la solution :

- **L'historique collectif survit, l'identité disparaît.** Un événement passé,
  un prêt terminé, une dépense doivent garder leur sens après le départ d'un
  participant ; en revanche l'identité (compte, email) ne doit plus être
  rattachable. Les **noms** restent : ce sont eux qui portent l'affichage. En
  production ces champs ne contiennent jamais d'email : vider un nom détruirait
  l'historique sans gagner d'anonymat.
- **Le cycle de vie des emprunts fait foi.** Un prêt `asked`/`accepted` dont le
  compte est responsable **ou** emprunteur rend la sortie impossible tant qu'il
  n'est pas clos : sans cela un matériel prêté deviendrait orphelin.
- **L'autorité d'équipe ne doit pas disparaître silencieusement.** `owners` est
  la seule source des droits : le dernier owner doit désigner un successeur
  avant de partir. Une équipe dont le compte est le seul membre est supprimée
  avec sa cascade.

## Décision

Quatre arbitrages. L'ordre de sortie, les bloqueurs, le schéma et le filtre
d'import sont intégralement dans `docs/pocketbase-flux-metier.md`
§ Suppression de compte et `docs/pocketbase_collections.md`.

1. **Ancrage serveur : `onRecordDelete("users")`, hook transactionnel.** Il
   couvre l'API self-service, l'Admin UI et tout appel direct — un contrôle côté
   client serait contournable. Un échec métier annule la transaction : rien
   n'est commité.
2. **Deux refus métier transactionnels** : prêt actif dont le compte est
   responsable ou emprunteur, et dernier owner sans successeur. Le matériel
   possédé n'est qu'un avertissement : son snapshot de nom suffit à l'historique.
3. **Anonymiser sans détruire l'historique.** `createdBy` devient optionnel avec
   un index partiel, les noms snapshots restent, les emails sont purgés des
   entrées rattachées au compte — côté hook d'invitation et côté filtre d'import.
   L'alternative « supprimer les avis du compte » perdrait la note moyenne.
   Les mécanismes et les gardes de validation sont dans le doc porteur.
4. **Pas de tombstone `users`.** La collection n'est pas synchronisée : il n'y a
   pas de ligne locale à purger, et le canal `deletions` reste réservé aux
   collections synchronisées. La session locale est purgée par l'UI.

## Alternatives rejetées

- **Délai de grâce (soft delete + purge par cron)** : ajoute un état
  intermédiaire à bloquer au login, un cron et une annulation, pour une
  réversibilité que le produit ne demande pas. La suppression est immédiate.
- **`cascadeDelete: true` sur les relations `users`** : détruirait l'historique
  collectif pour satisfaire un besoin d'identité. PocketBase nettoie déjà les
  références sans cascade.
- **Tombstone `users`** : porterait l'identité supprimée et demanderait un
  mapping client pour rien.
- **Bloquer la suppression quand le compte possède du matériel** : le matériel
  possédé garde son snapshot et la trace d'équipe ; un avertissement suffit.
- **Supprimer les avis du compte** : perte d'historique collectif et de la note
  moyenne des recettes. L'anonymisation conserve `authorName`, la note et
  `recipe_stats`.
- **Garder l'email dans `contributors`** : l'email redevient une clé
  d'identification du participant supprimé, et le filtre d'import ne peut plus
  garantir « aucun email dans les snapshots ».

## Conséquences

- La nullification d'une relation mono bumpe `updated` : les clients ratissent
  la ligne par delta-sync sans re-sauvegarde. Le retrait d'un id en relation
  multi n'a pas de mesure équivalente, donc les équipes sont explicitement
  re-sauvées pour porter `team_left`.
- Les schémas et hooks font foi dans `docs/pocketbase_collections.md` ; la
  politique des relations `users` dans `docs/pocketbase-flux-metier.md`.
- **Limites assumées** : 999 prêts/équipes par compte ; balayage complet des
  événements (le json n'est pas requêtable) ; une écriture SQL directe contourne
  les hooks ; la sortie d'équipe volontaire garde son propre chemin.

## Conditions de réouverture

Besoin d'une réversibilité (délai de grâce, export avant suppression) ; comptes
à volume de prêts/équipes dépassant 999 ; besoin d'auditer les suppressions
(journal d'identités) ; suppression différée imposée par un cadre légal.

Type: bug
Status: resolved
Depends on: aucun

# Smart lock : `begin()` accepte un `userId` nul

## Constat

`.scratch/tracker/26-11-16_verrous-edition/spec.md:261` (invariant 8 de §5.1) :
« Si `userId()` rend `null`, `begin()` rend `false` sans réseau et
`refresh()`/`end()` ne font aucun appel. »

Dans `svelte-app/src/lib/locks/edit-lock.svelte.ts:307-313`, la branche
`isSmart()` tourne **avant** la lecture de `options.userId()` (`:315`) : elle
pose `leaseState = "held"` et un jeton d'écriture sans jamais vérifier
l'identité. Un bail smart lock (`enabled=false`, recette mono-éditeur) peut donc
être « tenu » alors qu'aucun utilisateur n'est résolu.

P10 (`edit-lock.test.ts:433`) utilise un `userId` non nul ; P10b (`:454`) couvre
le cas `userId=null` mais en bail réseau. La combinaison smart lock + `userId`
nul n'est pas épinglée.

## Impact

Un jeton d'écriture peut circuler sans identité. Les pages composent leur
`canEdit` avec `lease.held` et leur propre contrôle d'autorisation, donc
l'écriture devrait rester refusée par `allowWrite` ; le contrat du bail est
néanmoins violé et un futur appelant qui ferait confiance à `token()` seul
écrirait sans authentification. Aucun appel réseau n'est fait dans cette
branche, donc pas de verrou PB orphelin.

## Correctif envisagé

Dans `begin()`, lire `options.userId()` avant la branche `isSmart()` et rendre
`false` sans état `held` ni jeton si l'identité est nulle — exactement comme la
branche réseau. Ajouter le cas au test P10 (smart lock + `userId=null`).

## Ne pas faire

- Changer le comportement des autres branches de `begin()` ni le contrat
  `ReleaseOutcome`.
- Modifier les pages : elles gardent leur composition autorisation + bail.

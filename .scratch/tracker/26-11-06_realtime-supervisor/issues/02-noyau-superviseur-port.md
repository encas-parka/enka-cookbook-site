# 02: Noyau du superviseur et son port

**What to build:** Le modèle du spike devient exécutable, hors de tout
singleton et de toute dépendance applicative. Le noyau possède les
déclarations et les appels ; il ne connaît que le port de transport.
Les huit scénarios guidés du prototype deviennent des cas de test, y compris
la coalescence trouvée par le spike.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] `declare` accepte une déclaration (clé, topic, filtre optionnel et
      handler de livraison) et refuse une déclaration sans clé ou sans topic.
- [ ] Redéclarer la même cible ne change pas l'état ; changer la cible repasse
      la déclaration en « déclarée ».
- [ ] Deux `reconcile()` concurrents produisent un seul lot : une seule
      soumission est demandée au port.
- [ ] Un `declare()` ajouté ou modifié pendant le vol déclenche un second lot
      après le premier.
- [ ] Un lot accepté marque accusées exactement les déclarations qu'il
      contenait ; un lot refusé les marque non accusées, avec la dernière
      erreur.
- [ ] Un échec de transport laisse les déclarations en vol, jamais non
      accusées : « en attente n'est pas morte ».
- [ ] `reset("logout")` et `reset("identity")` vident l'ensemble et retirent
      les déclarations du port ; `reset("auth-mismatch")` conserve l'ensemble,
      le repasse en déclaré et rejoue ; une autre raison échoue explicitement.
- [ ] `diagnostics()` se déduit de l'état (clé, cible, état, dernière erreur,
      dernier envoi) sans instrumentation parallèle.
- [ ] `live` est faux socket basse, vrai sans déclaration socket haute, vrai
      quand toutes les déclarations sont accusées ou en vol.
- [ ] Le module n'importe ni PocketBase, ni Svelte, ni Dexie, et ne porte
      aucun état au niveau module.

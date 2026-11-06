# 01: Périmètre exécutable

**What to build:** Le périmètre du temps réel devient une décision qu'on peut
exécuter, pas un paragraphe de spec. Aujourd'hui six sites de souscription
coexistent sans propriétaire commun et rien ne signale l'apparition d'un
septième. À la fin de ce ticket, la spec nomme ce que le superviseur possédera
et ce qui reste volontairement dehors, et un test d'architecture rougit dès
qu'un site nouveau apparaît sans classification.

Périmètre à acter dans la spec :

- **Possédé par le superviseur** : les collections synchronisées, `deletions`,
  `teams` (le SSE seulement), `user_*`.
- **Porté par l'adaptateur** : le signal de connexion (`PB_CONNECT`), sa
  ré-arme et le debounce de déconnexion — pas une déclaration de données.
- **Exempté, avec motif** : `locks`, dont la durée de vie est la page d'édition
  et non la session ; forcer une déclaration de session retiendrait le
  callback du composant et empilerait un topic par record édité.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] La spec porte une section « périmètre et exemptions » qui nomme les
      possédés, les portés et l'exemption, chacun avec son motif.
- [ ] Un test d'architecture énumère les sites de souscription temps réel et
      échoue si l'un d'eux n'est pas dans la liste classée.
- [ ] Le test distingue la souscription temps réel des abonnements de lecture
      locale (liveQuery) et des notifications internes (présence), sans les
      compter comme des sites.
- [ ] Chaque exemption est lisible dans le test avec sa raison, pas seulement
      une ligne d'autorisation.
- [ ] Le test est vert sur l'inventaire actuel (six sites).

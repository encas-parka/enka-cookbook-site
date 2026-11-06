# 09: Orchestrateur : un seul point d'entrée

**What to build:** L'orchestrateur de session cesse de boucler sur des
capacités par participant : il réconcilie le superviseur et le remet à zéro
par un reset motivé. La récupération sur `403` observé devient une séquence
unique au lieu d'un protocole en cinq étapes qui réconcilie trois registres.
L'heuristique « enregistrée mais morte » n'a plus d'objet.

**Blocked by:** 06, 07, 08.

**Status:** ready-for-agent

- [ ] La réconciliation du superviseur est le seul point d'entrée de
      ré-armement ; la boucle qui rappelait un ré-armement par participant a
      disparu.
- [ ] Un `403` observé déclenche un reset d'identité puis une réconciliation,
      sans seconde récupération dans la même session.
- [ ] L'heuristique de souscription « enregistrée mais non vivante » a
      disparu ; le statut ne s'appuie plus que sur la vivacité du superviseur.
- [ ] Un échec de transport attend la reconnexion puis réconcilie, sans
      boucle.
- [ ] Boot, login, logout, suspension et transitions inter-onglets gardent
      leur comportement observable : les tests existants restent verts.

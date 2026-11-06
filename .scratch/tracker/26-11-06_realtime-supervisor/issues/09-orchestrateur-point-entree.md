# 09: Orchestrateur : un seul point d'entrée

**What to build:** L'orchestrateur de session cesse de boucler sur des
capacités par participant : il réconcilie le superviseur et le remet à zéro
par un reset motivé. La récupération sur `403` observé devient une séquence
unique au lieu d'un protocole en cinq étapes qui réconcilie trois registres.
L'heuristique « enregistrée mais morte » n'a plus d'objet.

**Blocked by:** 06, 07, 08.

**Status:** done

- [!] La réconciliation du superviseur est le seul point d'entrée de
      ré-armement ; la boucle qui rappelait un ré-armement par participant a
      disparu. — Le ré-armement de resync et de récupération a disparu (un
      resync ne rappelle plus aucun `setupRealtime` ; le 403 ne réarme plus
      personne). **Un** passage d'armement subsiste à l'ouverture de session
      (`#armRealtimeDeclarations`) : les déclarations doivent bien être créées
      quelque part après un reset de session, et leur relocalisation chez les
      participants est la contraction du registre (ticket 10), pas ce ticket.
      Sans lui, les stores ne sont plus jamais abonnés au boot.
- [x] Un `403` observé déclenche un reset d'identité puis une réconciliation,
      sans seconde récupération dans la même session. — Le `403` est lu dans
      l'issue du lot par le superviseur (`onSessionRealtimeAuthMismatch`) :
      `reset("auth-mismatch")` (déclarations conservées, retirées puis
      rejouées) puis `reconcile()`. Un second 403 journalise et ne programme
      rien — pas de boucle.
- [x] L'heuristique de souscription « enregistrée mais non vivante » a
      disparu ; le statut ne s'appuie plus que sur la vivacité du superviseur.
- [x] Un échec de transport attend la reconnexion puis réconcilie, sans
      boucle. — Déclarations laissées `submitted` ; `onConnect` réconcilie une
      fois ; aucun rejeu spontané (test du noyau).
- [x] Boot, login, logout, suspension et transitions inter-onglets gardent
      leur comportement observable : les tests existants restent verts.

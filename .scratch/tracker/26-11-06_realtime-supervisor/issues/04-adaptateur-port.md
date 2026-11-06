# 04: Adaptateur du port

**What to build:** Le superviseur pilote le SDK réel par quatre membres
seulement : soumettre un lot, retirer des déclarations, lire la socket,
s'enregistrer sur la connexion. L'adaptateur porte tout ce que le noyau ne
doit pas savoir : la construction des topics SDK, la réversibilité vers les
clés de déclaration, la déconnexion débouncée et la ré-arme après un wipe.
Rien d'autre dans l'application ne déclare encore : ce ticket prouve le
transport seul.

**Blocked by:** 02, 03.

**Status:** ready-for-agent

- [ ] Soumettre un lot rend une issue (statut, topics réellement envoyés,
      erreur éventuelle) ; un lot vide ne produit aucun envoi.
- [ ] Une issue acceptée comme une issue refusée sont attribuables aux
      déclarations correspondantes, sans confusion entre deux lots.
- [ ] Retirer une clé connue la retire du transport ; retirer une clé inconnue
      est un no-op silencieux.
- [ ] La lecture de connexion reflète la socket ; l'enregistrement sur la
      connexion déclenche une réconciliation, et une déconnexion stable n'est
      jamais interprétée comme un refus.
- [ ] La clé SDK reconstruite depuis une déclaration est réversible et sans
      collision avec une autre déclaration (même collection, filtres ou
      options différents).
- [ ] Aucun listener orphelin ne survit à un redémarrage du superviseur.
- [ ] Le faux transport de test sait accepter, rejeter, différer un envoi,
      rejouer la map et vider le transport.
- [ ] La suite de conformité de 03 passe branchée sur l'adaptateur.

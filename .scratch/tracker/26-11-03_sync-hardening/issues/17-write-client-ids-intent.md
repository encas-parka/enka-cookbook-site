# 17: Écriture — ids client et clé d'intention

Type: task

**What to build:** toute création partie d'un écran porte un identifiant généré au moment de l'intention. Une réponse perdue puis une resoumission — même après un rechargement de page — ne crée pas de doublon. Le geste est partagé, pas réinventé par chaque store.

**Blocked by:** 13 — Lecture : canaux d'erreur et bannière de fraîcheur ; 16 — Écriture : lot multi-collections atomique.

**Status:** ready-for-agent

**Surfaces :** helper d'intention partagé, chemin de création de la lib, stores de création, formulaires des flux coûteux.

- [ ] Tout create du périmètre D4 porte un identifiant client généré au point d'intention et transmis à la primitive de création.
- [ ] Une réponse perdue suivie d'une resoumission avec la même clé ne duplique pas ; la réconciliation relit l'enregistrement sous la clé et le rejette si la clé est inconnue du serveur.
- [ ] Pour les flux coûteux (achats, prêts, invitations), la clé survit à un rechargement (stockage de session, effacée au succès) ; les flux anodins peuvent la garder en mémoire.
- [ ] Un helper partagé porte génération, réutilisation et réconciliation ; aucun store ne réimplémente sa variante.
- [ ] La création d'événement conserve son comportement actuel (déjà idempotent) et sert de référence au helper.
- [ ] Les tests couvrent : réponse perdue, resoumission même session, resoumission après rechargement.

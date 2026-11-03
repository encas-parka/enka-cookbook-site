# 12: Lecture — visibilité de l'optimisme (`_rev`)

Type: task

**What to build:** une modification faite à l'écran est visible immédiatement, avant la confirmation serveur, et son retour arrière est visible si le serveur refuse. L'horodatage serveur n'est jamais falsifié pour cela.

**Blocked by:** 11 — Lecture : cache-first et verdict d'initialisation.

**Status:** ready-for-agent

**Surfaces :** pont réactif, chemin d'écriture, stores.

- [ ] Une écriture locale est visible immédiatement, sans modifier l'horodatage serveur de l'enregistrement.
- [ ] Un rollback restaure l'état précédent de façon visible.
- [ ] La révision locale n'est jamais incluse dans la charge envoyée au serveur.
- [ ] Les ponts réactifs et les empreintes de dérivation comparent le couple (horodatage serveur, révision locale).
- [ ] Une écriture confirmée remplace la révision locale sans clignotement ni perte d'affichage.

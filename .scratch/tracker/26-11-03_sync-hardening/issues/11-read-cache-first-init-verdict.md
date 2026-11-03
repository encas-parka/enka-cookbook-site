# 11: Lecture — cache-first et verdict d'initialisation

Type: task

**What to build:** au démarrage, le contenu déjà synchronisé s'affiche avant et sans le réseau. Une page événement dont le chargement échoue ne reste pas vide : elle dit si elle a du cache, et propose de réessayer sans navigation.

**Blocked by:** 10 — Fetch : équipes fantômes et suppressions publiques.

**Status:** ready-for-agent

**Surfaces :** stores (session et événement), pages d'événement.

- [ ] Boot hors ligne avec cache : les données s'affichent, sans attendre le réseau, pour les stores de session et les stores d'événement.
- [ ] L'observation du cache démarre après la purge d'identité et avant tout réseau ; elle n'est plus relancée à chaque resync.
- [ ] Une initialisation d'événement renvoie un verdict `ready` / `stale` / `failed` ; le périmètre n'est marqué comme initialisé que pour `ready` et `stale`.
- [ ] `failed` affiche une action « Réessayer » sans re-marquer le périmètre ; le retour du réseau rétablit sans navigation.
- [ ] Une erreur d'initialisation ne produit ni boucle d'effet ni page définitivement vide.

> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: `debt` · Urgence: `conditional` · Source: code review intermédiaire D1 (26-11-03) · Ancre: `svelte-app/src/lib/db-sync/{pb-collection,pb-realtime,registry,session-orchestrator}.ts`

# Handoff — superviseur realtime : cible différée, à évaluer

- **Le constat** : quatre registres de souscriptions coexistent (map SDK, map
  par collection dans `pb-collection`, handles custom `teams`/`deletions`/
  `user_*`, signaux `pb-realtime`), sans propriétaire unique. Chaque nouveau
  participant temps réel doit connaître les quatre protocoles ; la
  divergence entre eux a déjà produit le ré-armement muet (écouteur orphelin)
  et le faux « temps réel indisponible » (verdict sur souscription en vol,
  corrigé ticket 21).
- **Ce qui est déjà tranché et liant** : `docs/adr/0011-realtime-supervisor.md`
  — le lot comme unité, le badge global, le vocabulaire (accusée /
  non accusée), « délivre » non promis. Les correctifs minimaux (écouteur
  orphelin, observation du submit, récupération sur `403` observé) couvrent
  ~80 % des récits membre et sont livrés d'abord.
- **Le design différé** : `.scratch/tracker/26-11-06_realtime-supervisor/spec.md`
  (spec de run depuis le 06-11, ex-plan vivant
  `.agents/plans/8_realtime-supervisor-target.md`) —
  un module possède déclarations et appels ; durée de vie de session ; port
  étroit + adaptateur ; politique de rejeu ; nettoyage par lot ; `reset(reason)`
  unique ; retrait des capacités realtime du registre. Spécifié et relu
  (grilling Q1–Q11, deux relectures dont une adversariale).
- **Évaluation** : faite le 06-11 — spike du noyau joué et validé (voir la
  spec, § « Évaluation du spike (06-11) »). Critères produit sous le seuil
  (1/4) ; motivations assumées : maintenabilité (modèle mental) et extraction
  à moyen terme de la lib. Le lancement de la marche 1 reste à décider.
- Test de sortie si exécuté : un wipe global suivi de `reconcile()` restaure
  toutes les déclarations, une livraison arrive, badge serein.

# 15: Harnais — faux transport transactionnel

Type: task

**What to build:** le faux transport de test doit pouvoir prouver les garanties d'écriture : l'échec d'une sous-requête annule tout le lot, et un identifiant client déjà présent fait échouer le lot au lieu d'être absorbé. Sans cela, les tickets d'écriture ne peuvent pas démontrer l'atomicité.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

**Surfaces :** harnais de test (faux transport PocketBase).

- [ ] Le faux transport sait faire échouer la n-ième sous-requête d'un lot : aucune sous-requête du lot n'est committée.
- [ ] Un identifiant client déjà présent fait échouer le lot entier (conflit atomique), comme le serveur.
- [ ] La validation de relation reste fidèle pour les champs encore déclarés comme relations.
- [ ] Les tests existants restent verts ; la fidélité du faux transport est documentée (contrat et limites).
- [ ] Les nouveaux comportements sont utilisables par les tests de stores et de composants, pas seulement par ceux de la lib.

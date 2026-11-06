# Gate — critère de sortie Phase 1

**Définition :** le critère de sortie de Phase 1 est un **click-through vert** —
la checklist complète
(`.scratch/tracker/26-10-13_clickthrough-gate/checklist.md`, source
opérationnelle unique) cochée ou requalifiée case par case. Le verdict pipeline
86/86 ne couvre que la fidélité d'import, jamais les write paths runtime.

**Fermeture du gate :**

- [x] Checklist verte : items cochés, ou requalifiés (bug corrigé re-testé,
      faux positif clos, limite driver / feature à arbitrer annotée).
- [x] Flux multi-users joués à deux navigateurs (locks §11, invitations §10,
      teamdocs §8).
- [x] `run.md` du dossier rempli (traçabilité : corrections → preuves).

**Status:** **clos le 06-11** — verdict humain : passe verte (desktop + deux
navigateurs, write paths runtime compris). Les cases laissées ouvertes dans la
checklist sont couvertes par ce verdict ; elles ne sont pas re-cochées une à une
(les annotations par item restent la trace de la passe). Le dossier reste en
place comme trace de la sortie de Phase 1 ; sa purge accompagnera le cutover
(1.8).

---

_Historique de la passe datée du 13-10 (observations §5-§8) : dans l'historique
git de ce fichier et le run report `.scratch/tracker/26-10-20_clickthrough-fixes/run.md` —
purge du 20-10 : observations corrigées depuis, le reste requalifié._

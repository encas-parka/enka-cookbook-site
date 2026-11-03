# 14: Schéma — références faibles des projections

Type: task

**What to build:** les projections d'événement cessent d'être des liens vivants vers l'inventaire et l'emprunt : leurs identifiants de provenance deviennent du texte, au même titre que les noms et quantités déjà figés. Supprimer un matériel ou un prêt ne dépendra plus de lignes d'événement passées.

**Blocked by:** None (can start immediately).

**Status:** done

**Surfaces :** migrations PocketBase, scripts d'import et de validation, types générés, documentation du schéma.

- [x] Migration : `sourceMaterielId` et `loanId` des projections passent de relation à texte, valeurs conservées à l'identique, migration réversible.
- [x] Le pipeline d'import et le script de validation ne déclarent plus ces champs comme relations ; la migration Appwrite → PocketBase reste fidèle.
- [x] Les types générés sont régénérés et cohérents (chaînes, plus de type de relation).
- [x] La documentation du schéma porte la règle « relation ou référence faible » et renvoie à l'ADR 0010.
- [x] Aucun comportement visible pour l'utilisateur ne change.
- [x] Un test d'import (ou probe) vérifie qu'une projection pointant vers un matériel est acceptée, et qu'un identifiant orphelin n'est pas une erreur.

## Comments

**Preuves.** Migration `1793729545_event_materiel_weak_refs.js` jouée `up` →
`down` → `up` sur une copie SQLite de la base de dev : champs texte, 164 valeurs
conservées, diff `EXCEPT` nul sur `(id, sourceMaterielId, loanId, created,
updated)` — les autodates ne bougent pas (restauration en SQL brut, un `save()`
record par record aurait réécrit `updated`). Fidélité d'import : les 86 lignes du
JSON source portant ces champs ont en base exactement le remap `id-map.json`.
Types régénérés depuis la copie migrée (diff de 2 lignes). Sonde
`scripts_dev/probe-t14-weak-refs.ts` : schéma `text`/`text`, création vers un
matériel et un prêt existants acceptée et relue à l'identique, **ids orphelins
acceptés** (`t14orphanmateri` / `t14orphanloanid`), nettoyage `204`.

**Limites de vérification.** Le serveur PocketBase de dev occupait le port 8090
pendant le ticket : la migration n'a pas été appliquée en place (elle le sera au
prochain `bun run dev:pb`) et le typegen a lu une copie migrée. La sonde a tourné
sur une instance jetable **sans hooks** : avec les hooks, le bug préexistant
`createTombstone is not defined` (rapport de run, fait 41) fait échouer le DELETE
de nettoyage — la création, elle, est identique. « Aucun comportement visible »
repose sur : code runtime inchangé, `pb.d.ts` typait déjà `string | null`, suite
complète verte (120 fichiers / 808 tests) et check 0 erreur.

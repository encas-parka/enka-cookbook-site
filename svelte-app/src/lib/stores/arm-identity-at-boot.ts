/**
 * Armement synchrone du mandat au chargement de l'application.
 *
 * Les stores — et le canal `deletions` de la lib — construisent leurs
 * collections privées à l'évaluation de leur module. Un scope qui exige une
 * identité est refusé sans jeton armé (ADR 0021) : l'app doit donc poser son
 * mandat AVANT que ces modules s'évaluent, pas dans le corps de `main.ts`
 * (les imports sont évalués avant lui). Ce module est ce point : importé en
 * tête de `register-sync-stores.ts`, il ne fait que poser un jeton opaque —
 * aucune identité métier, aucune lecture de l'authStore, aucun accès Dexie.
 *
 * Les transitions d'identité et `clearLocal()` arment ensuite un mandat neuf,
 * révoquant immédiatement les passes en vol. Le test d'architecture épingle
 * l'ordre d'import et exige un jeton sur chaque collection privée.
 */
import { armIdentityBarrier } from "$lib/db-sync/identity-barrier";

armIdentityBarrier();

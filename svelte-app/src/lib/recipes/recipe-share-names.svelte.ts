/**
 * Noms affichables des personnes citées par la gouvernance d'une recette
 * (auteur, collaborateurs) — helper commun au résumé de la fiche et, au lot
 * suivant, au formulaire de l'éditeur.
 *
 * Trois sources, dans l'ordre : l'identité courante (`globalState`), les
 * membres des équipes du store, puis le serveur (`resolveUserNames`) pour les
 * ids posés par d'autres sessions, que les règles `users` interdisent de lire.
 * La résolution est idempotente : seuls les ids encore inconnus sont demandés,
 * et l'état converge — réécriture uniquement quand un id vient d'être résolu.
 */

import { globalState } from "$lib/stores/GlobalState.svelte";
import { teamsStore } from "$lib/stores/TeamsStore.svelte";
import { resolveUserNames } from "$lib/services/pb-users";

export class RecipeShareNames {
  #names = $state<Record<string, string>>({});
  /** Ids déjà demandés au serveur : pas de requête en double. */
  #requested = new Set<string>();

  /** Nom connu, ou l'id brut tant que la résolution n'a rien donné. */
  name(id: string | null | undefined): string {
    if (!id) return "";
    return this.#names[id] ?? id;
  }

  /**
   * À appeler dans un `$effect` avec les ids à afficher : sème les noms
   * connus localement, puis résout en arrière-plan ceux qui manquent.
   */
  track(ids: readonly (string | null | undefined)[]): void {
    this.#seedLocalNames();

    const unknown: string[] = [];
    for (const id of ids) {
      if (!id || this.#names[id] || this.#requested.has(id)) continue;
      this.#requested.add(id);
      unknown.push(id);
    }
    if (unknown.length === 0) return;

    void resolveUserNames(unknown).then((resolved) => {
      for (const [id, name] of resolved) {
        if (!this.#names[id]) this.#names[id] = name;
      }
    });
  }

  #seedLocalNames(): void {
    const userId = globalState.userId;
    if (userId && globalState.userName && !this.#names[userId]) {
      this.#names[userId] = globalState.userName;
    }

    // Membre d'équipe : la gouvernance peut le référencer par son id de
    // membre comme par son id utilisateur — les deux pointent le même nom.
    for (const team of teamsStore.teams) {
      for (const member of team.members ?? []) {
        if (!member.name) continue;
        if (!this.#names[member.id]) this.#names[member.id] = member.name;
        if (member.userId && !this.#names[member.userId]) {
          this.#names[member.userId] = member.name;
        }
      }
    }
  }
}

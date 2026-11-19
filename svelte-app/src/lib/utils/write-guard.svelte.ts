/**
 * Garde d'écriture hors ligne — règle des écritures collaboratives (ADR 0009 — hors ligne en lecture seule).
 * Un marqueur personnel à file dédiée (favori) n'appelle pas allowWrite() :
 * son état local est source de vérité jusqu'au rejouage (ui-conventions.md §
 * Écriture hors ligne).
 *
 * La connectivité a un seul propriétaire : `presence` (`db-sync/presence`), qui
 * dérive son état d'observations datées (réseau local, réponses HTTP, SSE,
 * sondes de santé). Ce module ne lit pas le navigateur : il projette l'évidence
 * réseau dans un `$state` pour rester réactif là où la garde est lue dans un
 * `$derived` (cartes, pages d'édition).
 *
 * On lit `state.network`, jamais `status` : le statut affichable est une
 * projection à priorité (`expired > offline > unreachable > realtime-down`), si
 * bien qu'une session expirée masquerait une coupure réseau. La garde répond à
 * « le réseau local existe-t-il ? », pas à « que faut-il afficher ? ».
 *
 * Seul `offline` refuse : sans réseau, aucune écriture ne peut aboutir. Un
 * serveur injoignable (`unreachable`) est **tenté** — l'évidence peut être
 * périmée et l'écriture est la meilleure sonde ; son échec est déjà couvert par
 * le rollback du moteur et le canal d'erreur d'action (ADR 0009 — révision locale et messages app-side).
 *
 * Le moteur `pb-collection` reste hors de la garde : les passes de
 * synchronisation et les tests doivent écrire sans navigateur. Un handler qui
 * oublie la garde n'est donc pas structurellement bloqué — décision assumée
 * (politesse d'UX, pas invariant de données), cf.
 * `docs/ui-conventions.md` § Écriture hors ligne.
 *
 * Lecture, navigation, recherche, filtres et marqueurs personnels ne passent
 * jamais par ici.
 */

import { presence } from "$lib/db-sync/presence";
import { toastService } from "$lib/services/toast.service.svelte";

/** Message unique du refus d'écriture hors ligne. */
export const OFFLINE_WRITE_MESSAGE = "Connexion requise pour enregistrer";

/**
 * Miroir réactif de l'évidence réseau. Écrit par le seul abonnement à
 * `presence`, jamais par un tiers ; lu par les `$derived` qui grisent une
 * surface d'édition.
 */
let network = $state(presence.state.network);

presence.subscribe((state) => {
  network = state.network;
});

/**
 * Le réseau local est-il disponible ? `true` tant qu'aucune coupure n'est
 * observée : un serveur injoignable n'est pas une raison de refuser un geste.
 */
export function isOnline(): boolean {
  return network !== "offline";
}

/**
 * Point d'entrée d'un geste d'écriture : `false` = geste refusé, message
 * affiché. À appeler en tête du handler, avant toute validation ou appel de
 * store — le formulaire reste ouvert et l'utilisateur comprend pourquoi.
 */
export function allowWrite(): boolean {
  if (!isOnline()) {
    toastService.warning(OFFLINE_WRITE_MESSAGE, { autoCloseDelay: 3000 });
    return false;
  }
  return true;
}

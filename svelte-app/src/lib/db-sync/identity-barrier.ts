/**
 * db-sync — Barrière d'écriture à jeton d'identité opaque.
 *
 * Une seule primitive possède la réponse à « cette passe concerne-t-elle encore
 * l'identité affichée ? » : un mandat opaque, minté ici, capturé avant le réseau
 * et revérifié au dernier point avant chaque écriture du périmètre déclaré
 * (ADR 0008 — garde au point d'écriture). Le noyau ignore ce qu'est un
 * utilisateur : aucun identifiant métier, aucun import de l'état applicatif.
 *
 * `armIdentityBarrier()` avance le mandat de façon SYNCHRONE. La transition
 * d'identité l'appelle avant de publier la nouvelle vue, et `clearLocal()` le
 * fait aussi : toute passe déjà en vol est abandonnée avant d'écrire une ligne,
 * un curseur ou une confirmation. `captureIdentityMandate()` rend une valeur
 * opaque que seul `isMandateCurrent()` peut comparer — un appelant ne peut ni
 * la deviner ni la fabriquer.
 *
 * Le module ne dépend de rien : il est extractible avec la lib.
 *
 * @module db-sync/identity-barrier
 */

/** Mandat opaque : seule son identité est comparable, jamais son contenu. */
export interface IdentityMandate {
  readonly token: symbol;
}

function mint(): IdentityMandate {
  return Object.freeze({ token: Symbol("enka-identity-mandate") });
}

let current: IdentityMandate = mint();
let armed = false;

/**
 * Arme la barrière : un mandat neuf remplace le précédent. Toutes les passes
 * qui ont capturé l'ancien mandat deviennent périmées immédiatement, avant
 * toute opération Dexie ou publication de la nouvelle identité.
 */
export function armIdentityBarrier(): IdentityMandate {
  current = mint();
  armed = true;
  return current;
}

/** Capture le mandat courant — à faire AVANT le réseau. */
export function captureIdentityMandate(): IdentityMandate {
  return current;
}

/** Vrai si le mandat capturé est toujours celui de la barrière. */
export function isMandateCurrent(mandate: IdentityMandate): boolean {
  return mandate.token === current.token;
}

/**
 * Un jeton a-t-il déjà été armé ? Une collection dont le scope exige une
 * identité est refusée tant que la réponse n'est pas : l'oubli de l'armement ne
 * peut pas laisser une collection privée sans barrière.
 */
export function isIdentityBarrierArmed(): boolean {
  return armed;
}

/**
 * Seam de test : ramène la barrière à son état initial, non armé. Une passe de
 * production n'a jamais besoin de désarmer la barrière — l'identité ne
 * redevient pas « inconnue » en cours de session.
 */
export function resetIdentityBarrier(): void {
  current = mint();
  armed = false;
}

Type: task
Status: ready-for-agent
Depends on: aucun

# T1 — Primitive de bail d'édition + contrat de service

## Périmètre

Créer la primitive qui possède l'observation et le bail, et clarifier le
résultat de `releaseLock`. Aucune page n'est migrée dans ce ticket : T2–T4
consomment les signatures ci-dessous.

## Fichiers

- `svelte-app/src/lib/locks/edit-lock.svelte.ts` (neuf).
- `svelte-app/src/lib/locks/__tests__/edit-lock.test.ts` (neuf).
- `svelte-app/src/lib/services/pb-locks.ts` (`releaseLock` seulement).
- `svelte-app/src/lib/services/__tests__/pb-locks.test.ts` (contrat de release).
- `docs/adr/0015-bail-edition.md` (neuf ; prochain numéro après 0014).

## Signatures exactes (à transmettre à T2–T4)

```ts
export type LockObservationState = "unknown" | "free" | "mine" | "other";
export type LeaseState = "idle" | "acquiring" | "held" | "other" | "error";

export interface LockObservation {
  readonly state: LockObservationState;
  readonly lock: Lock | null;
  readonly holderName: string | null;
}

export interface LeaseRef {
  readonly state: LeaseState;
  readonly held: boolean;
  readonly acquiring: boolean;
  readonly error: unknown;
}

export interface EditLockOptions {
  resourceId: string;
  userId: () => string | null;
  userName: () => string;
  enabled?: () => boolean;
}

export interface EditLock {
  readonly observation: LockObservation;
  readonly lease: LeaseRef;
  begin(): Promise<boolean>;
  end(): Promise<ReleaseOutcome>;
  destroy(): void;
  refresh(): Promise<void>;
  token(): symbol | null;
  holds(token: symbol): boolean;
}

export const LOCK_HEARTBEAT_MS = 240_000;
export function createEditLock(options: EditLockOptions): EditLock;

// services/pb-locks.ts
export type ReleaseOutcome =
  | { ok: true; freed: boolean }
  | { ok: false; reason: "network" | "denied" | "unknown" };
releaseLock(resourceId: string, userId: string): Promise<ReleaseOutcome>;
```

## Invariants

Ceux de la spec §5.1–§5.5, en particulier :

- génération capturée avant chaque `await`, vérifiée après avec `destroyed` ;
- **file sérialisée par instance** pour toutes les mutations réseau (acquire,
  refresh, release) : la file garantit l'ordre ; la génération décide de
  l'application de l'état. Un release d'`end()` s'exécute après un refresh déjà
  en vol ; un `begin()` suivant attend le release de la session close ; une
  acquisition périmée ne libère jamais le verrou d'une session plus récente ;
- une acquisition obsolète qui a obtenu le verrou le rend (release best-effort
  dans la même opération sérialisée), sans heartbeat ;
- `end()` ferme localement avant le réseau, résultat rendu, aucune reprise ;
- `destroy()` terminal, synchrone, release non attendu, souscription tardive
  annulée ;
- un seul heartbeat par session ; takeover → `other`, jeton invalidé, pas de vol ;
- erreur de heartbeat : bail maintenu (TTL filet) ; erreur d'acquisition :
  réconciliation `getLock` unique puis `held`/`other`/`error`, **aucune boucle** ;
- `token()`/`holds()` sont le garde d'écriture ;
- `enabled=false` : `held` sans réseau, `refresh`/`end` no-op réseau ;
- le module ne connaît ni toast, ni status bar, ni routing.

## Tests à faire passer

Unitaires, `edit-lock.test.ts`, faux `locksService` module-mocké avec promesses
différées, `vi.useFakeTimers` pour l'intervalle :

- P1 acquisition différée + destroy → release, pas de heartbeat.
- P2 acquisition différée + end → release si acquis, idle, begin suivant OK.
- P2b end pendant acquisition + begin immédiat → release de l'ancienne avant la
  nouvelle acquisition ; le release périmé ne libère pas le verrou de la
  nouvelle session.
- P3 souscription différée + destroy → unsubscribe une fois.
- P4 SSE libre après end → observation free, pas de ré-acquisition.
- P5 SSE autre pendant held → lease other, jeton mort, pas de vol.
- P6 échec d'acquisition → error, pas de reprise auto, begin explicite OK.
- P7 release en échec → session idle localement, pas de reprise.
- P8 deux begin concurrents → un seul acquire réseau.
- P9 heartbeat +4 min → un refresh ; end → plus aucun.
- P9b refresh en vol + end → release exécuté après le refresh, état final
  libre, pas de ré-acquisition.
- P10 enabled=false → aucun réseau, held, end no-op.
- prise de jeton : `holds(token)` vrai en held, faux après end/destroy/takeover.
- `ReleaseOutcome` : succès, 404, réseau, 403 (service).

Le rouge `RecipeEditPage.lock-lifecycle.test.ts:409` (boucle d'acquisition) reste
rouge jusqu'à T4 ; la primitive doit prouver P6, pas absorber le défaut de page.

## Critères d'acceptation

- `cd svelte-app && bun run test -- src/lib/locks/__tests__/edit-lock.test.ts`
  vert.
- `bun run test -- src/lib/services/__tests__/pb-locks.test.ts` vert.
- Aucun appel SDK `locks` ne fuit dans la primitive : elle passe par le service.
- L'ADR 0015 acte : deux durées de vie, générations, jeton d'écriture, résultat
  de release, politique d'erreur, conditions de révision.

## Ne pas faire

- Modifier les quatre pages (T2–T4) ni `docs/svelte-app.md` (T5).
- Changer le TTL, le heartbeat, la collection ou les règles serveur.
- Élargir l'exemption `locks` de `db-sync/__tests__/architecture.test.ts:245-250`.
- Recopier le latch `lockReleased` de la recette comme invariant du bail.
- Ajouter une reprise automatique après échec d'acquisition.

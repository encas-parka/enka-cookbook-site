/**
 * Horloge figée des tests dont le contrat dépend de « maintenant » (plage de
 * dates par défaut, prêt actif/à venir, disponibilité, échéances).
 *
 * Les fixtures portent des dates de service/emprunt fixes (ex. `TEST_DATE`).
 * Sans gel de `Date`, ces dates entrent dans la fenêtre du jour réel : le jour
 * où elles tombent sur la date d'exécution, `DateRangeStore` fabrique une borne
 * horodatée et la disponibilité lit un prêt prévu comme actif. Le décalage de
 * fuseau (`TZ=...`) déplace la même fenêtre.
 *
 * `toFake: ["Date"]` laisse timers, `requestAnimationFrame` et IndexedDB
 * réels : les attentes par condition ne sont pas gelées. L'instant par défaut
 * est postérieur aux mutations des fixtures (`T0`/`T1`) et aux prêts déjà
 * commencés (`2026-12-01`), et antérieur avec plusieurs jours de marge aux
 * dates de service/emprunt (`2026-12-19`) : un prêt de `2026-12-19` reste
 * « à venir » dans tous les fuseaux.
 *
 * À appeler dans un `beforeEach` ; `vi.useRealTimers()` dans le `afterEach`
 * rend l'horloge réelle (ou les fake timers pilotés par le test).
 */
import { vi } from "vitest";

export const FIXTURE_NOW = new Date("2026-12-10T12:00:00.000Z");

export function useFixtureClock(now: Date = FIXTURE_NOW): void {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
}

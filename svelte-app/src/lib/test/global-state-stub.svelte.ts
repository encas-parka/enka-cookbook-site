/**
 * Stub réactif de `globalState` pour les tests composants : `userId` est un
 * signal `$state`, si bien qu'un effet keyé sur `globalState.userId` se rejoue
 * quand un test simule une connexion. Les surfaces consommées par un
 * composant monté sont espionnées et remises à zéro par `reset()`.
 *
 * Vitest isole les modules par fichier de test : l'instance ci-dessous est
 * propre à chaque fichier.
 */
import { vi, type Mock } from "vitest";

class GlobalStateStub {
  userId = $state<string | null>(null);
  userName = $state<string | null>(null);
  isMobile = $state(false);
  openAuthModal: Mock<() => void> = vi.fn();

  get isAuthenticated(): boolean {
    return this.userId !== null;
  }

  reset(): void {
    this.userId = null;
    this.userName = null;
    this.isMobile = false;
    this.openAuthModal.mockClear();
  }
}

export const globalStateStub = new GlobalStateStub();

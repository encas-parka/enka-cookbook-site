/**
 * Vitest setup — loaded before any test file (see vitest.config.ts).
 *
 * Installs the `fake-indexeddb` polyfill globally so Dexie (which requires
 * IndexedDB) works unmodified in node/happy-dom test environments.
 *
 * MUST be the first import in this file — Dexie opens the DB at first use,
 * and the polyfill must be registered before that happens.
 */
import "fake-indexeddb/auto";

// Même armement synchrone que l'app : les singlets de stores construisent des
// collections privées qui exigent un jeton (ADR 0021). Un test qui sonde
// l'état non armé appelle `resetIdentityBarrier()` lui-même.
import "$lib/stores/arm-identity-at-boot";

// Les stubs ci-dessous sont installés **inconditionnellement** : happy-dom
// implémente ces APIs, mais partiellement (matchMedia évalué sur le
// viewport, WAAPI sans rendu, observateurs qui ne signalent jamais).
// Installer « seulement si absent » laisserait ces implémentations
// silencieusement actives et changerait les sémantiques sur lesquelles la
// suite est calibrée (GlobalState isMobile/isDesktop via MediaQuery,
// outros Svelte conclues en microtâche). Le stub remplace donc toujours.
//
// matchMedia — requis par svelte/reactivity/window : l'import du module
// construit un DevicePixelRatio (ex. `online`, importé par MaterielCard).
// Réponse constante `matches: false`, hors environnement node (pas de window).
if (typeof window !== "undefined") {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

// scrollIntoView — les composants qui défilent vers un formulaire (ex.
// PurchaseManager.startEdit, en différé via setTimeout) le déclenchent
// après la fin du test : un no-op suffit.
if (typeof Element !== "undefined") {
  Element.prototype.scrollIntoView = () => {};
}

// getAnimations — Svelte l'appelle pour `animate:` (flip) dès qu'une liste
// à clés est réordonnée ou raccourcie (ex. EventMealCard : tri par type,
// retrait d'une recette). Aucune animation n'est mesurable dans
// l'environnement simulé : liste vide = pas d'animation en cours.
if (typeof Element !== "undefined") {
  Element.prototype.getAnimations = () => [];
}

// Web Animations — une transition Svelte (`transition:fade` d'une page,
// outro d'une carte retirée d'une liste) appelle `element.animate` et ne
// conclut le nœud qu'au `onfinish` — c'est Svelte qui ASSIGNE onfinish
// (jamais .finished). Le stub déclenche donc onfinish en microtâche
// suivante (Svelte l'assigne synchronement après animate()) : les outros
// s'achèvent sans timer réel, aucune animation n'est mesurable ici.
if (typeof Element !== "undefined") {
  Element.prototype.animate = function () {
    const animation = {
      finished: Promise.resolve(),
      cancel() {},
      onfinish: null,
      playState: "finished",
    } as unknown as Animation;
    Promise.resolve().then(() => animation.onfinish?.());
    return animation;
  };
}

// IntersectionObserver — sv-router (createRouter → preloadOnHover) le
// construit à l'IMPORT du module $lib/router : tout composant qui importe
// navigate/p tombe au montage sans ce stub. Les méthodes restent des
// no-ops : aucun test ne pilote le preload.
if (typeof window !== "undefined") {
  class IntersectionObserverStub {
    root = null;
    rootMargin = "";
    thresholds = [];
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }
  Object.defineProperty(globalThis, "IntersectionObserver", {
    value: IntersectionObserverStub,
    writable: true,
    configurable: true,
  });
}

// `:checked` sur <option> — le moteur de sélecteurs de happy-dom ne fait
// pas correspondre `:checked` à une option sélectionnée alors que Svelte 5
// relit la valeur d'un <select> lié par querySelector(':checked') à chaque
// change : sans ce raccord, tout bind:value de select retombe à sa valeur
// initiale dans les tests. Portée étroite au select et à ce seul sélecteur.
if (
  typeof Element !== "undefined" &&
  typeof HTMLSelectElement !== "undefined"
) {
  const originalQuerySelector = Element.prototype.querySelector;
  Element.prototype.querySelector = function (selector: string) {
    if (
      selector === ":checked" &&
      this instanceof HTMLSelectElement &&
      this.selectedIndex >= 0
    ) {
      return this.options[this.selectedIndex] ?? null;
    }
    return originalQuerySelector.call(this, selector);
  };
}

// confirm/alert/prompt — absents de l'environnement happy-dom. Sans eux,
// vi.spyOn(window, "confirm") (pattern des confirmations natives) échoue
// avant même le premier test.
if (typeof window !== "undefined") {
  Object.defineProperty(window, "confirm", {
    value: () => false,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(window, "alert", {
    value: () => {},
    writable: true,
    configurable: true,
  });
  Object.defineProperty(window, "prompt", {
    value: () => null,
    writable: true,
    configurable: true,
  });
}

/**
 * Vitest setup — loaded before any test file (see vitest.config.ts).
 *
 * Installs the `fake-indexeddb` polyfill globally so Dexie (which requires
 * IndexedDB) works unmodified in node/jsdom test environments.
 *
 * MUST be the first import in this file — Dexie opens the DB at first use,
 * and the polyfill must be registered before that happens.
 */
import "fake-indexeddb/auto";

// Même armement synchrone que l'app : les singlets de stores construisent des
// collections privées qui exigent un jeton (ADR 0021). Un test qui sonde
// l'état non armé appelle `resetIdentityBarrier()` lui-même.
import "$lib/stores/arm-identity-at-boot";

// jsdom n'implémente pas matchMedia — requis par svelte/reactivity/window :
// l'import du module construit un DevicePixelRatio (ex. `online`, importé
// par MaterielCard). Stub minimal, hors environnement node (pas de window).
if (typeof window !== "undefined" && !window.matchMedia) {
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

// jsdom n'implémente pas scrollIntoView non plus — les composants qui
// défilent vers un formulaire (ex. PurchaseManager.startEdit, en différé
// via setTimeout) le déclenchent après la fin du test : un no-op suffit.
if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

// jsdom n'implémente pas getAnimations — Svelte l'appelle pour `animate:`
// (flip) dès qu'une liste à clés est réordonnée ou raccourcie (ex.
// EventMealCard : tri par type, retrait d'une recette). Aucune animation
// n'est mesurable en jsdom : liste vide = pas d'animation en cours.
if (typeof Element !== "undefined" && !Element.prototype.getAnimations) {
  Element.prototype.getAnimations = () => [];
}

// jsdom n'implémente pas non plus Web Animations : une transition Svelte
// (`transition:fade` d'une page, outro d'une carte retirée d'une liste) appelle
// `element.animate` et ne conclut le nœud qu'au `onfinish` — c'est Svelte qui
// ASSIGNE onfinish (jamais .finished). Le stub déclenche donc onfinish en
// microtâche suivante (Svelte l'assigne synchronement après animate()) : les
// outros s'achèvent sans timer réel, aucune animation mesurable en jsdom.
if (typeof Element !== "undefined" && !Element.prototype.animate) {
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

// jsdom n'implémente pas IntersectionObserver — sv-router (createRouter →
// preloadOnHover) le construit à l'IMPORT du module $lib/router : tout
// composant qui importe navigate/p fait tomber le montage sans ce stub.
// Les méthodes restent des no-ops : aucun test ne pilote le preload.
if (typeof window !== "undefined" && !("IntersectionObserver" in window)) {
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

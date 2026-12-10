/**
 * @vitest-environment happy-dom
 */

/**
 * EventShareStore — slot transverse « Inviter » de la barre d'actions mobile.
 *
 * Contrat : `EventLayout` enregistre l'événement courant ({ eventId, canEdit,
 * userId }) ; le bouton n'existe que pour un éditeur ; l'ouverture de la modale
 * n'est possible qu'avec ce droit ; un changement d'événement ou la perte du
 * droit referme la modale ; le jeton laisse un nettoyage tardif sans effet.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { eventShareStore } from "../EventShareStore.svelte";

function config(overrides: Record<string, unknown> = {}) {
  return {
    eventId: "event-a",
    canEdit: true,
    userId: "user-a",
    ...overrides,
  };
}

beforeEach(() => eventShareStore.reset());

describe("EventShareStore — enregistrement", () => {
  it("expose l'événement, le droit d'édition et l'identité enregistrés", () => {
    eventShareStore.register(config());

    expect(eventShareStore.eventId).toBe("event-a");
    expect(eventShareStore.userId).toBe("user-a");
    expect(eventShareStore.canEdit).toBe(true);
    expect(eventShareStore.active).toBe(true);
    expect(eventShareStore.open).toBe(false);
  });

  it("un non-éditeur n'active pas le bouton", () => {
    eventShareStore.register(config({ canEdit: false }));

    expect(eventShareStore.active).toBe(false);
    expect(eventShareStore.canEdit).toBe(false);
  });

  it("sans enregistrement, rien n'est actif", () => {
    expect(eventShareStore.active).toBe(false);
    expect(eventShareStore.eventId).toBeNull();
    expect(eventShareStore.userId).toBe("");
  });

  it("le nettoyage du déclencheur courant le retire et referme la modale", () => {
    const cleanup = eventShareStore.register(config());
    eventShareStore.openModal();

    cleanup();

    expect(eventShareStore.eventId).toBeNull();
    expect(eventShareStore.open).toBe(false);
  });

  it("le nettoyage d'un enregistrement remplacé n'efface pas le courant", () => {
    const staleCleanup = eventShareStore.register(
      config({ eventId: "event-a" }),
    );
    eventShareStore.register(config({ eventId: "event-b" }));

    staleCleanup();

    expect(eventShareStore.eventId).toBe("event-b");
  });

  it("reset démonte tout", () => {
    eventShareStore.register(config());
    eventShareStore.openModal();

    eventShareStore.reset();

    expect(eventShareStore.active).toBe(false);
    expect(eventShareStore.open).toBe(false);
  });
});

describe("EventShareStore — ouverture de la modale", () => {
  it("ouvre et ferme pour un éditeur", () => {
    eventShareStore.register(config());

    eventShareStore.openModal();
    expect(eventShareStore.open).toBe(true);

    eventShareStore.closeModal();
    expect(eventShareStore.open).toBe(false);
  });

  it("reste fermée sans droit d'édition", () => {
    eventShareStore.register(config({ canEdit: false }));

    eventShareStore.openModal();

    expect(eventShareStore.open).toBe(false);
  });

  it("un changement d'événement referme la modale", () => {
    eventShareStore.register(config({ eventId: "event-a" }));
    eventShareStore.openModal();
    expect(eventShareStore.open).toBe(true);

    eventShareStore.register(config({ eventId: "event-b" }));

    expect(eventShareStore.open).toBe(false);
    expect(eventShareStore.eventId).toBe("event-b");
  });

  it("cleanup puis ré-enregistrement (cycle de l'effet) referme la modale", () => {
    const cleanup = eventShareStore.register(config());
    eventShareStore.openModal();
    expect(eventShareStore.open).toBe(true);

    // Ce que fait l'effet d'EventLayout : nettoyer, puis ré-enregistrer.
    cleanup();
    eventShareStore.register(config());

    expect(eventShareStore.open).toBe(false);
    expect(eventShareStore.eventId).toBe("event-a");
  });

  it("la perte du droit d'édition referme la modale", () => {
    eventShareStore.register(config());
    eventShareStore.openModal();

    eventShareStore.register(config({ canEdit: false }));

    expect(eventShareStore.open).toBe(false);
    expect(eventShareStore.active).toBe(false);
  });
});

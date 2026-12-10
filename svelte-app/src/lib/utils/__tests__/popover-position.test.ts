/**
 * `computePopoverPosition` — géométrie pure de l'ancrage d'un menu au
 * déclencheur. Aucun DOM : les rectangles mesurés sont fournis par le test, ce
 * qui couvre les cas que l'environnement simulé ne sait pas layout (clamp, flip, marge).
 */

import { describe, expect, it } from "vitest";
import { computePopoverPosition } from "../popover-position";

const viewport = { width: 400, height: 800 };
const menuSize = { width: 200, height: 120 };
/** Déclencheur carré de 44 px, comme un item marqué de la barre mobile. */
const trigger = (top: number, left: number) => ({
  top,
  left,
  width: 44,
  height: 44,
});

describe("computePopoverPosition", () => {
  it("ouvre au-dessus, aligné start, avec l'écart par défaut", () => {
    const position = computePopoverPosition({
      triggerRect: trigger(600, 100),
      menuSize,
      viewport,
    });

    expect(position.placement).toBe("top");
    expect(position.left).toBe(100);
    expect(position.top).toBe(600 - 4 - 120);
  });

  it("clampe à droite : le menu garde la marge de la fenêtre", () => {
    const position = computePopoverPosition({
      triggerRect: trigger(600, 380),
      menuSize,
      viewport,
    });

    expect(position.left).toBe(viewport.width - menuSize.width - 8);
    expect(position.placement).toBe("top");
  });

  it("clampe à gauche quand le menu dépasse la marge demandée", () => {
    const position = computePopoverPosition({
      triggerRect: trigger(600, -40),
      menuSize,
      viewport,
      margin: 12,
    });

    expect(position.left).toBe(12);
  });

  it("flip vers le bas quand le haut manque de place et que le bas accueille le menu", () => {
    const position = computePopoverPosition({
      triggerRect: trigger(60, 20),
      menuSize,
      viewport,
    });

    expect(position.placement).toBe("bottom");
    expect(position.top).toBe(60 + 44 + 4);
  });

  it("ne flippe pas quand aucun côté n'accueille le menu : le côté demandé est ramené dans la fenêtre", () => {
    const position = computePopoverPosition({
      triggerRect: trigger(60, 20),
      menuSize: { width: 200, height: 700 },
      viewport,
    });

    expect(position.placement).toBe("top");
    expect(position.top).toBe(8);
  });

  it("respecte l'offset et la marge demandés", () => {
    const position = computePopoverPosition({
      triggerRect: trigger(600, 100),
      menuSize,
      viewport,
      offset: 10,
      margin: 16,
    });

    expect(position.top).toBe(600 - 10 - 120);
    expect(position.left).toBe(100);
  });

  it("aligne end et center sur le déclencheur", () => {
    const end = computePopoverPosition({
      triggerRect: trigger(600, 250),
      menuSize,
      viewport,
      align: "end",
    });
    expect(end.left).toBe(250 + 44 - 200);

    const center = computePopoverPosition({
      triggerRect: trigger(600, 250),
      menuSize,
      viewport,
      align: "center",
    });
    expect(center.left).toBe(250 + (44 - 200) / 2);
  });

  it("garde la marge quand le menu est plus large que la fenêtre utile", () => {
    const position = computePopoverPosition({
      triggerRect: trigger(600, 300),
      menuSize: { width: 500, height: 120 },
      viewport: { width: 400, height: 800 },
      margin: 8,
    });

    expect(position.left).toBe(8);
  });

  it("ouvre à gauche, aligné au centre vertical", () => {
    const position = computePopoverPosition({
      triggerRect: trigger(300, 300),
      menuSize,
      viewport,
      placement: "left",
      align: "center",
    });

    expect(position.placement).toBe("left");
    expect(position.left).toBe(300 - 4 - 200);
    expect(position.top).toBe(300 + (44 - 120) / 2);
  });

  it("flip à droite quand la gauche manque de place et que la droite accueille le menu", () => {
    const position = computePopoverPosition({
      triggerRect: trigger(300, 100),
      menuSize,
      viewport,
      placement: "left",
    });

    expect(position.placement).toBe("right");
    expect(position.left).toBe(100 + 44 + 4);
  });

  it("flip à gauche quand la droite manque de place et que la gauche accueille le menu", () => {
    const position = computePopoverPosition({
      triggerRect: trigger(300, 300),
      menuSize,
      viewport,
      placement: "right",
    });

    expect(position.placement).toBe("left");
    expect(position.left).toBe(300 - 4 - 200);
  });

  it("ne flippe pas horizontalement quand aucun côté n'accueille le menu : le côté demandé est ramené dans la fenêtre", () => {
    const position = computePopoverPosition({
      triggerRect: trigger(300, 100),
      menuSize: { width: 320, height: 120 },
      viewport: { width: 400, height: 800 },
      placement: "left",
    });

    expect(position.placement).toBe("left");
    expect(position.left).toBe(8);
  });

  it("clampe l'axe vertical d'un placement horizontal", () => {
    const position = computePopoverPosition({
      triggerRect: trigger(10, 300),
      menuSize,
      viewport,
      placement: "left",
      align: "center",
    });

    expect(position.placement).toBe("left");
    expect(position.top).toBe(8);
  });

  it("aligne start et end verticalement sur un placement horizontal", () => {
    const start = computePopoverPosition({
      triggerRect: trigger(300, 300),
      menuSize,
      viewport,
      placement: "left",
      align: "start",
    });
    expect(start.top).toBe(300);

    const end = computePopoverPosition({
      triggerRect: trigger(300, 300),
      menuSize,
      viewport,
      placement: "left",
      align: "end",
    });
    expect(end.top).toBe(300 + 44 - 120);
  });
});

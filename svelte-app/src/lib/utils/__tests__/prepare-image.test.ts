import { describe, it, expect } from "vitest";
import { computeTargetDimensions } from "../prepare-image";

describe("prepare-image — géométrie", () => {
  it("bannière : redimensionne si > 1600 px, ratio conservé", () => {
    const r = computeTargetDimensions(3200, 1600, 1600);
    expect(r.width).toBe(1600);
    expect(r.height).toBe(800);
  });

  it("logo : redimensionne si > 512 px, ratio conservé", () => {
    const r = computeTargetDimensions(1024, 768, 512);
    expect(r.width).toBe(512);
    expect(r.height).toBe(384);
  });

  it("logo portrait : borne la plus grande dimension", () => {
    const r = computeTargetDimensions(400, 2000, 512);
    expect(r.width).toBe(102);
    expect(r.height).toBe(512);
  });

  it("ne grossit pas une image déjà plus petite", () => {
    const r = computeTargetDimensions(400, 300, 1600);
    expect(r.width).toBe(400);
    expect(r.height).toBe(300);
  });

  it("dimensions entières", () => {
    const r = computeTargetDimensions(1000, 333, 512);
    expect(Number.isInteger(r.width)).toBe(true);
    expect(Number.isInteger(r.height)).toBe(true);
  });

  it("image carrée sous la cible : inchangée", () => {
    const r = computeTargetDimensions(100, 100, 512);
    expect(r).toMatchObject({ width: 100, height: 100 });
  });
});

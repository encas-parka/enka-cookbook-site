/**
 * @vitest-environment happy-dom
 */

/**
 * Lien emprunteur — construction de l'URL complète et rendu SVG du QR.
 *
 * Contrats épinglés : forme exacte `/emprunter/{teamId}?token={token}` sur
 * l'origine de l'application (ou l'origine fournie), encodage des segments, et
 * QR SVG encodant exactement cette URL (un jeton différent change le QR).
 */

import { describe, it, expect } from "vitest";
import { renderSVG } from "uqr";
import {
  BORROWER_QR_OPTIONS,
  BORROWER_SPACE_PATH,
  buildBorrowerLinkUrl,
  renderBorrowerQrSvg,
} from "$lib/utils/borrower-link";

const TEAM_ID = "t12team00000001";
const TOKEN = "A".repeat(48);

describe("borrower-link — buildBorrowerLinkUrl", () => {
  it("construit l'URL complète sur l'origine fournie, sans double slash", () => {
    expect(buildBorrowerLinkUrl(TEAM_ID, TOKEN, "https://enka.example")).toBe(
      `https://enka.example/emprunter/${TEAM_ID}?token=${TOKEN}`,
    );
    expect(buildBorrowerLinkUrl(TEAM_ID, TOKEN, "https://enka.example/")).toBe(
      `https://enka.example/emprunter/${TEAM_ID}?token=${TOKEN}`,
    );
    expect(BORROWER_SPACE_PATH).toBe("/emprunter");
  });

  it("utilise l'origine de l'application par défaut", () => {
    expect(buildBorrowerLinkUrl(TEAM_ID, TOKEN)).toBe(
      `${window.location.origin}/emprunter/${TEAM_ID}?token=${TOKEN}`,
    );
  });

  it("encode les segments (teamId et jeton)", () => {
    expect(
      buildBorrowerLinkUrl("team/1", "a b&c", "https://enka.example"),
    ).toBe("https://enka.example/emprunter/team%2F1?token=a%20b%26c");
  });
});

describe("borrower-link — renderBorrowerQrSvg", () => {
  it("rend un SVG encodant exactement l'URL fournie", () => {
    const url = buildBorrowerLinkUrl(TEAM_ID, TOKEN, "https://enka.example");
    const svg = renderBorrowerQrSvg(url);

    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toBe(renderSVG(url, { ...BORROWER_QR_OPTIONS }));
  });

  it("un jeton différent produit un QR différent", () => {
    const urlA = buildBorrowerLinkUrl(TEAM_ID, TOKEN, "https://enka.example");
    const urlB = buildBorrowerLinkUrl(
      TEAM_ID,
      "B".repeat(48),
      "https://enka.example",
    );
    expect(renderBorrowerQrSvg(urlA)).not.toBe(renderBorrowerQrSvg(urlB));
  });
});

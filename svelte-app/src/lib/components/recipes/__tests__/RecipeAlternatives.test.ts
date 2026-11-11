/**
 * @vitest-environment jsdom
 */

/**
 * RecipeAlternatives — le renvoi aux préparations alternatives (ADR 0004, D).
 *
 * Seam : composant pur (pas de store) — l'index est passé en prop, une Map
 * minimale `{ n: string }` suffit (c'est le seul champ lu).
 *
 * Un uuid d'alternative absent de l'index au rendu (cache froid, recette
 * supprimée, ref cassée) reste un lien vers sa fiche avec un libellé de repli.
 * Le comportement est épinglé par le lien et son href, pas par la copie du
 * repli ; le fix éventuel (backlog 26-10-24_recette-inconnue-recipe-detail)
 * qualifiera la cause sans faire rougir un changement de wording.
 */

import { describe, it, expect, afterEach } from "vitest";
import RecipeAlternatives from "../RecipeAlternatives.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";

const KNOWN_UUID = "banoffee_uw7nq3h3hzob";
const UNKNOWN_UUID = "uuid_manquant_1";
const KNOWN_NAME = "Banoffee Pie";

const index = new Map<string, { n: string }>([[KNOWN_UUID, { n: KNOWN_NAME }]]);

function mountAlternatives(
  alternatives: Array<{ recetteAlt: string }>,
  recipesIndex: Map<string, { n: string }> = index,
) {
  return mountSvelte(RecipeAlternatives, { alternatives, recipesIndex });
}

describe("RecipeAlternatives — renvoi aux alternatives", () => {
  afterEach(() => cleanupSvelte());

  it("sans alternative, rien ne se rend", () => {
    const target = mountAlternatives([]);
    expect(target.querySelector("a")).toBeNull();
    expect(target.textContent?.trim()).toBe("");
  });

  it("un uuid connu de l'index affiche son nom et pointe vers la fiche", () => {
    const target = mountAlternatives([{ recetteAlt: KNOWN_UUID }]);
    const link = target.querySelector<HTMLAnchorElement>("a");
    if (!link) throw new Error("Lien d'alternative introuvable");
    expect(link.textContent?.trim()).toBe(KNOWN_NAME);
    expect(link.getAttribute("href")).toBe(`/recipe/${KNOWN_UUID}`);
  });

  it("un uuid absent de l'index garde un lien vers sa fiche", () => {
    const target = mountAlternatives([{ recetteAlt: UNKNOWN_UUID }]);
    const links = Array.from(target.querySelectorAll("a"));

    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe(`/recipe/${UNKNOWN_UUID}`);
    // Le repli doit rester un lien nommé (nom accessible), quel que soit
    // le libellé choisi.
    expect(links[0].textContent?.trim()).not.toBe("");
  });

  it("les alternatives mixtes (connue + inconnue) rendent une ligne chacune", () => {
    const target = mountAlternatives([
      { recetteAlt: KNOWN_UUID },
      { recetteAlt: UNKNOWN_UUID },
    ]);
    const links = Array.from(target.querySelectorAll("a"));

    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      `/recipe/${KNOWN_UUID}`,
      `/recipe/${UNKNOWN_UUID}`,
    ]);
    expect(links[0].textContent?.trim()).toBe(KNOWN_NAME);
    expect(links[1].textContent?.trim()).not.toBe("");
  });
});

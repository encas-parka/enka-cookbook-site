/**
 * @vitest-environment happy-dom
 */

/**
 * TeamPublicPageFields — contrat de saisie du formulaire de page publique.
 *
 * Seam : vrai composant monté avec un objet props `$state` (bindableProps),
 * `AutocompleteInput` réel.
 *
 * Contrats épinglés :
 *  - données : 101 départements, codes uniques ;
 *  - département : texte libre persisté tel quel dans `department` ; la
 *    suggestion affiche le libellé + le code et sa sélection pose le libellé
 *    dans `department` sans vider le champ ;
 *  - le champ porte un nom accessible (légende + aria-label).
 */

import { describe, it, expect, afterEach } from "vitest";
import { flushSync } from "svelte";
import {
  cleanupSvelte,
  mountSvelte,
  setInputValue,
} from "$lib/test/mount-svelte";
import { bindableProps } from "$lib/test/bindable-props.svelte";
import TeamPublicPageFields from "../TeamPublicPageFields.svelte";
import { DEPARTEMENTS } from "$lib/data/departements";

afterEach(() => cleanupSvelte());

function mountFields() {
  const holder = bindableProps({
    name: "",
    city: "",
    department: "",
    annonces: "",
    summary: "",
    body: "",
    region: "",
    contactFormEnabled: true,
    contactEmail: "",
    slug: "",
    disabled: false,
  });
  const target = mountSvelte(TeamPublicPageFields, holder as never);
  const departmentInput = target.querySelector<HTMLInputElement>(
    '[data-role="public-page-department"] input[type="text"]',
  );
  if (!departmentInput) throw new Error("Champ département introuvable");
  return { target, holder, departmentInput };
}

describe("TeamPublicPageFields — département", () => {
  it("la liste expose 101 départements aux codes uniques", () => {
    expect(DEPARTEMENTS).toHaveLength(101);
    expect(new Set(DEPARTEMENTS.map((item) => item.code)).size).toBe(101);
    expect(DEPARTEMENTS.every((item) => item.label.trim().length > 0)).toBe(
      true,
    );
  });

  it("la saisie libre reste dans la valeur du formulaire", () => {
    const { holder, departmentInput } = mountFields();

    setInputValue(departmentInput, "Morbihan");

    expect(holder.department).toBe("Morbihan");
    expect(departmentInput.value).toBe("Morbihan");
  });

  it("la suggestion affiche libellé + code et sa sélection pose le libellé", () => {
    const { target, holder, departmentInput } = mountFields();

    departmentInput.focus();
    flushSync();
    setInputValue(departmentInput, "Giro");

    const suggestion = Array.from(
      target.querySelectorAll<HTMLButtonElement>(
        '[data-role="public-page-department"] ul button',
      ),
    ).find((button) => button.textContent?.includes("33"));
    if (!suggestion) throw new Error("Suggestion Gironde (33) introuvable");
    expect(suggestion.textContent).toContain("Gironde");

    suggestion.click();
    flushSync();

    expect(holder.department).toBe("Gironde");
    expect(departmentInput.value).toBe("Gironde");
  });

  it("le champ porte un nom accessible issu de la légende", () => {
    const { target, departmentInput } = mountFields();

    expect(departmentInput.getAttribute("aria-label")).toBe("Département");
    expect(target.textContent).toContain("Département");
  });
});

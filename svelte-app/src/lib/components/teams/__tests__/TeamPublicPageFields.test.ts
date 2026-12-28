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

import { describe, it, expect, afterEach, vi } from "vitest";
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

function mountFields(overrides: Record<string, unknown> = {}) {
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
    publicEventsEnabled: true,
    replyViaContactEmail: false,
    slug: "",
    disabled: false,
    fieldError: null,
    ...overrides,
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

describe("TeamPublicPageFields — présentation, localisation et événements", () => {
  it("résumé : libellé, borne 250 et aide d'affichage", () => {
    const { target } = mountFields();
    const summary = target.querySelector<HTMLTextAreaElement>(
      '[data-role="public-page-summary"]',
    );
    if (!summary) throw new Error("Champ résumé introuvable");

    expect(summary.getAttribute("maxlength")).toBe("250");
    const text = (target.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("Votre cantine, en quelques mots");
    expect(text).toContain(
      "Apparaît en tête de votre page, sur votre carte dans l'annuaire des cantines et dans la description de la page.",
    );
  });

  it("aides de Présentation et Annonces visibles", () => {
    const { target } = mountFields();
    const text = (target.textContent ?? "").replace(/\s+/g, " ");

    expect(text).toContain(
      "Apparaît dans la section « À propos » de votre page, sous le résumé.",
    );
    expect(text).toContain(
      "Apparaît dans une section « Annonces » de votre page, juste après la présentation.",
    );
  });

  it("ordre DOM de la localisation : région, département puis ville", () => {
    const { target } = mountFields();
    const region = target.querySelector('[data-role="public-page-region"]');
    const department = target.querySelector(
      '[data-role="public-page-department"]',
    );
    const city = target.querySelector('[data-role="public-page-city"]');
    if (!region || !department || !city) {
      throw new Error("Champs de localisation introuvables");
    }

    expect(
      region.compareDocumentPosition(department) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      department.compareDocumentPosition(city) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(region.hasAttribute("required")).toBe(false);
    expect(region.hasAttribute("aria-required")).toBe(false);
  });

  it("le toggle des prochaines cantines pilote la prop bindée", () => {
    const { target, holder } = mountFields({ publicEventsEnabled: true });
    const toggle = target.querySelector<HTMLInputElement>(
      '[data-role="public-page-events-toggle"]',
    );
    if (!toggle) throw new Error("Toggle événements introuvable");

    expect(toggle.checked).toBe(true);
    toggle.click();
    flushSync();

    expect(holder.publicEventsEnabled).toBe(false);
  });

  it("le toggle opt-out email est rendu et pilote la prop bindée", () => {
    const { target, holder } = mountFields({ replyViaContactEmail: false });
    const toggle = target.querySelector<HTMLInputElement>(
      '[data-role="public-page-reply-via-email-toggle"]',
    );
    if (!toggle) throw new Error("Toggle opt-out email introuvable");

    expect(toggle.checked).toBe(false);
    toggle.click();
    flushSync();

    expect(holder.replyViaContactEmail).toBe(true);
  });

  it("fieldError : aria-invalid et message en role alert sur le bon champ", () => {
    const { target } = mountFields({
      replyViaContactEmail: true,
      fieldError: {
        role: "public-page-contact-email",
        text: "Adresse invalide.",
      },
    });
    const input = target.querySelector<HTMLInputElement>(
      '[data-role="public-page-contact-email"]',
    );
    if (!input) throw new Error("Champ email introuvable");

    expect(input.getAttribute("aria-invalid")).toBe("true");
    const alert = target.querySelector("#public-page-contact-email-error");
    expect(alert?.getAttribute("role")).toBe("alert");
    expect(alert?.textContent).toBe("Adresse invalide.");
    expect(input.getAttribute("aria-describedby")).toBe(
      "public-page-contact-email-error",
    );

    const name = target.querySelector<HTMLInputElement>(
      '[data-role="public-page-name"]',
    );
    expect(name?.getAttribute("aria-invalid")).toBe("false");
  });
});

describe("TeamPublicPageFields — email de contact et réponses des visiteurs", () => {
  it("champ email rendu désactivé tant que la réponse directe par email est désactivée", () => {
    const { target } = mountFields({
      contactFormEnabled: true,
      replyViaContactEmail: false,
    });
    const email = target.querySelector<HTMLInputElement>(
      '[data-role="public-page-contact-email"]',
    );
    if (!email) throw new Error("Champ email introuvable");

    expect(email.disabled).toBe(true);
    expect(email.required).toBe(false);
    expect(email.getAttribute("aria-required")).toBe("false");
    expect(
      target.querySelector(
        '[data-role="public-page-contact-email-disabled-hint"]',
      )?.textContent ?? "",
    ).toContain("Activez « Autoriser la réponse directe par email »");
  });

  it("champ email rendu, requis seulement quand la page part publiée", () => {
    const { target } = mountFields({
      contactFormEnabled: true,
      replyViaContactEmail: true,
    });
    const email = target.querySelector<HTMLInputElement>(
      '[data-role="public-page-contact-email"]',
    );
    if (!email) throw new Error("Champ email introuvable");

    // Brouillon : le champ est là, mais sans exigence native.
    expect(email.required).toBe(false);
    expect(email.getAttribute("aria-required")).toBe("false");

    const published = mountFields({
      contactFormEnabled: true,
      replyViaContactEmail: true,
      requireForPublish: true,
    });
    const publishedEmail = published.target.querySelector<HTMLInputElement>(
      '[data-role="public-page-contact-email"]',
    );
    if (!publishedEmail) throw new Error("Champ email introuvable");
    expect(publishedEmail.required).toBe(true);
    expect(publishedEmail.getAttribute("aria-required")).toBe("true");
    expect(
      published.target.querySelector<HTMLInputElement>(
        '[data-role="public-page-name"]',
      )?.required,
    ).toBe(true);
  });

  it("toggle des réponses désactivé avec hint quand le formulaire est coupé", () => {
    const { target } = mountFields({
      contactFormEnabled: false,
      replyViaContactEmail: true,
    });
    const toggle = target.querySelector<HTMLInputElement>(
      '[data-role="public-page-reply-via-email-toggle"]',
    );
    if (!toggle) throw new Error("Toggle réponses introuvable");

    expect(toggle.disabled).toBe(true);
    expect(
      target.querySelector('[data-role="public-page-reply-disabled-hint"]')
        ?.textContent ?? "",
    ).toContain("Activez le formulaire de contact");
    const email = target.querySelector<HTMLInputElement>(
      '[data-role="public-page-contact-email"]',
    );
    if (!email) throw new Error("Champ email introuvable");
    expect(email.disabled).toBe(true);
    expect(
      target.querySelector(
        '[data-role="public-page-contact-email-disabled-hint"]',
      )?.textContent ?? "",
    ).toContain("Activez « Afficher le formulaire de contact »");
  });

  it("titre des cantines désactivé avec hint quand les cantines sont masquées", () => {
    const { target } = mountFields({ publicEventsEnabled: false });
    const title = target.querySelector<HTMLInputElement>(
      '[data-role="public-page-section-cantines-title"]',
    );
    if (!title) throw new Error("Titre cantines introuvable");

    expect(title.disabled).toBe(true);
    expect(
      target.querySelector('[data-role="public-page-section-cantines-hint"]')
        ?.textContent ?? "",
    ).toContain("Activez « Afficher les prochaines cantines »");
  });

  it("titre de contact et intro désactivés quand le formulaire est coupé", () => {
    const { target } = mountFields({ contactFormEnabled: false });
    const title = target.querySelector<HTMLInputElement>(
      '[data-role="public-page-section-contact-title"]',
    );
    const intro = target.querySelector<HTMLTextAreaElement>(
      '[data-role="public-page-contact-form-intro"]',
    );
    if (!title || !intro) throw new Error("Champs de contact introuvables");

    expect(title.disabled).toBe(true);
    expect(intro.disabled).toBe(true);
    expect(
      target.querySelector('[data-role="public-page-section-contact-hint"]')
        ?.textContent ?? "",
    ).toContain("Activez « Afficher le formulaire de contact »");
    expect(
      target.querySelector('[data-role="public-page-section-intro-hint"]')
        ?.textContent ?? "",
    ).toContain("Activez « Afficher le formulaire de contact »");
  });

  it("adresse et lien public dans la carte Identité publique, copie au clic", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const url = "https://enka.test/cantines/cantine-du-port";
    const { target } = mountFields({
      slug: "cantine-du-port",
      publicPageUrl: url,
    });

    const identity = target.querySelector('[data-section="public-identity"]');
    const link = target.querySelector('[data-action="copy-public-link"]');
    const copyButton = link;
    expect(identity?.contains(copyButton)).toBe(true);
    expect(
      target.querySelector('[data-role="public-page-url"]')?.textContent,
    ).toBe(url);
    expect(
      target.querySelector<HTMLInputElement>('[data-role="public-page-slug"]')
        ?.value,
    ).toBe("cantine-du-port");
    // Bouton icône seule : nom accessible explicite.
    expect(copyButton?.getAttribute("aria-label")).toBe(
      "Copier le lien public",
    );
    expect(copyButton?.textContent?.trim()).toBe("");

    copyButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(url));
  });
});

/**
 * describeAuthError — traduction des échecs d'authentification (ADR 0009 — messages app-side).
 *
 * Contrat : le statut HTTP et les codes de validation PocketBase choisissent le
 * message ; le texto du SDK (`Invalid credentials.`, `Failed to create
 * record.`) n'atteint jamais l'écran. Le doublon d'email se lit sur
 * `response.data.<champ>.code`, jamais sur le message.
 */

import { describe, it, expect } from "vitest";
import { ClientResponseError } from "pocketbase";
import {
  AUTH_FALLBACK_MESSAGE,
  describeAuthError,
  isDuplicateEmailError,
} from "../sync-error-messages";

/** Refus 400 d'unicité façon PocketBase : code porté par le champ. */
function duplicateEmail(): ClientResponseError {
  return new ClientResponseError({
    status: 400,
    response: {
      code: 400,
      message: "Failed to create record.",
      data: {
        email: {
          code: "validation_not_unique",
          message: "The email is invalid or already in use.",
        },
      },
    },
  });
}

/** Refus serveur façon SDK, texte technique compris. */
function serverFailure(
  status: number,
  message = "Something went wrong.",
): ClientResponseError {
  return new ClientResponseError({
    status,
    response: { code: status, message },
  });
}

/** Échec réseau façon SDK : status 0, jamais un refus serveur. */
function networkFailure(): ClientResponseError {
  return new ClientResponseError(new Error("fetch failed"));
}

describe("isDuplicateEmailError — lecture du code, jamais du texte", () => {
  it("400 avec code validation_not_unique sur un champ : doublon", () => {
    expect(isDuplicateEmailError(duplicateEmail())).toBe(true);
  });

  it("un message qui dit « already » sans code n'est pas un doublon", () => {
    const textOnly = new ClientResponseError({
      status: 400,
      response: {
        code: 400,
        message: "The email is already in use.",
      },
    });

    expect(isDuplicateEmailError(textOnly)).toBe(false);
  });

  it("un statut autre que 400 n'est jamais un doublon", () => {
    const wrongStatus = new ClientResponseError({
      status: 401,
      response: {
        code: 401,
        data: { email: { code: "validation_not_unique" } },
      },
    });

    expect(isDuplicateEmailError(wrongStatus)).toBe(false);
  });

  it("une forme sans data ne fait pas échouer la lecture", () => {
    expect(isDuplicateEmailError({ status: 400 })).toBe(false);
    expect(isDuplicateEmailError(undefined)).toBe(false);
  });
});

describe("describeAuthError — canal d'authentification", () => {
  it("email déjà pris : message métier, pas le texto PocketBase", () => {
    const message = describeAuthError(duplicateEmail(), "register");

    expect(message).toBe("Un compte avec cet email existe déjà.");
    expect(message).not.toContain("Failed to create record");
  });

  it("identifiants invalides : login 400, jamais « Invalid credentials. »", () => {
    const message = describeAuthError(
      serverFailure(400, "Invalid credentials."),
      "login",
    );

    expect(message).toBe("Email ou mot de passe incorrect.");
    expect(message).not.toContain("Invalid credentials");
  });

  it("lien de réinitialisation mort : 400 et 404 donnent le même message", () => {
    const expected =
      "Ce lien est invalide ou a expiré. Veuillez refaire une demande.";

    expect(describeAuthError(serverFailure(400), "reset-confirm")).toBe(
      expected,
    );
    expect(describeAuthError(serverFailure(404), "reset-confirm")).toBe(
      expected,
    );
  });

  it("code OTP invalide ou expiré : message dédié sur 400/404", () => {
    const expected = "Code invalide ou expiré.";

    expect(describeAuthError(serverFailure(400), "otp")).toBe(expected);
    expect(describeAuthError(serverFailure(404), "otp")).toBe(expected);
  });

  it("lien de vérification mort : message dédié sur 400/404", () => {
    const expected =
      "Ce lien de vérification est invalide ou a expiré. Veuillez refaire une demande.";

    expect(describeAuthError(serverFailure(400), "verify")).toBe(expected);
    expect(describeAuthError(serverFailure(404), "verify")).toBe(expected);
  });

  it("lien d'invitation mort : message dédié sur 400/404", () => {
    const expected = "Ce lien d'invitation est invalide ou a expiré.";

    expect(describeAuthError(serverFailure(400), "join")).toBe(expected);
    expect(describeAuthError(serverFailure(404), "join")).toBe(expected);
  });

  it("échec réseau : status 0 et TypeError sans statut", () => {
    const expected = "Serveur injoignable — vérifiez votre connexion.";

    expect(describeAuthError(networkFailure(), "login")).toBe(expected);
    expect(describeAuthError(new TypeError("fetch failed"), "login")).toBe(
      expected,
    );
  });

  it("429 : trop de tentatives", () => {
    expect(describeAuthError(serverFailure(429), "login")).toBe(
      "Trop de tentatives — réessayez plus tard.",
    );
  });

  it("5xx : erreur serveur", () => {
    const expected = "Erreur serveur — réessayez plus tard.";

    expect(describeAuthError(serverFailure(500), "login")).toBe(expected);
    expect(describeAuthError(serverFailure(503), "login")).toBe(expected);
  });

  it("401 et 403 : session expirée et accès refusé", () => {
    expect(describeAuthError(serverFailure(401), "generic")).toBe(
      "Votre session a expiré. Reconnectez-vous.",
    );
    expect(describeAuthError(serverFailure(403), "generic")).toBe(
      "Accès refusé.",
    );
  });

  it("cause inconnue : repli auth, jamais le texto brut", () => {
    const raw = new Error("Something went wrong.");

    expect(describeAuthError(raw)).toBe(AUTH_FALLBACK_MESSAGE);
    expect(describeAuthError({ status: 418 }, "login")).toBe(
      AUTH_FALLBACK_MESSAGE,
    );
    expect(AUTH_FALLBACK_MESSAGE).toBe(
      "L'authentification a échoué. Réessayez.",
    );
  });

  it("une requête annulée n'annonce pas un échec d'authentification", () => {
    expect(describeAuthError({ status: 0, isAbort: true }, "login")).toBe(
      AUTH_FALLBACK_MESSAGE,
    );
  });
});

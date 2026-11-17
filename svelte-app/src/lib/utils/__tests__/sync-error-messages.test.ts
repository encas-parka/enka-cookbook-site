/**
 * describeSyncError — traduction des échecs de synchronisation (ADR 0009 — messages app-side).
 *
 * Contrat : un statut HTTP choisit le message ; aucune forme d'erreur ne rend
 * le message technique (`Something went wrong.`) ni un texte brut du SDK.
 */

import { describe, it, expect } from "vitest";
import {
  ACTION_FALLBACK_MESSAGE,
  describeActionError,
  describeBootError,
  describeSyncError,
  responseMessageOf,
  statusOf,
} from "../sync-error-messages";

describe("describeSyncError — canal de message utilisateur", () => {
  it("échec réseau (status 0) : serveur injoignable, pas « Something went wrong. »", () => {
    const message = describeSyncError({ status: 0 });

    expect(message).toBe("Serveur injoignable — données du cache");
    expect(message).not.toContain("Something went wrong");
  });

  it("erreur de transport sans statut : même canal réseau", () => {
    expect(describeSyncError(new TypeError("fetch failed"))).toBe(
      "Serveur injoignable — données du cache",
    );
  });

  it("401 : session expirée", () => {
    expect(describeSyncError({ status: 401 })).toBe(
      "Votre session a expiré. Reconnectez-vous.",
    );
  });

  it("403 : accès refusé", () => {
    expect(describeSyncError({ status: 403 })).toBe("Accès refusé");
  });

  it("404 : élément introuvable", () => {
    expect(describeSyncError({ status: 404 })).toBe("Élément introuvable");
  });

  it("400 : requête invalide", () => {
    expect(describeSyncError({ status: 400 })).toBe("Requête invalide");
  });

  it("5xx : erreur serveur, y compris 503", () => {
    expect(describeSyncError({ status: 500 })).toBe(
      "Erreur serveur — réessayez plus tard",
    );
    expect(describeSyncError({ status: 503 })).toBe(
      "Erreur serveur — réessayez plus tard",
    );
  });

  it("statut inconnu ou forme inattendue : repli sans détail technique", () => {
    expect(describeSyncError({ status: 418 })).toBe(
      "Une erreur est survenue. Réessayez.",
    );
    expect(describeSyncError({ message: "SQLITE_CORRUPT" })).toBe(
      "Une erreur est survenue. Réessayez.",
    );
    expect(describeSyncError(undefined)).toBe(
      "Une erreur est survenue. Réessayez.",
    );
  });

  it("409 : conflit de données, plus « inconnu »", () => {
    expect(describeSyncError({ status: 409 })).toBe(
      "Conflit de données — réessayez plus tard",
    );
  });

  it("une requête annulée n'est pas une panne réseau", () => {
    expect(describeSyncError({ status: 0, isAbort: true })).toBe(
      "Une erreur est survenue. Réessayez.",
    );
    expect(describeSyncError({ status: 0, name: "AbortError" })).toBe(
      "Une erreur est survenue. Réessayez.",
    );
  });
});

describe("describeActionError — canal d'action", () => {
  it("un échec réseau parle de l'écriture, jamais du cache", () => {
    const message = describeActionError({ status: 0 });

    expect(message).toBe("Serveur injoignable — rien n'a été enregistré.");
    expect(message).not.toContain("cache");
    expect(describeActionError(new TypeError("fetch failed"))).toBe(message);
  });

  it("aucun message d'action ne réutilise le vocabulaire du canal de sync", () => {
    const statuses = [0, 401, 403, 404, 400, 409, 500, 418, undefined];

    for (const status of statuses) {
      expect(describeActionError({ status })).not.toContain("cache");
    }
  });

  it("409 : conflit avec une donnée existante", () => {
    expect(describeActionError({ status: 409 })).toBe(
      "Conflit avec une donnée existante.",
    );
  });

  it("cause inconnue : repli action, jamais le texto brut", () => {
    expect(describeActionError(new Error("Something went wrong."))).toBe(
      ACTION_FALLBACK_MESSAGE,
    );
    expect(ACTION_FALLBACK_MESSAGE).toBe(
      "L'opération n'a pas abouti. Réessayez.",
    );
  });

  it("une requête annulée n'annonce pas un échec d'enregistrement", () => {
    expect(describeActionError({ status: 0, isAbort: true })).toBe(
      ACTION_FALLBACK_MESSAGE,
    );
  });
});

describe("describeBootError — écran fatal sans cache", () => {
  it("réseau : serveur injoignable, action de rechargement, aucune mention du cache", () => {
    const message = describeBootError({ status: 0 });

    expect(message).toContain("serveur injoignable");
    expect(message).toContain("rechargez la page");
    expect(message).not.toContain("cache");
    expect(message).not.toContain("Something went wrong");
    expect(describeBootError(new TypeError("fetch failed"))).toBe(message);
  });

  it("session invalide : porte de reconnexion cohérente", () => {
    const message = describeBootError({ status: 401 });

    expect(message).toContain("session invalide");
    expect(message).toContain("reconnecter");
    expect(message).not.toContain("cache");
  });

  it("tout autre échec : repli neutre avec rechargement", () => {
    const message = describeBootError({ status: 500 });

    expect(message).toBe(
      "L'application n'a pas pu démarrer. Rechargez la page pour réessayer.",
    );
    expect(describeBootError({ status: 403 })).toBe(message);
    expect(describeBootError(undefined)).toBe(message);
    expect(message).not.toContain("cache");
  });
});

describe("statusOf — statut HTTP d'une erreur", () => {
  it("rend le statut numérique, y compris 0 (échec réseau du SDK)", () => {
    expect(statusOf({ status: 400 })).toBe(400);
    expect(statusOf({ status: 0 })).toBe(0);
  });

  it("rend undefined pour une forme sans statut numérique", () => {
    expect(statusOf(undefined)).toBeUndefined();
    expect(statusOf(null)).toBeUndefined();
    expect(statusOf(new TypeError("fetch failed"))).toBeUndefined();
    expect(statusOf({ status: "400" })).toBeUndefined();
  });
});

describe("responseMessageOf — message métier d'un refus PocketBase", () => {
  it("rend `response.message` quand il est non vide", () => {
    expect(
      responseMessageOf({ status: 400, response: { message: "Refus métier" } }),
    ).toBe("Refus métier");
  });

  it("rend undefined sans réponse exploitable", () => {
    expect(responseMessageOf(new Error("boom"))).toBeUndefined();
    expect(responseMessageOf({ status: 400, response: {} })).toBeUndefined();
    expect(
      responseMessageOf({ status: 400, response: { message: "   " } }),
    ).toBeUndefined();
    expect(
      responseMessageOf({ status: 400, response: { message: 42 } }),
    ).toBeUndefined();
  });
});

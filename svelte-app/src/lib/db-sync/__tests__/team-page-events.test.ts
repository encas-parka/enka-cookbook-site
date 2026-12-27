/**
 * Evenements publies des pages d'equipe — logique pure (predicat public,
 * journee locale Europe/Paris, formatage des dates publiques, cartes de
 * l'affichage). Le test importe le module reel du JSVM.
 *
 * Les instants sont fixes en UTC (`Date.UTC`/ISO `Z`) et le calcul ne lit
 * jamais le fuseau du processus : ces cas doivent rester verts sous
 * `TZ=UTC`, `TZ=Pacific/Kiritimati` et `TZ=Pacific/Pago_Pago`.
 */

import { describe, expect, it } from "vitest";

import * as eventsModule from "../../../../../pocketbase/pb_hooks/lib/team-page-events.js";

interface PublicEventCard {
  name: string;
  description: string;
  datesText: string;
  location: string;
}

const events = eventsModule as unknown as {
  toDayKey: (value: unknown) => string;
  parisTodayKey: (now?: Date | number | string) => string;
  isPublishedEvent: (
    event: Record<string, unknown>,
    now?: Date | number | string,
  ) => boolean;
  formatPublicDateRange: (
    start: string,
    end: string,
    now?: Date | number | string,
  ) => string;
  buildPublicEventCard: (
    event: Record<string, unknown>,
    now?: Date | number | string,
  ) => PublicEventCard;
  publicTeamsOf: (raw: unknown) => Array<{ id: string; name: string }>;
  normalizePublicTeams: (
    raw: unknown,
    resolveTeamName: (teamId: string) => string,
  ) => Array<{ id: string; name: string }>;
  isPublicTeam: (event: Record<string, unknown>, teamId: string) => boolean;
  MAX_PUBLIC_TEAMS: number;
  selectPublicEvents: (
    list: Array<Record<string, unknown>>,
    teamId: string,
    now?: Date | number | string,
  ) => PublicEventCard[];
  eventUpdatedForTeam: (
    list: Array<Record<string, unknown>>,
    teamId: string,
  ) => string[];
};

function event(overrides: Record<string, unknown> = {}) {
  return {
    name: "Cantine de mars",
    status: "confirmed",
    listedPublicly: true,
    publicDescription: "Soupe et pain",
    publicDateStart: "2026-03-12",
    publicDateEnd: "",
    publicLocation: "Salle des fêtes",
    teams: ["team-a"],
    publicTeams: [{ id: "team-a", name: "Équipe A" }],
    updated: "2026-03-01 10:00:00.000Z",
    ...overrides,
  };
}

describe("toDayKey — extraction lexicale sans passage UTC", () => {
  it("extrait le prefixe YYYY-MM-DD des dates PocketBase ou ISO", () => {
    expect(events.toDayKey("2026-03-12 00:00:00.000Z")).toBe("2026-03-12");
    expect(events.toDayKey("2026-03-12T23:59:59.000Z")).toBe("2026-03-12");
    expect(events.toDayKey("2026-03-12")).toBe("2026-03-12");
  });

  it("rend une chaine vide pour une valeur absente ou illisible", () => {
    expect(events.toDayKey("")).toBe("");
    expect(events.toDayKey(null)).toBe("");
    expect(events.toDayKey("pas une date")).toBe("");
    expect(events.toDayKey("2026-13-01")).toBe("");
  });
});

describe("parisTodayKey — journee locale Europe/Paris", () => {
  it("bascule a minuit de Paris en hiver (CET, +1 h)", () => {
    expect(events.parisTodayKey(new Date("2026-03-11T22:59:59Z"))).toBe(
      "2026-03-11",
    );
    expect(events.parisTodayKey(new Date("2026-03-11T23:00:00Z"))).toBe(
      "2026-03-12",
    );
  });

  it("bascule a minuit de Paris en ete (CEST, +2 h)", () => {
    expect(events.parisTodayKey(new Date("2026-07-01T21:59:59Z"))).toBe(
      "2026-07-01",
    );
    expect(events.parisTodayKey(new Date("2026-07-01T22:00:00Z"))).toBe(
      "2026-07-02",
    );
  });

  it("suit les changements d'heure europeens", () => {
    expect(events.parisTodayKey(new Date("2026-03-29T00:30:00Z"))).toBe(
      "2026-03-29",
    );
    expect(events.parisTodayKey(new Date("2026-03-29T01:30:00Z"))).toBe(
      "2026-03-29",
    );
    expect(events.parisTodayKey(new Date("2026-10-25T00:30:00Z"))).toBe(
      "2026-10-25",
    );
    expect(events.parisTodayKey(new Date("2026-10-25T01:30:00Z"))).toBe(
      "2026-10-25",
    );
    // Le 25 octobre 2026 a 01:00 UTC, Paris repasse a 02:00 CET.
    expect(events.parisTodayKey(new Date("2026-10-25T23:00:00Z"))).toBe(
      "2026-10-26",
    );
  });

  it("franchit l'annee a minuit de Paris", () => {
    expect(events.parisTodayKey(new Date("2026-12-31T23:30:00Z"))).toBe(
      "2027-01-01",
    );
  });
});

describe("isPublishedEvent — predicat public", () => {
  const nowNoonParis = new Date("2026-03-12T10:00:00Z");

  it("visible si confirme, coche, date publique de debut et fin >= aujourd'hui", () => {
    expect(events.isPublishedEvent(event(), nowNoonParis)).toBe(true);
  });

  it("jour meme visible, veille absente", () => {
    expect(events.isPublishedEvent(event(), nowNoonParis)).toBe(true);
    expect(
      events.isPublishedEvent(
        event({ publicDateStart: "2026-03-11" }),
        nowNoonParis,
      ),
    ).toBe(false);
  });

  it("publicDateEnd vide retombe sur publicDateStart", () => {
    expect(
      events.isPublishedEvent(
        event({ publicDateStart: "2026-03-10", publicDateEnd: "" }),
        nowNoonParis,
      ),
    ).toBe(false);
    expect(
      events.isPublishedEvent(
        event({ publicDateStart: "2026-03-12", publicDateEnd: "" }),
        nowNoonParis,
      ),
    ).toBe(true);
  });

  it("publicDateEnd fixe la fin de la periode publique", () => {
    expect(
      events.isPublishedEvent(
        event({ publicDateStart: "2026-03-10", publicDateEnd: "2026-03-12" }),
        nowNoonParis,
      ),
    ).toBe(true);
    expect(
      events.isPublishedEvent(
        event({ publicDateStart: "2026-03-10", publicDateEnd: "2026-03-11" }),
        nowNoonParis,
      ),
    ).toBe(false);
  });

  it("refuse hors statut confirme, hors opt-in ou sans date publique de debut", () => {
    expect(
      events.isPublishedEvent(event({ status: "proposition" }), nowNoonParis),
    ).toBe(false);
    expect(
      events.isPublishedEvent(event({ status: "canceled" }), nowNoonParis),
    ).toBe(false);
    expect(
      events.isPublishedEvent(event({ status: "archive" }), nowNoonParis),
    ).toBe(false);
    expect(
      events.isPublishedEvent(event({ listedPublicly: false }), nowNoonParis),
    ).toBe(false);
    expect(
      events.isPublishedEvent(
        event({ listedPublicly: undefined }),
        nowNoonParis,
      ),
    ).toBe(false);
    expect(
      events.isPublishedEvent(event({ publicDateStart: "" }), nowNoonParis),
    ).toBe(false);
  });

  it("borne minuit UTC vs Europe/Paris", () => {
    // 23:00 UTC le 11 mars = 00:00 le 12 mars a Paris : le 11 est deja passe.
    const beforeParisMidnight = new Date("2026-03-11T22:30:00Z");
    const afterParisMidnight = new Date("2026-03-11T23:00:00Z");
    expect(
      events.isPublishedEvent(
        event({ publicDateStart: "2026-03-11" }),
        beforeParisMidnight,
      ),
    ).toBe(true);
    expect(
      events.isPublishedEvent(
        event({ publicDateStart: "2026-03-11" }),
        afterParisMidnight,
      ),
    ).toBe(false);
    // En ete (UTC+2), la bascule tombe a 22:00 UTC.
    expect(
      events.isPublishedEvent(
        event({ publicDateStart: "2026-07-01" }),
        new Date("2026-07-01T21:30:00Z"),
      ),
    ).toBe(true);
    expect(
      events.isPublishedEvent(
        event({ publicDateStart: "2026-07-01" }),
        new Date("2026-07-01T22:00:00Z"),
      ),
    ).toBe(false);
  });
});

describe("formatPublicDateRange — formatage des dates publiques", () => {
  const now = new Date("2026-02-20T12:00:00Z");

  it("formate un jour unique et une periode", () => {
    expect(events.formatPublicDateRange("2026-03-12", "", now)).toBe(
      "Le 12 mars",
    );
    expect(events.formatPublicDateRange("2026-03-12", "2026-03-14", now)).toBe(
      "Du 12 au 14 mars",
    );
    expect(events.formatPublicDateRange("2026-02-28", "2026-03-02", now)).toBe(
      "Du 28 février au 2 mars",
    );
    expect(events.formatPublicDateRange("2026-03-12", "2026-03-12", now)).toBe(
      "Le 12 mars",
    );
  });

  it("ajoute l'annee hors annee courante (annee de Paris)", () => {
    expect(events.formatPublicDateRange("2025-03-12", "2025-03-14", now)).toBe(
      "Du 12 au 14 mars 2025",
    );
    expect(events.formatPublicDateRange("2025-03-12", "", now)).toBe(
      "Le 12 mars 2025",
    );
    // 23:30 UTC le 31 decembre = deja 2027 a Paris.
    expect(
      events.formatPublicDateRange(
        "2026-03-12",
        "",
        new Date("2026-12-31T23:30:00Z"),
      ),
    ).toBe("Le 12 mars 2026");
  });

  it("distingue fin seule et valeurs illisibles", () => {
    expect(events.formatPublicDateRange("", "2026-03-14", now)).toBe(
      "Jusqu'au 14 mars",
    );
    expect(events.formatPublicDateRange("", "", now)).toBe("");
    expect(events.formatPublicDateRange("pas une date", "", now)).toBe("");
  });
});

describe("publicTeams — snapshot par equipe", () => {
  it("publicTeamsOf lit un tableau ou son texte JSON, ignore le malforme", () => {
    expect(
      events.publicTeamsOf([{ id: "team-a", name: "Equipe A" }, null, 5]),
    ).toEqual([{ id: "team-a", name: "Equipe A" }]);
    expect(
      events.publicTeamsOf(
        JSON.stringify([{ id: "team-b", name: "Equipe B" }]),
      ),
    ).toEqual([{ id: "team-b", name: "Equipe B" }]);
    expect(events.publicTeamsOf("")).toEqual([]);
    expect(events.publicTeamsOf("pas du json")).toEqual([]);
    expect(events.publicTeamsOf({ id: "team-a" })).toEqual([]);
    expect(events.publicTeamsOf(null)).toEqual([]);
    expect(events.publicTeamsOf([{ id: "", name: "sans id" }])).toEqual([]);
  });

  it("normalizePublicTeams dedoublonne, force le nom resolu et retire l'inconnue", () => {
    const names: Record<string, string> = {
      "team-a": "Nom serveur A",
      "team-b": "Nom serveur B",
    };
    const normalized = events.normalizePublicTeams(
      [
        { id: "team-a", name: "Nom client" },
        { id: "team-a", name: "doublon" },
        { id: "team-ghost", name: "Inconnue" },
        { id: "team-b", name: "" },
        "pas un objet",
      ],
      (teamId) => names[teamId] || "",
    );
    expect(normalized).toEqual([
      { id: "team-a", name: "Nom serveur A" },
      { id: "team-b", name: "Nom serveur B" },
    ]);
  });

  it("borne le nombre d'equipes publiees", () => {
    expect(events.MAX_PUBLIC_TEAMS).toBeGreaterThan(0);
  });

  it("isPublicTeam exige l'id dans publicTeams, jamais la seule appartenance a teams", () => {
    expect(events.isPublicTeam(event(), "team-a")).toBe(true);
    expect(events.isPublicTeam(event(), "team-b")).toBe(false);
    expect(events.isPublicTeam(event({ publicTeams: [] }), "team-a")).toBe(
      false,
    );
    expect(
      events.isPublicTeam(
        event({ teams: ["team-a", "team-b"], publicTeams: [] }),
        "team-a",
      ),
    ).toBe(false);
    expect(events.isPublicTeam(event(), "")).toBe(false);
    expect(events.isPublicTeam(null as never, "team-a")).toBe(false);
  });
});

describe("buildPublicEventCard — champs publics uniquement", () => {
  const now = new Date("2026-02-20T12:00:00Z");

  it("ne copie que le nom et les quatre champs publics", () => {
    expect(
      events.buildPublicEventCard(
        event({
          description: "INTERNE",
          location: "INTERNE LIEU",
          dateStart: "2030-01-01 00:00:00.000Z",
          dateEnd: "2030-01-02 00:00:00.000Z",
        }),
        now,
      ),
    ).toEqual({
      name: "Cantine de mars",
      description: "Soupe et pain",
      datesText: "Le 12 mars",
      location: "Salle des fêtes",
    });
  });

  it("un champ public vide reste vide, jamais de repli sur l'interne", () => {
    expect(
      events.buildPublicEventCard(
        event({
          publicDescription: "",
          publicDateStart: "",
          publicDateEnd: "",
          publicLocation: "",
          description: "INTERNE",
          location: "INTERNE LIEU",
          dateStart: "2030-01-01 00:00:00.000Z",
          dateEnd: "2030-01-02 00:00:00.000Z",
        }),
        now,
      ),
    ).toEqual({
      name: "Cantine de mars",
      description: "",
      datesText: "",
      location: "",
    });
  });
});

describe("selectPublicEvents — filtre par equipe et tri", () => {
  const now = new Date("2026-03-12T10:00:00Z");

  it("ne garde que les evenements publies pour cette equipe (id dans publicTeams)", () => {
    const list = [
      event({ name: "B equipe A", publicDateStart: "2026-03-14" }),
      event({
        name: "Autre equipe",
        publicDateStart: "2026-03-13",
        teams: ["team-b"],
        publicTeams: [{ id: "team-b", name: "Equipe B" }],
      }),
      event({
        name: "Invitee mais pas opt-in",
        publicDateStart: "2026-03-13",
        teams: ["team-a"],
        publicTeams: [],
      }),
      event({
        name: "Non coche",
        publicDateStart: "2026-03-13",
        listedPublicly: false,
      }),
      event({
        name: "Passe",
        publicDateStart: "2026-03-11",
        publicDateEnd: "",
      }),
      event({ name: "A equipe A", publicDateStart: "2026-03-13" }),
    ];
    expect(events.selectPublicEvents(list, "team-a", now)).toEqual([
      {
        name: "A equipe A",
        description: "Soupe et pain",
        datesText: "Le 13 mars",
        location: "Salle des fêtes",
      },
      {
        name: "B equipe A",
        description: "Soupe et pain",
        datesText: "Le 14 mars",
        location: "Salle des fêtes",
      },
    ]);
  });

  it("les cartes ne portent aucun champ interne", () => {
    const cards = events.selectPublicEvents(
      [
        event({
          description: "INTERNE",
          location: "INTERNE LIEU",
          dateStart: "2030-01-01 00:00:00.000Z",
          dateEnd: "2030-01-02 00:00:00.000Z",
        }),
      ],
      "team-a",
      now,
    );
    expect(cards).toHaveLength(1);
    expect(cards[0]).toEqual({
      name: "Cantine de mars",
      description: "Soupe et pain",
      datesText: "Le 12 mars",
      location: "Salle des fêtes",
    });
    expect(JSON.stringify(cards)).not.toContain("INTERNE");
  });
});

describe("eventUpdatedForTeam — lastmod du sitemap", () => {
  it("rend les updated des evenements publies pour l'equipe (id dans publicTeams)", () => {
    const list = [
      event({
        teams: ["team-a"],
        publicTeams: [{ id: "team-a", name: "Équipe A" }],
        updated: "2026-03-01 10:00:00.000Z",
      }),
      event({
        teams: ["team-a", "team-b"],
        publicTeams: [
          { id: "team-a", name: "Équipe A" },
          { id: "team-b", name: "Équipe B" },
        ],
        updated: "2026-03-02 10:00:00.000Z",
      }),
      event({
        teams: ["team-b"],
        publicTeams: [{ id: "team-b", name: "Équipe B" }],
        updated: "2026-03-03 10:00:00.000Z",
      }),
      event({
        teams: ["team-a"],
        publicTeams: [],
        updated: "2026-03-04 10:00:00.000Z",
      }),
    ];
    expect(events.eventUpdatedForTeam(list, "team-a")).toEqual([
      "2026-03-01 10:00:00.000Z",
      "2026-03-02 10:00:00.000Z",
    ]);
  });
});

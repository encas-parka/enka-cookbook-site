/**
 * View-model des pages publiques d'equipes — logique pure partagee avec le
 * JSVM. Le test importe le module reel : pas de copie TS.
 */

import { describe, expect, it } from "vitest";

import * as viewModule from "../../../../../pocketbase/pb_hooks/lib/team-pages-view.js";

interface TeamInput {
  name: string;
  city?: string;
  region?: string;
  summary?: string;
  body?: string;
}

interface DirectoryTeamInput {
  name: string;
  city?: string;
  region?: string;
  summary?: string;
  slug: string;
}

interface ViewModel {
  title: string;
  heading?: string;
  message?: string;
  metaDescription: string;
  canonical: string;
  robots: string;
  og: Record<string, unknown> | null;
  twitter: Record<string, unknown> | null;
  jsonLd: Record<string, unknown> | null;
  associationEmail: string;
  directoryUrl: string;
  privacyUrl: string;
  team?: Record<string, unknown>;
  cards?: Array<Record<string, unknown>>;
  events?: Array<Record<string, unknown>>;
  eventsEmpty?: boolean;
  contactFormEnabled?: boolean;
  contactAction?: string;
  contactValues?: {
    senderName: string;
    senderEmail: string;
    message: string;
  };
  contactErrors?: Record<string, string>;
  contactErrorList?: string[];
  contactHasErrors?: boolean;
  contactAria?: { senderName: string; senderEmail: string; message: string };
  preview?: boolean;
  metaCsp?: string;
  assetBase?: string;
  filtered?: boolean;
  selectedRegion?: string;
  showAllLink?: boolean;
  emptyMessage?: string;
  teamUrl?: string;
}

const view = viewModule as unknown as {
  REGIONS: Array<{ slug: string; label: string }>;
  isKnownRegion: (slug: unknown) => boolean;
  truncateText: (value: string, max: number) => string;
  formatPublicDateRange: (start: string, end: string, now?: Date) => string;
  buildTeamPageModel: (options: Record<string, unknown>) => ViewModel;
  buildDirectoryModel: (options: Record<string, unknown>) => ViewModel;
  buildNotFoundModel: (options: Record<string, unknown>) => ViewModel;
  buildThanksModel: (options: Record<string, unknown>) => ViewModel;
};

const BASE = "https://enka.test";
const CONTACT = "contact@enka.test";

function teamModel(overrides: Record<string, unknown> = {}): ViewModel {
  const team: TeamInput = {
    name: "Cantine du Port",
    city: "Rennes",
    region: "bretagne",
    summary: "Cuisine solidaire chaque jeudi.",
    body: "Nous cuisinons ensemble.\n\nVenez nombreux !",
  };
  return view.buildTeamPageModel({
    team,
    page: { slug: "cantine-du-port", contactFormEnabled: true },
    baseUrl: BASE,
    associationEmail: CONTACT,
    ...overrides,
  });
}

describe("buildTeamPageModel", () => {
  it("produit titre, meta, canonical, OG, Twitter et JSON-LD Organization", () => {
    const model = teamModel();

    expect(model.title).toBe("Cantine du Port — Rennes | Enka Cookbook");
    expect(model.metaDescription).toBe("Cuisine solidaire chaque jeudi.");
    expect(model.canonical).toBe("https://enka.test/cantines/cantine-du-port");
    expect(model.og).toMatchObject({
      type: "website",
      siteName: "Enka Cookbook",
      locale: "fr_FR",
      url: "https://enka.test/cantines/cantine-du-port",
      image: "https://enka.test/images/og-default.png",
      imageWidth: 1200,
      imageHeight: 630,
    });
    expect(model.twitter).toMatchObject({
      card: "summary_large_image",
      image: "https://enka.test/images/og-default.png",
    });
    expect(model.jsonLd).toMatchObject({
      "@context": "https://schema.org",
      "@type": "Organization",
      name: "Cantine du Port",
      url: "https://enka.test/cantines/cantine-du-port",
      description: "Cuisine solidaire chaque jeudi.",
      address: {
        "@type": "PostalAddress",
        addressLocality: "Rennes",
        addressCountry: "FR",
      },
    });
  });

  it("omet la ville du titre quand elle est vide", () => {
    const model = teamModel({
      team: { name: "Cantine du Port", city: "", region: "bretagne" },
    });
    expect(model.title).toBe("Cantine du Port | Enka Cookbook");
  });

  it("retombe sur le debut du body puis sur une phrase generique", () => {
    const fromBody = teamModel({
      team: {
        name: "Cantine",
        city: "Rennes",
        summary: "",
        body: "Un texte de presentation assez long pour etre tronque proprement par la meta description sans couper au milieu d'un mot important du debut de la page publique d'equipe et avec suffisamment de matiere pour depasser la limite de cent soixante caracteres.",
      },
    });
    expect(fromBody.metaDescription.endsWith("…")).toBe(true);
    expect(fromBody.metaDescription.length).toBeLessThanOrEqual(161);

    const generic = teamModel({
      team: { name: "Cantine", city: "Rennes", summary: "", body: "" },
    });
    expect(generic.metaDescription).toContain("Rennes");
    expect(generic.metaDescription).toContain("cantine");
  });

  it("n'expose jamais contactEmail ni les membres/owners", () => {
    const model = teamModel({
      team: {
        name: "Cantine",
        city: "Rennes",
        region: "bretagne",
        summary: "c",
        contactEmail: "secret-equipe@enka.test",
        members: ["user-secret"],
        owners: ["owner-secret"],
      },
      page: {
        slug: "cantine",
        contactFormEnabled: true,
        contactEmail: "secret-page@enka.test",
      },
    });
    const serialized = JSON.stringify(model);
    expect(serialized).not.toContain("secret-equipe@enka.test");
    expect(serialized).not.toContain("secret-page@enka.test");
    expect(serialized).not.toContain("user-secret");
    expect(serialized).not.toContain("owner-secret");
  });

  it("apercu : non indexable, sans canonical ni action, assets absolus et CSP meta", () => {
    const preview = teamModel({ preview: true });

    expect(preview.preview).toBe(true);
    expect(preview.robots).toBe("noindex");
    expect(preview.canonical).toBe("");
    expect(preview.contactAction).toBe("");
    expect(preview.assetBase).toBe(BASE);
    expect(preview.metaCsp).toContain("default-src 'none'");
    expect(preview.metaCsp).toContain("style-src 'self'");
    expect(preview.metaCsp).not.toContain("frame-ancestors");
    // Contenu et metadonnees sociales restent ceux de la page enregistree.
    expect(preview.title).toBe("Cantine du Port — Rennes | Enka Cookbook");
    expect(preview.og).toMatchObject({
      url: "https://enka.test/cantines/cantine-du-port",
      image: "https://enka.test/images/og-default.png",
    });

    const publicPage = teamModel();
    expect(publicPage.preview).toBe(false);
    expect(publicPage.robots).toBe("");
    expect(publicPage.canonical).toBe(
      "https://enka.test/cantines/cantine-du-port",
    );
    expect(publicPage.contactAction).toBe("/cantines/cantine-du-port/contact");
    expect(publicPage.assetBase).toBe("");
    expect(publicPage.metaCsp).toBe("");
  });

  it("pilote la section Nous contacter par contactFormEnabled", () => {
    const withoutForm = teamModel({
      page: { slug: "cantine-du-port", contactFormEnabled: false },
    });
    expect(withoutForm.contactFormEnabled).toBe(false);

    const withForm = teamModel();
    expect(withForm.contactFormEnabled).toBe(true);
    expect(withForm.contactAction).toBe("/cantines/cantine-du-port/contact");
  });

  it("expose des valeurs de formulaire vides et aucune erreur par defaut", () => {
    const model = teamModel();
    expect(model.contactValues).toEqual({
      senderName: "",
      senderEmail: "",
      message: "",
    });
    expect(model.contactErrors).toEqual({});
    expect(model.contactErrorList).toEqual([]);
    expect(model.contactHasErrors).toBe(false);
    expect(model.contactAria).toEqual({
      senderName: "",
      senderEmail: "",
      message: "message-hint",
    });
  });

  it("re-rendu d'erreurs : valeurs conservees, erreurs par champ, sans URL absolue ni OG", () => {
    const model = teamModel({
      baseUrl: "",
      errorPage: true,
      contactForm: {
        values: {
          senderName: "<script>alert(1)</script> Camille",
          senderEmail: "pas-un-email",
          message: "Mon message",
        },
        errors: {
          senderEmail: "Indiquez une adresse email valide.",
          message: "Écrivez votre message.",
        },
      },
    });

    expect(model.robots).toBe("noindex");
    expect(model.canonical).toBe("");
    expect(model.og).toBeNull();
    expect(model.twitter).toBeNull();
    expect(model.jsonLd).toBeNull();
    expect(model.contactAction).toBe("/cantines/cantine-du-port/contact");
    expect(model.contactValues).toEqual({
      senderName: "<script>alert(1)</script> Camille",
      senderEmail: "pas-un-email",
      message: "Mon message",
    });
    expect(model.contactErrors).toEqual({
      senderEmail: "Indiquez une adresse email valide.",
      message: "Écrivez votre message.",
    });
    expect(model.contactErrorList).toEqual([
      "Indiquez une adresse email valide.",
      "Écrivez votre message.",
    ]);
    expect(model.contactHasErrors).toBe(true);
    expect(model.contactAria).toEqual({
      senderName: "",
      senderEmail: "senderEmail-error",
      message: "message-error message-hint",
    });
  });

  it("les erreurs sont ordonnees nom, email, message", () => {
    const model = teamModel({
      baseUrl: "",
      errorPage: true,
      contactForm: {
        values: { senderName: "", senderEmail: "", message: "" },
        errors: {
          message: "Message requis.",
          senderName: "Nom requis.",
          senderEmail: "Email requis.",
        },
      },
    });
    expect(model.contactErrorList).toEqual([
      "Nom requis.",
      "Email requis.",
      "Message requis.",
    ]);
  });

  it("mappe les evenements publics et leur periode formatee", () => {
    const model = teamModel({
      events: [
        {
          name: "Cantine de mars",
          description: "Soupe et pain",
          dateStart: "2026-03-12 00:00:00.000Z",
          dateEnd: "2026-03-14 00:00:00.000Z",
          location: "Salle des fêtes",
        },
      ],
      now: new Date(2026, 2, 1),
    });
    expect(model.eventsEmpty).toBe(false);
    expect(model.events).toEqual([
      {
        name: "Cantine de mars",
        description: "Soupe et pain",
        datesText: "Du 12 au 14 mars",
        location: "Salle des fêtes",
      },
    ]);

    const empty = teamModel({ events: [] });
    expect(empty.eventsEmpty).toBe(true);
  });
});

describe("formatPublicDateRange", () => {
  const now = new Date(2026, 2, 1);

  it("formate un jour unique et une periode", () => {
    expect(view.formatPublicDateRange("2026-03-12", "", now)).toBe(
      "Le 12 mars",
    );
    expect(view.formatPublicDateRange("2026-03-12", "2026-03-14", now)).toBe(
      "Du 12 au 14 mars",
    );
    expect(view.formatPublicDateRange("2026-02-28", "2026-03-02", now)).toBe(
      "Du 28 février au 2 mars",
    );
  });

  it("ajoute l'annee hors annee courante", () => {
    expect(view.formatPublicDateRange("2025-03-12", "2025-03-14", now)).toBe(
      "Du 12 au 14 mars 2025",
    );
    expect(view.formatPublicDateRange("2025-03-12", "", now)).toBe(
      "Le 12 mars 2025",
    );
  });

  it("distingue fin seule et valeurs illisibles", () => {
    expect(view.formatPublicDateRange("", "2026-03-14", now)).toBe(
      "Jusqu'au 14 mars",
    );
    expect(view.formatPublicDateRange("", "", now)).toBe("");
    expect(view.formatPublicDateRange("pas une date", "", now)).toBe("");
  });
});

describe("buildDirectoryModel", () => {
  const teams: DirectoryTeamInput[] = [
    {
      name: "Zeste",
      city: "Lyon",
      region: "auvergne-rhone-alpes",
      summary: "Cantine lyonnaise",
      slug: "zeste",
    },
    {
      name: "Cantine du Port",
      city: "Rennes",
      region: "bretagne",
      summary: "Cantine bretonne",
      slug: "cantine-du-port",
    },
    {
      name: "Les Marmites",
      city: "Brest",
      region: "bretagne",
      summary: "Cuisine de quartier",
      slug: "les-marmites",
    },
  ];

  function directory(overrides: Record<string, unknown> = {}): ViewModel {
    return view.buildDirectoryModel({
      teams,
      baseUrl: BASE,
      associationEmail: CONTACT,
      ...overrides,
    });
  }

  it("liste toutes les equipes triees par nom, indexable", () => {
    const model = directory();
    expect(model.title).toBe("Cantines — annuaire | Enka Cookbook");
    expect(model.canonical).toBe("https://enka.test/cantines");
    expect(model.robots).toBe("");
    expect(model.filtered).toBe(false);
    expect(model.emptyMessage).toBe("");
    expect((model.cards ?? []).map((card) => card.name)).toEqual([
      "Cantine du Port",
      "Les Marmites",
      "Zeste",
    ]);
    expect((model.cards ?? [])[0]).toMatchObject({
      city: "Rennes",
      regionLabel: "Bretagne",
      meta: "Rennes · Bretagne",
      summary: "Cantine bretonne",
      pageUrl: "https://enka.test/cantines/cantine-du-port",
    });
  });

  it("filtre par region connue avec titre dedie, noindex follow et canonical auto-referent", () => {
    const model = directory({ regionFilter: "bretagne" });
    expect(model.title).toBe("Cantines — Bretagne | Enka Cookbook");
    expect(model.canonical).toBe("https://enka.test/cantines?region=bretagne");
    expect(model.robots).toBe("noindex, follow");
    expect(model.filtered).toBe(true);
    expect(model.selectedRegion).toBe("bretagne");
    expect(model.showAllLink).toBe(true);
    expect((model.cards ?? []).map((card) => card.slug)).toEqual([
      "cantine-du-port",
      "les-marmites",
    ]);
  });

  it("rend la liste complete pour une region inconnue ou absente", () => {
    const unknown = directory({ regionFilter: "inconnue" });
    expect(unknown.filtered).toBe(false);
    expect(unknown.robots).toBe("");
    expect(unknown.canonical).toBe("https://enka.test/cantines");
    expect((unknown.cards ?? []).length).toBe(3);
  });

  it("distingue les etats vides global et filtre", () => {
    const emptyFiltered = directory({ regionFilter: "corse" });
    expect(emptyFiltered.cards).toEqual([]);
    expect(emptyFiltered.emptyMessage).toBe(
      "Aucune équipe dans cette région pour le moment",
    );

    const emptyGlobal = directory({ teams: [] });
    expect(emptyGlobal.cards).toEqual([]);
    expect(emptyGlobal.emptyMessage).toBe(
      "Aucune équipe publiée pour le moment",
    );
    expect(emptyGlobal.robots).toBe("");
  });
});

describe("modeles 404 et merci", () => {
  it("404 : non indexable et lien annuaire", () => {
    const model = view.buildNotFoundModel({ associationEmail: CONTACT });
    expect(model.title).toBe("Page introuvable | Enka Cookbook");
    expect(model.heading).toBe("Page introuvable");
    expect(model.robots).toBe("noindex");
    expect(model.directoryUrl).toBe("/cantines");
    expect(model.associationEmail).toBe(CONTACT);
    expect(model.jsonLd).toBeNull();
  });

  it("merci : titre avec le nom de l'equipe, lien retour", () => {
    const model = view.buildThanksModel({
      teamName: "Cantine du Port",
      slug: "cantine-du-port",
      associationEmail: CONTACT,
    });
    expect(model.title).toBe(
      "Message envoyé — Cantine du Port | Enka Cookbook",
    );
    expect(model.heading).toBe("Message envoyé — Cantine du Port");
    expect(model.message).toBe(
      "Votre message a bien été envoyé. L'équipe vous répondra par email.",
    );
    expect(model.teamUrl).toBe("/cantines/cantine-du-port");
    expect(model.robots).toBe("noindex");
  });
});

describe("truncateText et regions", () => {
  it("tronque sur une frontiere de mot", () => {
    const text = "alpha beta gamma delta epsilon zeta eta theta";
    expect(view.truncateText(text, 20)).toBe("alpha beta gamma…");
    expect(view.truncateText("court", 20)).toBe("court");
  });

  it("connait les 18 regions francaises et ignore les autres", () => {
    expect(view.REGIONS).toHaveLength(18);
    expect(view.isKnownRegion("bretagne")).toBe(true);
    expect(view.isKnownRegion("inconnue")).toBe(false);
  });
});

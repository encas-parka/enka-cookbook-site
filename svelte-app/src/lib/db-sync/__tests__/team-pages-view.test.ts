/**
 * View-model des pages publiques d'equipes — logique pure partagee avec le
 * JSVM. Le test importe le module reel : pas de copie TS.
 */

import { describe, expect, it } from "vitest";

import * as viewModule from "../../../../../pocketbase/pb_hooks/lib/team-pages-view.js";

interface PageInput {
  id?: string;
  name: string;
  city?: string;
  department?: string;
  annonces?: string;
  region?: string;
  summary?: string;
  body?: string;
  slug?: string;
  contactFormEnabled?: boolean;
  theme?: string;
  headingSize?: string;
  headingUnderline?: boolean;
  headingCapitalize?: boolean;
  sectionAboutTitle?: string;
  sectionAnnoncesTitle?: string;
  sectionCantinesTitle?: string;
  sectionContactTitle?: string;
  contactFormIntro?: string;
  logo?: string;
  banner?: string;
}

interface DirectoryPageInput {
  id?: string;
  name: string;
  city?: string;
  department?: string;
  region?: string;
  summary?: string;
  slug: string;
  logo?: string;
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
  page?: Record<string, unknown>;
  cards?: Array<Record<string, unknown>>;
  events?: Array<Record<string, unknown>>;
  eventsEmpty?: boolean;
  publicEventsEnabled?: boolean;
  contactFormEnabled?: boolean;
  contactAction?: string;
  contactValues?: {
    senderName: string;
    senderEmail: string;
    subject: string;
    message: string;
    requestType: "event" | "other";
    eventDate: string;
    eventCovers: string;
    eventLocation: string;
  };
  contactErrors?: Record<string, string>;
  contactErrorList?: string[];
  contactHasErrors?: boolean;
  contactAria?: {
    senderName: string;
    senderEmail: string;
    subject: string;
    message: string;
    eventDate: string;
    eventCovers: string;
    eventLocation: string;
  };
  assetBase?: string;
  bodyClass?: string;
  sectionAboutTitle?: string;
  sectionAnnoncesTitle?: string;
  sectionCantinesTitle?: string;
  sectionContactTitle?: string;
  contactFormIntro?: string;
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
  resolveTheme: (slug: unknown) => string;
  resolveHeadingSize: (size: unknown) => string;
  KNOWN_THEMES: string[];
  KNOWN_HEADING_SIZES: string[];
  DEFAULT_SECTION_ABOUT_TITLE: string;
  DEFAULT_SECTION_ANNONCES_TITLE: string;
  DEFAULT_SECTION_CANTINES_TITLE: string;
  DEFAULT_SECTION_CONTACT_TITLE: string;
  DEFAULT_CONTACT_FORM_INTRO: string;
  buildTeamPageModel: (options: Record<string, unknown>) => ViewModel;
  buildDirectoryModel: (options: Record<string, unknown>) => ViewModel;
  buildNotFoundModel: (options: Record<string, unknown>) => ViewModel;
  buildThanksModel: (options: Record<string, unknown>) => ViewModel;
};

const BASE = "https://enka.test";
const CONTACT = "contact@enka.test";

function pageModel(overrides: Record<string, unknown> = {}): ViewModel {
  const page: PageInput = {
    name: "Cantine du Port",
    city: "Rennes",
    department: "Ille-et-Vilaine",
    annonces: "Nous cherchons des bénévoles.\n\nVenez nombreux !",
    region: "bretagne",
    summary: "Cuisine solidaire chaque jeudi.",
    body: "Nous cuisinons ensemble.\n\nVenez nombreux !",
    slug: "cantine-du-port",
    contactFormEnabled: true,
  };
  return view.buildTeamPageModel({
    page,
    baseUrl: BASE,
    associationEmail: CONTACT,
    ...overrides,
  });
}

describe("buildTeamPageModel", () => {
  it("produit titre, meta, canonical, OG, Twitter et JSON-LD Organization", () => {
    const model = pageModel();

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
        addressRegion: "Bretagne",
        addressCountry: "FR",
      },
    });
    expect(model.page).toMatchObject({
      name: "Cantine du Port",
      city: "Rennes",
      department: "Ille-et-Vilaine",
      annonces: "Nous cherchons des bénévoles.\n\nVenez nombreux !",
      region: "bretagne",
      regionLabel: "Bretagne",
      meta: "Rennes · Ille-et-Vilaine · Bretagne",
      summary: "Cuisine solidaire chaque jeudi.",
      body: "Nous cuisinons ensemble.\n\nVenez nombreux !",
      slug: "cantine-du-port",
      pageUrl: "https://enka.test/cantines/cantine-du-port",
    });
  });

  it("omet la ville du titre quand elle est vide", () => {
    const model = pageModel({
      page: { name: "Cantine du Port", city: "", region: "bretagne" },
    });
    expect(model.title).toBe("Cantine du Port | Enka Cookbook");
  });

  it("omet les parties vides de meta : ville et departement absents", () => {
    const withoutDepartment = pageModel({
      page: {
        name: "Cantine du Port",
        city: "Rennes",
        department: "",
        region: "bretagne",
      },
    });
    expect(withoutDepartment.page?.meta).toBe("Rennes · Bretagne");

    const withoutCity = pageModel({
      page: {
        name: "Cantine du Port",
        city: "",
        department: "",
        region: "bretagne",
      },
    });
    expect(withoutCity.page?.meta).toBe("Bretagne");
  });

  it("expose les annonces telles quelles, multiligne conservee", () => {
    const annonces = "Ligne 1\n\nLigne 2\nLigne 3";
    const model = pageModel({
      page: { name: "Cantine", slug: "cantine", annonces },
    });
    expect(model.page?.annonces).toBe(annonces);
  });

  it("retombe sur le debut du body puis sur une phrase generique", () => {
    const fromBody = pageModel({
      page: {
        name: "Cantine",
        city: "Rennes",
        summary: "",
        body: "Un texte de presentation assez long pour etre tronque proprement par la meta description sans couper au milieu d'un mot important du debut de la page publique d'equipe et avec suffisamment de matiere pour depasser la limite de cent soixante caracteres.",
      },
    });
    expect(fromBody.metaDescription.endsWith("…")).toBe(true);
    expect(fromBody.metaDescription.length).toBeLessThanOrEqual(161);

    const generic = pageModel({
      page: { name: "Cantine", city: "Rennes", summary: "", body: "" },
    });
    expect(generic.metaDescription).toContain("Rennes");
    expect(generic.metaDescription).toContain("cantine");
  });

  it("ne lit plus l'equipe et n'expose aucun champ interne", () => {
    const model = pageModel({
      // L'ancienne entree `team` interne ne doit plus etre lue du tout.
      team: {
        name: "Nom Interne Secret",
        city: "Ville Interne Secrete",
        summary: "resume interne secret",
        contactEmail: "secret-equipe@enka.test",
        members: ["user-secret"],
        owners: ["owner-secret"],
      },
      page: {
        name: "Cantine",
        city: "Rennes",
        region: "bretagne",
        summary: "c",
        contactEmail: "secret-page@enka.test",
        members: ["user-secret"],
        owners: ["owner-secret"],
      },
    });
    const serialized = JSON.stringify(model);
    expect(model.title).toBe("Cantine — Rennes | Enka Cookbook");
    expect(serialized).not.toContain("Nom Interne Secret");
    expect(serialized).not.toContain("Ville Interne Secrete");
    expect(serialized).not.toContain("resume interne secret");
    expect(serialized).not.toContain("secret-equipe@enka.test");
    expect(serialized).not.toContain("secret-page@enka.test");
    expect(serialized).not.toContain("user-secret");
    expect(serialized).not.toContain("owner-secret");
  });

  it("pilote la section Nous contacter par contactFormEnabled", () => {
    const withoutForm = pageModel({
      page: { slug: "cantine-du-port", contactFormEnabled: false },
    });
    expect(withoutForm.contactFormEnabled).toBe(false);

    const withForm = pageModel();
    expect(withForm.contactFormEnabled).toBe(true);
    expect(withForm.contactAction).toBe("/cantines/cantine-du-port/contact");
  });

  it("expose des valeurs de formulaire vides et aucune erreur par defaut", () => {
    const model = pageModel();
    expect(model.contactValues).toEqual({
      senderName: "",
      senderEmail: "",
      subject: "",
      message: "",
      requestType: "other",
      eventDate: "",
      eventCovers: "",
      eventLocation: "",
    });
    expect(model.contactErrors).toEqual({});
    expect(model.contactErrorList).toEqual([]);
    expect(model.contactHasErrors).toBe(false);
    expect(model.contactAria).toEqual({
      senderName: "",
      senderEmail: "",
      subject: "",
      message: "message-hint",
      eventDate: "",
      eventCovers: "",
      eventLocation: "",
    });
  });

  it("re-rendu d'erreurs : valeurs conservees, erreurs par champ, sans URL absolue ni OG", () => {
    const model = pageModel({
      baseUrl: "",
      errorPage: true,
      contactForm: {
        values: {
          senderName: "<script>alert(1)</script> Camille",
          senderEmail: "pas-un-email",
          subject: "Objet",
          message: "Mon message",
        },
        errors: {
          senderEmail: "Indiquez une adresse email valide.",
          subject: "Indiquez l'objet de votre message.",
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
      subject: "Objet",
      message: "Mon message",
      requestType: "other",
      eventDate: "",
      eventCovers: "",
      eventLocation: "",
    });
    expect(model.contactErrors).toEqual({
      senderEmail: "Indiquez une adresse email valide.",
      subject: "Indiquez l'objet de votre message.",
      message: "Écrivez votre message.",
    });
    expect(model.contactErrorList).toEqual([
      "Indiquez une adresse email valide.",
      "Indiquez l'objet de votre message.",
      "Écrivez votre message.",
    ]);
    expect(model.contactHasErrors).toBe(true);
    expect(model.contactAria).toEqual({
      senderName: "",
      senderEmail: "senderEmail-error",
      subject: "subject-error",
      message: "message-error message-hint",
      eventDate: "",
      eventCovers: "",
      eventLocation: "",
    });
  });

  it("re-rendu d'une proposition d'événement : valeurs, erreurs et aria des champs événement", () => {
    const model = pageModel({
      baseUrl: "",
      errorPage: true,
      contactForm: {
        values: {
          senderName: "Camille",
          senderEmail: "camille@example.test",
          subject: "Fête",
          message: "Proposition",
          requestType: "event",
          eventDate: "2026-06-20",
          eventCovers: "40",
          eventLocation: "Salle <b>des fêtes</b>",
        },
        errors: {
          eventDate: "Indiquez la date de l'événement.",
          eventCovers: "Indiquez un nombre entier de couverts.",
          eventLocation: "Le lieu ne doit pas dépasser 200 caractères.",
        },
      },
    });

    expect(model.contactValues).toEqual({
      senderName: "Camille",
      senderEmail: "camille@example.test",
      subject: "Fête",
      message: "Proposition",
      requestType: "event",
      eventDate: "2026-06-20",
      eventCovers: "40",
      eventLocation: "Salle <b>des fêtes</b>",
    });
    expect(model.contactErrorList).toEqual([
      "Indiquez la date de l'événement.",
      "Indiquez un nombre entier de couverts.",
      "Le lieu ne doit pas dépasser 200 caractères.",
    ]);
    expect(model.contactAria).toEqual({
      senderName: "",
      senderEmail: "",
      subject: "",
      message: "message-hint",
      eventDate: "eventDate-error",
      eventCovers: "eventCovers-error",
      eventLocation: "eventLocation-error",
    });
  });

  it("type de demande inconnu -> other dans le modèle d'écho", () => {
    const model = pageModel({
      errorPage: true,
      contactForm: { values: { requestType: "festival" }, errors: {} },
    });
    expect(model.contactValues?.requestType).toBe("other");
  });

  it("les erreurs événement précèdent les coordonnées dans le résumé", () => {
    const model = pageModel({
      baseUrl: "",
      errorPage: true,
      contactForm: {
        values: { requestType: "event" },
        errors: {
          message: "Message requis.",
          senderName: "Nom requis.",
          senderEmail: "Email requis.",
          subject: "Objet requis.",
          eventDate: "Date requise.",
          eventCovers: "Couverts invalides.",
          eventLocation: "Lieu trop long.",
        },
      },
    });
    expect(model.contactErrorList).toEqual([
      "Date requise.",
      "Couverts invalides.",
      "Lieu trop long.",
      "Nom requis.",
      "Email requis.",
      "Objet requis.",
      "Message requis.",
    ]);
  });

  it("les erreurs sont ordonnees nom, email, objet, message", () => {
    const model = pageModel({
      baseUrl: "",
      errorPage: true,
      contactForm: {
        values: { senderName: "", senderEmail: "", subject: "", message: "" },
        errors: {
          message: "Message requis.",
          senderName: "Nom requis.",
          senderEmail: "Email requis.",
          subject: "Objet requis.",
        },
      },
    });
    expect(model.contactErrorList).toEqual([
      "Nom requis.",
      "Email requis.",
      "Objet requis.",
      "Message requis.",
    ]);
  });

  it("mappe les cartes d'evenements publics produites par team-page-events", () => {
    const model = pageModel({
      events: [
        {
          name: "Cantine de mars",
          description: "Soupe et pain",
          datesText: "Du 12 au 14 mars",
          location: "Salle des fêtes",
        },
      ],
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

    const empty = pageModel({ events: [] });
    expect(empty.eventsEmpty).toBe(true);
  });

  it("bascule publicEventsEnabled : faux masque les evenements, vrai les conserve", () => {
    const events = [
      {
        name: "Cantine de mars",
        description: "Soupe et pain",
        datesText: "Du 12 au 14 mars",
        location: "Salle des fêtes",
      },
    ];
    const off = pageModel({ publicEventsEnabled: false, events });
    expect(off.publicEventsEnabled).toBe(false);
    expect(off.events).toEqual([]);
    expect(off.eventsEmpty).toBe(true);

    const on = pageModel({ publicEventsEnabled: true, events });
    expect(on.publicEventsEnabled).toBe(true);
    expect(on.events).toHaveLength(1);
    expect(on.eventsEmpty).toBe(false);

    const defaultOn = pageModel({ events });
    expect(defaultOn.publicEventsEnabled).toBe(true);
    expect(defaultOn.events).toHaveLength(1);
  });

  it("evenements actifs sans aucun evenement : eventsEmpty vrai", () => {
    const model = pageModel({ publicEventsEnabled: true, events: [] });
    expect(model.publicEventsEnabled).toBe(true);
    expect(model.eventsEmpty).toBe(true);
  });
});

describe("buildDirectoryModel", () => {
  const pages: DirectoryPageInput[] = [
    {
      name: "Zeste",
      city: "Lyon",
      department: "Rhône",
      region: "auvergne-rhone-alpes",
      summary: "Cantine lyonnaise",
      slug: "zeste",
    },
    {
      name: "Cantine du Port",
      city: "Rennes",
      department: "Ille-et-Vilaine",
      region: "bretagne",
      summary: "Cantine bretonne",
      slug: "cantine-du-port",
    },
    {
      name: "Les Marmites",
      city: "Brest",
      department: "",
      region: "bretagne",
      summary: "Cuisine de quartier",
      slug: "les-marmites",
    },
  ];

  function directory(overrides: Record<string, unknown> = {}): ViewModel {
    return view.buildDirectoryModel({
      pages,
      baseUrl: BASE,
      associationEmail: CONTACT,
      ...overrides,
    });
  }

  it("liste toutes les pages triees par nom, indexable", () => {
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
      name: "Cantine du Port",
      city: "Rennes",
      department: "Ille-et-Vilaine",
      region: "bretagne",
      regionLabel: "Bretagne",
      meta: "Rennes · Ille-et-Vilaine · Bretagne",
      summary: "Cantine bretonne",
      slug: "cantine-du-port",
      pageUrl: "https://enka.test/cantines/cantine-du-port",
    });
    // Departement vide omis de la meta, ville conservee.
    expect((model.cards ?? [])[1]).toMatchObject({
      department: "",
      meta: "Brest · Bretagne",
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

    const emptyGlobal = directory({ pages: [] });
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

  it("merci : titre avec le nom public, lien retour", () => {
    const model = view.buildThanksModel({
      pageName: "Cantine du Port",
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

describe("personnalisation : images", () => {
  it("derive les URLs d'images quand id et fichier sont presents", () => {
    const model = pageModel({
      page: {
        name: "Cantine",
        slug: "cantine",
        id: "rec123",
        logo: "logo_abc.png",
        banner: "banner_xyz.webp",
      },
    });
    expect(model.page?.logoUrl).toBe(
      "/api/files/team_pages/rec123/logo_abc.png",
    );
    expect(model.page?.bannerUrl).toBe(
      "/api/files/team_pages/rec123/banner_xyz.webp",
    );
  });

  it("pas d'URL quand id ou fichier absent", () => {
    const model = pageModel({
      page: { name: "Cantine", slug: "cantine", logo: "logo.png" },
    });
    expect(model.page?.logoUrl).toBe("");
    expect(model.page?.bannerUrl).toBe("");
  });

  it("og:image = banniere absolue sans dimensions quand elle existe", () => {
    const model = pageModel({
      page: {
        name: "Cantine du Port",
        slug: "cantine-du-port",
        id: "rec123",
        banner: "banner_xyz.webp",
      },
    });
    expect(model.og?.image).toBe(
      "https://enka.test/api/files/team_pages/rec123/banner_xyz.webp",
    );
    expect(model.twitter?.image).toBe(
      "https://enka.test/api/files/team_pages/rec123/banner_xyz.webp",
    );
    expect(model.og?.imageWidth).toBeFalsy();
    expect(model.og?.imageHeight).toBeFalsy();
    expect(model.og?.imageAlt).toBe("Cantine du Port");
  });

  it("image par defaut avec dimensions sinon", () => {
    const model = pageModel({
      page: { name: "Cantine", slug: "cantine" },
    });
    expect(model.og?.image).toBe("https://enka.test/images/og-default.png");
    expect(model.og?.imageWidth).toBe(1200);
    expect(model.og?.imageHeight).toBe(630);
    expect(model.og?.imageAlt).toBe("Enka Cookbook — cantines solidaires");
  });

  it("directory : logoUrl dans la carte quand present", () => {
    const pages = [
      {
        id: "rec1",
        name: "Cantine A",
        city: "Rennes",
        region: "bretagne",
        summary: "s",
        slug: "cantine-a",
        logo: "logo_a.png",
      },
      {
        name: "Cantine B",
        city: "Lyon",
        region: "auvergne-rhone-alpes",
        summary: "s2",
        slug: "cantine-b",
      },
    ];
    const model = view.buildDirectoryModel({
      pages,
      baseUrl: "https://enka.test",
      associationEmail: "contact@enka.test",
    });
    const cards = model.cards as Array<Record<string, unknown>>;
    expect(cards[0].logoUrl).toBe("/api/files/team_pages/rec1/logo_a.png");
    expect(cards[1].logoUrl).toBe("");
  });
});

describe("personnalisation : textes, theme, titres", () => {
  it("resout les cinq textes : saisi (trim), vide et espaces -> defaut", () => {
    const withValues = pageModel({
      page: {
        name: "Cantine",
        slug: "cantine",
        sectionAboutTitle: "  Mon apropos  ",
        sectionAnnoncesTitle: "Actus",
        sectionCantinesTitle: "",
        sectionContactTitle: "   ",
        contactFormIntro: "  Intro saisie  ",
      },
    });
    expect(withValues.sectionAboutTitle).toBe("Mon apropos");
    expect(withValues.sectionAnnoncesTitle).toBe("Actus");
    expect(withValues.sectionCantinesTitle).toBe("Nos prochaines cantines");
    expect(withValues.sectionContactTitle).toBe("Nous contacter");
    expect(withValues.contactFormIntro).toBe("Intro saisie");
    expect(withValues.page?.sectionAboutTitle).toBe("Mon apropos");
    expect(withValues.page?.contactFormIntro).toBe("Intro saisie");
  });

  it("repli du theme et de la taille pour valeur inconnue ou vide", () => {
    const m = pageModel({
      page: {
        name: "Cantine",
        slug: "cantine",
        theme: "inconnu",
        headingSize: "xxl",
      },
    });
    expect(m.page?.theme).toBe("enka");
    expect(m.page?.headingSize).toBe("normal");
    expect(view.resolveTheme("ocean")).toBe("ocean");
    expect(view.resolveTheme("")).toBe("enka");
    expect(view.resolveTheme("zzz")).toBe("enka");
    expect(view.resolveHeadingSize("large")).toBe("large");
    expect(view.resolveHeadingSize("")).toBe("normal");
    expect(view.resolveHeadingSize("nope")).toBe("normal");
  });

  it("compose bodyClass : nominal, headingUnderline absent -> heading-underline, headingCapitalize -> heading-uppercase", () => {
    const base = pageModel({
      page: { name: "Cantine", slug: "cantine" },
    });
    expect(base.bodyClass).toBe(
      "theme-enka heading-size-normal heading-underline",
    );

    const custom = pageModel({
      page: {
        name: "Cantine",
        slug: "cantine",
        theme: "ocean",
        headingSize: "compact",
        headingUnderline: false,
        headingCapitalize: true,
      },
    });
    expect(custom.bodyClass).toBe(
      "theme-ocean heading-size-compact heading-uppercase",
    );
    expect(custom.bodyClass).not.toContain("heading-underline");
  });

  it("les defauts de textes sont exportes et coherents", () => {
    expect(view.DEFAULT_SECTION_ABOUT_TITLE).toBe("À propos");
    expect(view.DEFAULT_SECTION_ANNONCES_TITLE).toBe("Annonces");
    expect(view.DEFAULT_SECTION_CANTINES_TITLE).toBe("Nos prochaines cantines");
    expect(view.DEFAULT_SECTION_CONTACT_TITLE).toBe("Nous contacter");
    expect(view.DEFAULT_CONTACT_FORM_INTRO).toContain("formulaire");
    expect(view.KNOWN_THEMES).toHaveLength(9);
    expect(view.KNOWN_HEADING_SIZES).toEqual(["compact", "normal", "large"]);
  });
});

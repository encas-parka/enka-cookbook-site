import { describe, expect, it } from "vitest";

import * as viewModule from "../../../../../pocketbase/pb_hooks/lib/team-pages-view.js";
import {
  TEAM_PAGE_THEMES,
  TEAM_PAGE_HEADING_SIZES,
  DEFAULT_SECTION_ABOUT_TITLE,
  DEFAULT_SECTION_ANNONCES_TITLE,
  DEFAULT_SECTION_CANTINES_TITLE,
  DEFAULT_SECTION_CONTACT_TITLE,
  DEFAULT_CONTACT_FORM_INTRO,
} from "$lib/services/pb-team-pages";

describe("égalité des défauts et slugs client/serveur", () => {
  it("slugs de thème identiques", () => {
    expect([...TEAM_PAGE_THEMES]).toEqual(viewModule.KNOWN_THEMES);
  });

  it("tailles de titre identiques", () => {
    expect([...TEAM_PAGE_HEADING_SIZES]).toEqual(
      viewModule.KNOWN_HEADING_SIZES,
    );
  });

  it("textes par défaut identiques", () => {
    expect(DEFAULT_SECTION_ABOUT_TITLE).toBe(
      viewModule.DEFAULT_SECTION_ABOUT_TITLE,
    );
    expect(DEFAULT_SECTION_ANNONCES_TITLE).toBe(
      viewModule.DEFAULT_SECTION_ANNONCES_TITLE,
    );
    expect(DEFAULT_SECTION_CANTINES_TITLE).toBe(
      viewModule.DEFAULT_SECTION_CANTINES_TITLE,
    );
    expect(DEFAULT_SECTION_CONTACT_TITLE).toBe(
      viewModule.DEFAULT_SECTION_CONTACT_TITLE,
    );
    expect(DEFAULT_CONTACT_FORM_INTRO).toBe(
      viewModule.DEFAULT_CONTACT_FORM_INTRO,
    );
  });
});

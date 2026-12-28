/**
 * Garde du proxy de dev : les URL de fichiers des pages publiques
 * (`/api/files/team_pages/...`) sont relatives dans le HTML public comme dans
 * la SPA ; en dev, elles ne joignent PocketBase que si `server.proxy` couvre
 * leur préfixe. Sans cette règle, les images se chargent en prod (Traefik
 * route `/api/*`) mais restent cassées sur `localhost:5173`.
 */

import { describe, expect, it } from "vitest";

import viteConfig from "../../../../vite.config";
import * as viewModule from "../../../../../pocketbase/pb_hooks/lib/team-pages-view.js";

type ResolvedConfig = {
  server?: { proxy?: Record<string, { target?: string }> };
};

function devProxy(): Record<string, { target?: string }> {
  const resolved = (
    viteConfig as unknown as (env: {
      mode: string;
      command: string;
    }) => ResolvedConfig
  )({ mode: "development", command: "serve" });
  return resolved.server?.proxy ?? {};
}

describe("proxy de dev — fichiers des pages publiques", () => {
  it("couvre le préfixe des URL de fichiers rendues par la page publique", () => {
    const model = viewModule.buildTeamPageModel({
      page: {
        id: "rec123",
        name: "Cantine du port",
        slug: "cantine-du-port",
        logo: "logo_abc.png",
        banner: "banner_xyz.webp",
      },
      baseUrl: "https://enka.test",
      associationEmail: "contact@enka.test",
      publicEventsEnabled: false,
      events: [],
    });
    const logoUrl = String(model.page?.logoUrl ?? "");
    expect(logoUrl).toBe("/api/files/team_pages/rec123/logo_abc.png");

    const prefixes = Object.keys(devProxy());
    expect(prefixes.some((prefix) => logoUrl.startsWith(prefix))).toBe(true);
  });

  it("route /api vers PocketBase local", () => {
    expect(devProxy()["/api"]?.target).toBe("http://localhost:8090");
  });
});

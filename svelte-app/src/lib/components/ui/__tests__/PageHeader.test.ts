/**
 * @vitest-environment happy-dom
 */

/**
 * PageHeader — anatomie N0 (titre + badge + dates, L2, L3).
 *
 * Contrat de structure : un seul h1, les slots optionnels ne créent pas de
 * rangée vide, et le titre éditable remplace le h1 par défaut.
 */

import { describe, it, expect, afterEach } from "vitest";
import { createRawSnippet } from "svelte";
import PageHeader from "../PageHeader.svelte";
import { mountSvelte, cleanupSvelte, getByText } from "$lib/test/mount-svelte";

describe("PageHeader — anatomie N0", () => {
  afterEach(() => cleanupSvelte());

  it("rend le h1, le badge, les dates, la méta et les actions", () => {
    const badge = createRawSnippet(() => ({
      render: () => '<span data-testid="badge">Confirmé</span>',
    }));
    const meta = createRawSnippet(() => ({
      render: () => '<span data-testid="meta">3 tâches</span>',
    }));
    const actions = createRawSnippet(() => ({
      render: () => '<button data-testid="action">Créer</button>',
    }));

    const target = mountSvelte(PageHeader, {
      title: "Fête de la musique",
      dateRange: "Du 12 au 14 mars",
      badge,
      meta,
      actions,
    });

    expect(getByText(target, "h1", "Fête de la musique")).toBeTruthy();
    expect(target.querySelector('[data-testid="badge"]')).toBeTruthy();
    expect(target.textContent).toContain("Du 12 au 14 mars");
    expect(target.querySelector('[data-testid="meta"]')).toBeTruthy();
    expect(target.querySelector('[data-testid="action"]')).toBeTruthy();
  });

  it("n'ouvre aucune rangée vide sans dates, méta ni actions", () => {
    const target = mountSvelte(PageHeader, { title: "Documents" });

    expect(target.querySelectorAll("h1")).toHaveLength(1);
    expect(target.querySelector("button")).toBeNull();
    expect(target.textContent?.trim()).toBe("Documents");
  });

  it("accepte un titre personnalisé (titre éditable)", () => {
    const titleSnippet = createRawSnippet(() => ({
      render: () => '<h1 data-testid="custom-title">Titre éditable</h1>',
    }));

    const target = mountSvelte(PageHeader, { titleSnippet });

    expect(target.querySelector('[data-testid="custom-title"]')).toBeTruthy();
    expect(target.querySelectorAll("h1")).toHaveLength(1);
  });
});

import { vi } from "vitest";

/** État pilotable et réactif pour les tests de surfaces favorites. */
export const favState = $state({
  isFavorite: false,
  hasPending: false,
  authenticated: false,
  favoriteIds: [] as string[],
});

export const toggleMock = vi.fn((_id: string) => Promise.resolve());
export const ensureFreshMock = vi.fn(() => Promise.resolve());

export const favoritesStore = {
  get has() {
    return (id: string) =>
      favState.isFavorite || favState.favoriteIds.includes(id);
  },
  get hasPending() {
    return favState.hasPending;
  },
  get ids() {
    return favState.favoriteIds;
  },
  toggle: (id: string) => toggleMock(id),
  ensureFresh: () => ensureFreshMock(),
};

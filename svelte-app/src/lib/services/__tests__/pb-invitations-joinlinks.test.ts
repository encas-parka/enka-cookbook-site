/**
 * `pb-invitations` — cache local joinLinks (Dexie).
 *
 * Seam : `$lib/db-sync/pb-sync` est mocké — seuls `db.joinLinks.get/put`
 * sont exercés. Contrat épinglé : la forme de la ligne `JoinLinkRow`
 * (linkId/eventId/joinedAt ISO) posée par `markJoinLinkUsed`.
 */

const mocks = vi.hoisted(() => ({
  get: vi.fn(async () => undefined as unknown),
  put: vi.fn(async () => "link-1"),
}));

vi.mock("$lib/db-sync/pb-sync", () => ({
  pb: {},
  db: {
    joinLinks: { get: mocks.get, put: mocks.put },
  },
}));

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  getCachedJoinLink,
  markJoinLinkUsed,
} from "$lib/services/pb-invitations";

beforeEach(() => {
  mocks.get.mockClear();
  mocks.put.mockClear();
  mocks.get.mockResolvedValue(undefined);
});

describe("getCachedJoinLink", () => {
  it("délègue à db.joinLinks.get et retourne la ligne", async () => {
    const row = {
      linkId: "link-1",
      eventId: "event-9",
      joinedAt: "2026-11-02T10:00:00.000Z",
    };
    mocks.get.mockResolvedValue(row);

    const result = await getCachedJoinLink("link-1");

    expect(mocks.get).toHaveBeenCalledWith("link-1");
    expect(result).toEqual(row);
  });

  it("retourne undefined pour un lien jamais utilisé", async () => {
    await expect(getCachedJoinLink("lien-inconnu")).resolves.toBeUndefined();
  });
});

describe("markJoinLinkUsed", () => {
  it("pose la ligne JoinLinkRow avec joinedAt ISO", async () => {
    await markJoinLinkUsed("link-1", "event-9");

    expect(mocks.put).toHaveBeenCalledTimes(1);
    const [row] = mocks.put.mock.calls[0] as [
      { linkId: string; eventId: string; joinedAt: string },
    ];
    expect(row.linkId).toBe("link-1");
    expect(row.eventId).toBe("event-9");
    expect(row.joinedAt).toEqual(new Date(row.joinedAt).toISOString());
  });
});

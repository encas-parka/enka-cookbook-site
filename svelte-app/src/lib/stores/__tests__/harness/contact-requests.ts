/**
 * Fixtures communes aux tests de `ContactRequestsStore` (store et SSE) :
 * une demande de contact datée du 24-12-2026 09:00 UTC et une session
 * authentifiée sur le faux SDK.
 */
import type { TeamContactRequestsRecord } from "$lib/types/pb-generated";
import { currentFakePb, pbDate } from "./stub-pb";

const DEFAULT_REQUEST_ID = "t12req000000001";
const DEFAULT_TEAM_ID = "t123team0000001";
const DEFAULT_USER_ID = "t12user00000001";

export function requestRecord(
  overrides: Partial<TeamContactRequestsRecord> = {},
): TeamContactRequestsRecord {
  const now = pbDate(new Date(Date.UTC(2026, 11, 24, 9)));
  return {
    id: DEFAULT_REQUEST_ID,
    collectionId: "pbc_team_contact_requests",
    collectionName: "team_contact_requests",
    created: now,
    updated: now,
    team: DEFAULT_TEAM_ID,
    senderName: "Camille Dupont",
    senderEmail: "camille@example.test",
    message: "Bonjour !",
    subject: "",
    status: "new",
    messages: [],
    ...overrides,
  } as TeamContactRequestsRecord;
}

export function signIn(userId = DEFAULT_USER_ID): void {
  const fake = currentFakePb();
  fake.authStore.token = "test-token";
  fake.authStore.isValid = true;
  fake.authStore.record = { id: userId } as never;
}

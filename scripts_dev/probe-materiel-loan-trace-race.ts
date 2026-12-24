/**
 * Probe traçabilité + route de réduction — concurrence P1 et scénarios route
 * contre une instance PB jetable.
 *
 * Vérifie le branchement réel des hooks/routes livrés (pas seulement les
 * fonctions pures) :
 *   - concurrence du hook `materiel-loan-trace` : 8 PATCH concurrents
 *     (alternance borrower / membre de l'équipe propriétaire, entrées
 *     distinctes aux actions fabriquées `accepted`/`event_reduced`) —
 *     les 8 entrées survivent, reconstruites en `amended` par l'acteur de
 *     session (lecture-fusion-écriture atomique dans la transaction) ;
 *   - entrée fictive sans changement métier : zéro append ;
 *   - rejeu du même entryId : pas de doublon ;
 *   - batch : un PATCH en batch (`/api/batch`, voie lot du client) journalise
 *     aussi exactement une entrée dérivée ;
 *   - route `event-loan-reduce` : hausse → 400 inchangée, non-participant →
 *     403, baisse partielle → 200 + entrée `event_reduced` (entryId natif
 *     `$security`, format 15 × `[a-z0-9]`), baisse à 0 avec apport manuel
 *     restant → header auto CONSERVÉ avec son `loanId` inchangé,
 *     `clientToday` ±2 jours ramené au jour UTC (refus de la phase) puis
 *     ±1 jour accepté (baisse), statut vide réductible, payload au-delà du
 *     `bodyLimit` de la route (32 Ko) → 413 natif.
 *
 * SÉCURITÉ DES DONNÉES : la sonde crée et supprime des records. Elle REFUSE
 * de tourner sans URL explicite (`PB_PROBE_URL` ou `--url=`) et refuse les
 * ports dev 8090/5173. Copier `pb_data` ET `pb_migrations` dans un
 * répertoire jetable (le `--migrationsDir` copié évite de sonder l'instance
 * fraîche avec les migrations du repo), démarrer sur un autre port avec
 * les hooks du repo :
 *
 *   mkdir -p /tmp/pb-probe-trace
 *   cp -r pocketbase/pb_data /tmp/pb-probe-trace/pb_data
 *   cp -r pocketbase/pb_migrations /tmp/pb-probe-trace/pb_migrations
 *   pocketbase/pocketbase serve --dir=/tmp/pb-probe-trace/pb_data \
 *     --hooksDir=pocketbase/pb_hooks \
 *     --migrationsDir=/tmp/pb-probe-trace/pb_migrations \
 *     --http=127.0.0.1:18099
 *   PB_PROBE_URL=http://127.0.0.1:18099 \
 *     bun run scripts_dev/probe-materiel-loan-trace-race.ts
 *
 * Credentials : `scripts_dev/.env.local` (jamais en dur). Le second acteur
 * (propriétaire) vient de `DEV_USERS` + `DEV_DEFAULT_PASSWORD` s'ils sont
 * présents et authentifiables sur la copie ; sinon la concurrence se joue
 * avec l'acteur unique, signalé dans la sortie.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTS_DIR = import.meta.dir;
const ENV_FILE = join(SCRIPTS_DIR, ".env.local");
const TIMEOUT_MS = 15000;

interface Env {
  base: string;
  adminEmail: string;
  adminPassword: string;
  userEmail: string;
  userPassword: string;
  secondUserEmail: string;
  secondUserPassword: string;
}

function loadEnvFile(): Record<string, string> {
  if (!existsSync(ENV_FILE)) {
    console.error(`Missing ${ENV_FILE} — add PB_ADMIN_* / PB_USER_* there.`);
    process.exit(1);
  }
  const env: Record<string, string> = {};
  for (const line of readFileSync(ENV_FILE, "utf-8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    env[trimmed.slice(0, eqIdx).trim()] = trimmed.slice(eqIdx + 1).trim();
  }
  return env;
}

function loadCredentials(): Omit<Env, "base"> {
  const env = loadEnvFile();
  const missing = [
    "PB_ADMIN_EMAIL",
    "PB_ADMIN_PASSWORD",
    "PB_USER_EMAIL",
    "PB_USER_PASSWORD",
  ].filter((k) => !env[k]);
  if (missing.length > 0) {
    console.error(`Missing env keys in ${ENV_FILE}: ${missing.join(", ")}`);
    process.exit(1);
  }
  const devUsers = (env.DEV_USERS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s && s !== env.PB_USER_EMAIL);
  return {
    adminEmail: env.PB_ADMIN_EMAIL!,
    adminPassword: env.PB_ADMIN_PASSWORD!,
    userEmail: env.PB_USER_EMAIL!,
    userPassword: env.PB_USER_PASSWORD!,
    secondUserEmail: devUsers[0] ?? "",
    secondUserPassword: env.DEV_DEFAULT_PASSWORD ?? "",
  };
}

function resolveBase(): string {
  const flag = process.argv.find((arg) => arg.startsWith("--url="));
  const raw = flag ? flag.slice("--url=".length) : process.env.PB_PROBE_URL;
  if (!raw) {
    console.error(
      "Refusing to run without an explicit disposable URL. Pass PB_PROBE_URL or --url=.",
    );
    process.exit(1);
  }
  const base = raw.replace(/\/$/, "");
  for (const refused of [":8090", ":5173"]) {
    if (base.endsWith(refused)) {
      console.error(
        `Refusing the dev base (port ${refused}). Run against a disposable copy of pb_data.`,
      );
      process.exit(1);
    }
  }
  return base;
}

async function pbFetch(
  base: string,
  path: string,
  init: { method?: string; token?: string; body?: unknown } = {},
): Promise<{ status: number; json: any }> {
  const res = await fetch(`${base}${path}`, {
    method: init.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...(init.token ? { Authorization: init.token } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    // 204 / non-JSON body
  }
  return { status: res.status, json };
}

interface Failure {
  tag: string;
  detail: string;
}

function check(
  failures: Failure[],
  tag: string,
  ok: boolean,
  detail: string,
): void {
  console.log(`VERDICT ${tag}: ${ok ? "ok" : "FAIL"} — ${detail}`);
  if (!ok) failures.push({ tag, detail });
}

/** Jour UTC courant décalé de `offset` jours, `YYYY-MM-DD` (même base que la route). */
function isoDay(offset: number): string {
  return new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
}

function parseItems(raw: unknown): Array<Record<string, any>> {
  if (Array.isArray(raw)) return raw as Array<Record<string, any>>;
  if (typeof raw === "string" && raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // tombe sur []
    }
  }
  return [];
}

function parseEntries(raw: unknown): Array<Record<string, any>> {
  return parseItems(raw);
}

async function main(): Promise<void> {
  const credentials = loadCredentials();
  const env: Env = { ...credentials, base: resolveBase() };
  const failures: Failure[] = [];
  const suffix = Date.now().toString(36);
  console.log(`# trace/race probe against ${env.base} (suffix ${suffix})`);

  const health = await pbFetch(env.base, "/api/health");
  if (health.status !== 200) {
    console.error(`PB not healthy on ${env.base} (${health.status})`);
    process.exit(1);
  }

  const admin = await pbFetch(
    env.base,
    "/api/collections/_superusers/auth-with-password",
    {
      method: "POST",
      body: { identity: env.adminEmail, password: env.adminPassword },
    },
  );
  if (admin.status !== 200) {
    console.error(`Admin auth failed (${admin.status})`);
    process.exit(1);
  }
  const adminToken = admin.json.token as string;

  async function authUser(email: string, password: string) {
    return pbFetch(env.base, "/api/collections/users/auth-with-password", {
      method: "POST",
      body: { identity: email, password },
    });
  }

  const userA = await authUser(env.userEmail, env.userPassword);
  if (userA.status !== 200) {
    console.error(`User A auth failed (${userA.status})`);
    process.exit(1);
  }
  const actorA = {
    id: userA.json.record.id as string,
    token: userA.json.token as string,
  };

  // Second acteur (équipe propriétaire) si la copie l'authentifie, sinon A.
  let actorB = actorA;
  let secondActorNote =
    "acteur unique (second compte indisponible sur la copie)";
  if (env.secondUserEmail && env.secondUserPassword) {
    const userB = await authUser(env.secondUserEmail, env.secondUserPassword);
    if (userB.status === 200 && userB.json.record.id !== actorA.id) {
      actorB = {
        id: userB.json.record.id as string,
        token: userB.json.token as string,
      };
      secondActorNote = `borrower=${actorA.id} owner-member=${actorB.id}`;
    }
  }
  console.log(`# acteurs: ${secondActorNote}`);

  const created = {
    teams: [] as string[],
    materiel: [] as string[],
    loans: [] as string[],
    eventMateriel: [] as string[],
    events: [] as string[],
  };

  async function createRecord(
    collection: string,
    body: Record<string, unknown>,
    track?: string[],
  ): Promise<Record<string, any> | null> {
    const res = await pbFetch(
      env.base,
      `/api/collections/${collection}/records`,
      {
        method: "POST",
        token: adminToken,
        body,
      },
    );
    if (res.status !== 200) {
      check(
        failures,
        `create-${collection}`,
        false,
        `${res.status} ${JSON.stringify(res.json).slice(0, 200)}`,
      );
      return null;
    }
    if (track) track.push(res.json.id as string);
    return res.json as Record<string, any>;
  }

  async function getRecord(
    collection: string,
    id: string,
  ): Promise<{ status: number; json: any }> {
    return pbFetch(env.base, `/api/collections/${collection}/records/${id}`, {
      token: adminToken,
    });
  }

  try {
    // --- Fixtures -------------------------------------------------------
    const ownerTeam = await createRecord(
      "teams",
      {
        name: `ProbeRace owner ${suffix}`,
        owners: [actorB.id],
        // Les règles `materiel_loan` durcies réservent l'update direct aux
        // membres de l'équipe propriétaire : les deux acteurs de la course
        // doivent y être membres (le borrowerUser seul n'ouvre plus l'accès).
        members: [actorB.id, actorA.id],
      },
      created.teams,
    );
    const participantTeam = await createRecord(
      "teams",
      {
        name: `ProbeRace participant ${suffix}`,
        owners: [actorA.id],
        members: [actorA.id],
      },
      created.teams,
    );
    if (!ownerTeam || !participantTeam) return;

    const event = await createRecord(
      "events",
      {
        name: `ProbeRace event ${suffix}`,
        dateStart: new Date(Date.now() + 7 * 86400000).toISOString(),
        dateEnd: new Date(Date.now() + 9 * 86400000).toISOString(),
        status: "confirmed",
        createdBy: actorA.id,
        teams: [participantTeam.id],
      },
      created.events,
    );
    const materiel = await createRecord(
      "materiel",
      {
        name: `ProbeRace materiel ${suffix}`,
        type: "other",
        quantity: 10,
        createdBy: actorA.id,
      },
      created.materiel,
    );
    if (!event || !materiel) return;

    const loanRoute = await createRecord(
      "materiel_loan",
      {
        status: "accepted",
        startDate: isoDay(7),
        endDate: isoDay(9),
        responsibleId: actorB.id,
        responsibleName: "probe-owner",
        borrowerUser: actorB.id,
        ownerId: ownerTeam.id,
        ownerName: ownerTeam.name,
        createdBy: actorA.id,
        eventId: event.id,
        eventName: event.name,
        materiels: [
          { materielId: materiel.id, materielName: materiel.name, quantity: 5 },
        ],
      },
      created.loans,
    );
    if (!loanRoute) return;

    const headerAuto = await createRecord(
      "event_materiel",
      {
        eventId: event.id,
        name: materiel.name,
        quantity: 5,
        type: "other",
        status: "to_find",
        sourceMaterielId: materiel.id,
        loanId: loanRoute.id,
        createdBy: actorA.id,
      },
      created.eventMateriel,
    );
    const allocRoute = await createRecord(
      "event_materiel",
      {
        eventId: event.id,
        name: materiel.name,
        quantity: 5,
        type: "other",
        status: "confirmed",
        groupId: headerAuto?.id ?? "",
        sourceMaterielId: materiel.id,
        loanId: loanRoute.id,
        createdBy: actorA.id,
      },
      created.eventMateriel,
    );
    const allocManuel = await createRecord(
      "event_materiel",
      {
        eventId: event.id,
        name: materiel.name,
        quantity: 1,
        type: "other",
        status: "confirmed",
        groupId: headerAuto?.id ?? "",
        createdBy: actorA.id,
      },
      created.eventMateriel,
    );
    if (!headerAuto || !allocRoute || !allocManuel) return;

    async function reduce(
      token: string,
      loanId: string,
      items: Array<{ materielId: string; quantity: number }>,
      clientToday?: string,
    ) {
      return pbFetch(env.base, "/api/enka/event-loan-reduce", {
        method: "POST",
        token,
        body: {
          eventId: event!.id,
          loanId,
          items,
          ...(clientToday === undefined ? {} : { clientToday }),
        },
      });
    }

    async function loanItemsOf(loanId: string) {
      const res = await getRecord("materiel_loan", loanId);
      return res.status === 200 ? parseItems(res.json?.materiels) : [];
    }

    // --- Route : payload au-delà du bodyLimit (32 Ko) → 413 natif ---------
    const oversize = await pbFetch(env.base, "/api/enka/event-loan-reduce", {
      method: "POST",
      token: actorA.token,
      body: {
        eventId: event.id,
        loanId: loanRoute.id,
        items: [{ materielId: materiel.id, quantity: 2 }],
        pad: "x".repeat(40000),
      },
    });
    check(
      failures,
      "route-bodylimit-413",
      oversize.status === 413,
      `POST oversize (>32 Ko) → ${oversize.status} (attendu 413)`,
    );

    // --- Route : hausse refusée ------------------------------------------
    const hausse = await reduce(actorA.token, loanRoute.id, [
      { materielId: materiel.id, quantity: 6 },
    ]);
    check(
      failures,
      "route-hausse-400",
      hausse.status === 400,
      `POST hausse → ${hausse.status} (attendu 400)`,
    );
    const afterHausse = await loanItemsOf(loanRoute.id);
    check(
      failures,
      "route-hausse-inchangee",
      afterHausse[0]?.quantity === 5,
      `quantité après hausse refusée : ${afterHausse[0]?.quantity} (attendu 5)`,
    );

    // --- Route : non-participant refusé ----------------------------------
    const outsider = await reduce(actorB.token, loanRoute.id, [
      { materielId: materiel.id, quantity: 2 },
    ]);
    check(
      failures,
      "route-non-participant-403",
      outsider.status === 403,
      `POST non-participant → ${outsider.status} (attendu 403)`,
    );

    // --- Route : baisse partielle -----------------------------------------
    const baisse = await reduce(actorA.token, loanRoute.id, [
      { materielId: materiel.id, quantity: 2 },
    ]);
    check(
      failures,
      "route-baisse-200",
      baisse.status === 200,
      `POST baisse → ${baisse.status} (attendu 200)`,
    );
    const loanAfterBaisse = await getRecord("materiel_loan", loanRoute.id);
    const entriesAfterBaisse = parseEntries(
      loanAfterBaisse.json?.modifications,
    );
    check(
      failures,
      "route-baisse-event-reduced",
      entriesAfterBaisse.length === 1 &&
        entriesAfterBaisse[0]?.action === "event_reduced" &&
        entriesAfterBaisse[0]?.actorId === actorA.id &&
        /^[a-z0-9]{15}$/.test(entriesAfterBaisse[0]?.entryId ?? ""),
      `journal route : ${JSON.stringify(entriesAfterBaisse.map((e) => [e.action, e.actorId, e.entryId]))} (entryId natif $security attendu au format 15 × [a-z0-9])`,
    );

    // --- Route : baisse à 0, header partiel conservé ----------------------
    const zero = await reduce(actorA.token, loanRoute.id, [
      { materielId: materiel.id, quantity: 0 },
    ]);
    check(
      failures,
      "route-zero-200",
      zero.status === 200,
      `POST zéro → ${zero.status} (attendu 200)`,
    );
    const headerAfter = await getRecord("event_materiel", headerAuto.id);
    check(
      failures,
      "route-header-partiel-conserve",
      headerAfter.status === 200 && headerAfter.json?.loanId === loanRoute.id,
      `header après zéro : ${headerAfter.status}, loanId="${headerAfter.json?.loanId}" (attendu conservé = ${loanRoute.id})`,
    );
    const allocAfter = await getRecord("event_materiel", allocRoute.id);
    check(
      failures,
      "route-alloc-supprimee",
      allocAfter.status === 404,
      `allocation après zéro → ${allocAfter.status} (attendu 404)`,
    );
    const manuelAfter = await getRecord("event_materiel", allocManuel.id);
    check(
      failures,
      "route-apport-manuel-intact",
      manuelAfter.status === 200,
      `apport manuel après zéro → ${manuelAfter.status} (attendu 200)`,
    );

    // --- Route : clientToday borné ±1 (repli UTC au-delà) ------------------
    const loanDay = await createRecord(
      "materiel_loan",
      {
        status: "accepted",
        startDate: isoDay(-1),
        endDate: isoDay(7),
        responsibleId: actorB.id,
        responsibleName: "probe-owner",
        borrowerUser: actorB.id,
        ownerId: ownerTeam.id,
        ownerName: ownerTeam.name,
        createdBy: actorA.id,
        eventId: event.id,
        eventName: event.name,
        materiels: [
          { materielId: materiel.id, materielName: materiel.name, quantity: 3 },
        ],
      },
      created.loans,
    );
    if (loanDay) {
      const farPast = await reduce(
        actorA.token,
        loanDay.id,
        [{ materielId: materiel.id, quantity: 2 }],
        isoDay(-2),
      );
      check(
        failures,
        "route-clienttoday-moins2-repli-400",
        farPast.status === 400,
        `clientToday=${isoDay(-2)} (serveur ${isoDay(0)}) → ${farPast.status} (attendu 400 : repli jour UTC, prêt démarré refusé)`,
      );
      const nearPast = await reduce(
        actorA.token,
        loanDay.id,
        [{ materielId: materiel.id, quantity: 2 }],
        isoDay(-1),
      );
      check(
        failures,
        "route-clienttoday-moins1-accepte-200",
        nearPast.status === 200,
        `clientToday=${isoDay(-1)} → ${nearPast.status} (attendu 200 : jour de début local non échu)`,
      );
    }

    // --- Route : statut vide éditable --------------------------------------
    const loanEmpty = await createRecord(
      "materiel_loan",
      {
        // Pas de `status` : stocké vide, phase asked côté client.
        startDate: isoDay(-1),
        endDate: isoDay(1),
        responsibleId: actorB.id,
        responsibleName: "probe-owner",
        borrowerUser: actorB.id,
        ownerId: ownerTeam.id,
        ownerName: ownerTeam.name,
        createdBy: actorA.id,
        eventId: event.id,
        eventName: event.name,
        materiels: [
          { materielId: materiel.id, materielName: materiel.name, quantity: 1 },
        ],
      },
      created.loans,
    );
    if (loanEmpty) {
      const res = await reduce(actorA.token, loanEmpty.id, [
        { materielId: materiel.id, quantity: 0 },
      ]);
      check(
        failures,
        "route-statut-vide-200",
        res.status === 200,
        `statut vide, réduction → ${res.status} (attendu 200)`,
      );
    }

    // --- Concurrence du hook de traçabilité --------------------------------
    const loanRace = await createRecord(
      "materiel_loan",
      {
        status: "accepted",
        startDate: isoDay(7),
        endDate: isoDay(9),
        responsibleId: actorA.id,
        responsibleName: "probe-borrower",
        borrowerUser: actorA.id,
        ownerId: ownerTeam.id,
        ownerName: ownerTeam.name,
        createdBy: actorA.id,
        materiels: [
          { materielId: materiel.id, materielName: materiel.name, quantity: 4 },
        ],
        modifications: [],
      },
      created.loans,
    );
    if (!loanRace) return;

    const raceEntryIds = Array.from(
      { length: 8 },
      (_, i) => `rc${suffix}x${i}`,
    );
    const raceBodies = raceEntryIds.map((entryId, i) => ({
      notes: `probe-race-${suffix}-${i}`,
      modifications: [
        {
          entryId,
          at: "1999-01-01T00:00:00.000Z",
          actorId: "fabricant0000001",
          actorName: "Fabriqué",
          action: i % 2 === 0 ? "accepted" : "event_reduced",
        },
      ],
    }));
    const raceActors = raceEntryIds.map((_, i) =>
      i % 2 === 0 ? actorA : actorB,
    );

    const raceResults = await Promise.all(
      raceBodies.map((body, i) =>
        pbFetch(
          env.base,
          `/api/collections/materiel_loan/records/${loanRace.id}`,
          {
            method: "PATCH",
            token: raceActors[i]!.token,
            body,
          },
        ),
      ),
    );
    check(
      failures,
      "race-http-200",
      raceResults.every((r) => r.status === 200),
      `8 PATCH concurrents → ${raceResults.map((r) => r.status).join(",")}`,
    );

    const raceLoan = await getRecord("materiel_loan", loanRace.id);
    const raceEntries = parseEntries(raceLoan.json?.modifications);
    const byId = new Map(raceEntries.map((e) => [e.entryId, e]));
    check(
      failures,
      "race-8-entrees-conservees",
      raceEntryIds.every((id) => byId.has(id)) && raceEntries.length >= 8,
      `${raceEntries.length} entrées au journal, présentes : ${raceEntryIds.filter((id) => byId.has(id)).length}/8`,
    );
    check(
      failures,
      "race-actions-derivees-amended",
      raceEntryIds.every((id) => byId.get(id)?.action === "amended"),
      `actions des entrées de course : ${raceEntryIds.map((id) => byId.get(id)?.action).join(",")} (attendu amended partout, jamais accepted/event_reduced client)`,
    );
    check(
      failures,
      "race-acteurs-session",
      raceEntryIds.every(
        (id, i) => byId.get(id)?.actorId === raceActors[i]!.id,
      ),
      "actorId de chaque entrée = acteur de session du PATCH (borrower/owner alternés)",
    );

    // --- Entrée fictive sans changement métier : zéro append ----------------
    const fakeEntryId = `fk${suffix}z9`;
    const fake = await pbFetch(
      env.base,
      `/api/collections/materiel_loan/records/${loanRace.id}`,
      {
        method: "PATCH",
        token: actorA.token,
        body: {
          modifications: [
            {
              entryId: fakeEntryId,
              at: "1999-01-01T00:00:00.000Z",
              actorId: "fabricant0000001",
              actorName: "Fabriqué",
              action: "amended",
            },
          ],
        },
      },
    );
    const afterFake = await getRecord("materiel_loan", loanRace.id);
    const afterFakeEntries = parseEntries(afterFake.json?.modifications);
    check(
      failures,
      "fake-entry-no-append",
      fake.status === 200 &&
        !afterFakeEntries.some((e) => e.entryId === fakeEntryId) &&
        afterFakeEntries.length === raceEntries.length,
      `PATCH fictif sans changement → ${fake.status}, entrées ${raceEntries.length} → ${afterFakeEntries.length} (attendu inchangé)`,
    );

    // --- Rejeu du même entryId : pas de doublon -----------------------------
    const replay = await pbFetch(
      env.base,
      `/api/collections/materiel_loan/records/${loanRace.id}`,
      { method: "PATCH", token: actorA.token, body: raceBodies[0] },
    );
    const afterReplay = await getRecord("materiel_loan", loanRace.id);
    const afterReplayEntries = parseEntries(afterReplay.json?.modifications);
    check(
      failures,
      "replay-same-entryid-no-dupe",
      replay.status === 200 &&
        afterReplayEntries.filter((e) => e.entryId === raceEntryIds[0])
          .length === 1 &&
        afterReplayEntries.length === raceEntries.length,
      `rejeu entryId=${raceEntryIds[0]} → ${replay.status}, occurrences ${afterReplayEntries.filter((e) => e.entryId === raceEntryIds[0]).length} (attendu 1), total ${afterReplayEntries.length}`,
    );

    // --- Batch : la voie lot journalise aussi exactement une entrée ---------
    const batchEntryId = `bt${suffix}z9`;
    const batch = await pbFetch(env.base, "/api/batch", {
      method: "POST",
      token: actorB.token,
      body: {
        requests: [
          {
            method: "PATCH",
            url: `/api/collections/materiel_loan/records/${loanRace.id}`,
            headers: {},
            body: {
              notes: `probe-batch-${suffix}`,
              modifications: [
                {
                  entryId: batchEntryId,
                  at: "1999-01-01T00:00:00.000Z",
                  actorId: "fabricant0000001",
                  actorName: "Fabriqué",
                  action: "event_reduced",
                },
              ],
            },
          },
        ],
      },
    });
    const afterBatch = await getRecord("materiel_loan", loanRace.id);
    const batchEntries = parseEntries(afterBatch.json?.modifications);
    const batchEntry = batchEntries.find((e) => e.entryId === batchEntryId);
    check(
      failures,
      "batch-une-entree-derivee",
      batch.status === 200 &&
        batchEntry?.action === "amended" &&
        batchEntry?.actorId === actorB.id,
      `batch → ${batch.status}, entrée batch : ${JSON.stringify(batchEntry ?? null)} (attendu amended par ${actorB.id})`,
    );
  } finally {
    // --- Cleanup (admin) --------------------------------------------------
    for (const id of [...created.eventMateriel].reverse()) {
      await pbFetch(env.base, `/api/collections/event_materiel/records/${id}`, {
        method: "DELETE",
        token: adminToken,
      });
    }
    for (const id of created.loans) {
      await pbFetch(env.base, `/api/collections/materiel_loan/records/${id}`, {
        method: "DELETE",
        token: adminToken,
      });
    }
    for (const id of created.events) {
      await pbFetch(env.base, `/api/collections/events/records/${id}`, {
        method: "DELETE",
        token: adminToken,
      });
    }
    for (const id of created.materiel) {
      await pbFetch(env.base, `/api/collections/materiel/records/${id}`, {
        method: "DELETE",
        token: adminToken,
      });
    }
    for (const id of created.teams) {
      await pbFetch(env.base, `/api/collections/teams/records/${id}`, {
        method: "DELETE",
        token: adminToken,
      });
    }
    const cleanupIds = new Set([
      ...created.teams,
      ...created.materiel,
      ...created.loans,
      ...created.eventMateriel,
      ...created.events,
    ]);
    for (const id of cleanupIds) {
      const tombstones = await pbFetch(
        env.base,
        `/api/collections/deletions/records?filter=targetId='${id}'&perPage=50`,
        { token: adminToken },
      );
      for (const item of tombstones.json?.items ?? []) {
        await pbFetch(
          env.base,
          `/api/collections/deletions/records/${item.id}`,
          { method: "DELETE", token: adminToken },
        );
      }
    }
  }

  console.log(
    failures.length === 0
      ? "VERDICT global: ok — concurrence sans perte, actions dérivées, route bornée (hausse/non-participant/header partiel/clientToday/statut vide)"
      : `VERDICT global: FAIL — ${failures.length} vérification(s) en échec`,
  );
  if (failures.length > 0) {
    for (const failure of failures) {
      console.error(`FAILED ${failure.tag}: ${failure.detail}`);
    }
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`probe failed: ${err}`);
  process.exit(1);
});

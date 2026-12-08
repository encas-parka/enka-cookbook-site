/**
 * reset-dev-passwords.ts — Restaure les mots de passe des comptes dev (dev only)
 *
 * Usage:
 *   bun run scripts_dev/reset-dev-passwords.ts [--dry-run]
 *
 * Le transform importe les users avec un mot de passe aléatoire (les hashes
 * Appwrite argon2 ne sont pas portables vers PB/bcrypt). Après un rejeu dev,
 * ce script remet le mot de passe commun de l'équipe sur les comptes de test.
 * Les users sont retrouvés par email : leurs ids PB sont déterministes mais
 * les records sont recréés à chaque import.
 *
 * Target selection (env, same convention as 3-import-pb.ts):
 *   PB_URL_OVERRIDE — base URL of the PB instance to reset; falls back to
 *                     .env.local PB_URL, then http://127.0.0.1:8090
 *
 * Requires:
 *   - scripts_dev/.env.local with PB_ADMIN_EMAIL, PB_ADMIN_PASSWORD and
 *     DEV_USERS — la liste des comptes à réinitialiser, séparée par des
 *     virgules : `DEV_USERS=dev1@example.org,dev2@example.org`
 *   - PocketBase running locally with the imported users
 *
 * Le script ne patche QUE `users`, jamais `_superusers` : le superuser de prod
 * est géré manuellement (docs/auth-cutover.md § Comptes dev).
 *
 * Jamais appelé par migrate.ts : outil de confort dev, pas une étape du
 * pipeline de production.
 */
import { readFileSync, existsSync } from "fs";
import { join } from "path";

// --- Config ---
const ENV_FILE = join(import.meta.dir, ".env.local");
const DEV_USERS_VAR = "DEV_USERS";
const DEV_PASSWORD_VAR = "DEV_DEFAULT_PASSWORD";

// --- Env loading ---

function loadEnv(): Record<string, string> {
  if (!existsSync(ENV_FILE)) {
    console.error(`❌ Missing ${ENV_FILE}`);
    process.exit(1);
  }
  const content = readFileSync(ENV_FILE, "utf-8");
  const env: Record<string, string> = {};
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (key) env[key] = val;
  }
  return env;
}

/** Découpe la liste `DEV_USERS` (séparateur virgule) en emails non vides. */
function parseDevUsers(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((email) => email.trim())
    .filter((email) => email !== "");
}

// --- PB HTTP helpers ---

let pbToken = "";
let pbBaseUrl = "";

async function pbAuth(email: string, password: string): Promise<void> {
  const res = await fetch(
    `${pbBaseUrl}/api/collections/_superusers/auth-with-password`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: email, password }),
    },
  );

  if (!res.ok) {
    throw new Error(`PB auth failed (${res.status}): ${await res.text()}`);
  }

  const data = await res.json();
  pbToken = data.token;
}

async function pbFindUserByEmail(email: string): Promise<any | null> {
  const filter = encodeURIComponent(`email = "${email}"`);
  const res = await fetch(
    `${pbBaseUrl}/api/collections/users/records?perPage=1&filter=${filter}`,
    { headers: { Authorization: pbToken } },
  );

  if (!res.ok) {
    throw new Error(
      `PB list users failed (${res.status}): ${await res.text()}`,
    );
  }

  const data = await res.json();
  return (data.items || [])[0] ?? null;
}

async function pbSetPassword(id: string, password: string): Promise<void> {
  const res = await fetch(`${pbBaseUrl}/api/collections/users/records/${id}`, {
    method: "PATCH",
    headers: {
      Authorization: pbToken,
      "Content-Type": "application/json",
    },
    // Le mot de passe dev est explicitement choisi : le compte n'est plus
    // « migré sans mot de passe ». On lève donc le marqueur posé à l'import.
    body: JSON.stringify({
      password,
      passwordConfirm: password,
      passwordResetRequired: false,
    }),
  });

  if (!res.ok) {
    throw new Error(
      `PB patch users/${id} failed (${res.status}): ${await res.text()}`,
    );
  }
}

// --- Main ---

async function main() {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`🔑 reset-dev-passwords.ts — Restaure les mots de passe dev`);
  console.log(`${"=".repeat(60)}\n`);

  const dryRun = process.argv.includes("--dry-run");

  // Load env — PB_URL_OVERRIDE retargets the instance, same convention as
  // 3-import-pb.ts / cleanup-pb.ts
  const env = loadEnv();
  pbBaseUrl = (
    process.env.PB_URL_OVERRIDE ||
    env.PB_URL ||
    "http://127.0.0.1:8090"
  ).replace(/\/+$/, "");
  console.log(`   🎯 Target: ${pbBaseUrl}`);
  if (dryRun) console.log(`   🧪 Dry run — aucun PATCH ne sera envoyé`);

  const adminEmail = env.PB_ADMIN_EMAIL;
  const adminPassword = env.PB_ADMIN_PASSWORD;
  if (!adminEmail || !adminPassword) {
    console.error(
      "❌ Missing PB_ADMIN_EMAIL or PB_ADMIN_PASSWORD in .env.local",
    );
    process.exit(1);
  }

  const devUsers = parseDevUsers(env[DEV_USERS_VAR]);
  if (devUsers.length === 0) {
    console.error(
      `❌ ${DEV_USERS_VAR} absent ou vide dans ${ENV_FILE}.\n` +
        "   Ajoute cette ligne à scripts_dev/.env.local (liste : docs/local/comptes-dev.md) :\n\n" +
        "   DEV_USERS=<email1>,<email2>,<email3>,<email4>\n",
    );
    process.exit(1);
  }

  const defaultPassword = env[DEV_PASSWORD_VAR];
  if (!defaultPassword) {
    console.error(
      `❌ ${DEV_PASSWORD_VAR} absent ou vide dans ${ENV_FILE}.\n` +
        "   Ajoute cette ligne à scripts_dev/.env.local :\n\n" +
        "   DEV_DEFAULT_PASSWORD=<mot-de-passe-dev>\n",
    );
    process.exit(1);
  }

  console.log("🔗 Connecting to PocketBase...");
  try {
    await pbAuth(adminEmail, adminPassword);
    console.log(`   🔑 Authenticated as superuser\n`);
  } catch (err: any) {
    console.error(`❌ Auth failed: ${err.message}`);
    process.exit(1);
  }

  let failures = 0;
  for (const email of devUsers) {
    let user: any | null;
    try {
      user = await pbFindUserByEmail(email);
    } catch (err: any) {
      console.error(`   ❌ ${email}: ${err.message}`);
      failures++;
      continue;
    }

    if (!user) {
      console.error(`   ❌ ${email}: not found in users`);
      failures++;
      continue;
    }

    if (dryRun) {
      console.log(`   🧪 ${email} (users/${user.id}): password would be reset`);
      continue;
    }

    try {
      await pbSetPassword(user.id, defaultPassword);
      console.log(`   ✅ ${email} (users/${user.id}): password reset`);
    } catch (err: any) {
      console.error(`   ❌ ${email}: ${err.message}`);
      failures++;
    }
  }

  console.log(`\n${"=".repeat(60)}`);
  if (failures > 0) {
    console.error(`❌ ${failures} account(s) not reset.`);
    process.exit(1);
  }
  console.log(
    dryRun
      ? `✅ Dry run complete — ${devUsers.length} account(s) found.`
      : `✅ ${devUsers.length} dev password(s) reset to the default.`,
  );
}

if (import.meta.main) {
  main().catch((err) => {
    console.error("Fatal:", err);
    process.exit(1);
  });
}

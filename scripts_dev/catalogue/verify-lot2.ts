/**
 * verify-lot2.ts — Vérifications post-apply du lot 2 (lecture seule).
 * Usage : bun run scripts_dev/catalogue/verify-lot2.ts
 */
import { readFileSync } from "fs";
import { join } from "path";

const ENV_FILE = join(import.meta.dir, "../.env.local");
const env: Record<string, string> = {};
for (const line of readFileSync(ENV_FILE, "utf-8").split("\n")) {
  const t = line.trim();
  if (!t || t.startsWith("#")) continue;
  const i = t.indexOf("=");
  if (i > 0) env[t.slice(0, i).trim()] = t.slice(i + 1).trim();
}
const base =
  process.env.PB_URL_OVERRIDE || env.PB_URL || "http://127.0.0.1:8090";
const auth = await fetch(
  `${base}/api/collections/_superusers/auth-with-password`,
  {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      identity: env.PB_ADMIN_EMAIL,
      password: env.PB_ADMIN_PASSWORD,
    }),
  },
);
if (!auth.ok) {
  console.error("auth failed", await auth.text());
  process.exit(1);
}
const token = (await auth.json()).token;
const H = { Authorization: token };

const out: Record<string, unknown> = {};

// 1. Les 6 absorbées du lot 2 sont parties
const absorbed = ["8a5efa", "juv4ip", "abl0tz", "p200bb", "obd7fb", "turz3b"];
let gone = 0;
for (const r of absorbed) {
  const c = (await (
    await fetch(
      `${base}/api/collections/ingredients/records?filter=(ref='${r}')&perPage=1`,
      { headers: H },
    )
  ).json()) as { totalItems: number };
  if (c.totalItems === 0) gone++;
}
out.absorbedGone = `${gone}/${absorbed.length}`;

// 2. Tombstones ingredients au total (8 du lot 1/D02 + 6 = 14 attendues)
const tombs = (await (
  await fetch(
    `${base}/api/collections/deletions/records?filter=(targetCollection='ingredients')&fields=targetId&perPage=1`,
    { headers: H },
  )
).json()) as { totalItems: number };
out.tombstoneCount = tombs.totalItems;

// 3. Métadonnées des canoniques du lot 2 après apply
const checks: [string, string, string, boolean][] = [
  ["eouu0v", "Carotte", "legumes", true],
  ["fuhtcw", "Amande", "sec", false],
  ["rmgr7l", "Poudre d'amandes", "sec", false],
  ["77kyi3", "Cornichon", "legumes", false],
  ["5muly5", "Graines de nigelle", "sec", false],
  ["n3rggt", "Crème fouettée", "frais", true],
];
const canonMeta: Record<string, unknown> = {};
for (const [ref] of checks) {
  const c = (await (
    await fetch(
      `${base}/api/collections/ingredients/records?filter=(ref='${ref}')&fields=ref,name,type,pF,allergens`,
      { headers: H },
    )
  ).json()) as { items: Record<string, unknown>[] };
  canonMeta[ref] = c.items[0];
}
out.canonicalMeta = canonMeta;

// 4. Uniformité des noms sur les lignes de recettes
const wantedRefs = new Set(checks.map(([ref]) => ref));
const lineNames: Record<string, Set<string>> = {};
let page = 1;
let totalPages = 1;
while (page <= totalPages) {
  const res = (await (
    await fetch(
      `${base}/api/collections/recipes/records?perPage=200&page=${page}&fields=ingredients`,
      { headers: H },
    )
  ).json()) as { items: { ingredients: unknown }[]; totalPages: number };
  totalPages = res.totalPages;
  for (const r of res.items) {
    let v: unknown;
    try {
      v =
        typeof r.ingredients === "string"
          ? JSON.parse(r.ingredients)
          : r.ingredients;
    } catch {
      continue;
    }
    const items = Array.isArray(v) ? v : (v as { items?: unknown[] })?.items;
    if (!Array.isArray(items)) continue;
    for (const it of items) {
      if (it && typeof it === "object") {
        const ref = (it as Record<string, unknown>).ref;
        const name = (it as Record<string, unknown>).name;
        if (
          typeof ref === "string" &&
          typeof name === "string" &&
          wantedRefs.has(ref)
        ) {
          (lineNames[ref] ??= new Set()).add(name);
        }
      }
    }
  }
  page++;
}
out.lineNamesUniformity = Object.fromEntries(
  Object.entries(lineNames).map(([k, s]) => [k, [...s].join(" | ")]),
);

// 5. recipe_revisions (ne doit pas avoir bougé)
const revs = (await (
  await fetch(`${base}/api/collections/recipe_revisions/records?perPage=1`, {
    headers: H,
  })
).json()) as { totalItems: number };
out.recipeRevisionsTotal = revs.totalItems;

console.log(JSON.stringify(out, null, 1));

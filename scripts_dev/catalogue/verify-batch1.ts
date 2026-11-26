/**
 * verify-batch1.ts — Vérifications post-apply du lot 1 (lecture seule).
 * Usage : bun run scripts_dev/catalogue/verify-batch1.ts
 */
import { readFileSync, existsSync } from "fs";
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

// 1. Les 7 absorbées du lot sont parties
const absorbed = [
  "9uc01w",
  "rxvf6y",
  "i62a51",
  "dd3zbj",
  "ia5a5o",
  "h6bpv4",
  "82f9hx",
];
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

// 2. Tombstones ingredients au total
const tombs = (await (
  await fetch(
    `${base}/api/collections/deletions/records?filter=(targetCollection='ingredients')&fields=targetId&perPage=1`,
    { headers: H },
  )
).json()) as { totalItems: number };
out.tombstoneCount = tombs.totalItems;

// 3. Uniformité des noms sur les lignes de recettes des canoniques du lot
const canonChecks: [string, string][] = [
  ["gpeob7", "Lait de soja"],
  ["coa5dh", "Noix de coco râpée"],
  ["tgj6gy", "Tête d'ail"],
  ["hz46f4", "Chou chinois"],
  ["cl88ye", "Mélasse de grenade"],
  ["h1levi", "Pâte feuilletée"],
  ["k6zm70", "Crème fleurette"],
];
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
          canonChecks.some(([cr]) => cr === ref)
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

// 4. Métadonnées des canoniques après apply
const canonMeta: Record<string, unknown> = {};
for (const [ref] of canonChecks) {
  const c = (await (
    await fetch(
      `${base}/api/collections/ingredients/records?filter=(ref='${ref}')&fields=ref,name,type,pF,allergens`,
      { headers: H },
    )
  ).json()) as { items: Record<string, unknown>[] };
  canonMeta[ref] = c.items[0];
}
out.canonicalMeta = canonMeta;

// 5. recipe_revisions (ne doit pas avoir bougé)
const revs = (await (
  await fetch(`${base}/api/collections/recipe_revisions/records?perPage=1`, {
    headers: H,
  })
).json()) as { totalItems: number };
out.recipeRevisionsTotal = revs.totalItems;

console.log(JSON.stringify(out, null, 1));

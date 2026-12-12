/**
 * catalogue/amendment-report.ts — Rendu Markdown d'un plan d'amendements.
 *
 * Module pur : aucune I/O, aucun accès PocketBase. L'executeur
 * (`execute-amendments.ts`) lui passe le plan déjà calculé — états « avant »
 * compris — et le module le met en forme pour la revue humaine.
 *
 * Pourquoi un document plutôt que la console : une opération d'amendement se
 * juge sur quatre choses (quelle cible, quel avant → après, quel rayon, quelle
 * raison). En console, 92 ops × 4 lignes se lisent en défilant et ne
 * s'annottent pas ; le rapport se lit dans l'éditeur, se grep et se compare
 * d'un run à l'autre au même chemin. Le journal d'exécution, lui, vit dans
 * `catalogue/journal/` — ce sont deux artefacts distincts.
 */

export interface ReportRef {
  ref: string;
  /** Libellé de l'état d'avant ; vide si la ref n'existe plus en base
   *  (op déjà appliquée : rien à nommer, la ref suffit). */
  label: string;
}

/** Une écriture du plan, telle que produite par l'executeur. */
export interface ReportAction {
  kind: string;
  ref?: string;
  id: string;
  /** Libellé lisible de la cible (titre de recette) ; `id` sinon. */
  label?: string;
  patch?: unknown;
  before: unknown;
  detail: string;
}

/** Une opération du fichier d'amendements, résolue contre l'état catalogue. */
export interface ReportOp {
  id: string;
  type: string;
  status: string;
  reason?: string;
  evidence?: string;
  foundIn?: string;
  /** Refs d'origine : absorbées (merge), source (repoint), prédicat (ligne). */
  sources: ReportRef[];
  /** Ref canonique / cible / créée. `null` si introuvable au catalogue. */
  target: ReportRef | null;
  /** Précision d'affichage propre au type (règle, recette d'une ligne). */
  subtitle?: string;
  /** Résumé calculé par l'executeur, en plus des écritures. */
  notes: string[];
}

export interface ReportInput {
  target: string;
  mode: string;
  scope: string[];
  selectedCount: number;
  ignoredProposed: number;
  generatedAt: string;
  ops: { op: ReportOp; actions: ReportAction[] }[];
  writesByKind: [string, number][];
  warnings: string[];
  divergences: string[];
  blocking: string[][];
  preexisting: string[][];
  fatals: string[];
}

export const GROUP_ORDER = [
  "merge",
  "rename",
  "fix",
  "rule",
  "repoint",
  "recipe-line",
  "recipe-lines",
  "delete",
  "add",
] as const;

export const GROUP_TITLES: Record<string, string> = {
  merge: "Fusions",
  rename: "Renommages",
  fix: "Corrections de métadonnées",
  rule: "Règles en masse",
  repoint: "Repoints de lignes de recette",
  "recipe-line": "Lignes de recette corrigées",
  "recipe-lines": "Lignes de recette remplacées",
  delete: "Suppressions sèches",
  add: "Créations",
};

export const FIELD_LABELS: Record<string, string> = {
  name: "libellé",
  type: "type",
  pF: "pF",
  pS: "pS",
  allergens: "allergènes",
};

const WRITE_LABELS: Record<string, string> = {
  "ingredient-create": "création",
  "ingredient-update": "mise à jour",
  "ingredient-delete": "suppression (tombstone)",
  "recipe-update": "recette réécrite",
  "nutrition-transfer": "nutrition transférée",
  "nutrition-delete": "nutrition supprimée",
  "prices-transfer": "prix transférés",
  "prices-delete": "prix supprimés",
  "product-update": "product repointé",
};

/** Écritures dont le `detail` est déjà une phrase complète : une ligne par
 *  objet, sans préfixe de nature (sinon « nutrition supprimée : nutrition …
 *  — suppression »). */
const DETAIL_KINDS = new Set([
  "nutrition-transfer",
  "nutrition-delete",
  "prices-transfer",
  "prices-delete",
  "product-update",
]);

/** Nombre d'objets listés avant de résumer le reste. */
const LIST_CAP = 10;

/** Rendu d'une valeur de champ, lisible et grep-able. */
export function formatValue(value: unknown): string {
  if (value === undefined) return "—";
  if (value === null) return "—";
  if (typeof value === "string") return value === "" ? '`""`' : `\`${value}\``;
  if (typeof value === "number" || typeof value === "boolean")
    return `\`${String(value)}\``;
  if (Array.isArray(value)) {
    const inner = value.map((v) =>
      typeof v === "string" ? v : JSON.stringify(v),
    );
    return inner.length === 0 ? "`[]`" : `\`[${inner.join(", ")}]\``;
  }
  return `\`${JSON.stringify(value)}\``;
}

export interface FieldDelta {
  subject: string;
  field: string;
  /** Déjà mis en forme (« `false` », ou « (absent) » pour une création). */
  before: string;
  after: string;
}

/**
 * Avant → après par champ, pour les actions qui portent un `patch` de
 * métadonnées. Les créations n'ont pas d'état antérieur : leur avant est
 * « (absent) ». Un couple identique est omis (aucun intérêt de revue).
 */
export function deltas(actions: ReportAction[]): FieldDelta[] {
  const out: FieldDelta[] = [];
  for (const action of actions) {
    if (
      action.kind !== "ingredient-update" &&
      action.kind !== "ingredient-create"
    )
      continue;
    const patch = (action.patch ?? {}) as Record<string, unknown>;
    const before = (action.before ?? {}) as Record<string, unknown>;
    for (const field of Object.keys(patch)) {
      const previous =
        action.kind === "ingredient-create"
          ? "(absent)"
          : formatValue(before[field]);
      const next = formatValue(patch[field]);
      if (previous === next) continue;
      out.push({
        subject: action.ref ?? action.id,
        field,
        before: previous,
        after: next,
      });
    }
  }
  return out;
}

function capList(items: string[]): string {
  if (items.length <= LIST_CAP) return items.join(", ");
  const rest = items.length - LIST_CAP;
  return `${items.slice(0, LIST_CAP).join(", ")} … +${rest} autre(s)`;
}

/** Libellé d'un objet touché par une écriture. */
function actionSubject(action: ReportAction): string {
  const before = (action.before ?? {}) as Record<string, unknown>;
  if (action.kind === "ingredient-delete" && typeof before.name === "string")
    return `\`${action.ref ?? action.id}\` « ${before.name} »`;
  if (
    action.kind === "ingredient-update" ||
    action.kind === "ingredient-create"
  )
    return `\`${action.ref ?? action.id}\``;
  if (action.kind === "recipe-update")
    return `\`${action.label ?? action.id}\``;
  return action.detail;
}

/** Regroupe les écritures par nature, dans l'ordre d'apparition. */
export function writesByNature(
  actions: ReportAction[],
): { kind: string; label: string; subjects: string[] }[] {
  const order: string[] = [];
  const byKind = new Map<string, string[]>();
  for (const action of actions) {
    if (!byKind.has(action.kind)) {
      byKind.set(action.kind, []);
      order.push(action.kind);
    }
    byKind.get(action.kind)!.push(actionSubject(action));
  }
  return order.map((kind) => ({
    kind,
    label: WRITE_LABELS[kind] ?? kind,
    subjects: byKind.get(kind)!,
  }));
}

function refLabel(ref: ReportRef): string {
  return ref.label ? `\`${ref.ref}\` « ${ref.label} »` : `\`${ref.ref}\``;
}

function titleOf(op: ReportOp): string {
  const target = op.target ? refLabel(op.target) : null;
  const sources = op.sources.map(refLabel);
  switch (op.type) {
    case "merge":
      return `${sources.join(" + ") || "(absorbée inconnue)"} → ${target ?? "(canonique introuvable)"}`;
    case "repoint":
      return `${sources[0] ?? "(source inconnue)"} → ${target ?? "(cible introuvable)"}`;
    case "add":
      return `création ${target ?? `\`${op.sources[0]?.ref ?? "?"}\``}`;
    case "rule":
      return `règle ${op.subtitle ?? op.type}`;
    case "recipe-line":
      return op.subtitle ?? "ligne de recette";
    default:
      return target ?? sources[0] ?? op.type;
  }
}

function renderOpBlock(op: ReportOp, actions: ReportAction[]): string[] {
  const lines: string[] = [`### ${op.id} · ${titleOf(op)}`, ""];

  const refs: string[] = [];

  const changes = deltas(actions);
  const changeLines = changes.map(
    (d) =>
      `  - \`${d.subject}\` · ${FIELD_LABELS[d.field] ?? d.field} : ${d.before} → ${d.after}`,
  );

  const writes = writesByNature(actions);
  const writeLines: string[] = [];
  for (const w of writes) {
    if (DETAIL_KINDS.has(w.kind)) {
      for (const subject of w.subjects) writeLines.push(`  - ${subject}`);
      continue;
    }
    writeLines.push(
      `  - ${w.label} × ${w.subjects.length} : ${capList(w.subjects)}`,
    );
  }

  if (actions.length === 0) {
    refs.push(
      `- **État** : aucune écriture — ${op.notes.join(" · ") || "déjà aligné"}`,
    );
  } else {
    if (changeLines.length > 0)
      refs.push(`- **Métadonnées** :`, ...changeLines);
    refs.push(`- **Écritures** :`, ...writeLines);
  }

  if (op.reason) refs.push(`- **Raison** : ${op.reason}`);
  if (op.evidence) refs.push(`- **Preuve** : ${op.evidence}`);
  if (op.foundIn) refs.push(`- **Origine** : ${op.foundIn}`);
  if (actions.length > 0 && op.notes.length > 0)
    refs.push(`- **Résumé** : ${op.notes.join(" · ")}`);

  lines.push(...refs, "");
  return lines;
}

function renderWarningAnnex(warnings: string[]): string[] {
  if (warnings.length === 0) return [];
  const groups = new Map<string, string[]>();
  for (const warning of warnings) {
    const match = /^op (\S+) : (.*)$/.exec(warning);
    const key = match ? `\`${match[1]}\`` : "Hors opération";
    const message = match ? match[2] : warning;
    groups.set(key, [...(groups.get(key) ?? []), message]);
  }
  const lines = [`## Avertissements (${warnings.length})`, ""];
  for (const [key, messages] of groups) {
    lines.push(`- ${key}`);
    for (const message of messages) lines.push(`  - ${message}`);
  }
  lines.push("");
  return lines;
}

function renderListAnnex(title: string, items: string[]): string[] {
  if (items.length === 0) return [];
  return [`## ${title}`, "", ...items.map((i) => `- ${i}`), ""];
}

/** Rend le rapport complet. */
export function buildAmendmentReport(input: ReportInput): string {
  const withWrites = input.ops.filter((o) => o.actions.length > 0).length;
  const total = input.writesByKind.reduce((sum, [, n]) => sum + n, 0);

  const lines: string[] = [
    `# Revue des amendements catalogue — ${input.mode}`,
    "",
    `- Source : \`scripts_dev/nutrition/catalogue-amendments.json\``,
    `- Cible : \`${input.target}\``,
    `- Périmètre : ${input.scope.length > 0 ? input.scope.map((s) => `\`${s}\``).join(" · ") : "events en cours et à venir"}`,
    `- Généré le : ${input.generatedAt}`,
    `- Mode : ${input.mode === "apply" ? "écriture (rapport du plan appliqué)" : "`dry-run` — aucune écriture"}`,
    `- Opérations : ${input.selectedCount} sélectionnée(s), ${withWrites} avec écritures` +
      (input.ignoredProposed > 0
        ? ` — ${input.ignoredProposed} \`proposed\` ignorée(s)`
        : ""),
    `- Écritures : ${total}` +
      (input.writesByKind.length > 0
        ? ` (${input.writesByKind.map(([k, n]) => `${k} ${n}`).join(", ")})`
        : ""),
    "",
    "Légende : `pF` = à conserver au frais · `pS` = surgelé · « tombstone » = enregistrement supprimé dont la trace reste pour la synchronisation des clients.",
    "",
  ];

  const types = [...GROUP_ORDER];
  for (const { op } of input.ops)
    if (!types.includes(op.type as (typeof GROUP_ORDER)[number]))
      types.push(op.type as (typeof GROUP_ORDER)[number]);

  const rows: string[] = [
    "## Vue d'ensemble",
    "",
    "| Nature | Opérations | Avec écritures | Déjà alignées |",
    "| --- | ---: | ---: | ---: |",
  ];
  for (const type of types) {
    const group = input.ops.filter((o) => o.op.type === type);
    if (group.length === 0) continue;
    const writes = group.filter((o) => o.actions.length > 0).length;
    rows.push(
      `| ${GROUP_TITLES[type] ?? type} (\`${type}\`) | ${group.length} | ${writes} | ${group.length - writes} |`,
    );
  }
  rows.push("");
  lines.push(...rows);

  for (const type of types) {
    const group = input.ops.filter((o) => o.op.type === type);
    if (group.length === 0) continue;
    const withActions = group.filter((o) => o.actions.length > 0);
    const withoutActions = group.filter((o) => o.actions.length === 0);
    if (withActions.length === 0 && withoutActions.length === 0) continue;
    lines.push(
      `## ${GROUP_TITLES[type] ?? type} (\`${type}\`) — ${group.length}`,
      "",
    );
    for (const { op, actions } of withActions)
      lines.push(...renderOpBlock(op, actions));
    if (withoutActions.length > 0) {
      lines.push(`### Sans écriture (${withoutActions.length})`, "");
      for (const { op } of withoutActions) {
        const reason = op.reason ?? "";
        lines.push(
          `- ${op.id} · ${titleOf(op)}${reason ? ` — ${reason}` : ""} — **déjà aligné**`,
        );
      }
      lines.push("");
    }
  }

  lines.push(...renderWarningAnnex(input.warnings));
  lines.push(
    ...renderListAnnex(
      "Divergences — décision requise, aucune écriture automatique",
      input.divergences,
    ),
  );
  lines.push(
    ...renderListAnnex(
      "Doublons de nom normalisé préexistants (backlog des canoniques)",
      input.preexisting.map((g) => g.join(" ⚡ ")),
    ),
  );
  lines.push(
    ...renderListAnnex(
      "Garde anti-collision — apply refusé",
      input.blocking.map((g) => g.join(" ⚡ ")),
    ),
  );
  lines.push(
    ...renderListAnnex("Erreurs fatales du plan — apply refusé", input.fatals),
  );

  return (
    lines
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trimEnd() + "\n"
  );
}

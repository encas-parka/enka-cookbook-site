---
title: Write JSVM Migrations as pb_migrations/*.js Files
impact: HIGH
impactDescription: JSVM migrations look different from Go ones; missing the timestamp prefix or the down-callback silently breaks replay
tags: jsvm, migrations, pb_migrations, schema, extending
---

## Write JSVM Migrations as pb_migrations/*.js Files

JSVM migrations live in `pb_migrations/` next to the executable. Unlike Go migrations (which use `init()` + `m.Register(...)` inside a package imported from `main.go`), JSVM migrations are **auto-discovered by filename** and call the global `migrate()` function with an `up` callback and an optional `down` callback. `--automigrate` is on by default in v0.36+, so admin-UI changes generate these files for you; you also write them by hand for data migrations, seed data, and index changes that the UI can't express.

**Incorrect (wrong filename format, missing down, raw SQL without cache invalidation):**

```javascript
// pb_migrations/add_audit.js   ❌ missing <unix>_ prefix - never runs
migrate((app) => {
  // ❌ Raw ALTER TABLE leaves PocketBase's internal collection cache stale
  app
    .db()
    .newQuery("ALTER TABLE posts ADD COLUMN summary TEXT DEFAULT ''")
    .execute();
});
// ❌ No down callback - `migrate down` cannot revert this in dev
```

**Correct (timestamped filename, collection API, both up and down):**

```javascript
// pb_migrations/1712500000_add_audit_collection.js
/// <reference path="../pb_data/types.d.ts" />

migrate(
  // UP - runs on `serve` / `migrate up`
  (app) => {
    // Resolve collection IDs at runtime (don't hardcode collection IDs)
    const users = app.findCollectionByNameOrId("users");

    const collection = new Collection({
      type: "base",
      name: "audit",
      fields: [
        { name: "action", type: "text", required: true },
        {
          name: "actor",
          type: "relation",
          collectionId: users.id,
          cascadeDelete: false,
        },
        { name: "meta", type: "json" },
        { name: "created", type: "autodate", onCreate: true },
      ],
      indexes: [
        "CREATE INDEX idx_audit_actor ON audit (actor)",
        "CREATE INDEX idx_audit_created ON audit (created)",
      ],
    });
    app.save(collection);
  },
  // DOWN - runs on `migrate down N`
  (app) => {
    const collection = app.findCollectionByNameOrId("audit");
    app.delete(collection);
  },
);
```

**Seed data migration (common pattern):**

```javascript
// pb_migrations/1712500100_seed_default_tags.js
/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const tags = app.findCollectionByNameOrId("tags");
    for (const name of ["urgent", "bug", "feature", "docs"]) {
      const r = new Record(tags);
      r.set("name", name);
      app.save(r); // `app` here is the transactional app - all or nothing
    }
  },
  (app) => {
    const tags = app.findCollectionByNameOrId("tags");
    for (const name of ["urgent", "bug", "feature", "docs"]) {
      const r = app.findFirstRecordByFilter("tags", "name = {:name}", { name });
      if (r) app.delete(r);
    }
  },
);
```

**CLI commands (same as Go migrations):**

```bash
./pocketbase migrate create "add_audit_collection"  # templated blank file
./pocketbase migrate collections                     # snapshot current collections
./pocketbase migrate up                              # apply pending (then restart serve)
./pocketbase migrate down 1                          # revert last (then restart serve)
./pocketbase migrate history-sync                    # reconcile _migrations table
```

**Rules:**

- **Filename format**: `<unix_timestamp>_<description>.js`. The timestamp sets ordering. Never renumber a committed file. Each file should contain a single `migrate(upFn, downFn)` call (`downFn` is optional).
- **The `app` argument is transactional**: every migration runs inside its own transaction. Throw to roll back. Do not capture `$app` from the outer scope - use the `app` parameter so the work participates in the tx.
- **Use the collection API** (`new Collection`, `app.save(collection)`), not raw `ALTER TABLE`. Raw SQL leaves PocketBase's in-memory schema cache stale until the next restart.
- **Pass plain field config objects** (as in the official example) to `new Collection({ fields: [...] })`. Dated measurement (PocketBase 0.41.1, JSVM): passing `Field` class instances in `fields` silently dropped the field columns in the saved schema.
- **Always write the down callback** in development. In production, down migrations are rare but the callback is what makes `migrate down 1` work during emergency rollbacks.
- **Keep each migration self-contained** - goja does not implement ESM `import`/`export`, and at migration time the `pb_hooks` loader has not necessarily run.
- **Restart `serve` after manual `migrate up` / `migrate down`** so the cached collections state is refreshed; new migrations are applied automatically on next `serve`.
- **Commit `pb_migrations/` to version control**. Never commit `pb_data/`.
- **Go vs JS migrations**: the prebuilt executable uses JS migrations in `pb_migrations/` (`--automigrate` is on by default); Go-extended apps register `migratecmd.MustRegister(...)` and default to Go files in `migrations/` (to use JS migrations in a Go app you need the JSVM plugin). Pick one convention per project and don't mix both migration sets.

Reference: [Extend with JavaScript — Migrations](https://pocketbase.io/docs/js-migrations/) · [Extend with Go — Migrations](https://pocketbase.io/docs/go-migrations/)

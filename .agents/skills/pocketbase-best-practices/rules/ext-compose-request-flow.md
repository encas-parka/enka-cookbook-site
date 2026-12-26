---
title: Compose Hooks, Transactions, Routing, and Enrich in One Request Flow
impact: HIGH
impactDescription: Individual rules are atomic; this composite example shows which app instance applies at each layer and how errors propagate
tags: extending, composition, transactions, hooks, enrich, routing, mental-model
patternExempt: true
---

## Compose Hooks, Transactions, Routing, and Enrich in One Request Flow

The atomic rules (`ext-hooks-chain`, `ext-transactions`, `ext-routing-custom`, `ext-hooks-record-vs-request`, `ext-filter-binding-server`) each teach a single trap. Real extending code touches **all of them in the same handler**. This rule walks through one complete request flow and annotates **which app instance is active at each layer** — the single most common source of extending bugs is reaching for the wrong one.

### The flow

`POST /api/myapp/posts` that: authenticates the caller, validates uniqueness with a bound filter, creates the post **and its audit row in one transaction**, triggers post-commit side effects from `OnRecordAfterCreateSuccess`, and enriches the response (including the realtime broadcast) with `OnRecordEnrich`.

```
HTTP request
 │
 ▼
[group middleware]  apis.RequireAuth("users")          ◄── e.Auth is set after this
 │
 ▼
[route handler]     e.App.RunInTransaction(func(txApp) {
 │                    // ⚠️ inside the block, use ONLY txApp, never e.App or outer `app`
 │                    txApp.FindFirstRecordByFilter(...) // bound {:slug}
 │                    txApp.Save(post)                     // fires OnRecord*Create / *Request (pre)
 │                    txApp.Save(audit)                    // same tx → rolls back together
 │                    return nil // commit
 │                  })
 │                        │
 │                        ▼  (after commit)
 │                  OnRecordAfterCreateSuccess hook      ◄── delayed until AFTER commit
 │                  e.App is the parent (outer) app;    │    error cannot roll back the tx
 │                  use for notifications/webhooks only │
 ▼
[enrich pass]       apis.EnrichRecord(e, created)       ◄── explicit call in custom routes
 │                   (built-in record APIs + realtime do this automatically)
 │                   OnRecordEnrich fires for realtime SSE too
 ▼
[response serialization] e.JSON(200, created)
```

### The code

```go
app.OnServe().BindFunc(func(se *core.ServeEvent) error {
    g := se.Router.Group("/api/myapp")
    g.Bind(apis.RequireAuth("users"))

    g.POST("/posts", func(e *core.RequestEvent) error {
        // ── Layer 1: route handler ────────────────────────────────────────
        // e.App is the top-level app. e.Auth is populated by RequireAuth.
        body := struct {
            Slug  string `json:"slug"`
            Title string `json:"title"`
        }{}
        if err := e.BindBody(&body); err != nil {
            return e.BadRequestError("invalid body", err)
        }

        var created *core.Record

        // ── Layer 2: transaction ──────────────────────────────────────────
        txErr := e.App.RunInTransaction(func(txApp core.App) error {
            // ⚠️ From here until the closure returns, every DB call MUST go
            //    through txApp. Calling e.App or the outer `app` can deadlock
            //    on the writer lock.

            // Bound filter - see ext-filter-binding-server
            existing, _ := txApp.FindFirstRecordByFilter(
                "posts",
                "slug = {:slug}",
                dbx.Params{"slug": body.Slug},
            )
            if existing != nil {
                return apis.NewBadRequestError("slug already taken", nil)
            }

            col, err := txApp.FindCollectionByNameOrId("posts")
            if err != nil {
                return err
            }
            post := core.NewRecord(col)
            post.Set("slug", body.Slug)
            post.Set("title", body.Title)
            post.Set("author", e.Auth.Id)
            if err := txApp.Save(post); err != nil {
                return err
            }

            // Atomic audit: written in the SAME transaction through txApp.
            // (OnRecordAfterCreateSuccess would run only after commit and
            // could not roll this back.)
            auditCol, err := txApp.FindCollectionByNameOrId("audit")
            if err != nil {
                return err
            }
            audit := core.NewRecord(auditCol)
            audit.Set("action", "post.create")
            audit.Set("record", post.Id)
            audit.Set("actor", e.Auth.Id)
            if err := txApp.Save(audit); err != nil {
                return err // rolls back both post and audit
            }

            created = post
            return nil // commit
        })
        if txErr != nil {
            return txErr // framework maps it to a proper HTTP error
        }

        // ── Layer 3: enrich + response ────────────────────────────────────
        // Plain e.JSON does NOT trigger OnRecordEnrich by itself: call
        // apis.EnrichRecord(e, record) for custom routes. The realtime SSE
        // broadcast happens automatically after commit through the built-in
        // model after-success hooks (enrich runs there too).
        if err := apis.EnrichRecord(e, created); err != nil {
            return err
        }
        return e.JSON(http.StatusOK, created)
    })

    return se.Next()
})

// ── Layer 4: post-commit hooks ──────────────────────────────────────────
// Registered once at startup, NOT inside the route handler.

// Pre-save hook (runs INSIDE the transaction; e.App is txApp). Returning an
// error rolls back the parent Save. Use it to enforce invariants:
app.OnRecordCreate("posts").BindFunc(func(e *core.RecordEvent) error {
    // e.App here is the transactional app when the Save runs in a tx
    return e.Next()
})

// Post-commit hook: when the parent Save was inside RunInTransaction this
// hook is delayed until AFTER commit and receives the parent app. Its errors
// do NOT roll back the transaction - use it for side effects, and handle errors:
app.OnRecordAfterCreateSuccess("posts").BindFunc(func(e *core.RecordEvent) error {
    e.App.Logger().Info("post created", "id", e.Record.Id)
    // send webhook/email here, log failures instead of returning them
    return e.Next() // REQUIRED - see ext-hooks-chain
})

app.OnRecordEnrich("posts").BindFunc(func(e *core.RecordEnrichEvent) error {
    // Runs for built-in record APIs (list/view/create/update/delete),
    // realtime SSE serialization, and explicit apis.EnrichRecord calls.
    e.Record.Hide("internalNotes")

    if e.RequestInfo != nil && e.RequestInfo.Auth != nil {
        e.Record.WithCustomData(true)
        e.Record.Set("isMine", e.Record.GetString("author") == e.RequestInfo.Auth.Id)
    }
    return e.Next()
})
```

### The cheat sheet: "which app am I holding?"

| Where you are                                                        | Use                       | Why                                                                                     |
| -------------------------------------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------- |
| Top of a route handler (`func(e *core.RequestEvent)`)                | `e.App`                   | Framework's top-level app; same object the server started with                          |
| Inside `RunInTransaction(func(txApp) { ... })`                       | `txApp` **only**          | Capturing the outer app can deadlock on the SQLite writer lock                          |
| Inside a pre-save/execute/validate hook fired from a tx `Save`       | `e.App`                   | The framework rebound `e.App` to `txApp`                                                |
| Inside `OnRecordAfter*Success` / `*Error` fired from a tx `Save`     | `e.App`                   | Hook is delayed until after commit/rollback and `e.App` is the parent app               |
| Inside `OnRecordEnrich`                                              | `e.App`                   | Runs during response/enrich pass, **after** the tx has committed                        |
| Inside an `app.Cron()` callback                                      | captured `app` / `se.App` | Cron has no per-run scoped app; wrap in `RunInTransaction` if you need atomicity        |
| Inside a migration function                                          | the `app` argument        | `m.Register(func(app core.App) error { ... })` — already transactional                  |

### Error propagation in the chain

- `return err` inside `RunInTransaction` → **rolls back everything** written through `txApp` (including rows written by pre-save hooks using `e.App`).
- `return err` from a pre-save/execute hook handler → propagates back through `Save` → rolls back the enclosing transaction.
- `return err` from an `OnRecordAfter*Success` hook → the parent transaction is **already committed**; the error is joined into `RunInTransaction`'s return value but nothing is rolled back. Log/handle side-effect failures explicitly.
- **Not** calling `e.Next()` in a hook → the chain is broken **silently**. Downstream handlers and framework post-save work are skipped but no error is reported.
- A panic inside a route/tx is recovered by PocketBase → 500 response (and an uncommitted tx rolls back).
- A panic inside a cron callback is recovered and logged (v0.39.1+) — it does **not** take down the process.

### When NOT to compose this much

This example is realistic but also the ceiling of what should live in a single handler. If you find yourself stacking six concerns in one route, split the logic into a service function that takes `txApp` as a parameter and is called by the route. The same function is then reusable from cron jobs, migrations, and tests.

Reference: cross-references `ext-hooks-chain.md`, `ext-transactions.md`, `ext-routing-custom.md`, `ext-hooks-record-vs-request.md`, `ext-filter-binding-server.md`.

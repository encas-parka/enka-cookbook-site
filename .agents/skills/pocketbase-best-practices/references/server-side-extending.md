# Server-Side Extending

**Impact: HIGH**

Extending PocketBase with Go or embedded JavaScript (JSVM) — event hooks, custom routes, transactions, cron jobs, filesystem, migrations, and safe server-side filter binding.

---

Each rule below is a standalone file in `rules/` (title, impact, incorrect/correct example, and official `Reference:` links). Load only the rule files for the branches you need.

- **[Compose Hooks, Transactions, Routing, and Enrich in One Request Flow](../rules/ext-compose-request-flow.md)** — *HIGH* — Individual rules are atomic; this composite example shows which app instance applies at each layer and how errors propagate
- **[Schedule Recurring Jobs with the Builtin Cron Scheduler](../rules/ext-cron-jobs.md)** — *MEDIUM* — Avoids external schedulers and correctly integrates background tasks with the PocketBase lifecycle
- **[Always Close the Filesystem Handle Returned by NewFilesystem](../rules/ext-filesystem.md)** — *HIGH* — Leaked filesystem clients keep S3 connections and file descriptors open until the process exits
- **[Bind User Input in Server-Side Filters with {:placeholder} Params](../rules/ext-filter-binding-server.md)** — *CRITICAL* — String-concatenating user input into filter expressions is a direct injection vulnerability
- **[Use DBConnect Only When You Need a Custom SQLite Driver](../rules/ext-go-custom-sqlite.md)** — *MEDIUM* — Incorrect driver setup breaks both data.db and auxiliary.db, or introduces unnecessary CGO
- **[Version Your Schema with Go Migrations](../rules/ext-go-migrations.md)** — *HIGH* — Guarantees repeatable, transactional schema evolution and eliminates manual dashboard changes in production
- **[Set Up a Go-Extended PocketBase Application](../rules/ext-go-setup.md)** — *HIGH* — Foundation for all custom Go business logic, hooks, and routing
- **[Always Call e.Next() and Use e.App Inside Hook Handlers](../rules/ext-hooks-chain.md)** — *CRITICAL* — Forgetting e.Next() silently breaks the execution chain; reusing parent-scope app causes deadlocks
- **[Pick the Right Record Hook - Model vs Request vs Enrich](../rules/ext-hooks-record-vs-request.md)** — *HIGH* — Wrong hook = missing request context, double-fired logic, or leaked fields in realtime events
- **[Write JSVM Migrations as pb_migrations/*.js Files](../rules/ext-js-migrations.md)** — *HIGH* — JSVM migrations look different from Go ones; missing the timestamp prefix or the down-callback silently breaks replay
- **[Set Up JSVM (pb_hooks) for Server-Side JavaScript](../rules/ext-js-setup.md)** — *HIGH* — Correct setup unlocks hot-reload, type-completion, and the full JSVM API
- **[Load Shared Code with CommonJS require() in pb_hooks](../rules/ext-jsvm-modules.md)** — *MEDIUM* — Correct module usage prevents require() failures, race conditions, and ESM import errors
- **[Avoid Capturing Variables Outside JSVM Handler Scope](../rules/ext-jsvm-scope.md)** — *HIGH* — Variables defined outside a handler are undefined at runtime due to handler serialization
- **[Send Email via app.NewMailClient, Never the Default example.com Sender](../rules/ext-mailer.md)** — *HIGH* — Default sender is no-reply@example.com; shipping it bounces every email and damages your SMTP reputation
- **[Register Custom Routes Safely with Built-in Middlewares](../rules/ext-routing-custom.md)** — *HIGH* — Protects custom endpoints with auth, avoids /api path collisions, inherits rate limiting
- **[Read Settings via app.Settings(), Encrypt at Rest with an Env Key](../rules/ext-settings.md)** — *HIGH* — Hardcoded secrets and unencrypted settings storage are a common source of credential leaks
- **[Test Hooks and Routes with tests.NewTestApp and ApiScenario instead of Curl](../rules/ext-testing.md)** — *HIGH* — Without the tests package you cannot exercise hooks, middleware, and transactions in isolation
- **[Use RunInTransaction with the Scoped txApp, Never the Outer App](../rules/ext-transactions.md)** — *CRITICAL* — Mixing scoped and outer app inside a transaction silently deadlocks or writes outside the tx

---

Entry point: [SKILL.md](../SKILL.md). Official documentation: https://pocketbase.io/docs/ (v0.43.3) · repository/releases: https://ganigeorgiev.com/pocketbase/pocketbase/releases

---
title: Set Up a Go-Extended PocketBase Application
impact: HIGH
impactDescription: Foundation for all custom Go business logic, hooks, and routing
tags: go, extending, setup, main, bootstrap
---

## Set Up a Go-Extended PocketBase Application

When extending PocketBase as a Go framework (v0.36+), the entry point is a small `main.go` that creates the app, registers hooks on `OnServe()`, and calls `app.Start()`. Avoid reaching for a global `app` variable inside hook handlers - use `e.App` instead so code works inside transactions.

**Incorrect (global app reuse, no OnServe hook, bare http.Handler):**

```go
package main

import (
    "log"
    "net/http"

    "ganigeorgiev.com/pocketbase/pocketbase"
)

var app = pocketbase.New() // global reference used inside handlers

func main() {
    // Routes registered directly via net/http - bypasses PocketBase's router,
    // middleware chain, auth, rate limiter and body limit
    http.HandleFunc("/hello", func(w http.ResponseWriter, r *http.Request) {
        w.Write([]byte("hello"))
    })

    if err := app.Start(); err != nil {
        log.Fatal(err)
    }
}
```

**Correct (register routes inside `OnServe`, use `e.App` in handlers):**

```go
package main

import (
    "log"
    "net/http"
    "os"

    "ganigeorgiev.com/pocketbase/pocketbase"
    "ganigeorgiev.com/pocketbase/pocketbase/apis"
    "ganigeorgiev.com/pocketbase/pocketbase/core"
)

func main() {
    app := pocketbase.New()

    app.OnServe().BindFunc(func(se *core.ServeEvent) error {
        // Serve static assets from ./pb_public (if present)
        se.Router.GET("/{path...}", apis.Static(os.DirFS("./pb_public"), false))

        // Custom API route - namespaced under /api/{yourapp}/ to avoid
        // colliding with built-in /api/collections, /api/realtime, etc.
        se.Router.GET("/api/myapp/hello/{name}", func(e *core.RequestEvent) error {
            return e.JSON(http.StatusOK, map[string]string{
                "message": "hello " + e.Request.PathValue("name"),
            })
        }).Bind(apis.RequireAuth())

        return se.Next()
    })

    if err := app.Start(); err != nil {
        log.Fatal(err)
    }
}
```

**Project bootstrap:**

```bash
go mod init myapp
go mod tidy
go run . serve           # development
go build && ./myapp serve  # production (statically linked binary)
```

**Key details:**

- **Module path changed in v0.41.0**: the Go module moved from `ganigeorgiev.com/pocketbase/pocketbase` to `ganigeorgiev.com/pocketbase/pocketbase`. Use the new import path for v0.41+ (`require ganigeorgiev.com/pocketbase/pocketbase v0.41.0` or later); old v0.40.x releases still live on GitHub with the old path. `github.com/pocketbase/dbx` is a separate module and stays on GitHub.
- Requires **Go 1.27.0+** (PocketBase v0.40.0 bumped the minimum; v0.36.7+ required 1.25.0; recent releases build with Go 1.27.4/1.27.5 for security fixes).
- **v0.40 upgrade caution:** PocketBase v0.40 migrated to Go's `encoding/json/v2`. Go 1.27 retrofitted `encoding/json` onto the v2 engine and it is not fully backward compatible — test your app locally before shipping a v0.40 upgrade to production.
- **v0.40 behavioral change:** console command errors and recovered panics now propagate to `app.Start()` and exit non-zero (previously exit 0). If you chain commands like `./pocketbase somecmd && next`, `next` no longer runs on failure — use `;` if you relied on the old behavior.
- **v0.43 breaking change (Go):** `app.*WithContext(ctx, ...)` methods were removed in favor of `app.WithContext(ctx).Save/Delete/...`; hook events no longer have a `.Context` field (use `e.App.Context()`). `app.Context()` / `app.WithContext(ctx)` also exist in JSVM with `new TimeoutContext(sec)`.
- PocketBase ships with the pure-Go `modernc.org/sqlite` driver - **no CGO required** by default.
- If you need FTS5, ICU, or a custom SQLite build, pass `DBConnect` in `pocketbase.NewWithConfig(...)` - it is called twice (once for `pb_data/data.db`, once for `pb_data/auxiliary.db`).
- Inside hooks, prefer `e.App` over a captured parent-scope `app` - the hook may run inside a transaction and the parent `app` could deadlock.

- **Headless builds (v0.37+):** if your embedded app never serves the admin dashboard, build with `go build -tags no_ui` to exclude the bundled UI (smaller binary).

Reference: [Extend with Go — Overview](https://pocketbase.io/docs/go-overview/) · [v0.41.0 release — Go module migration](https://ganigeorgiev.com/pocketbase/pocketbase/releases) · [v0.43.0 release — app context changes](https://ganigeorgiev.com/pocketbase/pocketbase/releases)

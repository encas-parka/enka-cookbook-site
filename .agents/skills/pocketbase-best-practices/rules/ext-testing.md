---
title: Test Hooks and Routes with tests.NewTestApp and ApiScenario instead of Curl
impact: HIGH
impactDescription: Without the tests package you cannot exercise hooks, middleware, and transactions in isolation
tags: testing, tests, NewTestApp, ApiScenario, go, extending
---

## Test Hooks and Routes with tests.NewTestApp and ApiScenario

PocketBase ships a `tests` package specifically for integration-testing Go extensions. `tests.NewTestApp(testDataDir)` builds a fully-wired `core.App` over a **temp copy** of your test data directory, so you can register hooks, fire requests through the real router, and assert on the resulting DB state without spinning up a real HTTP server or touching `pb_data/`. The `tests.ApiScenario` struct drives the router the same way a real HTTP client would, including middleware and transactions. Curl-based shell tests cannot do either of these things.

**Incorrect (hand-rolled HTTP client, shared dev DB, no hook reset):**

```go
// ❌ Hits the actual dev server - depends on side-effects from a previous run
func TestCreatePost(t *testing.T) {
    resp, _ := http.Post("http://localhost:8090/api/collections/posts/records",
        "application/json",
        strings.NewReader(`{"title":"hi"}`))
    if resp.StatusCode != 200 {
        t.Fatal("bad status")
    }
    // ❌ No DB assertion, no cleanup, no hook verification
}
```

**Correct (NewTestApp + ApiScenario + AfterTestFunc assertions):**

```go
// internal/app/posts_test.go
package app_test

import (
    "net/http"
    "strings"
    "testing"

    "ganigeorgiev.com/pocketbase/pocketbase/core"
    "ganigeorgiev.com/pocketbase/pocketbase/tests"

    "myapp/internal/hooks" // your hook registration
)

// testDataDir is a checked-in pb_data snapshot with your collections.
// Create it once with `./pocketbase --dir ./test_pb_data migrate up`
// and commit it to your test fixtures.
const testDataDir = "../../test_pb_data"

// authToken creates a short-lived test app to sign a token for an auth record.
func authToken(t *testing.T, collection, email string) string {
    t.Helper()
    app, err := tests.NewTestApp(testDataDir)
    if err != nil {
        t.Fatal(err)
    }
    defer app.Cleanup()

    record, err := app.FindAuthRecordByEmail(collection, email)
    if err != nil {
        t.Fatal(err)
    }
    token, err := record.NewAuthToken()
    if err != nil {
        t.Fatal(err)
    }
    return token
}

func TestCreatePostFiresAudit(t *testing.T) {
    scenario := tests.ApiScenario{
        Name:   "POST /api/collections/posts/records as verified user",
        Method: http.MethodPost,
        URL:    "/api/collections/posts/records",
        Body:   strings.NewReader(`{"title":"hello","slug":"hello"}`),
        Headers: map[string]string{
            "Authorization": authToken(t, "users", "alice@example.com"),
            "Content-Type":  "application/json",
        },
        ExpectedStatus: 200,
        ExpectedContent: []string{
            `"title":"hello"`,
            `"slug":"hello"`,
        },
        NotExpectedContent: []string{
            `"internalNotes"`, // the enrich hook should hide this
        },
        ExpectedEvents: map[string]int{
            "OnRecordCreateRequest":      1,
            "OnRecordAfterCreateSuccess": 1,
            "OnRecordEnrich":             1,
        },
        TestAppFactory: func(t testing.TB) *tests.TestApp {
            // Each scenario gets its own copy of testDataDir.
            app, err := tests.NewTestApp(testDataDir)
            if err != nil {
                t.Fatal(err)
            }
            // Register the hooks under test against this isolated app
            hooks.RegisterPostHooks(app)
            // scenario.Test() calls app.Cleanup() automatically unless
            // DisableTestAppCleanup is true (then you own cleanup).
            return app
        },
        AfterTestFunc: func(t testing.TB, app *tests.TestApp, res *http.Response) {
            // Assert side-effects in the DB using the SAME app instance
            audits, err := app.FindRecordsByFilter(
                "audit",
                "action = 'post.create'",
                "-created", 10, 0,
            )
            if err != nil {
                t.Fatal(err)
            }
            if len(audits) != 1 {
                t.Fatalf("expected 1 audit record, got %d", len(audits))
            }
        },
    }

    scenario.Test(t)
}
```

**Table-driven variant (authz matrix):**

```go
func TestPostsListAuthz(t *testing.T) {
    for _, tc := range []struct {
        name   string
        auth   string  // "", "users:alice", "users:bob", "_superusers:root"
        expect int
    }{
        {"guest gets public posts",       "",                200},
        {"authed gets own + public",      "users:alice",     200},
        {"superuser sees everything",     "_superusers:root",200},
    } {
        t.Run(tc.name, func(t *testing.T) {
            app, err := tests.NewTestApp(testDataDir)
            if err != nil {
                t.Fatal(err)
            }
            defer app.Cleanup()
            hooks.RegisterPostHooks(app)

            tests.ApiScenario{
                Method:                http.MethodGet,
                URL:                   "/api/collections/posts/records",
                ExpectedStatus:        tc.expect,
                Headers:               authHeaderFor(app, tc.auth),
                TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
                DisableTestAppCleanup: true, // cleanup is deferred above
            }.Test(t)
        })
    }
}
```

**Unit-testing a hook in isolation (no HTTP layer):**

```go
import "errors"

func TestPreSaveHookRollsBackOnFailure(t *testing.T) {
    app, err := tests.NewTestApp(testDataDir)
    if err != nil {
        t.Fatal(err)
    }
    defer app.Cleanup() // outside ApiScenario, the test owns cleanup

    // Pre-save hook (OnRecordCreate) runs inside the Save flow and returning
    // an error aborts/rolls back the write. OnRecordAfterCreateSuccess runs
    // AFTER commit and CANNOT roll back the parent record.
    app.OnRecordCreate("posts").BindFunc(func(e *core.RecordEvent) error {
        if e.Record.GetString("slug") == "rollback" {
            return errors.New("audit write failed")
        }
        return e.Next()
    })

    col, _ := app.FindCollectionByNameOrId("posts")
    post := core.NewRecord(col)
    post.Set("title", "should rollback")
    post.Set("slug", "rollback")

    if err := app.Save(post); err == nil {
        t.Fatal("expected Save to fail because the pre-save hook errored")
    }

    _, err = app.FindFirstRecordByFilter("posts", "slug = 'rollback'")
    if err == nil {
        t.Fatal("post should not exist after rollback")
    }
}
```

**Rules:**

- **Cleanup ownership**: when you call `tests.NewTestApp` yourself (unit tests), `defer app.Cleanup()`. When `ApiScenario.TestAppFactory` returns a `TestApp`, `scenario.Test(t)` calls `Cleanup()` automatically unless `DisableTestAppCleanup: true` — don't double-clean.
- **Use a checked-in `test_pb_data/` fixture** with the collections you need. Do not depend on the dev `pb_data/` - tests must be hermetic.
- **Register hooks against the test app**, not against a package-level `app` singleton. The test app is a fresh instance each time.
- **`ExpectedEvents`** asserts which hook events fired and how many times (e.g. request vs model hooks, cascade paths); a request hook that forgot `e.Next()` will not show downstream events.
- **`AfterTestFunc`** runs with the same app instance the scenario used, so you can query the DB to verify side-effects.
- **Parallelize with `t.Parallel()`** - create the `TestApp` inside `TestAppFactory` (each scenario/subtest gets its own copy); never share one app instance across parallel tests.
- **Tests run pure-Go SQLite** (`modernc.org/sqlite`) - no CGO, no extra setup, works on `go test ./...` out of the box.
- **For JSVM**, there is no equivalent scenario test harness documented - test pb_hooks by extracting logic into `require()`able modules and/or booting a test app with the JSVM plugin registered and exercising the router from Go.

> **v0.38.1+:** a system migration resaves all collections to normalize their `Collection.Indexes`. Run `go run main.go migrate up --dir="/path/to/test_pb_data"` once against your test data dir so the migration doesn't re-run inside every `tests.NewTestApp` call.

Reference: [Extend with Go — Testing](https://pocketbase.io/docs/go-testing/) · [tests package docs](https://pkg.go.dev/ganigeorgiev.com/pocketbase/pocketbase/tests)

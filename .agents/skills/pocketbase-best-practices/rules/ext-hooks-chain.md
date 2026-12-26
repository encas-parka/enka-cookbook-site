---
title: Always Call e.Next() and Use e.App Inside Hook Handlers
impact: CRITICAL
impactDescription: Forgetting e.Next() silently breaks the execution chain; reusing parent-scope app causes deadlocks
tags: hooks, events, extending, transactions, deadlock
---

## Always Call e.Next() and Use e.App Inside Hook Handlers

Every PocketBase event hook handler is part of an execution chain. If the handler does not call `e.Next()` (Go) or `e.next()` (JS), **the remaining handlers and the core framework action are skipped silently**. Also, hooks may run inside a DB transaction - any database call made through a captured parent-scope `app`/`$app` instead of the event's own `e.App`/`e.app` will deadlock against the transaction.

**Incorrect (missing `Next`, captured parent-scope app, global mutex):**

```go
var mu sync.Mutex // ❌ global lock invoked recursively by cascade hooks = deadlock
app := pocketbase.New()

app.OnRecordCreateExecute("articles").BindFunc(func(e *core.RecordEvent) error {
    mu.Lock()
    defer mu.Unlock()

    // ❌ uses outer `app`, not `e.App` - this hook runs inside the Save
    //    transaction, so the outer app can deadlock on the writer lock
    _, err := app.FindRecordById("audit", e.Record.Id)
    if err != nil {
        return err
    }
    return nil // ❌ forgot e.Next() - framework never persists the record
})
```

```javascript
// JSVM
onRecordCreateExecute((e) => {
  // ❌ no e.next() = downstream hooks and the record INSERT are skipped
  console.log("creating", e.record.id);
}, "articles");
```

**Correct (call Next, use `e.App`, attach an Id for later unbinding):**

```go
app := pocketbase.New()

app.OnRecordCreateExecute("articles").Bind(&hook.Handler[*core.RecordEvent]{
    Id:       "audit-article-create",
    Priority: 10, // higher = later; default 0 = order of registration
    Func: func(e *core.RecordEvent) error {
        if err := e.Next(); err != nil {
            return err
        }
        // Always use e.App - it is the transactional app when inside a tx
        audit := core.NewRecord(/* audit collection */)
        audit.Set("record", e.Record.Id)
        return e.App.Save(audit)
    },
})

// Later: app.OnRecordCreateExecute("articles").Unbind("audit-article-create")
```

```javascript
// JSVM - use e.app so the call participates in the active tx when there is one
onRecordCreateExecute((e) => {
  e.next(); // continue the chain (required; throws on error)

  const audit = new Record(e.app.findCollectionByNameOrId("audit"));
  audit.set("record", e.record.id);
  e.app.save(audit);
}, "articles");
```

**Rules of the execution chain:**

- `Bind(handler)` vs `BindFunc(func)`: `Bind` lets you set `Id` (for `Unbind`) and `Priority`; `BindFunc` auto-generates both (and returns the generated id).
- Priority defaults to `0` = order of source registration. Lower numbers run first (handlers are sorted ascending by priority, stable), and negative priorities run before built-ins.
- **Never hold a global mutex across `e.Next()`** - cascade-delete and nested saves can re-enter the same hook and deadlock.
- `e.App` is the app for the current operation: `txApp` inside pre-save/execute hooks called from a transaction; the **parent** app for `OnRecordAfter*Success`/`*Error`, which are delayed until after the transaction commits/rolls back (see ext-transactions).
- Since v0.41.0 every hook event has an `Extra` map field (JS: `e.extra`) to share arbitrary data between handlers (including non-record hooks).
- `Unbind(id)` removes a specific handler; `UnbindAll()` also removes **system handlers**, so only call it if you really mean to replace the default behavior.
- `Trigger(event, ...)` is almost never needed in user code.

Reference: [Go Event hooks](https://pocketbase.io/docs/go-event-hooks/) · [JS Event hooks](https://pocketbase.io/docs/js-event-hooks/) · [v0.41.0 release — Extra map](https://ganigeorgiev.com/pocketbase/pocketbase/releases)

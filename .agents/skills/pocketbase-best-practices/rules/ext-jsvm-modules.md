---
title: Load Shared Code with CommonJS require() in pb_hooks
impact: MEDIUM
impactDescription: Correct module usage prevents require() failures, race conditions, and ESM import errors
tags: jsvm, pb_hooks, modules, require, commonjs, esm, filesystem
---

## Load Shared Code with CommonJS require() in pb_hooks

PocketBase's JSVM exposes **only CommonJS** (`require()` via `goja_nodejs`). ES module `import`/`export` syntax is not implemented in goja and requires pre-bundling first. Modules use a shared registry — they are evaluated once and cached, so avoid mutable module-level state to prevent race conditions across concurrent requests. Module resolution searches the current working directory, `node_modules`, and parent `node_modules` directories (local filesystem paths also work).

**Incorrect (ESM imports, mutable shared state, Node.js APIs):**

```javascript
// ❌ ESM import syntax — not supported by goja
import { sendEmail } from "./utils.js";

// ❌ Node.js APIs don't exist in the JSVM sandbox
const fs = require("fs");
fs.writeFileSync("output.txt", "hello"); // ReferenceError

// ❌ Mutable module-level state is shared across concurrent requests
// pb_hooks/counter.js
let requestCount = 0;
module.exports = { increment: () => ++requestCount }; // race condition
```

**Correct (CommonJS require, stateless helpers, JSVM bindings for OS/file ops):**

```javascript
// pb_hooks/utils.js  — stateless helper module
module.exports = {
  formatDate: (d) => new Date(d).toISOString().slice(0, 10),
  validateEmail: (addr) => /^[^@]+@[^@]+\.[^@]+$/.test(addr),
};

// pb_hooks/main.pb.js
/// <reference path="../pb_data/types.d.ts" />

onRecordAfterCreateSuccess((e) => {
  const utils = require(`${__hooks}/utils.js`);
  const date = utils.formatDate(e.record.get("created"));
  console.log("Record created on:", date);
  e.next();
}, "posts");

// Use $os.* for file system operations (not Node.js fs)
routerAdd("GET", "/api/myapp/read-config", (e) => {
  const raw = $os.readFile(`${__hooks}/config.json`);
  const cfg = JSON.parse(raw);
  return e.json(200, { name: cfg.appName });
});

// Use $http.send() for synchronous outbound HTTP (not Node/browser fetch)
// Options: { url, method, body, headers, timeout } (timeout seconds, default 120).
// The call blocks and returns the entire response: { statusCode, headers, cookies, body, json }.
routerAdd(
  "POST",
  "/api/myapp/notify",
  (e) => {
    const res = $http.send({
      url: "https://example.com/hook",
      method: "POST",
      body: JSON.stringify({ ok: true }),
      headers: { "content-type": "application/json" },
      timeout: 10,
    });
    return e.json(200, { status: res.statusCode });
  },
  $apis.requireAuth(),
);
```

**Using third-party CJS packages:**

```javascript
// node_modules/ is searched automatically alongside __hooks.
// Install packages with npm next to the pb_hooks directory, then require by name.
onBootstrap((e) => {
  e.next();
  // Only CJS-compatible packages work without bundling
  const slugify = require("slugify");
  console.log(slugify("Hello World")); // "Hello-World"
});
```

**Using ESM-only packages (bundle to CJS first):**

```bash
# Bundle an ESM package to CJS with rollup before committing it to pb_hooks
npx rollup node_modules/some-esm-pkg/index.js \
  --file pb_hooks/vendor/some-esm-pkg.js \
  --format cjs
```

```javascript
onBootstrap((e) => {
  e.next();
  const pkg = require(`${__hooks}/vendor/some-esm-pkg.js`);
});
```

**Engine syntax and JSVM hosting limitations:**

- No `setTimeout` / `setInterval` — PocketBase exposes no event loop (host API, not an ECMAScript syntax limitation); use `cronAdd()` or the blocking `sleep(ms)` function instead.
- No Node.js APIs (`fs`, `Buffer`, `process`, etc.) — use `$os.*` and `$filesystem.*` JSVM bindings instead.
- No browser APIs (`fetch`, `window`, `localStorage`) — use `$http.send({ url, method, headers, body, timeout })` for outbound HTTP requests (blocking, returns the full response; no streamed responses or SSE support).
- Relative paths resolve from the process working directory (CWD), not `pb_hooks`; always build module paths with `__hooks` (`require(`${__hooks}/lib/utils.js`)`).
- **Language syntax (goja, `ECMAScript 5.1(+)`)**: ES6+ is broadly implemented — `const`/`let`, arrows, template literals, destructuring, spread/rest, classes, `Promise`, `Map`/`Set`, `Proxy`, generators, `async`/`await`, `?.`, `??`, `??=`, `Array.at`, `findLast`/`toSorted`, `Object.groupBy`, `Promise.withResolvers`, `Set.prototype.union`, Iterator Helpers (measured on PocketBase v0.41.1, which pins goja `6ace4dde0b29`; re-check on upgrade). Post-ES5.1 conformance is partial: no official single ES edition number is claimed, so don't assume a hard ES2020 ceiling. Not implemented: ESM, async generators/async iteration, `Atomics`, `SharedArrayBuffer`, `Temporal`, `WeakRef`, `FinalizationRegistry`, decorators, `Array.fromAsync`, several RegExp features.
- **JSVM hosting, not syntax**: handlers are non-async (a returned `Promise` is not awaited and logs a warning), serialized into isolated programs, and run in a pool of runtimes — see the CommonJS and scope rules.
- **Query timeouts (v0.43.0+)**: record queries default to ~30s (`--queryTimeout`). For a shorter/longer single query use `$app.withContext(new TimeoutContext(seconds))` (or `$app.withContext(ctx)`) and call `ctx.cancel()` in `finally`.
- The prebuilt PocketBase executable starts a **pool of 15 JS runtimes** by default; adjust with `--hooksPool=N` for high-concurrency workloads (more runtimes = more memory, better throughput).
- `nullString()`, `nullInt()`, `nullFloat()`, `nullBool()`, `nullArray()`, `nullObject()` helpers scan nullable DB columns safely (v0.35.0+).

Reference: [Extend with JavaScript — Overview](https://pocketbase.io/docs/js-overview/) · [JS — Sending HTTP requests](https://pocketbase.io/docs/js-sending-http-requests/) · [JS Record operations — Set max execution timeout](https://pocketbase.io/docs/js-records/#set-max-execution-timeout) · [JSVM `$http`](https://pocketbase.io/jsvm/modules/_http.html)

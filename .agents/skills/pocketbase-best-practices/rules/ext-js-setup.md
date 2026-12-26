---
title: Set Up JSVM (pb_hooks) for Server-Side JavaScript
impact: HIGH
impactDescription: Correct setup unlocks hot-reload, type-completion, and the full JSVM API
tags: jsvm, pb_hooks, extending, setup, typescript
---

## Set Up JSVM (pb_hooks) for Server-Side JavaScript

The prebuilt PocketBase executable embeds **goja**, a JavaScript engine described upstream as `ECMAScript 5.1(+)`: full ES5.1, most of ES6, and a growing set of later features (ES2017–ES2025 partial). PocketBase's overview still calls it an "ES5 engine", but that phrasing is outdated — the same page notes that most of ES6 is implemented and its own examples use `const`, arrows, `?.` and destructuring. Do not treat ES5 as a syntax ceiling; the real limits are the JSVM hosting constraints (`ext-jsvm-modules`, `ext-jsvm-scope`). Drop `*.pb.js` files into a `pb_hooks` directory next to the executable and they load automatically at startup. Files are loaded in **filename sort order**, and on UNIX platforms the process auto-reloads when any `pb_hooks` file changes.

**Incorrect (TypeScript without transpile, wrong filename, missing types reference):**

```typescript
// pb_hooks/main.ts  ❌ PocketBase loads ONLY *.pb.js - a .ts file is ignored
import { something } from "./lib"; // ❌ ES modules not supported in goja

routerAdd("GET", "/hello", (e) => e.json(200, { ok: true }));
```

```javascript
// pb_hooks/hooks.js  ❌ wrong extension - must be *.pb.js
// No /// reference -> editor shows every call as "any"
onRecordAfterUpdateSuccess((e) => {
  console.log(e.record.get("email"));
  // Missing e.next() - stops the execution chain silently
}, "users");
```

**Correct (valid filename, types reference, `e.next()` called):**

```javascript
// pb_hooks/main.pb.js
/// <reference path="../pb_data/types.d.ts" />

// Hooks defined earlier in the filename sort order run first.
// Use prefixes like "01_", "10_", "99_" if order matters.

routerAdd("GET", "/api/myapp/hello/{name}", (e) => {
  const name = e.request.pathValue("name");
  return e.json(200, { message: "Hello " + name });
});

onRecordAfterUpdateSuccess((e) => {
  console.log("user updated:", e.record.get("email"));
  e.next(); // REQUIRED - otherwise the execution chain is broken
}, "users");
```

**Key details:**

- JS method names are **camelCase** versions of their Go equivalents (`FindRecordById` → `$app.findRecordById`).
- Errors are thrown as regular JS exceptions, not returned as values. Throw the global constructors `new BadRequestError(...)`, `new UnauthorizedError(...)`, `new ForbiddenError(...)`, `new NotFoundError(...)`, `new TooManyRequestsError(...)`, `new InternalServerError(...)`, `new ValidationError(...)`, or `new ApiError(status, message, data)` — they are **globals**, not `$apis.*`. Unhandled errors are converted to a generic API error; details are visible only in Logs or `--dev` mode. `ApiError.data` is returned to clients only when it is a map of `ValidationError` items.
- Global objects: `$app` (the app), `$apis` (routing helpers/middlewares/enrich helpers), `$http` (synchronous outbound HTTP via `$http.send`), `$os` (OS primitives), `$security` (JWT, random strings, AES), `$filesystem` (file factories + `local`/`s3`), `$filepath`, `$dbx` (query builder), `$mails` (email helpers), `$template` (Go `html/template` helpers), `__hooks` (absolute path to `pb_hooks`); global functions include `sleep(ms)`, `cronAdd`, `cronRemove`, `migrate`, and the `nullString()`/`nullInt()`/`nullFloat()`/`nullBool()`/`nullArray()`/`nullObject()` helpers.
- `pb_data/types.d.ts` is regenerated automatically - commit the triple-slash reference but not the file itself if you prefer. If the editor still lacks linting after the reference, renaming the file to `*.pb.ts` can help.
- Auto-reload on file change works on UNIX only. On Windows, restart the process manually.

Reference: [Extend with JavaScript - Overview](https://pocketbase.io/docs/js-overview/) · [JS Routing — Error response](https://pocketbase.io/docs/js-routing/#error-response) · [goja README (`ECMAScript 5.1(+)`)](https://github.com/dop251/goja#readme)

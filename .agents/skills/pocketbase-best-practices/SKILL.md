---
name: pocketbase-best-practices
description: PocketBase backend rules and guardrails (64 rules, 9 categories) covering collections, API rules and filters, authentication, JS SDK, query performance, realtime SSE, files, deployment, and Go/JSVM server-side extensions. Use when designing PocketBase schemas or collections (field types, relations/cascade, indexes, views), writing API rules or filter expressions, implementing password/OAuth2/OTP/MFA/token flows, handling SDK errors, auto-cancellation or filter binding, optimizing queries (expand, fields, pagination, batch), debugging realtime subscriptions, uploading or serving files, hardening production, or writing Go/JSVM hooks, routes, migrations, cron jobs, transactions, and tests. Current as of PocketBase v0.43.3 and JS SDK v0.28.1 (December 2026); works with v0.36+ (Go module path changed in v0.41.0).
license: MIT
compatibility: Works with any agent. Covers PocketBase v0.36+, current as of v0.43.3; JS SDK v0.28.1. Go module path is ganigeorgiev.com/pocketbase/pocketbase since v0.41.0.
metadata:
  author: community
  version: "1.5.0"
  updated: "2026-12-26"
  pocketbase_version: "0.43.3"
  js_sdk_version: "0.28.1"
  repository: https://github.com/greendesertsnow/pocketbase-skills
  documentation: https://pocketbase.io/docs/
  releases: https://ganigeorgiev.com/pocketbase/pocketbase/releases
---

# PocketBase Best Practices

PocketBase is a single-binary backend (SQLite + REST + realtime + auth) that is easy to start with and easy to misuse at scale. This skill gives AI agents the guardrails: **64 rules across 9 categories**, each in `rules/<id>.md` with an incorrect vs. correct code example and official `Reference:` links.

Each rule carries an impact level: **Critical** = security holes or broken data models, **High** = performance and correctness problems, **Medium/Low** = operational polish. When rules conflict, higher impact wins.

**Updated December 2026 for PocketBase v0.43.3 and JS SDK v0.28.1.** Works with v0.36+ (see per-rule version notes; the Go module path moved to `ganigeorgiev.com/pocketbase/pocketbase` in v0.41.0).

## Quick Reference

Load the category index matching the branch, then open only the rule files you need. Each category index (`references/<category>.md`) lists its rule filenames, impact, and trigger.

| Branch (load when…) | Impact | Category index | Rules |
| --- | --- | --- | --- |
| **schema** — field types, auth vs base collection, relations/cascade, indexes, view queries, geoPoint | Critical | [references/collection-design.md](references/collection-design.md) | `coll-*` (6) |
| **access control** — locked/open rules, rule error codes, `@request.*`/modifiers, `@collection` cross-checks, `strftime`/date filters | Critical | [references/api-rules-security.md](references/api-rules-security.md) | `rules-*` (6) |
| **auth flows** — password, OAuth2, OTP, MFA, token refresh/verification, impersonation & API keys | Critical | [references/authentication.md](references/authentication.md) | `auth-*` (6) |
| **client SDK** — initialization/SSR, auth store, error handling, auto-cancellation, send hooks, field modifiers, `pb.filter()` binding | High | [references/sdk-usage.md](references/sdk-usage.md) | `sdk-*` (7) |
| **queries** — expand/back-relations, field selection, pagination/cursor, batch, `getFirstListItem`, N+1 | High | [references/query-performance.md](references/query-performance.md) | `query-*` (7) |
| **SSE realtime** — subscribe/unsubscribe, event actions, auth/API rules, reconnect & resync | Medium | [references/realtime.md](references/realtime.md) | `realtime-*` (4) |
| **files** — upload/FormData, URLs/thumbs/protected tokens, validation | Medium | [references/file-handling.md](references/file-handling.md) | `file-*` (3) |
| **production** — backups, configuration/encryption/log caps, rate limits, reverse proxy, SQLite/OS tuning, superuser IP allowlist | Medium/Low | [references/production-deployment.md](references/production-deployment.md) | `deploy-*` (7) |
| **extending (Go + JSVM)** — setup, hooks/`e.next()`, record vs request vs enrich, routing/middlewares, transactions, server filter binding, filesystem, cron, mailer, settings, migrations, JSVM scope/modules/limitations, testing | High | [references/server-side-extending.md](references/server-side-extending.md) | `ext-*` (18) |

## Conventions

- Rule files keep their stable identifiers (`ext-js-setup`, `sdk-*`, `rules-*`, …) and the frontmatter `title` / `impact` / `impactDescription` / `tags` format.
- The rule file in `rules/` is the **single source of truth** for its examples and caveats; category files in `references/` are indexes only.
- Official sources: [Documentation](https://pocketbase.io/docs/), [releases](https://ganigeorgiev.com/pocketbase/pocketbase/releases), [JSVM reference](https://pocketbase.io/jsvm/index.html), [JS SDK](https://github.com/pocketbase/js-sdk).

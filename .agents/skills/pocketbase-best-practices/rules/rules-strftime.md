---
title: Use strftime() for Date Arithmetic in Filter Expressions
impact: MEDIUM
impactDescription: strftime() (added in v0.36) replaces brittle string prefix comparisons on datetime fields
tags: filter, strftime, datetime, rules, v0.36
---

## Use strftime() for Date Arithmetic in Filter Expressions

PocketBase v0.36 added the `strftime()` function to the filter expression grammar. It maps directly to SQLite's [strftime](https://sqlite.org/lang_datefunc.html) and is the correct way to bucket, compare, or extract parts of a datetime field. Before v0.36 people worked around this with `~` (substring) matches against the ISO string; those workarounds are fragile (they break at midnight UTC, ignore timezones, and can't handle ranges).

**Incorrect (substring match on the ISO datetime string):**

```javascript
// ❌ "matches anything whose ISO string contains 2026-04-08" - breaks as soon
//    as your DB stores sub-second precision or you cross a month boundary
const todayPrefix = new Date().toISOString().slice(0, 10);
const results = await pb.collection("orders").getList(1, 50, {
  filter: `created ~ "${todayPrefix}"`, // ❌
});
```

**Correct (strftime with named format specifiers):**

```javascript
// "all orders created today (UTC)"
const results = await pb.collection("orders").getList(1, 50, {
  filter: `strftime('%Y-%m-%d', created) = strftime('%Y-%m-%d', @now)`,
});

// "all orders from March 2026"
await pb.collection("orders").getList(1, 50, {
  filter: `strftime('%Y-%m', created) = "2026-03"`,
});

// "orders created this hour"
await pb.collection("orders").getList(1, 50, {
  filter: `strftime('%Y-%m-%d %H', created) = strftime('%Y-%m-%d %H', @now)`,
});
```

```javascript
// Same function is available inside API rules:
//   collection "orders" - List rule:
//      @request.auth.id != "" &&
//      user = @request.auth.id &&
//      strftime('%Y-%m-%d', created) = strftime('%Y-%m-%d', @now)
```

**Common format specifiers:**

| Specifier | Meaning                             |
| --------- | ----------------------------------- |
| `%Y`      | 4-digit year                        |
| `%m`      | month (01-12)                       |
| `%d`      | day of month (01-31)                |
| `%H`      | hour (00-23)                        |
| `%M`      | minute (00-59)                      |
| `%S`      | second (00-59)                      |
| `%W`      | week of year (00-53, Monday first)  |
| `%j`      | day of year (001-366)               |
| `%w`      | day of week (0=Sunday)              |

**Signature and gotchas:**

- `strftime(format, [time-value, modifiers...])`: `time-value` is optional (defaults to now) and accepts a date string, number, or field identifier; up to 8 modifiers are supported.
- `NULL` results are normalized to an empty string for PocketBase's non-nullable `text`/`date` fields.
- With a multi-value relation in `time-value`, `=` applies a match-all constraint; use `?=` to match any record (e.g. `strftime('%Y-%m', multiRel.created) ?= "2026-01"`).
- PocketBase dates are stored and compared as UTC strings (`Y-m-d H:i:s.uZ`) — use the full datetime format for plain date comparisons, or `strftime()` for bucketing.

**Related field modifiers** (modifiers, not functions): `:length` counts array items (multiple `file`/`select`/`relation`), `:each` applies a condition per item, `:lower` lower-cases strings, `:isset` / `:changed` check submitted body fields. See `rules-filter-syntax.md`.

Reference: [Filter Syntax — strftime()](https://pocketbase.io/docs/api-rules-and-filters/#strftimeformat-time-value-modifiers-) · [PocketBase releases](https://ganigeorgiev.com/pocketbase/pocketbase/releases)

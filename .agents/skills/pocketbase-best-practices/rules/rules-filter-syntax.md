---
title: Master Filter Expression Syntax
impact: CRITICAL
impactDescription: Enables complex access control and efficient querying
tags: api-rules, filters, syntax, operators, security
---

## Master Filter Expression Syntax

PocketBase filter expressions use the same grammar for API rules and record list/get filters. Understanding operators, macros, and field modifiers prevents silent syntax errors and unsafe rules.

**Incorrect (invalid filter syntax):**

```javascript
// Wrong operator syntax
const posts = await pb.collection("posts").getList(1, 20, {
  filter: 'status == "published"', // Wrong: == instead of =
});

// Missing quotes around strings
const posts = await pb.collection("posts").getList(1, 20, {
  filter: "status = published", // Wrong: unquoted string
});

// Wrong boolean logic
const posts = await pb.collection("posts").getList(1, 20, {
  filter: 'status = "published" AND featured = true', // Wrong: AND instead of &&
});
```

**Correct (proper filter syntax):**

```javascript
// Equality and comparison operators
const posts = await pb.collection("posts").getList(1, 20, {
  filter: 'status = "published"', // Equals
});
filter: "views != 0"; // Not equals
filter: "views > 100"; // Greater than
filter: "views >= 100"; // Greater or equal
filter: "price < 50.00"; // Less than
filter: 'created <= "2024-01-01 00:00:00.000Z"'; // Less or equal (full datetime string)

// String operators (SQLite LIKE; auto "%" wildcard, see :lower for normalized comparison)
filter: 'title ~ "hello"'; // Contains
filter: 'title !~ "spam"'; // Does not contain

// Logical operators
filter: 'status = "published" && featured = true'; // AND
filter: 'category = "news" || category = "blog"'; // OR
filter: '(status = "draft" || status = "review") && author = "abc"'; // Grouping
// Single line comments are also supported: // comment

// Array/multi-value operators (for select, relation fields)
filter: 'tags ?= "featured"'; // At least one tag equals "featured"
filter: 'tags ?~ "tech"'; // At least one tag contains "tech"

// Null checks
filter: "deletedAt = null"; // Is null
filter: "avatar != null"; // Is not null

// Date comparisons: dates are stored and compared as UTC strings (Y-m-d H:i:s.uZ)
filter: 'created > "2024-01-01 00:00:00.000Z"';
filter: "created >= @now"; // Current UTC datetime
filter: "expires < @todayEnd"; // End of today (UTC)
```

**Available operators:**

| Operator                                      | Description                                  |
| --------------------------------------------- | -------------------------------------------- |
| `=`                                           | Equal                                        |
| `!=`                                          | Not equal                                    |
| `>` `>=` `<` `<=`                             | Comparison                                   |
| `~`                                           | Like/Contains (auto `%` wildcard)            |
| `!~`                                          | Not Like/Contains                            |
| `?=` `?!=` `?>` `?>=` `?<` `?<=` `?~` `?!~`   | Any/at-least-one-of variants                 |
| `&&`                                          | AND                                          |
| `\|\|`                                        | OR                                           |
| `()`                                          | Grouping                                     |

Array-like or nested multi-record values apply a **match-all** constraint by default; prefix the operator with `?` for any/at-least-one-of (e.g. `multiRelation.title ?= "test"`).

**Date macros (all UTC-based):**

- `@now`, `@second`, `@minute`, `@hour`, `@weekday`, `@day`, `@month` (number 1-12), `@year` (number)
- `@yesterday`, `@tomorrow`
- `@todayStart`, `@todayEnd`, `@monthStart`, `@monthEnd`, `@yearStart`, `@yearEnd`

There is no `@today` (nor a month/year-start `@month`/`@year`) macro — use `@todayStart`, `@todayEnd`, `@monthStart`, `@yearStart` instead.

**Field modifiers (not functions):**

- `:isset` — only on `@request.*`; checks whether the client submitted the field (`@request.body.role:isset = false`).
- `:changed` — only on `@request.body.*`; true if submitted AND different from the current record value (`@request.body.role:changed = false`).
- `:length` — array-like field count (multiple `file`, `select`, `relation`), e.g. `someRelationField:length = 2`.
- `:each` — apply a condition to every item of a multiple `select`, `file`, or `relation` field, e.g. `someSelectField:each ~ "pb_%"`.
- `:lower` — lower-case string comparison (`title:lower ~ "test"`); ASCII only unless SQLite ICU is loaded.

`:isset`, `:changed`, `:length`, and `:each` on `@request.body.*` do not support new uploaded files (files are evaluated separately).

**Filter functions:**

- `strftime(format, [time-value, modifiers...])` — SQLite-compatible date formatting (up to 8 modifiers); `NULL` results are normalized to empty string for non-nullable fields. E.g. `strftime('%Y-%m', created) = "2026-03"`. See `rules-strftime.md` for details.
- `geoDistance(lonA, latA, lonB, latB)` — Haversine distance in kilometers; accepts numbers or field identifiers (e.g. `geoDistance(address.lon, address.lat, 23.32, 42.69) < 25`).

Reference: [PocketBase Filters Syntax](https://pocketbase.io/docs/api-rules-and-filters/#filters-syntax) · [Special identifiers and modifiers](https://pocketbase.io/docs/api-rules-and-filters/#special-identifiers-and-modifiers)

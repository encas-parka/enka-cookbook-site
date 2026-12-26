# Collection Design

**Impact: CRITICAL**

Schema design, field types, relations, indexes, and collection type selection.

---

Each rule below is a standalone file in `rules/` (title, impact, incorrect/correct example, and official `Reference:` links). Load only the rule files for the branches you need.

- **[Use Auth Collections for User Accounts](../rules/coll-auth-vs-base.md)** — *CRITICAL* — Built-in authentication, password hashing, OAuth2 support
- **[Choose Appropriate Field Types for Your Data](../rules/coll-field-types.md)** — *CRITICAL* — Prevents data corruption, improves query performance, reduces storage
- **[Use GeoPoint Fields for Location Data](../rules/coll-geopoint.md)** — *MEDIUM* — Store coordinates in the native geoPoint field and filter with geoDistance()
- **[Create Indexes for Frequently Filtered Fields](../rules/coll-indexes.md)** — *CRITICAL* — 10-100x faster queries on large collections
- **[Configure Relations with Proper Cascade Options](../rules/coll-relations.md)** — *CRITICAL* — Maintains referential integrity, prevents orphaned records, controls deletion behavior
- **[Use View Collections for Complex Read-Only Queries](../rules/coll-view-collections.md)** — *HIGH* — Simplifies complex queries, improves maintainability, enables aggregations

---

Entry point: [SKILL.md](../SKILL.md). Official documentation: https://pocketbase.io/docs/ (v0.43.3) · repository/releases: https://ganigeorgiev.com/pocketbase/pocketbase/releases

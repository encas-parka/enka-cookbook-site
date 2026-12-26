# Query Performance

**Impact: HIGH**

Pagination strategies, relation expansion, field selection, batch operations, and N+1 query prevention.

---

Each rule below is a standalone file in `rules/` (title, impact, incorrect/correct example, and official `Reference:` links). Load only the rule files for the branches you need.

- **[Use Back-Relations for Inverse Lookups](../rules/query-back-relations.md)** — *HIGH* — Fetch related records without separate queries
- **[Use Batch Operations for Multiple Writes](../rules/query-batch-operations.md)** — *HIGH* — Atomic transactions, 10x fewer API calls, consistent state
- **[Expand Relations Efficiently](../rules/query-expand.md)** — *HIGH* — Eliminates N+1 queries, reduces API calls by 90%+
- **[Select Only Required Fields](../rules/query-field-selection.md)** — *MEDIUM* — Reduces payload size, improves response time
- **[Use getFirstListItem for Single Record Lookups](../rules/query-first-item.md)** — *MEDIUM* — Cleaner code, automatic error handling for not found
- **[Prevent N+1 Query Problems](../rules/query-n-plus-one.md)** — *HIGH* — Reduces API calls from N+1 to 1-2, dramatically faster page loads
- **[Use Efficient Pagination Strategies](../rules/query-pagination.md)** — *HIGH* — 10-100x faster list queries on large collections

---

Entry point: [SKILL.md](../SKILL.md). Official documentation: https://pocketbase.io/docs/ (v0.43.3) · repository/releases: https://ganigeorgiev.com/pocketbase/pocketbase/releases

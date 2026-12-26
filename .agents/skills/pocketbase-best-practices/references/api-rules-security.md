# API Rules & Security

**Impact: CRITICAL**

Access control rules, filter expressions, request context usage, and security patterns.

---

Each rule below is a standalone file in `rules/` (title, impact, incorrect/correct example, and official `Reference:` links). Load only the rule files for the branches you need.

- **[Understand API Rule Types and Defaults](../rules/rules-basics.md)** — *CRITICAL* — Prevents unauthorized access, data leaks, and security vulnerabilities
- **[Use @collection for Cross-Collection Lookups](../rules/rules-cross-collection.md)** — *HIGH* — Enables complex authorization without denormalization
- **[Master Filter Expression Syntax](../rules/rules-filter-syntax.md)** — *CRITICAL* — Enables complex access control and efficient querying
- **[Default to Locked Rules, Open Explicitly](../rules/rules-locked-vs-open.md)** — *CRITICAL* — Defense in depth, prevents accidental data exposure
- **[Use @request Context in API Rules](../rules/rules-request-context.md)** — *CRITICAL* — Enables dynamic, user-aware access control
- **[Use strftime() for Date Arithmetic in Filter Expressions](../rules/rules-strftime.md)** — *MEDIUM* — strftime() (added in v0.36) replaces brittle string prefix comparisons on datetime fields

---

Entry point: [SKILL.md](../SKILL.md). Official documentation: https://pocketbase.io/docs/ (v0.43.3) · repository/releases: https://ganigeorgiev.com/pocketbase/pocketbase/releases

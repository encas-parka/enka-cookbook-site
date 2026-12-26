# SDK Usage

**Impact: HIGH**

JavaScript SDK initialization, auth store patterns, error handling, request cancellation, and safe parameter binding.

---

Each rule below is a standalone file in `rules/` (title, impact, incorrect/correct example, and official `Reference:` links). Load only the rule files for the branches you need.

- **[Use Appropriate Auth Store for Your Platform](../rules/sdk-auth-store.md)** — *HIGH* — Proper auth persistence across sessions and page reloads
- **[Understand and Control Auto-Cancellation](../rules/sdk-auto-cancellation.md)** — *MEDIUM* — Prevents race conditions, improves UX for search/typeahead
- **[Handle SDK Errors Properly](../rules/sdk-error-handling.md)** — *HIGH* — Graceful error recovery, better UX, easier debugging
- **[Use Field Modifiers for Incremental Updates](../rules/sdk-field-modifiers.md)** — *HIGH* — Atomic updates, prevents race conditions, cleaner code
- **[Use Safe Parameter Binding in Filters](../rules/sdk-filter-binding.md)** — *CRITICAL* — Prevents injection attacks, handles special characters correctly
- **[Initialize PocketBase Client Correctly](../rules/sdk-initialization.md)** — *HIGH* — Proper setup enables auth persistence, SSR support, and optimal performance
- **[Use Send Hooks for Request Customization](../rules/sdk-send-hooks.md)** — *MEDIUM* — Custom headers, logging, response transformation

---

Entry point: [SKILL.md](../SKILL.md). Official documentation: https://pocketbase.io/docs/ (v0.43.3) · repository/releases: https://ganigeorgiev.com/pocketbase/pocketbase/releases

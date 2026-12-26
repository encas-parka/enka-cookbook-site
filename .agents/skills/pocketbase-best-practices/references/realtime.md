# Realtime

**Impact: MEDIUM**

SSE subscriptions, event handling, connection management, and authentication with realtime.

---

Each rule below is a standalone file in `rules/` (title, impact, incorrect/correct example, and official `Reference:` links). Load only the rule files for the branches you need.

- **[Authenticate Realtime Connections](../rules/realtime-auth.md)** — *MEDIUM* — Secure subscriptions respecting API rules
- **[Handle Realtime Events Properly](../rules/realtime-events.md)** — *MEDIUM* — Consistent UI state, proper optimistic updates
- **[Handle Realtime Connection Issues](../rules/realtime-reconnection.md)** — *MEDIUM* — Reliable realtime even with network interruptions
- **[Implement Realtime Subscriptions Correctly](../rules/realtime-subscribe.md)** — *MEDIUM* — Live updates without polling, reduced server load

---

Entry point: [SKILL.md](../SKILL.md). Official documentation: https://pocketbase.io/docs/ (v0.43.3) · repository/releases: https://ganigeorgiev.com/pocketbase/pocketbase/releases

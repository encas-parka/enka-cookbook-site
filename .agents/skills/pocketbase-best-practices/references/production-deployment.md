# Production & Deployment

**Impact: LOW-MEDIUM**

Backup strategies, configuration management, reverse proxy setup, SQLite and OS tuning, superuser IP allowlisting, and rate limiting.

---

Each rule below is a standalone file in `rules/` (title, impact, incorrect/correct example, and official `Reference:` links). Load only the rule files for the branches you need.

- **[Implement Proper Backup Strategies](../rules/deploy-backup.md)** — *LOW-MEDIUM* — Prevents data loss, enables disaster recovery
- **[Configure Production Settings Properly](../rules/deploy-configuration.md)** — *LOW-MEDIUM* — Secure and optimized production environment
- **[Enable Rate Limiting for API Protection](../rules/deploy-rate-limiting.md)** — *MEDIUM* — Prevents abuse, brute-force attacks, and DoS
- **[Configure Reverse Proxy Correctly](../rules/deploy-reverse-proxy.md)** — *LOW-MEDIUM* — HTTPS, caching, rate limiting, and security headers
- **[Tune OS and Runtime for PocketBase Scale](../rules/deploy-scaling.md)** — *MEDIUM* — Prevents file descriptor exhaustion, OOM kills, and exposes secure config for production deployments
- **[Optimize SQLite for Production](../rules/deploy-sqlite-considerations.md)** — *LOW-MEDIUM* — Better performance and reliability for SQLite database
- **[Whitelist Superuser Access by IP in Production](../rules/deploy-superuser-ips.md)** — *MEDIUM* — Restricts the most privileged account to known networks; limits blast radius of leaked superuser credentials

---

Entry point: [SKILL.md](../SKILL.md). Official documentation: https://pocketbase.io/docs/ (v0.43.3) · repository/releases: https://ganigeorgiev.com/pocketbase/pocketbase/releases

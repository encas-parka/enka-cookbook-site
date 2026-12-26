# Authentication

**Impact: CRITICAL**

Password authentication, OAuth2 integration, token management, MFA setup, and auth collection configuration.

---

Each rule below is a standalone file in `rules/` (title, impact, incorrect/correct example, and official `Reference:` links). Load only the rule files for the branches you need.

- **[Use Impersonation for Admin Operations](../rules/auth-impersonation.md)** — *MEDIUM* — Safe admin access to user data without password sharing
- **[Implement Multi-Factor Authentication](../rules/auth-mfa.md)** — *HIGH* — Additional security layer for sensitive applications
- **[Integrate OAuth2 Providers Correctly](../rules/auth-oauth2.md)** — *CRITICAL* — Secure third-party authentication with proper flow handling
- **[Use authWithOTP for Email One-Time Codes, Rate-Limit requestOTP](../rules/auth-otp.md)** — *HIGH* — OTP endpoints are unauthenticated; unthrottled requestOTP enables email bombing and enumeration
- **[Implement Secure Password Authentication](../rules/auth-password.md)** — *CRITICAL* — Secure user login with proper error handling and token management
- **[Manage Auth Tokens Properly](../rules/auth-token-management.md)** — *CRITICAL* — Prevents unauthorized access, handles token expiration gracefully

---

Entry point: [SKILL.md](../SKILL.md). Official documentation: https://pocketbase.io/docs/ (v0.43.3) · repository/releases: https://ganigeorgiev.com/pocketbase/pocketbase/releases

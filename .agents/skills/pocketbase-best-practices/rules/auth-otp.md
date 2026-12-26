---
title: Use authWithOTP for Email One-Time Codes, Rate-Limit requestOTP
impact: HIGH
impactDescription: OTP endpoints are unauthenticated; unthrottled requestOTP enables email bombing and enumeration
tags: auth, otp, one-time-password, rate-limiting, enumeration
---

## Use authWithOTP for Email One-Time Codes, Rate-Limit requestOTP

Auth collections can enable **OTP login** from the admin UI (Collection → Options → "Enable OTP"). The client flow is two steps: `requestOTP(email)` returns an `otpId`, then `authWithOTP(otpId, code)` exchanges the id + code for an auth token. Two things trip people up: (1) the OTP response is **the same whether the email exists or not** - do not break that by leaking a distinct error; (2) `requestOTP` sends an email, so **it must be rate-limited** or an attacker can use it to spam any address.

**Incorrect (leaks existence, custom requestOTP with no rate limit):**

```javascript
// ❌ Client-side existence check - ignore the 404 and expose it to the user
try {
  await pb.collection("users").getFirstListItem(`email="${email}"`);
} catch (e) {
  alert("No account with that email"); // ❌ account enumeration
  return;
}

// ❌ Ad-hoc route with no rate limit - attacker hammers this to spam mailboxes
routerAdd("POST", "/api/myapp/otp", (e) => {
  const body = e.requestInfo().body;
  const user = $app.findAuthRecordByEmail("users", body.email);
  // send custom email...
  return e.json(200, { ok: true });
});
```

**Correct (use the built-in flow, step 1 always returns an otpId):**

```javascript
// Step 1: request the code. Always returns { otpId } - even if the email
// does not exist, PocketBase returns a synthetic id so enumeration is
// impossible. Treat every response as success from the UI perspective.
const { otpId } = await pb.collection("users").requestOTP("user@example.com");

// Step 2: exchange otpId + the 8-digit code the user typed
const authData = await pb.collection("users").authWithOTP(otpId, "12345678");
// pb.authStore is now populated
```

```go
// Go side - observe OTP requests; protect the endpoint with rate limits
app.OnRecordRequestOTPRequest("users").BindFunc(func(e *core.RecordCreateOTPRequestEvent) error {
    // e.Collection, e.Record (may be nil when the email doesn't exist),
    // e.Password, plus RequestEvent fields
    e.App.Logger().Info("otp requested", "collection", e.Collection.Name)
    return e.Next() // REQUIRED
})
```

**Rules:**

- `requestOTP` **always returns 200 with an otpId**, even for non-existent emails - preserve that by never adding a pre-check or a different error path.
- Enable the built-in rate limiter (see `deploy-rate-limiting.md`) and add a rule for the `*:requestOTP` label (e.g. 3 requests / 60s). Without this, an attacker can email-bomb arbitrary users.
- OTP defaults: **8 digits** (`otp.length`) and **180s** TTL (`otp.duration`). Keep the window short; OTP is 0-9 digits and can be guessed if the duration is long. For sensitive apps combine it with MFA.
- `authWithOTP` consumes the code; a successful call invalidates the `otpId`. Always show a generic "invalid or expired code" on failure.
- If you want OTP **without a password**, set the collection's `passwordAuth.enabled` to `false` and `otp.enabled` to `true`. If both are enabled, users can use either.
- OTP emails are sent via the configured SMTP server. In dev, point SMTP at Mailpit or a console logger before testing - do **not** ship with the default "no-reply@example.com" sender.
- On successful email OTP authentication the user is marked as `verified` by default.

Reference: [Authentication — Auth with OTP](https://pocketbase.io/docs/authentication/#authenticate-with-otp) · [Web API — auth-with-otp](https://pocketbase.io/docs/api-records/#auth-with-otp) · [JS SDK — authWithOTP](https://github.com/pocketbase/js-sdk#auth-handlers)

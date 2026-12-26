---
title: Read Settings via app.Settings(), Encrypt at Rest with an Env Key
impact: HIGH
impactDescription: Hardcoded secrets and unencrypted settings storage are a common source of credential leaks
tags: settings, configuration, encryption, secrets, encryptionEnv, extending
---

## Read Settings via app.Settings(), Encrypt at Rest with an Env Key

PocketBase stores every runtime-mutable setting (SMTP credentials, S3 keys, OAuth2 client secrets, JWT secrets for each auth collection) in the `_params` table (row id `settings`) as JSON. Admin UI edits write to the same place. Two knobs matter: (1) **how you read settings** - read `app.Settings()` values at call time (captured values go stale after an admin edit; the method returns the live shared settings object, reloaded in place); (2) **how they are stored on disk** - settings encryption is opt-in: create an environment variable with a random 32-character key and start PocketBase with `--encryptionEnv=<ENV_VAR_NAME>`. Without encryption, anyone with a copy of `data.db` has your SMTP password, OAuth2 secrets, and every collection's signing key.

**Incorrect (hardcoded secret, captured value, unencrypted at rest):**

```go
// ❌ Secret compiled into the binary - leaks via `strings ./pocketbase`
const slackWebhook = "https://hooks.slack.com/services/T00/B00/XXXX"

// ❌ Captured value at startup - if an admin rotates the SMTP password via
//    the UI, this stale value keeps trying until restart
var smtpHost = app.Settings().SMTP.Host

// ❌ No --encryptionEnv set - `sqlite3 pb_data/data.db "SELECT value FROM _params WHERE id='settings'"`
//    prints every secret in plaintext
./pocketbase serve
```

**Correct (env var + `--encryptionEnv` + settings read at call time):**

```bash
# Generate a 32-char key once and store it in your secrets manager
# (e.g. openssl rand -hex 16). Commit NOTHING related to this value.
export PB_ENCRYPTION_KEY="3a7c...deadbeef32charsexactly"

# Start with the env var NAME passed via --encryptionEnv.
# PocketBase AES-encrypts the settings row on write and decrypts on read.
# If the DB is encrypted and the key is missing/invalid, startup fails.
./pocketbase serve --encryptionEnv=PB_ENCRYPTION_KEY
```

```go
// Reading mutable settings at call time - reflects live UI changes
func notifyAdmin(app core.App, msg string) error {
    meta := app.Settings().Meta
    from := mail.Address{Name: meta.SenderName, Address: meta.SenderAddress}
    // ...
}

// Mutating settings programmatically (e.g. during a migration)
settings := app.Settings()
settings.Meta.AppName = "MyApp"
settings.SMTP.Enabled = true
settings.SMTP.Host = os.Getenv("SMTP_HOST") // inject from env at write time
if err := app.Save(settings); err != nil {
    return err
}
```

```javascript
// JSVM — same pattern ($app.settings() returns the live settings object)
onBootstrap((e) => {
  e.next();

  const settings = $app.settings();
  settings.meta.appName = "MyApp";
  $app.save(settings);
});

// At send-time read the current value
const meta = $app.settings().meta;
```

**Secrets that do NOT belong in `app.Settings()`:**

- Settings encryption key itself → `--encryptionEnv` variable (not in the DB)
- Third-party webhooks your code calls (Slack, Stripe, etc.) → env vars, read via `os.Getenv` / `$os.getenv`
- CI tokens, deploy keys → your secrets manager, not PocketBase

`app.Settings()` is for things an **admin** should be able to rotate through the UI. Everything else lives in env vars, injected by your process supervisor (systemd, Docker, Kubernetes).

**Key details:**

- **The 32-character key is a recommendation from the docs** (AES-256-GCM); `aes.NewCipher` also accepts 16/24-byte keys, but use exactly 32 random characters and store it in a secrets manager. Losing the key makes the settings row undecryptable (`invalid settings db data or missing encryption key` at startup). Back it up separately from `pb_data`.
- **Key rotation is manual** — no re-key command is documented: to change the key you must decrypt the `settings` row with the old key and re-save it with the new key during a maintenance window (keep a backup first).
- **Settings changes fire `OnSettingsReload`** — use it if you have in-memory state that depends on a setting (e.g. a rate limiter sized from `app.Settings().RateLimits.Rules`).
- **`app.Settings()` returns the live settings pointer**, reloaded in place by UI/API saves: reading it is cheap, but cache *values* only for one request if you must, and never treat the pointer as an immutable snapshot.
- **`app.Save(settings)`** persists the settings and triggers the reload; mutating the struct without saving changes only the in-memory state until the next reload overwrites it.

Reference: [Going to production — Enable settings encryption](https://pocketbase.io/docs/going-to-production/#enable-settings-encryption) · [OnSettingsReload hook](https://pocketbase.io/docs/go-event-hooks/#onsettingsreload)
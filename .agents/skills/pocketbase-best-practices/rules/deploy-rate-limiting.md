---
title: Enable Rate Limiting for API Protection
impact: MEDIUM
impactDescription: Prevents abuse, brute-force attacks, and DoS
tags: production, security, rate-limiting, abuse-prevention
---

## Enable Rate Limiting for API Protection

PocketBase v0.23+ includes built-in rate limiting. Enable it to protect against brute-force attacks, API abuse, and excessive resource consumption.

> **v0.36.7 behavioral change:** the built-in limiter switched from a sliding-window to a **fixed-window** strategy. This is cheaper and more predictable, but it means a client can send `2 * maxRequests` in quick succession if they straddle the window boundary. Size your limits with that worst case in mind, and put Nginx/Caddy rate limiting in front of PocketBase for defense in depth (see examples below).
> Since v0.38 you can also exclude specific IPs/CIDR subnets from rate limiting (Dashboard > Settings > Application) — use it for health checks and trusted internal callers instead of raising global limits.

**Incorrect (no rate limiting / wrong API):**

```bash
# Running without rate limiting (rateLimits.enabled defaults to false)
./pocketbase serve

# ❌ v0.23+ has no --rateLimiter/--rateLimiterRPS CLI flags; the limiter is
# configured from settings (Dashboard > Settings > Application)
./pocketbase serve --rateLimiter=true

# ❌ $apis.rateLimit does not exist in the JSVM (the built-in limiter is a
# single settings-driven global middleware, not a per-route middleware)
routerAdd("POST", "/api/collections/users/auth-*", handler, $apis.rateLimit(5, "1m"));
```

**Correct (enable and configure via settings, Go/JS or Dashboard):**

```javascript
// Via the Settings Web API / SDK (superuser only)
await adminPb.settings.update({
  rateLimits: {
    enabled: true,
    // Rules are matched by tag / path / path prefix (labels ending with "/")
    rules: [
      // Defaults shipped with PocketBase:
      { label: "*:auth", duration: 3, maxRequests: 2 },
      { label: "*:create", duration: 5, maxRequests: 20 },
      { label: "/api/batch", duration: 1, maxRequests: 3 },
      { label: "/api/", duration: 10, maxRequests: 300 },
      // Add stricter OTP protection (requestOTP label):
      { label: "*:requestOTP", duration: 60, maxRequests: 3 },
    ],
    // v0.38+: exclude specific IPs / CIDR subnets (e.g. health checks)
    excludedIPs: ["127.0.0.1", "10.0.0.0/8"],
  },
});
```

**Configure via Admin Dashboard:**

Navigate to Settings > Application:

- **Enable rate limiter**: Toggle on (`rateLimits.enabled`)
- **Rules**: list of `{ label, audience, duration, maxRequests }` (`duration` in seconds; `audience` is `""` for all, `"@guest"`, or `"@auth"`)
- **Excluded IPs**: optional IP/CIDR allowlist from the limiter (v0.38+)

**Rule labels** are tags, full paths, or path prefixes (when ending with `/`): e.g. `*:auth`, `*:create`, `users:create`, `*:requestOTP`, `/api/batch`, `/api/`, `POST /api/collections/`. Rules with the same/conflicting labels are rejected by settings validation.

**Rate limiting with reverse proxy (additional layer):**

```nginx
# Nginx rate limiting (defense in depth)
http {
    # Define rate limit zones
    limit_req_zone $binary_remote_addr zone=api:10m rate=10r/s;
    limit_req_zone $binary_remote_addr zone=auth:10m rate=1r/s;

    server {
        # General API rate limit
        location /api/ {
            limit_req zone=api burst=20 nodelay;
            proxy_pass http://pocketbase;
        }

        # Strict limit for auth endpoints
        location /api/collections/users/auth {
            limit_req zone=auth burst=5 nodelay;
            proxy_pass http://pocketbase;
        }

        # Stricter limit for superuser auth
        location /api/collections/_superusers/auth {
            limit_req zone=auth burst=3 nodelay;
            proxy_pass http://pocketbase;
        }
    }
}
```

```caddyfile
# Caddy with rate limiting plugin
myapp.com {
    rate_limit {
        zone api {
            key {remote_host}
            events 100
            window 10s
        }
        zone auth {
            key {remote_host}
            events 5
            window 1m
        }
    }

    @auth path /api/collections/*/auth*
    handle @auth {
        rate_limit { zone auth }
        reverse_proxy 127.0.0.1:8090
    }

    handle {
        rate_limit { zone api }
        reverse_proxy 127.0.0.1:8090
    }
}
```

**Handle rate limit errors in client:**

```javascript
async function makeRequest(fn, retries = 0, maxRetries = 3) {
  try {
    return await fn();
  } catch (error) {
    if (error.status === 429 && retries < maxRetries) {
      // Rate limited. PocketBase returns a generic 429 (no Retry-After
      // header/field), so back off client-side with exponential delay.
      const delayMs = 500 * Math.pow(2, retries);
      console.log(
        `Rate limited. Retry ${retries + 1}/${maxRetries} in ${delayMs}ms`,
      );

      // Show user-friendly message
      showMessage("Too many requests. Please wait a moment.");

      await sleep(delayMs);
      return makeRequest(fn, retries + 1, maxRetries);
    }
    throw error;
  }
}

// Usage
const result = await makeRequest(() => pb.collection("posts").getList(1, 20));
```

**Recommended limits by endpoint type:**

| Endpoint Type   | Suggested Limit | Reason              |
| --------------- | --------------- | ------------------- |
| Auth endpoints  | 5-10/min        | Prevent brute-force |
| Password reset  | 3/hour          | Prevent enumeration |
| Record creation | 30/min          | Prevent spam        |
| General API     | 60-100/min      | Normal usage        |
| Public read     | 100-200/min     | Higher for reads    |
| File uploads    | 10/min          | Resource-intensive  |

**Monitoring rate limit hits:**

```javascript
// Check PocketBase logs for rate limit events
// Or set up alerting in your monitoring system

// Client-side tracking
pb.afterSend = function (response, data) {
  if (response.status === 429) {
    trackEvent("rate_limit_hit", {
      endpoint: response.url,
      timestamp: new Date(),
    });
  }
  return data;
};
```

Reference: [Going to production — Enable rate limiter](https://pocketbase.io/docs/going-to-production/#enable-rate-limiter) · [API Settings — rateLimits](https://pocketbase.io/docs/api-settings/)

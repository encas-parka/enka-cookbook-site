---
title: Use Auth Collections for User Accounts
impact: CRITICAL
impactDescription: Built-in authentication, password hashing, OAuth2 support
tags: collections, auth, users, authentication, design
---

## Use Auth Collections for User Accounts

Auth collections provide built-in authentication features including secure password hashing (bcrypt), email verification, OAuth2/OTP/MFA support, token management and the system fields `email`, `emailVisibility`, `verified`, `password`, `tokenKey`. Using base collections for users requires reimplementing these security-critical features.

**Incorrect (using base collection for users):**

```javascript
// Base collection loses all auth features
const usersCollection = {
  name: "users",
  type: "base", // Wrong! No auth capabilities
  fields: [
    { name: "email", type: "email" },
    { name: "password", type: "text" }, // Stored in plain text!
    { name: "name", type: "text" },
  ],
};

// Manual login implementation - insecure
const user = await pb.collection("users").getFirstListItem(
  `email = "${email}" && password = "${password}"`, // SQL injection risk!
);
```

**Correct (using auth collection):**

```javascript
// Auth collection with built-in security (system fields are auto-created)
const usersCollection = {
  name: "users",
  type: "auth",
  fields: [
    { name: "name", type: "text" },
    { name: "avatar", type: "file", maxSelect: 1 },
  ],
  passwordAuth: {
    enabled: true,
    identityFields: ["email"], // identity fields must have a UNIQUE index
  },
  oauth2: {
    enabled: false,
    providers: [],
  },
  // Optional: manageRule lets one user fully manage another auth record
  // manageRule: '@request.auth.role = "admin"',
};

// Secure authentication with password hashing
const authData = await pb
  .collection("users")
  .authWithPassword("user@example.com", "securePassword123");

// Token automatically stored in authStore
// NOTE: Never log tokens in production - shown here for illustration only
console.log("Authenticated as:", pb.authStore.record.id);
```

**Key facts:**

- Auth collection fields use the same flat `fields: [{ name, type, ...options }]` schema as base collections; system fields (`email`, `password`, `tokenKey`, `verified`, `emailVisibility`) are created automatically and cannot be removed/renamed, only configured (e.g. the system password field's `min` defaults to 8).
- `_superusers` is an auth collection without OAuth2 support; superusers bypass API rules.
- Configure auth methods per collection: `passwordAuth`, `oauth2`, `otp`, `mfa` and token options (`authToken`, `verificationToken`, `passwordResetToken`, `emailChangeToken`, `fileToken`).

**When to use each type:**

- **Auth collection**: user accounts, admin/staff accounts, any entity that needs to log in
- **Base collection**: regular data like posts, products, orders, comments
- **View collection**: read-only aggregations or complex queries

Reference: [PocketBase Collections — Auth collection](https://pocketbase.io/docs/collections/#auth-collection) · [API Collections schema](https://pocketbase.io/docs/api-collections/)

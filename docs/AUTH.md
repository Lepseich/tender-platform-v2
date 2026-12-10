# Authentication & Authorization Design

Scope: email + password accounts for Tender Platform v2. Role permissions are defined in `RULES.md`; this document describes how identity is established and verified.

## 1. Flow

1. **Register**: the client sends email, password and a role. The server validates the input, hashes the password and creates the user. Registration does not sign the user in.
2. **Login**: the server finds the user, compares the password with the stored hash and, on success, issues a signed JWT in an httpOnly cookie.
3. **Authenticated request**: the browser sends the cookie automatically. The server verifies the signature and expiry, loads the user from the database and checks the role.

## 2. Endpoints

| Endpoint | Request body | Success | Errors |
|---|---|---|---|
| `POST /api/auth/register` | `email`, `password`, `role` (`USER` or `COMPANY`) | `201` with `id`, `email`, `role` (never the hash) | `400` validation, `403` role above `USER`/`COMPANY` requested, `409` email already taken |
| `POST /api/auth/login` | `email`, `password` | `200` + `Set-Cookie` | `400` validation, `401` invalid credentials or deleted user |
| `GET /api/auth/me` | none | `200` with the current user (no hash) | `401` |
| `POST /api/auth/logout` | none | `204`, cookie cleared | none |

Validation (zod): valid email format; password 8 to 72 characters (bcrypt ignores bytes beyond 72).

## 3. Passwords

- Passwords are **hashed, not encrypted**: a hash cannot be reversed, an encrypted value can be decrypted with a stolen key.
- Algorithm: bcrypt with cost factor 12. The salt is generated per password and stored inside the hash, so equal passwords produce different hashes and rainbow tables are useless.
- If the database leaks, each password must be brute-forced separately, and the cost factor makes every guess slow.
- Verification uses the library's compare function, never `===`.
- Only `passwordHash` is stored. It is never returned by any endpoint or written to logs.

## 4. Token (JWT)

- Signed with HS256 using `JWT_SECRET` from the environment (a long random value, at least 32 characters). The app fails fast at startup if it is missing, the same pattern as `DATABASE_URL`.
- Claims: `sub` (user id), `role`, `iat`, `exp`. **Nothing sensitive**: the payload is only encoded, anyone can read it; the signature only prevents modification.
- Lifetime: **24 hours**. A shorter lifetime reduces the window for a stolen token but forces more logins; without refresh tokens, 24h is the compromise for v1.
- `verifyToken`: verify signature and expiry, then **load the user by `sub` from the database**. Respond `401` if the user does not exist or `deletedAt` is set. The role used for authorization comes from the database, so the `role` claim is informational only. This cuts off deleted users and applies role changes immediately, despite the token being stateless.

## 5. Client storage

The token is stored in a cookie with these attributes: `HttpOnly; Secure (production only); SameSite=Lax; Path=/; Max-Age=86400`.

- **httpOnly** keeps the token out of reach of JavaScript, so an XSS bug cannot read and exfiltrate it (unlike `localStorage`). It does not stop XSS from sending requests as the user while the page is open.
- The cost of cookies is **CSRF**, because the browser attaches them automatically. Mitigations: `SameSite=Lax` (cookie is not sent on cross-site POST/PUT/DELETE) and state-changing actions are never exposed as `GET`, since Lax cookies are still sent on top-level cross-site GET navigations.
- `Secure` is enabled only in production so the cookie still works on `http://localhost`.
- Logout clears the cookie (`Max-Age=0`). A JWT cannot be revoked server-side before `exp`; the database check in `verifyToken` covers deleted users.

## 6. Authorization

- Roles are checked **on the server only**, by `requireRole(...)` in each protected route. Hiding a button in the UI is a UX choice, not protection: requests can be sent bypassing the interface.
- `401 Unauthorized`: no token, or the token is invalid or expired, or the user is deleted.
- `403 Forbidden`: the user is authenticated but their role is not allowed.
- The permission matrix is in `RULES.md`.

## 7. Registration rules and edge cases

- Only `USER` and `COMPANY` can be chosen at registration. A request for `MODERATOR` or `ADMIN` gets `403` (see `RULES.md`). `ADMIN` is seeded; moderators are assigned by an admin.
- Soft-deleted users cannot log in and every request with their token gets `401`.
- Login returns the same `401` message for an unknown email and a wrong password, so accounts cannot be enumerated through it.
- Known trade-off: `409` on register reveals that an email is registered. Accepted for usability.

## 8. Known limitations (future work)

- No refresh tokens or server-side token revocation.
- No rate limiting on login (brute force) and no account lockout.
- No email verification and no password reset.
- No separate CSRF tokens; protection relies on `SameSite` and on keeping `GET` side-effect free.

## 9. Implementation order

1. `JWT_SECRET` with fail-fast check, install `zod`, bcrypt and a JWT library.
2. `register` endpoint.
3. `login` endpoint.
4. `verifyToken` and `GET /api/auth/me`.
5. `requireRole` and a protected test route.
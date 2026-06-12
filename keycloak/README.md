# Keycloak - Authorization Server

Keycloak is the OAuth2 / OpenID Connect **Authorization Server** for the whole system.
It issues and cryptographically signs every access token; the API (Resource Server) and the
three clients all trust this single server.

The realm is defined as code in [`realm-export.json`](realm-export.json) and imported automatically
on container startup (`start-dev --import-realm`), so `docker compose up` needs **zero manual setup**.

## Realm: `aura`

### Roles

| Role | Purpose |
|---|---|
| `admin` | full access, manages users and catalog |
| `manager` | catalog + review moderation, no user administration |
| `user` | standard authenticated customer |
| `analytics-reader` | read-only analytics, granted only to the machine-to-machine client |
| `catalog-writer` | narrow catalog write, granted only to the bootstrap seeder service account |

### Clients - each with the minimal privileges for its OAuth2 flow

| Client | Type | OAuth2 flow | Why these settings |
|---|---|---|---|
| `aura-spa` | public | **Authorization Code + PKCE** | a browser SPA cannot keep a secret, so it is a public client and uses PKCE (`pkce.code.challenge.method=S256`). Only the standard (auth code) flow is on. |
| `aura-ssr` | confidential | **Authorization Code** | a server can keep a secret, so it authenticates with a client secret. Standard flow only. |
| `aura-b2b` | confidential | **Client Credentials only** | machine-to-machine, no user. `standardFlowEnabled=false`, only `serviceAccountsEnabled=true`. Its service account gets *only* `analytics-reader`. |
| `aura-api` | confidential | none (introspection identity) | the Resource Server's own credentials, used only to call the token introspection endpoint. No login flow is enabled. |
| `aura-seeder` | confidential | **Client Credentials only** | bootstrap seeder; its service account gets *only* `catalog-writer` so it can create the initial products without a human admin. |

Every client has an **audience protocol mapper** that stamps `aud: "aura-api"` into the access
token, so the Resource Server can verify the token was meant for it.

### Seeded users (for demos)

| Username | Password | Realm roles |
|---|---|---|
| `admin@aura.com` | `admin123` | admin |
| `manager@aura.com` | `manager123` | manager |
| `user@aura.com` | `user123` | user |
| `mfa@aura.com` | `mfa123` | user (forced to enrol TOTP at first login) |

**Separation of duties:** staff accounts (`admin`, `manager`) deliberately do **not** hold the
`user` role. They manage the catalog/users and can browse the storefront, but the API rejects any
attempt to use customer-only endpoints (cart, checkout) with `403`. Shopping is done with a customer
account. Self-registered customers receive the `user` role automatically (it is a realm default role).

## Useful endpoints

- Admin console: http://localhost:8080  (master admin: `admin` / `admin`)
- OIDC discovery: http://localhost:8080/realms/aura/.well-known/openid-configuration
- JWKS (public signing keys used by the Resource Server): http://localhost:8080/realms/aura/protocol/openid-connect/certs
- Token endpoint: http://localhost:8080/realms/aura/protocol/openid-connect/token

## Quick manual test (client credentials → b2b token)

```
# request a token as the machine-to-machine client
curl.exe --% -s -X POST http://localhost:8080/realms/aura/protocol/openid-connect/token -d grant_type=client_credentials -d client_id=aura-b2b -d client_secret=b2b-secret

# the decoded access token contains aud=aura-api and realm role analytics-reader
```

## Get a user token for testing (authorization code + PKCE)

[`get-user-token.py`](get-user-token.py) runs the same authorization-code + PKCE flow the SPA uses,
but headless, and prints an access token. Useful for testing the Resource Server's RBAC.

```
python keycloak/get-user-token.py admin@aura.com admin123
```

## How the Resource Server validates these tokens

The API gateway (Resource Server) enforces two things on every protected route:
1. **token validation** – method 1 (default) verifies the JWT locally against this server's public
   keys (JWKS); method 2 (on `GET /api/me`) calls the **introspection endpoint** instead.
2. **role-based access control** – read catalog is public; cart/checkout/orders require `user`;
   catalog writes require `admin`/`manager`; delete requires `admin`.

Expected results: no token → `401`, bad/expired token → `401`, valid token but wrong role → `403`.

## User management, password recovery and 2FA (done by the authorization server)

Admins manage users through the API gateway, but the work is ultimately performed by Keycloak's
**admin REST API** (the gateway authenticates to it with the `aura-api` service account, which holds
`realm-management` roles). All routes below require an `admin` token:

| Endpoint | What it does (via Keycloak admin API) |
|---|---|
| `GET /api/admin/users` | list users with their app roles |
| `POST /api/admin/users` | create a user and assign a role (`{username,email,password,role}`) |
| `PUT /api/admin/users/:id/role` | switch a user's role |
| `POST /api/admin/users/:id/reset-password` | send a password-reset email (admin-initiated recovery) |
| `POST /api/admin/users/:id/require-mfa` | force TOTP (2fa) enrolment at next login |

**Password recovery** works two ways: the self-service *Forgot Password?* link on the login page,
and the admin-initiated reset above. Both send an email captured by **MailHog** — open the inbox at
http://localhost:8025 to see and click the link.

**2FA / MFA**: TOTP is enforced when a user has it configured. The seeded `mfa@aura.com` / `mfa123`
account (and anyone after `require-mfa`) is forced to enrol an authenticator app at next login.

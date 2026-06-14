# AURA - Web Security (OAuth2 / Keycloak)

Security documentation for the **Web Security**. On top of the existing AURA polyglot
e-commerce platform, this layer adds a complete **OAuth2 / OpenID Connect** security architecture built
around **Keycloak** as the Authorization Server, a token-validating **Resource Server**, and **three
different OAuth2 client types**, each using a different flow with minimal privileges.

> The non-security parts of the system (databases, microservices, Kubernetes) are documented in the
> main [`README.md`](README.md) and [`CHECKLIST.md`](CHECKLIST.md).

---

## 1. Core Features Overview

| # | Feature | How it is satisfied | Where |
|---|---|---|---|
| 1 | Multi-module system, Docker Compose | 13+ containers orchestrated by one compose file | [`docker-compose.yml`](docker-compose.yml) |
| 2 | OAuth2 in the security layer | Keycloak issues/signs tokens; every protected call carries a bearer token | whole system |
| 3 | Resource Server - richer CRUD API | products/variants/cart/checkout/orders/reviews + saga + analytics | [`backend/api-gateway`](backend/api-gateway) |
| 4 | Roles: more than Admin + User | `admin`, `manager`, `user` (+ technical `analytics-reader`, `catalog-writer`) | [`keycloak/realm-export.json`](keycloak/realm-export.json) |
| 5 | User management via the Authorization Server API | create user + assign role, change role, delete user (guarded), require/disable MFA - gateway proxies the **Keycloak Admin REST API** | [`adminApi.js`](backend/api-gateway/src/adminApi.js) |
| 6 | Password recovery | self-service *Forgot password* + admin-initiated reset email (captured by MailHog) | Keycloak + [`mailhog`](docker-compose.yml) |
| 7 | 2FA / MFA | TOTP: enforced (seeded `mfa@aura.com`), admin can require/disable it per user, status shown in the panel | Keycloak OTP policy |
| 8 | Token validation (server keys **or** introspection) | **both**: JWKS signature validation on all routes + token introspection on `/api/me` | [`auth.js`](backend/api-gateway/src/auth.js) |
| 9 | Client 1 - SPA, all endpoints | React SPA, Authorization Code + PKCE, uses every endpoint incl. admin user management | [`frontend/`](frontend) |
| 10 | Client 2 - Server-Side Rendering, selected endpoints | Express + EJS, Authorization Code (confidential), tokens kept server-side | [`ssr-client/`](ssr-client) |
| 11 | Client 3 - backend-to-backend, selected endpoints | worker, Client Credentials flow, no user/browser | [`b2b-client/`](b2b-client) |
| 12 | Authorization Server = Keycloak, minimal privileges per flow | 5 clients, each with exactly the flow it needs and nothing more | [`keycloak/`](keycloak) |
| 13 | External OAuth2-protected API (Google) | Google brokered as an Identity Provider; the SSR client calls the real Google userinfo API | [`configure-google-idp.sh`](keycloak/configure-google-idp.sh), [`ssr-client`](ssr-client/src/server.js) |

---

## 2. Architecture

```mermaid
flowchart TB
    subgraph clients["OAuth2 clients"]
        SPA["Client 1: SPA (React)<br/>public · Auth Code + PKCE"]
        SSR["Client 2: SSR (Express+EJS)<br/>confidential · Auth Code"]
        B2B["Client 3: b2b worker<br/>confidential · Client Credentials"]
    end

    subgraph kc["Keycloak - Authorization Server (realm: aura)"]
        IDP["Google Identity Provider<br/>(brokered)"]
    end

    subgraph rs["Resource Server"]
        GW["api-gateway<br/>validates JWT (JWKS) + RBAC<br/>+ introspection + admin proxy"]
        PG["pg-service"]
        MG["mongo-service"]
    end

    GOOGLE["Google OAuth2 API<br/>(external)"]
    MAIL["MailHog (SMTP inbox)"]

    SPA -- "login (OIDC)" --> kc
    SSR -- "login (OIDC)" --> kc
    B2B -- "token (client credentials)" --> kc
    kc <-- "federated login" --> IDP
    IDP <--> GOOGLE
    kc -- "password reset email" --> MAIL

    SPA -- "Bearer JWT" --> GW
    SSR -- "Bearer JWT" --> GW
    B2B -- "Bearer JWT" --> GW
    GW -- "fetch JWKS / introspect / admin API" --> kc
    SSR -- "Google token to userinfo" --> GOOGLE
    GW --> PG
    GW --> MG
```

### Services

| Service | Port | Purpose |
|---|---|---|
| `keycloak` + `keycloak-db` | 8080 | Authorization Server (realm imported as code) + its database |
| `keycloak-init` | - | one-shot: configures the Google IdP from `.env` (skips if no creds) |
| `mailhog` | 8025 | fake SMTP inbox that captures password-reset emails |
| `api-gateway` | 3000 | **Resource Server**: validates tokens, enforces RBAC, proxies the Keycloak Admin API |
| `pg-service` / `mongo-service` | 3001 / 3002 | domain microservices behind the gateway |
| `frontend` | 5173 | **Client 1** - React SPA |
| `ssr-client` | 4000 | **Client 2** - server-side-rendered app |
| `b2b-client` | - | **Client 3** - machine-to-machine worker |
| `redis`, `postgres`, `mongodb`, `seeder` | - | cache, datastores, one-shot catalog seeder |

---

## 3. Authorization Server (Keycloak)

The realm `aura` is defined as code in [`keycloak/realm-export.json`](keycloak/realm-export.json) and
imported on startup, so `docker compose up` needs **zero manual setup**.

### Roles

| Role | Purpose |
|---|---|
| `admin` | full access incl. user management + destructive operations |
| `manager` | catalog + review moderation (no user management, no delete) |
| `user` | authenticated customer (cart, checkout, orders) |
| `analytics-reader` | read-only analytics, held only by the b2b service account |
| `catalog-writer` | narrow catalog write, held only by the bootstrap seeder |

### Clients - minimal privileges per OAuth2 flow

| Client | Type | Enabled flow | Why these are the minimal privileges |
|---|---|---|---|
| `aura-spa` | public | Authorization Code **+ PKCE** | a browser cannot keep a secret → public + PKCE; only the standard flow is on |
| `aura-ssr` | confidential | Authorization Code | a server can keep a secret; only the standard flow is on |
| `aura-b2b` | confidential | **Client Credentials only** | machine-to-machine; standard flow off, only the service account is on |
| `aura-api` | confidential | service account only | the Resource Server's own identity (token introspection + Admin API) |
| `aura-seeder` | confidential | Client Credentials only | bootstrap catalog seeding |

Each access token is stamped with `aud: aura-api` by an audience mapper so the Resource Server can
verify the token was meant for it.

### Demo accounts

| Username | Password | Role |
|---|---|---|
| `admin@aura.com` | `admin123` | admin |
| `manager@aura.com` | `manager123` | manager |
| `user@aura.com` | `user123` | user |
| `mfa@aura.com` | `mfa123` | user (forced to enrol TOTP) |

Keycloak admin console: http://localhost:8080 (`admin` / `admin`).

---

## 4. Resource Server (token validation + RBAC)

The API gateway validates every token two ways (the spec allows either; both are demonstrated):

1. **JWKS / server-key validation** (default, all protected routes): the JWT signature, `iss`, `aud`
   and `exp` are verified locally against Keycloak's public keys - no network call per request.
2. **Token introspection** (on `GET /api/me`): the gateway calls Keycloak's introspection endpoint
   as the confidential `aura-api` client.

### RBAC matrix

| Endpoint | Required role |
|---|---|
| `GET /api/products`, `/api/products/:id`, `/api/categories` | public |
| `POST /api/products` | admin, manager, catalog-writer |
| `PUT /api/products/:id`, `PATCH .../price` | admin, manager |
| `DELETE /api/products/:id` | admin |
| `POST /api/reviews/:id/moderate` | admin, manager |
| `GET/POST /api/cart/...`, `POST /api/checkout`, `GET .../orders`, cancel | user |
| `GET /api/me` | any authenticated (introspection) |
| `GET /api/analytics` | admin, analytics-reader |
| `/api/admin/users/**` | admin |

Expected outcomes: **no token → 401**, **bad/expired token → 401**, **valid token, wrong role → 403**.

**Separation of duties:** staff accounts (`admin`, `manager`) deliberately do **not** hold the `user`
role, so the system rejects (403) any attempt to use customer endpoints (cart/checkout) with a staff
token. Shopping is done with a customer account.

---

## 5. The three OAuth2 clients

### Client 1 - SPA (React) - Authorization Code + PKCE
Public client. Login/registration redirect to Keycloak; the token lives in the browser and is attached
to every API call. Roles from the token drive the UI (storefront vs. admin panel). Uses **all** API
endpoints, including the admin **User Management** page.

### Client 2 - SSR (Express + EJS) - Authorization Code (confidential)
Server-rendered. The token is exchanged and stored **server-side** in the session; the browser only
holds an opaque, httpOnly session cookie - never a token. Uses selected endpoints: catalog, the user's
orders, identity (`/api/me`), and the Google profile page.

### Client 3 - b2b worker - Client Credentials
No user, no browser. Authenticates as the `aura-b2b` service account, obtains a token carrying only
`analytics-reader`, and periodically pulls `GET /api/analytics`. It can read analytics and nothing else
(e.g. it gets 403 if it tries to create a product) - exactly the minimal privilege the flow needs.

---

## 6. User management, password recovery, 2FA

Admins manage users through the gateway, but the work is performed by the **Keycloak Admin REST API**
(the gateway authenticates with the `aura-api` service account, which holds `realm-management` roles):

| Endpoint (admin only) | Action |
|---|---|
| `GET /api/admin/users` | list users + roles + MFA status |
| `POST /api/admin/users` | create user and assign a role |
| `PUT /api/admin/users/:id/role` | change a user's role |
| `POST /api/admin/users/:id/reset-password` | send a password-reset email |
| `POST /api/admin/users/:id/require-mfa` | force TOTP enrolment |
| `POST /api/admin/users/:id/remove-mfa` | disable TOTP (delete the OTP credential) |
| `DELETE /api/admin/users/:id` | delete a user |

**Password recovery** works two ways - the self-service *Forgot Password?* link and the admin-initiated
reset - both send an email captured by **MailHog** (http://localhost:8025).
**2FA/MFA**: TOTP is enforced; `mfa@aura.com` (or any user after `require-mfa`) must enrol an
authenticator app at next login. The admin can also disable it (`remove-mfa`), and the panel shows each
user's MFA status (`on` / `required` / `off`).

**Delete guards (defense in depth):** the panel hides the delete button for the logged-in admin and for
machine `service-account-*` identities, **and** the gateway independently rejects those deletions
(`400`), so the rule holds even if the UI is bypassed.

---

## 7. External OAuth2 API - Google

Google is configured as a **brokered Identity Provider** in Keycloak (a *Sign in with Google* button
appears on the AURA login page). When a user signs in with Google, Keycloak stores the Google access
token. The SSR client then reads that token from Keycloak's broker endpoint and calls the **real Google
userinfo API** (`https://www.googleapis.com/oauth2/v3/userinfo`), rendering the Google profile - a
concrete use of an external OAuth2-protected API.

The Google client id/secret are kept in `.env` (git-ignored) and applied by the `keycloak-init` job
([`configure-google-idp.sh`](keycloak/configure-google-idp.sh)); they are never committed.

---

## 8. Security considerations & production hardening

This is a graded **dev/demo** environment. The OAuth2/RBAC design is production-shaped, but a few
settings are deliberately relaxed for local running; this section is explicit about them.

| Topic | In this demo | In production |
|---|---|---|
| **Transport (TLS)** | HTTP on `localhost`; Keycloak runs `start-dev`, realm `sslRequired: none` | HTTPS everywhere: Keycloak behind a TLS proxy, `sslRequired: external`, `https://` redirect URIs, `Secure` cookies |
| **Secrets** | client secrets + Google creds in `.env` (git-ignored) | injected from a secret manager / vault, never in the image or repo |
| **Token lifetime** | short-lived access tokens, refresh handled per client | same, plus rotation and shorter TTLs |

**Defense in depth.** Every rule is enforced on the **server**, not just in the UI: the SPA hides
buttons by role, but the gateway re-checks the token's roles (`requireRole`) on every protected route,
and the user-delete guards (self / service account) are enforced in the gateway too.

**Token integrity & audience.** Tokens are signed by Keycloak (RS256) and verified via JWKS - a client
cannot forge a token or add roles. The `aud: aura-api` claim means a token minted for another audience
is rejected even if its signature is valid (prevents token reuse across APIs).

**Auth-code protection.** The Authorization Code flow is protected by `state` (CSRF) and **PKCE**
(`code_verifier` / `code_challenge`, S256), so an intercepted authorization code cannot be exchanged for
tokens.

**Token storage per client.** SPA - browser memory (not `localStorage`); SSR - server-side session, the
browser holds only an httpOnly cookie; b2b - process memory. The Google access token never reaches the
browser - it is read server-side from Keycloak's broker endpoint.

---

## 9. Key flows (sequence diagrams)

**SPA login - Authorization Code + PKCE**
```mermaid
sequenceDiagram
    participant U as User (browser)
    participant SPA
    participant KC as Keycloak
    participant API as Resource Server
    U->>SPA: open app
    SPA->>KC: redirect to /auth (code_challenge = S256)
    U->>KC: authenticate
    KC-->>SPA: redirect back with authorization code
    SPA->>KC: exchange code + code_verifier for tokens
    KC-->>SPA: access + id + refresh tokens
    SPA->>API: GET /api/... (Authorization: Bearer)
    API->>KC: fetch JWKS (cached)
    API-->>SPA: 200 (signature + aud + role OK)
```

**b2b - Client Credentials**
```mermaid
sequenceDiagram
    participant W as b2b worker
    participant KC as Keycloak
    participant API as Resource Server
    W->>KC: POST /token (grant_type=client_credentials, id+secret)
    KC-->>W: access token (role: analytics-reader)
    W->>API: GET /api/analytics (Bearer)
    API-->>W: 200 analytics  (POST /api/products would be 403)
```

---

## 10. Run & demo

```bash
cp .env.example .env          # optionally add GOOGLE_CLIENT_ID / SECRET for the Google demo
docker compose up -d --build
```

- SPA: http://localhost:5173 · SSR: http://localhost:4000 · MailHog: http://localhost:8025
- Keycloak: http://localhost:8080 (`admin`/`admin`)

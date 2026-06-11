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

### Clients - each with the minimal privileges for its OAuth2 flow

| Client | Type | OAuth2 flow | Why these settings |
|---|---|---|---|
| `aura-spa` | public | **Authorization Code + PKCE** | a browser SPA cannot keep a secret, so it is a public client and uses PKCE (`pkce.code.challenge.method=S256`). Only the standard (auth code) flow is on. |
| `aura-ssr` | confidential | **Authorization Code** | a server can keep a secret, so it authenticates with a client secret. Standard flow only. |
| `aura-b2b` | confidential | **Client Credentials only** | machine-to-machine, no user. `standardFlowEnabled=false`, only `serviceAccountsEnabled=true`. Its service account gets *only* `analytics-reader`. |

Every client has an **audience protocol mapper** that stamps `aud: "aura-api"` into the access
token, so the Resource Server can verify the token was meant for it.

### Seeded users (for demos)

| Username | Password | Realm roles |
|---|---|---|
| `admin@aura.com` | `admin123` | admin, user |
| `manager@aura.com` | `manager123` | manager, user |
| `user@aura.com` | `user123` | user |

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

# AURA SSR client (Client 2)

The project's **second OAuth2 client**: a server-side-rendered web app (Express + EJS) that uses the
**Authorization Code flow** as a **confidential client** (`aura-ssr`, authenticates with a secret).

It is deliberately different from the SPA (Client 1):

| | SPA (Client 1) | SSR (Client 2) |
|---|---|---|
| Client type | public | **confidential** (has a secret) |
| Flow | Authorization Code + PKCE | **Authorization Code** (+ PKCE + state) |
| Where the token lives | in the browser | **on the server, in the session** |
| What the browser holds | the access token | only an **opaque, httpOnly session cookie** |
| Rendering | client-side React | **server-side EJS** |

## Flow

1. `/login` builds the authorization request (state + PKCE) and redirects the browser to Keycloak.
2. Keycloak authenticates the user and redirects back to `/callback` with a `code`.
3. The server exchanges the `code` for tokens **server-to-server** (using the client secret), and stores
   the tokens in the server-side session. The browser never sees them.
4. Protected pages call the Resource Server with the session's access token and render HTML.

Because the public issuer URL (`http://localhost:8080`) differs from the in-network one
(`http://keycloak:8080`), the issuer metadata is built by hand: browser-facing endpoints use the
public URL, backchannel endpoints (token, jwks) use the internal URL.

## Selected API endpoints used

- `GET /api/products` - catalog page (`/catalog`)
- `GET /api/users/<sub>/orders` - the logged-in user's orders (`/orders`, protected, per-user)
- `GET /api/me` - identity + roles, validated by the Resource Server via introspection (`/me`)

## Minimal privileges

The `aura-ssr` client has **only** the standard (authorization code) flow enabled - no direct grants,
no service account - matching exactly what this flow needs.

## Run / demo

Part of `docker compose up`. Open http://localhost:4000, click **Login**, sign in as
`user@aura.com` / `user123`, then browse Catalog / My Orders / Identity.

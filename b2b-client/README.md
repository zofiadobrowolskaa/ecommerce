# AURA b2b worker (Client 3)

The project's **third OAuth2 client**: a **backend-to-backend** worker that talks to the API with
**no user and no browser** involved.

## Flow: Client Credentials

1. The worker authenticates to Keycloak as the **`aura-b2b` service account** (client id + secret).
2. Keycloak returns an access token carrying the single realm role **`analytics-reader`**.
3. The worker calls the protected analytics endpoint `GET /api/analytics` with that token and logs the
   result. It repeats on a fixed interval, caching the token until it is about to expire.

## Minimal privileges

`aura-b2b` has **only** the service-account (client credentials) flow enabled - no standard flow, no
direct grants - and its service account holds **only** `analytics-reader`. So this client can read the
analytics feed and *nothing else*: e.g. it cannot create products or manage users (those need other
roles), and the resource server returns `403` if it tries. This is exactly the minimal privilege the
client-credentials flow needs.

## Selected endpoint used

- `GET /api/analytics` - a machine-only feed combining the Postgres order report (Prisma raw SQL) and
  the Mongo top-rated products (aggregation pipeline). Gated to the `analytics-reader` role.

## Run / demo

Part of `docker compose up`. Watch it work:

```bash
docker compose logs -f b2b-client
# [b2b] analytics ok @ ... | orders=.. revenue=.. topRated=..
```

// oauth2 token validation + role-based access control for the resource server.
// the gateway never issues tokens; it only verifies tokens minted by keycloak.
const { createRemoteJWKSet, jwtVerify } = require('jose');
const axios = require('axios');

// auth is disabled only for the data-layer e2e suite, which has no keycloak tokens.
// every real deployment runs with AUTH_ENABLED=true (the default).
const AUTH_ENABLED = (process.env.AUTH_ENABLED || 'true') !== 'false';

// the exact issuer baked into every token; tokens from any other issuer are rejected
const ISSUER = process.env.KEYCLOAK_ISSUER || 'http://localhost:8080/realms/aura';
// every access token must target this audience (stamped by the keycloak audience mapper)
const AUDIENCE = process.env.AUTH_AUDIENCE || 'aura-api';
// network-reachable jwks endpoint; jose downloads + caches the public signing keys from here
const JWKS_URI = process.env.KEYCLOAK_JWKS_URI || 'http://localhost:8080/realms/aura/protocol/openid-connect/certs';

// introspection endpoint + the confidential client the resource server uses to call it
const INTROSPECT_URI = process.env.KEYCLOAK_INTROSPECT_URI || 'http://localhost:8080/realms/aura/protocol/openid-connect/token/introspect';
const API_CLIENT_ID = process.env.API_CLIENT_ID || 'aura-api';
const API_CLIENT_SECRET = process.env.API_CLIENT_SECRET || 'api-secret';

// lazily-initialised remote key set: keys are fetched on first verify, then cached and rotated
const jwks = createRemoteJWKSet(new URL(JWKS_URI));

// keep 401/403 responses in the same { error, code, details } envelope the gateway uses everywhere
function deny(res, status, error, details) {
  return res.status(status).json({ error, code: status, details: details ?? null });
}

// extracts the raw token from the "Authorization: Bearer <token>" header
function bearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

// flattens the keycloak claims we care about into req.user for downstream role checks
function toUser(claims) {
  return {
    sub: claims.sub,
    username: claims.preferred_username || claims.azp,
    roles: (claims.realm_access && claims.realm_access.roles) || []
  };
}

// METHOD 1 (default on all protected routes): validate the jwt locally using keycloak's public keys.
// no network call per request after the keys are cached - signature, issuer, audience and expiry are
// all checked by jose in a single jwtVerify call.
async function requireAuth(req, res, next) {
  if (!AUTH_ENABLED) return next();
  const token = bearer(req);
  if (!token) return deny(res, 401, 'unauthorized', 'missing bearer token');
  try {
    const { payload } = await jwtVerify(token, jwks, { issuer: ISSUER, audience: AUDIENCE });
    req.user = toUser(payload);
    next();
  } catch (e) {
    // covers bad signature, wrong issuer/audience and expired tokens
    return deny(res, 401, 'unauthorized', 'invalid or expired token');
  }
}

// METHOD 2 (demonstration, used on /api/me): validate the jwt by asking keycloak directly.
// this is the "introspection endpoint" alternative the spec mentions alongside server-key validation.
async function requireAuthIntrospection(req, res, next) {
  if (!AUTH_ENABLED) return next();
  const token = bearer(req);
  if (!token) return deny(res, 401, 'unauthorized', 'missing bearer token');
  try {
    // the resource server authenticates as a confidential client to introspect the caller's token
    const body = new URLSearchParams({ client_id: API_CLIENT_ID, client_secret: API_CLIENT_SECRET, token });
    const { data } = await axios.post(INTROSPECT_URI, body.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    });
    // keycloak reports active:false for expired, revoked or otherwise invalid tokens
    if (!data.active) return deny(res, 401, 'unauthorized', 'token is not active');
    req.user = toUser(data);
    next();
  } catch (e) {
    return deny(res, 401, 'unauthorized', 'introspection failed');
  }
}

// role guard, chained after requireAuth: passes only if the caller holds one of the allowed roles
function requireRole(...allowed) {
  return (req, res, next) => {
    if (!AUTH_ENABLED) return next();
    const roles = (req.user && req.user.roles) || [];
    if (roles.some((r) => allowed.includes(r))) return next();
    return deny(res, 403, 'forbidden', `requires one of roles: ${allowed.join(', ')}`);
  };
}

module.exports = { requireAuth, requireAuthIntrospection, requireRole, AUTH_ENABLED };

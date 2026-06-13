// aura ssr client - oauth2 confidential client using the Authorization Code flow.
// unlike the spa, this app renders pages on the server and keeps the tokens in a server-side
// session; the browser only ever holds a session cookie, never an access token.
const path = require('path');
const express = require('express');
const session = require('express-session');
const axios = require('axios');
const { Issuer, generators } = require('openid-client');

const PORT = process.env.PORT || 4000;

// public (browser-facing) keycloak url: the browser must be able to reach this for redirects
const KC_PUBLIC = process.env.KEYCLOAK_ISSUER || 'http://localhost:8080/realms/aura';
// internal (backchannel) keycloak url: this server uses it for token exchange + jwks
const KC_INTERNAL = process.env.KEYCLOAK_INTERNAL || 'http://localhost:8080/realms/aura';

const CLIENT_ID = process.env.SSR_CLIENT_ID || 'aura-ssr';
const CLIENT_SECRET = process.env.SSR_CLIENT_SECRET || 'ssr-secret';
const REDIRECT_URI = process.env.SSR_REDIRECT_URI || 'http://localhost:4000/callback';
const POST_LOGOUT = process.env.SSR_POST_LOGOUT || 'http://localhost:4000/';
const API_BASE = process.env.API_BASE_URL || 'http://localhost:3000';
// product images are hosted by the frontend; the browser loads them from this origin
const IMAGE_BASE = process.env.IMAGE_BASE || 'http://localhost:5173';

// the resource server trusts tokens whose issuer is the public url, so openid-client must validate
// the id_token against that issuer. token exchange + jwks however go over the internal docker url,
// so we assemble the issuer metadata by hand instead of relying on auto-discovery.
const issuer = new Issuer({
  issuer: KC_PUBLIC,
  authorization_endpoint: `${KC_PUBLIC}/protocol/openid-connect/auth`, // browser redirect
  token_endpoint: `${KC_INTERNAL}/protocol/openid-connect/token`, // backchannel
  jwks_uri: `${KC_INTERNAL}/protocol/openid-connect/certs`, // backchannel
  userinfo_endpoint: `${KC_INTERNAL}/protocol/openid-connect/userinfo`,
  end_session_endpoint: `${KC_PUBLIC}/protocol/openid-connect/logout`, // browser redirect
});

// confidential client: authenticates to the token endpoint with its client secret
const client = new issuer.Client({
  client_id: CLIENT_ID,
  client_secret: CLIENT_SECRET,
  redirect_uris: [REDIRECT_URI],
  response_types: ['code'],
});

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));
app.use(express.static(path.join(__dirname, '..', 'public')));

// server-side session holds the tokens; only its id is sent to the browser as a cookie
app.use(session({
  secret: process.env.SESSION_SECRET || 'ssr-dev-secret',
  resave: false,
  saveUninitialized: false,
}));

// liveness endpoint for the docker healthcheck
app.get('/health', (req, res) => res.json({ status: 'ok', service: 'ssr-client' }));

// flattens an openid-client TokenSet into the small shape we keep in the session
function storeTokens(tokenSet) {
  return {
    access_token: tokenSet.access_token,
    refresh_token: tokenSet.refresh_token,
    id_token: tokenSet.id_token,
    expires_at: tokenSet.expires_at, // unix seconds
    claims: tokenSet.claims(),       // id-token claims (sub, email, name, ...)
  };
}

// only allow a route through if the session already holds tokens
function requireLogin(req, res, next) {
  if (!req.session.tokens) return res.redirect('/login');
  next();
}

// returns a usable access token, transparently refreshing it when it is about to expire
async function accessToken(req) {
  const t = req.session.tokens;
  if (t.expires_at && Date.now() / 1000 > t.expires_at - 15 && t.refresh_token) {
    const refreshed = await client.refresh(t.refresh_token);
    req.session.tokens = storeTokens(refreshed);
    return req.session.tokens.access_token;
  }
  return t.access_token;
}

// home: shows who is logged in (if anyone) and links to the protected pages
app.get('/', (req, res) => {
  res.render('home', { user: req.session.tokens?.claims || null });
});

// start login: build the authorization-code request with state (csrf) + pkce, then redirect to keycloak
app.get('/login', (req, res) => {
  const state = generators.state();
  const code_verifier = generators.codeVerifier();
  const code_challenge = generators.codeChallenge(code_verifier);
  // the verifier + state are kept server-side and checked back in the callback
  req.session.auth = { state, code_verifier };
  res.redirect(client.authorizationUrl({
    scope: 'openid profile email',
    state,
    code_challenge,
    code_challenge_method: 'S256',
  }));
});

// callback: exchange the authorization code for tokens (server-to-server), then store them
app.get('/callback', async (req, res) => {
  try {
    const params = client.callbackParams(req);
    const { state, code_verifier } = req.session.auth || {};
    const tokenSet = await client.callback(REDIRECT_URI, params, { state, code_verifier });
    req.session.tokens = storeTokens(tokenSet);
    delete req.session.auth;
    res.redirect('/');
  } catch (e) {
    res.status(500).render('error', { message: `Login failed: ${e.message}` });
  }
});

// selected endpoint 1 - catalog: render the product list fetched from the API
app.get('/catalog', requireLogin, async (req, res) => {
  try {
    const token = await accessToken(req);
    const { data } = await axios.get(`${API_BASE}/api/products`, { headers: { Authorization: `Bearer ${token}` } });
    res.render('catalog', { products: data, user: req.session.tokens.claims, imageBase: IMAGE_BASE });
  } catch (e) {
    res.status(502).render('error', { message: 'Could not load the catalog.' });
  }
});

// selected endpoint 2 - my orders: a protected, per-user endpoint (requires the customer role)
app.get('/orders', requireLogin, async (req, res) => {
  const token = await accessToken(req);
  const sub = req.session.tokens.claims.sub;
  try {
    const { data } = await axios.get(`${API_BASE}/api/users/${sub}/orders`, { headers: { Authorization: `Bearer ${token}` } });
    res.render('orders', { orders: data, user: req.session.tokens.claims, error: null });
  } catch (e) {
    // 403 here proves rbac: a non-customer (e.g. admin) token is rejected by the resource server
    const error = e.response?.status === 403
      ? 'This account has no customer role, so it cannot view orders.'
      : 'Could not load your orders.';
    res.render('orders', { orders: [], user: req.session.tokens.claims, error });
  }
});

// selected endpoint 3 - identity: the resource server validates the token via introspection
app.get('/me', requireLogin, async (req, res) => {
  try {
    const token = await accessToken(req);
    const { data } = await axios.get(`${API_BASE}/api/me`, { headers: { Authorization: `Bearer ${token}` } });
    res.render('me', { me: data, user: req.session.tokens.claims });
  } catch (e) {
    res.status(502).render('error', { message: 'Could not load identity.' });
  }
});

// external oauth2 api (google): retrieve the user's google access token that keycloak stored when
// they signed in with google, then call real google api (userinfo) with it and render the result.
app.get('/google', requireLogin, async (req, res) => {
  try {
    const token = await accessToken(req);
    // keycloak's broker endpoint returns the stored google token for the current user.
    // this works only if the user logged in via "sign in with google".
    const brokerRes = await axios.get(`${KC_INTERNAL}/broker/google/token`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    // keycloak forwards google's token response; it may be json or form-encoded - handle both
    let googleToken;
    if (typeof brokerRes.data === 'object' && brokerRes.data.access_token) {
      googleToken = brokerRes.data.access_token;
    } else {
      googleToken = new URLSearchParams(brokerRes.data).get('access_token');
    }
    // call google's external, oauth2-protected userinfo api with the google token
    const profile = await axios.get('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${googleToken}` }
    });
    res.render('google', { profile: profile.data, user: req.session.tokens.claims, error: null });
  } catch (e) {
    // most common reason: the user did not sign in with google, so no google token is stored
    res.render('google', {
      profile: null,
      user: req.session.tokens.claims,
      error: 'No linked Google identity. Log out and use "Sign in with Google" on the login page first.'
    });
  }
});

// rp-initiated logout: end the keycloak session and clear ours
app.get('/logout', (req, res) => {
  const idToken = req.session.tokens?.id_token;
  req.session.destroy(() => {
    res.redirect(client.endSessionUrl({ id_token_hint: idToken, post_logout_redirect_uri: POST_LOGOUT }));
  });
});

app.listen(PORT, () => console.log(`ssr-client listening on port ${PORT}`));

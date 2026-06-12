// aura b2b worker (client 3) - oauth2 client credentials flow.
// this is a machine-to-machine client: there is no user and no browser. it authenticates as the
// aura-b2b service account, gets an access token, and periodically pulls the analytics feed.

const TOKEN_URI = process.env.KEYCLOAK_TOKEN_URI || 'http://localhost:8080/realms/aura/protocol/openid-connect/token';
const CLIENT_ID = process.env.B2B_CLIENT_ID || 'aura-b2b';
const CLIENT_SECRET = process.env.B2B_CLIENT_SECRET || 'b2b-secret';
const API_BASE = process.env.API_BASE_URL || 'http://localhost:3000';
const ANALYTICS_PATH = process.env.ANALYTICS_PATH || '/api/analytics';
const INTERVAL = Number(process.env.POLL_INTERVAL_MS || 20000);

// cache the token so we don't ask keycloak for a new one on every poll
let cache = { token: null, exp: 0 };

// obtains an access token using the client credentials grant (client id + secret, no user)
async function getToken() {
  if (cache.token && Date.now() < cache.exp) return cache.token;
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET
  });
  const res = await fetch(TOKEN_URI, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  if (!res.ok) throw new Error(`token request failed: ${res.status}`);
  const data = await res.json();
  // refresh ~15s before the token expires
  cache = { token: data.access_token, exp: Date.now() + (data.expires_in - 15) * 1000 };
  return cache.token;
}

// one analytics poll: get a token, call the protected endpoint, log the result
async function poll() {
  try {
    const token = await getToken();
    const res = await fetch(`${API_BASE}${ANALYTICS_PATH}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) {
      console.error(`[b2b] analytics request rejected: HTTP ${res.status}`);
      return;
    }
    const data = await res.json();
    console.log(
      `[b2b] analytics ok @ ${data.generatedAt} | orders=${data.orders?.totalOrders} ` +
      `revenue=${data.orders?.revenue} topRated=${(data.topRatedProducts || []).length}`
    );
  } catch (e) {
    console.error('[b2b] poll error:', e.message);
  }
}

console.log(`[b2b] worker started - polling ${API_BASE}${ANALYTICS_PATH} every ${INTERVAL}ms via client credentials`);
// run once immediately, then on a fixed interval
poll();
setInterval(poll, INTERVAL);

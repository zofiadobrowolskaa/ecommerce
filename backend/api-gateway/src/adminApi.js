// thin client over keycloak's admin rest api.
// the resource server exposes user management to admins, but the work is ultimately done by the
// authorization server (keycloak) - this module is just the authenticated proxy in between.
const axios = require('axios');

// these are the "app" roles a user can be switched between via the admin api
const APP_ROLES = ['admin', 'manager', 'user'];

// keycloak base url + realm; the same confidential client used for introspection authenticates here
const BASE = process.env.KEYCLOAK_BASE_URL || 'http://localhost:8080';
const REALM = process.env.KEYCLOAK_REALM || 'aura';
const TOKEN_URI = process.env.KEYCLOAK_TOKEN_URI || `${BASE}/realms/${REALM}/protocol/openid-connect/token`;
const CLIENT_ID = process.env.API_CLIENT_ID || 'aura-api';
const CLIENT_SECRET = process.env.API_CLIENT_SECRET || 'api-secret';

// the admin rest api root for our realm
const ADMIN = `${BASE}/admin/realms/${REALM}`;

// cached service-account token so we do not request a new one on every admin call
let cached = { token: null, exp: 0 };

// obtains (and caches) an admin access token via the client credentials grant.
// the aura-api service account carries the realm-management roles that authorize these calls.
async function getAdminToken() {
  if (cached.token && Date.now() < cached.exp) return cached.token;
  const body = new URLSearchParams({
    grant_type: 'client_credentials', client_id: CLIENT_ID, client_secret: CLIENT_SECRET
  });
  const { data } = await axios.post(TOKEN_URI, body.toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
  });
  // refresh ~15s before the token actually expires to avoid edge-of-expiry failures
  cached = { token: data.access_token, exp: Date.now() + (data.expires_in - 15) * 1000 };
  return cached.token;
}

// builds the Authorization header every admin call needs
async function authHeader() {
  return { Authorization: `Bearer ${await getAdminToken()}` };
}

// looks up a realm role's full representation (id + name), required by the role-mapping endpoints
async function getRealmRole(name) {
  const { data } = await axios.get(`${ADMIN}/roles/${name}`, { headers: await authHeader() });
  return data;
}

// returns the realm roles currently mapped to a user, filtered to our app roles
async function getUserRoles(userId) {
  const { data } = await axios.get(`${ADMIN}/users/${userId}/role-mappings/realm`, { headers: await authHeader() });
  return data.map((r) => r.name).filter((n) => APP_ROLES.includes(n));
}

// lists users with their app roles (for the admin panel)
async function listUsers() {
  const { data } = await axios.get(`${ADMIN}/users`, { headers: await authHeader() });
  // resolve each user's app roles in parallel
  return Promise.all(data.map(async (u) => {
    const roles = await getUserRoles(u.id);
    // self-registered customers don't get a directly-mapped app role - they only hold the realm's
    // default composite (which grants 'user'). show them as 'user' instead of an empty cell.
    // machine clients (service-account-*) are not customers, so they stay as-is.
    const display = roles.length === 0 && !(u.username || '').startsWith('service-account-')
      ? ['user']
      : roles;
    // mfa status, derived cheaply from fields already on the list response
    // on - the user has a configured TOTP credential
    // required - admin asked for 2fa but the user has not set it up yet (pending CONFIGURE_TOTP)
    // off - no 2fa
    const mfa = u.totp
      ? 'on'
      : ((u.requiredActions || []).includes('CONFIGURE_TOTP') ? 'required' : 'off');
    return { id: u.id, username: u.username, email: u.email, enabled: u.enabled, roles: display, mfa };
  }));
}

// creates a user with a permanent password, then assigns the requested role
async function createUser({ username, email, password, role, firstName, lastName }) {
  const headers = await authHeader();
  // step 1: create the account. firstName/lastName are filled so the profile is complete and
  // keycloak does not force a VERIFY_PROFILE action that would block the first login.
  const res = await axios.post(`${ADMIN}/users`, {
    username, email, enabled: true, emailVerified: true,
    firstName: firstName || username.split('@')[0],
    lastName: lastName || 'AURA',
    credentials: [{ type: 'password', value: password, temporary: false }]
  }, { headers });
  // keycloak returns the new user's id in the Location header
  const userId = res.headers.location.split('/').pop();
  // step 2: map the requested realm role onto the new user
  await axios.post(`${ADMIN}/users/${userId}/role-mappings/realm`, [await getRealmRole(role)], { headers });
  return { id: userId, username, email, role };
}

// switches a user's role: removes any current app roles, then assigns the new one
async function setUserRole(userId, role) {
  const headers = await authHeader();
  const current = await getUserRoles(userId);
  // remove every app role the user currently has so roles stay mutually exclusive
  if (current.length) {
    const toRemove = await Promise.all(current.map(getRealmRole));
    await axios.delete(`${ADMIN}/users/${userId}/role-mappings/realm`, { headers, data: toRemove });
  }
  // assign the target role
  await axios.post(`${ADMIN}/users/${userId}/role-mappings/realm`, [await getRealmRole(role)], { headers });
  return { id: userId, role };
}

// asks keycloak to email the user a password-reset link (admin-initiated password recovery).
// the email lands in mailhog.
async function sendPasswordReset(userId) {
  await axios.put(`${ADMIN}/users/${userId}/execute-actions-email`, ['UPDATE_PASSWORD'], { headers: await authHeader() });
}

// forces the user to set up TOTP (2fa) at their next login by adding the required action
async function requireMfa(userId) {
  await axios.put(`${ADMIN}/users/${userId}`, { requiredActions: ['CONFIGURE_TOTP'] }, { headers: await authHeader() });
}

// disables 2fa for a user: deletes their TOTP credential(s) so login no longer asks for a code,
// and clears any pending CONFIGURE_TOTP action so they are not re-prompted to set it up.
async function removeMfa(userId) {
  const headers = await authHeader();
  // 1) remove every otp (totp) credential the user has
  const { data: creds } = await axios.get(`${ADMIN}/users/${userId}/credentials`, { headers });
  await Promise.all((creds || [])
    .filter((c) => c.type === 'otp')
    .map((c) => axios.delete(`${ADMIN}/users/${userId}/credentials/${c.id}`, { headers })));
  // 2) drop only the CONFIGURE_TOTP required action, keeping any others intact
  const { data: user } = await axios.get(`${ADMIN}/users/${userId}`, { headers });
  const requiredActions = (user.requiredActions || []).filter((a) => a !== 'CONFIGURE_TOTP');
  await axios.put(`${ADMIN}/users/${userId}`, { requiredActions }, { headers });
}

// fetches a single user's keycloak representation (used to guard deletion)
async function getUser(userId) {
  const { data } = await axios.get(`${ADMIN}/users/${userId}`, { headers: await authHeader() });
  return data;
}

// permanently deletes a user account from keycloak
async function deleteUser(userId) {
  await axios.delete(`${ADMIN}/users/${userId}`, { headers: await authHeader() });
}

module.exports = { APP_ROLES, listUsers, getUser, createUser, setUserRole, sendPasswordReset, requireMfa, removeMfa, deleteUser };

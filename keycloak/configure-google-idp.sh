#!/usr/bin/env bash
# Registers Google as a brokered Identity Provider ("Sign in with Google") in the aura realm.
# Runs once, as the keycloak-init job, after Keycloak is healthy. The Google client id/secret come
# from .env (never committed), so this is how the secret stays out of the realm-export.json.
# NOTE: this file MUST keep LF line endings - it runs in a Linux container and CRLF would break bash
# (enforced by .gitattributes).
set -e
if [ -z "${GOOGLE_CLIENT_ID}" ]; then
  echo "[google-idp] GOOGLE_CLIENT_ID not set - skipping Google identity provider setup"
  exit 0
fi

# kcadm.sh is Keycloak's admin CLI; we use it to talk to the admin REST API from the command line.
KCADM=/opt/keycloak/bin/kcadm.sh

# Log in to Keycloak as the master-realm admin so the following commands are authorized.
echo "[google-idp] authenticating to keycloak..."
"$KCADM" config credentials --server http://keycloak:8080 --realm master \
  --user "${KC_ADMIN_USER}" --password "${KC_ADMIN_PASSWORD}"

# Remove any previous "google" provider first, so re-running this job is safe (idempotent).
echo "[google-idp] (re)creating the 'google' identity provider in realm aura..."
"$KCADM" delete identity-provider/instances/google -r aura 2>/dev/null || true

# Create the Google identity provider in the aura realm. Flags explained:
#   alias/providerId=google   -> this is the built-in Google social login
#   enabled=true              -> show the "Sign in with Google" button on the login page
#   trustEmail=true           -> trust the email Google already verified (no extra verification step)
#   storeToken=true           -> SAVE Google's access token on login, so our app can reuse it later
#   addReadTokenRoleOnCreate  -> grant federated users the role that lets the app read that stored token
#   config.clientId/Secret    -> our Google OAuth2 app credentials (from .env)
#   defaultScope              -> what we ask Google for (identity + profile + email)
#   syncMode=IMPORT           -> copy Google profile into the local user on first login
#   useJwksUrl=true           -> verify Google's id_token signature via Google's published keys
"$KCADM" create identity-provider/instances -r aura \
  -s alias=google \
  -s providerId=google \
  -s enabled=true \
  -s trustEmail=true \
  -s storeToken=true \
  -s addReadTokenRoleOnCreate=true \
  -s "config.clientId=${GOOGLE_CLIENT_ID}" \
  -s "config.clientSecret=${GOOGLE_CLIENT_SECRET}" \
  -s 'config.defaultScope=openid profile email' \
  -s 'config.syncMode=IMPORT' \
  -s 'config.useJwksUrl=true'

echo "[google-idp] done - 'Sign in with Google' is now available on the aura login page"

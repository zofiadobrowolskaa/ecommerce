#!/usr/bin/env bash
# configures google as a brokered Identity Provider in the aura realm, using credentials from env.
# runs as a one-shot init job after keycloak is healthy. if no credentials are provided (e.g. in CI), it simply skips.
set -e

if [ -z "${GOOGLE_CLIENT_ID}" ]; then
  echo "[google-idp] GOOGLE_CLIENT_ID not set - skipping Google identity provider setup"
  exit 0
fi

KCADM=/opt/keycloak/bin/kcadm.sh

echo "[google-idp] authenticating to keycloak..."
"$KCADM" config credentials --server http://keycloak:8080 --realm master \
  --user "${KC_ADMIN_USER}" --password "${KC_ADMIN_PASSWORD}"

# delete any previous instance so re-running this job is idempotent
echo "[google-idp] (re)creating the 'google' identity provider in realm aura..."
"$KCADM" delete identity-provider/instances/google -r aura 2>/dev/null || true

# storeToken + addReadTokenRoleOnCreate let the app later read the user's google access token
# (so it can call google's api). trustEmail accepts the Google-verified email.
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

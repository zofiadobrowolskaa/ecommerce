#!/usr/bin/env bash
# registers google as a brokered identity provider ("Sign in with Google") in the aura realm.
# runs once, as the keycloak-init job, after keycloak is healthy. the google client id/secret come
# from .env, so this is how the secret stays out of the realm-export.json.
# this file MUST keep LF line endings - it runs in a Linux container and CRLF would break bash (enforced by .gitattributes).
set -e
if [ -z "${GOOGLE_CLIENT_ID}" ]; then
  echo "[google-idp] GOOGLE_CLIENT_ID not set - skipping Google identity provider setup"
  exit 0
fi

# kcadm.sh is keycloak's admin CLI; we use it to talk to the admin rest api from the command line.
KCADM=/opt/keycloak/bin/kcadm.sh

# log in to Keycloak as the master-realm admin so the following commands are authorized
echo "[google-idp] authenticating to keycloak..."
"$KCADM" config credentials --server http://keycloak:8080 --realm master \
  --user "${KC_ADMIN_USER}" --password "${KC_ADMIN_PASSWORD}"

# remove any previous google provider first, so re-running this job is safe (idempotent).
echo "[google-idp] (re)creating the 'google' identity provider in realm aura..."
"$KCADM" delete identity-provider/instances/google -r aura 2>/dev/null || true

# create the google identity provider in the aura realm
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

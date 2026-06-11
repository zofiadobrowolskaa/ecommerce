#!/usr/bin/env python3
# headless helper that performs the spa's authorization code + pkce flow and prints an access token.
# used to test the resource server's role-based access control with real user tokens
# (and handy for demoing the flow without a browser).

# usage: python get-user-token.py <username> <password>
import sys, os, re, html, base64, hashlib, secrets, json
import urllib.parse, urllib.request, http.cookiejar

# keycloak + the public spa client this token is requested for
BASE = os.environ.get("KC_BASE", "http://localhost:8080")
REALM = os.environ.get("KC_REALM", "aura")
CLIENT_ID = os.environ.get("KC_CLIENT", "aura-spa")
REDIRECT = os.environ.get("KC_REDIRECT", "http://localhost:5173/")

AUTH = f"{BASE}/realms/{REALM}/protocol/openid-connect/auth"
TOKEN = f"{BASE}/realms/{REALM}/protocol/openid-connect/token"


def pkce_pair():
    # code_verifier is a random secret; code_challenge is its url-safe sha256 (S256 method)
    verifier = base64.urlsafe_b64encode(secrets.token_bytes(40)).rstrip(b"=").decode()
    digest = hashlib.sha256(verifier.encode()).digest()
    challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode()
    return verifier, challenge


def main():
    username, password = sys.argv[1], sys.argv[2]
    verifier, challenge = pkce_pair()

    # one opener with a shared cookie jar so the login session cookies survive across requests
    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))

    # step 1: open the authorization endpoint and receive the login form
    params = urllib.parse.urlencode({
        "client_id": CLIENT_ID, "response_type": "code", "scope": "openid",
        "redirect_uri": REDIRECT, "state": "test",
        "code_challenge": challenge, "code_challenge_method": "S256",
    })
    page = opener.open(f"{AUTH}?{params}").read().decode()
    # keycloak marks its session cookies Secure+SameSite=None; real browsers still send those to
    # http://localhost (a trusted origin), but python's cookiejar refuses secure cookies over http.
    # clear the flag so this headless test client behaves like the browser does on localhost.
    for ck in jar:
        ck.secure = False
    # pull the form post url (where keycloak wants the credentials submitted)
    action = html.unescape(re.search(r'action="([^"]+)"', page).group(1))

    # step 2: submit the credentials; keycloak answers with a 302 to redirect_uri?code=...
    body = urllib.parse.urlencode({"username": username, "password": password}).encode()
    req = urllib.request.Request(action, data=body)
    # capture the 302 ourselves instead of following it, so we can read the authorization code
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a):
            return None
    catcher = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar), NoRedirect)
    try:
        catcher.open(req)
        print("login did not redirect (bad credentials?)", file=sys.stderr); sys.exit(1)
    except urllib.error.HTTPError as e:
        location = e.headers.get("Location", "")
    code = urllib.parse.parse_qs(urllib.parse.urlparse(location).query).get("code", [None])[0]
    if not code:
        print(f"no authorization code in redirect: {location}", file=sys.stderr); sys.exit(1)

    # step 3: exchange the code (+ the original verifier) for tokens at the token endpoint
    data = urllib.parse.urlencode({
        "grant_type": "authorization_code", "client_id": CLIENT_ID,
        "code": code, "redirect_uri": REDIRECT, "code_verifier": verifier,
    }).encode()
    resp = urllib.request.urlopen(urllib.request.Request(TOKEN, data=data)).read()
    print(json.loads(resp)["access_token"])


if __name__ == "__main__":
    main()

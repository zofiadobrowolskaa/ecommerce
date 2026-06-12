import Keycloak from 'keycloak-js';

// single keycloak adapter instance shared across the whole spa.
// the spa is registered in keycloak as a public client and uses authorization code + pkce,
// so no client secret ever lives in the browser.
const keycloak = new Keycloak({
  url: import.meta.env.VITE_KEYCLOAK_URL || 'http://localhost:8080',
  realm: import.meta.env.VITE_KEYCLOAK_REALM || 'aura',
  clientId: import.meta.env.VITE_KEYCLOAK_CLIENT || 'aura-spa',
});

// reads the realm roles out of the current access token (empty when logged out)
export const getRoles = () => keycloak.tokenParsed?.realm_access?.roles || [];

export default keycloak;

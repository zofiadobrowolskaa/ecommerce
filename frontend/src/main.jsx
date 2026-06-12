import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { AppProvider } from './context/AppContext.jsx'
import App from './App.jsx'
import keycloak from './auth/keycloak'

// initialise keycloak before rendering so the app always knows the auth state up front.
// onLoad 'check-sso' means do not force a login - the public storefront stays browsable.
// the check is done via a top-level redirect (first-party keycloak cookie), which reliably
// restores the session after a page refresh on localhost.
keycloak
  .init({
    onLoad: 'check-sso',
    pkceMethod: 'S256', // authorization code + pkce (required for a public browser client)
    checkLoginIframe: false,
  })
  .catch((err) => {
    // even if the sso check fails we still render the app (as a logged-out visitor)
    console.error('keycloak init failed', err);
  })
  .finally(() => {
    ReactDOM.createRoot(document.getElementById('root')).render(
      <React.StrictMode>
        <BrowserRouter>
          <AppProvider>
            <App />
          </AppProvider>
        </BrowserRouter>
      </React.StrictMode>,
    );
  });

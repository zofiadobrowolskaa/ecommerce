import axios from 'axios';
import keycloak from '../auth/keycloak';

// single axios instance used by all api service modules
// baseURL comes from .env (VITE_API_URL), falls back to localhost for local dev
const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:3000',
  headers: { 'Content-Type': 'application/json' },
});

// before each request: if the user is logged in, refresh the access token when it is about to
// expire and attach it as a bearer token. public (logged-out) requests go out without a token.
api.interceptors.request.use(async (config) => {
  if (keycloak.authenticated) {
    try {
      // refresh the token if it expires within 30s; keeps long sessions from sending stale tokens
      await keycloak.updateToken(30);
      config.headers.Authorization = `Bearer ${keycloak.token}`;
    } catch {
      // refresh failed (session ended) - bounce the user to the login page
      keycloak.login();
    }
  }
  return config;
});

// log every api error centrally without swallowing the rejection
api.interceptors.response.use(
  (response) => response,
  (error) => {
    console.error('api error:', error.response?.data || error.message);
    return Promise.reject(error);
  }
);

export default api;

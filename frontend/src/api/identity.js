import api from './client';

// get /api/me - the resource server validates the bearer token via keycloak introspection
// (validation method 2) and returns the server-confirmed identity { sub, username, roles }.
export const getMe = () => api.get('/api/me');

import api from './client';

// admin-only user management calls; the bearer token is attached automatically by the axios
// interceptor, and the gateway enforces that the caller actually holds the admin role.
export const listUsers = () => api.get('/api/admin/users');

export const createUser = (payload) => api.post('/api/admin/users', payload);

export const changeRole = (id, role) => api.put(`/api/admin/users/${id}/role`, { role });

export const resetPassword = (id) => api.post(`/api/admin/users/${id}/reset-password`);

export const requireMfa = (id) => api.post(`/api/admin/users/${id}/require-mfa`);

export const removeMfa = (id) => api.post(`/api/admin/users/${id}/remove-mfa`);

export const deleteUser = (id) => api.delete(`/api/admin/users/${id}`);

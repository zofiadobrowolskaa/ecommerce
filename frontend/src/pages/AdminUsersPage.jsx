import React, { useEffect, useState, useCallback } from 'react';
import toast from 'react-hot-toast';
import * as adminUsers from '../api/adminUsers';

// admin panel page that drives the keycloak-backed user management endpoints.
// it lets an admin list users, create them with a role, change roles, send a password reset
// and force 2fa enrolment - exercising every /api/admin/users endpoint from the spa.
const ROLES = ['admin', 'manager', 'user'];

const AdminUsersPage = () => {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  // controlled fields for the "create user" form
  const [form, setForm] = useState({ username: '', email: '', password: '', role: 'user' });

  // (re)loads the user list from the gateway
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminUsers.listUsers();
      setUsers(res.data);
    } catch {
      toast.error('Failed to load users');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // creates a user then refreshes the list
  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      // keycloak wants username = email here, so reuse the email if username is left blank
      await adminUsers.createUser({ ...form, username: form.username || form.email });
      toast.success('User created');
      setForm({ username: '', email: '', password: '', role: 'user' });
      load();
    } catch (err) {
      toast.error(err.response?.data?.details || 'Create failed');
    }
  };

  // switches a user's role via the admin api
  const handleRole = async (id, role) => {
    try {
      await adminUsers.changeRole(id, role);
      toast.success('Role updated');
      load();
    } catch {
      toast.error('Role change failed');
    }
  };

  // triggers an admin-initiated password reset email (captured by mailhog)
  const handleReset = async (id) => {
    try {
      await adminUsers.resetPassword(id);
      toast.success('Password reset email sent');
    } catch {
      toast.error('Reset failed');
    }
  };

  // forces the user to enrol totp at next login
  const handleMfa = async (id) => {
    try {
      await adminUsers.requireMfa(id);
      toast.success('MFA enrolment required at next login');
    } catch {
      toast.error('Require MFA failed');
    }
  };

  return (
    <div className="admin-users-page" style={{ padding: '1rem' }}>
      <h1>User Management</h1>

      {/* create user form */}
      <section style={{ marginBottom: '2rem' }}>
        <h2>Create user</h2>
        <form onSubmit={handleCreate} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <input placeholder="email" type="email" required value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <input placeholder="password" type="text" required value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <button type="submit">Create</button>
        </form>
      </section>

      {/* user list with per-user actions */}
      <section>
        <h2>Users</h2>
        {loading ? <p>Loading…</p> : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr><th align="left">Username</th><th align="left">Roles</th><th align="left">Actions</th></tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} style={{ borderTop: '1px solid #eee' }}>
                  <td>{u.username}</td>
                  <td>{u.roles.join(', ') || '—'}</td>
                  <td style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', padding: '0.4rem 0' }}>
                    {/* change role */}
                    <select defaultValue="" onChange={(e) => e.target.value && handleRole(u.id, e.target.value)}>
                      <option value="" disabled>set role…</option>
                      {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                    <button onClick={() => handleReset(u.id)}>Reset password</button>
                    <button onClick={() => handleMfa(u.id)}>Require MFA</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
};

export default AdminUsersPage;

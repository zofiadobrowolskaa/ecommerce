import React, { useEffect, useState, useCallback } from 'react';
import toast from 'react-hot-toast';
import * as adminUsers from '../api/adminUsers';
import { confirmDialog } from '../components/ConfirmDialog';
import keycloak from '../auth/keycloak';
import '../styles/pages/_adminUsers.scss';

// admin panel page that drives the keycloak-backed user management endpoints.
// it lets an admin list users, create them with a role, change roles, send a password reset
// and force 2fa enrolment - exercising every /api/admin/users endpoint from the spa.
const ROLES = ['admin', 'manager', 'user'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
    // validate in JS (the form uses noValidate) so messages are our own English text,
    // not the browser's locale-dependent native popup.
    if (!EMAIL_RE.test(form.email.trim())) {
      toast.error('Please enter a valid email address');
      return;
    }
    if (!form.password) {
      toast.error('Password is required');
      return;
    }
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

  // switches a user's role via the admin api.
  // update just the affected row in place instead of reloading the whole list, so the table
  // does not flash through a "Loading…" state on every role change.
  const handleRole = async (id, role) => {
    try {
      await adminUsers.changeRole(id, role);
      setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, roles: [role] } : u)));
      toast.success('Role updated');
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
      setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, mfa: 'required' } : u)));
      toast.success('MFA enrolment required at next login');
    } catch {
      toast.error('Require MFA failed');
    }
  };

  // disables 2fa for the user (removes their TOTP credential)
  const handleRemoveMfa = async (id) => {
    try {
      await adminUsers.removeMfa(id);
      setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, mfa: 'off' } : u)));
      toast.success('MFA disabled for this user');
    } catch {
      toast.error('Disable MFA failed');
    }
  };

  // permanently deletes a user (after confirmation), then drops the row from local state
  const handleDelete = async (id, username) => {
    const confirmed = await confirmDialog.show(
      'Delete user',
      `Permanently delete "${username}"? This cannot be undone.`
    );
    if (!confirmed) return;
    try {
      await adminUsers.deleteUser(id);
      setUsers((prev) => prev.filter((u) => u.id !== id));
      toast.success('User deleted');
    } catch (err) {
      // surface the backend guard message (e.g. self / service-account deletion blocked)
      toast.error(err.response?.data?.details || 'Delete failed');
    }
  };

  return (
    <div className="admin-users-page">
      <h1>User Management</h1>

      {/* create user form */}
      <section className="au-section">
        <h2>Create user</h2>
        <form onSubmit={handleCreate} className="au-create-form" noValidate>
          <input placeholder="email" type="email" value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <input placeholder="password" type="password" value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <button type="submit">Create</button>
        </form>
      </section>

      {/* user list with per-user actions */}
      <section className="au-section">
        <h2>Users</h2>
        {loading ? <p>Loading…</p> : (
          <table className="au-table">
            <thead>
              <tr><th>Email</th><th>Roles</th><th>MFA</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {users.map((u) => {
                // a delete must not target the logged-in admin (self) nor a machine identity
                // (service-account-*), which belongs to an oauth2 client - so hide the button there.
                const isSelf = u.id === keycloak.subject;
                const isServiceAccount = (u.username || '').startsWith('service-account-');
                const canDelete = !isSelf && !isServiceAccount;
                return (
                  <tr key={u.id}>
                    <td>{u.email || u.username}</td>
                    <td>{u.roles.join(', ') || '—'}</td>
                    <td><span className={`au-mfa au-mfa--${u.mfa || 'off'}`}>{u.mfa || 'off'}</span></td>
                    <td>
                      <div className="au-actions">
                        {/* change role */}
                        <select defaultValue="" onChange={(e) => e.target.value && handleRole(u.id, e.target.value)}>
                          <option value="" disabled>set role…</option>
                          {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                        <button onClick={() => handleReset(u.id)}>Reset password</button>
                        <button onClick={() => handleMfa(u.id)}>Require MFA</button>
                        <button onClick={() => handleRemoveMfa(u.id)}>Remove MFA</button>
                        {canDelete && (
                          <button className="au-danger" onClick={() => handleDelete(u.id, u.email || u.username)}>Delete</button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
};

export default AdminUsersPage;

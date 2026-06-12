import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAppContext } from '../context/AppContext';
import ProfilePage from './ProfilePage';
import '../styles/pages/_accountPage.scss';
import { LogIn, UserPlus } from 'lucide-react';

// the account page no longer collects credentials itself.
// login and register hand off to keycloak's hosted pages (authorization code + pkce),
// so passwords never touch the spa.
const AccountPage = () => {
  const { user, isStaff, login, register } = useAppContext();

  // staff have no customer profile; send them straight to the management panel.
  // this also makes admin/manager land on the panel right after login (login returns to /account).
  if (user && isStaff) {
    return <Navigate to="/admin" replace />;
  }

  // a logged-in customer sees their profile
  if (user) {
    return <ProfilePage />;
  }

  return (
    <div className="account-page">
      <div className="auth-card">
        <div className="auth-content">
          <div className="auth-form fade-in">
            <h2>Welcome to AURA</h2>
            <p style={{ textAlign: 'center', marginBottom: '1.5rem', color: '#666' }}>
              Sign in securely with your AURA account.
            </p>

            {/* redirects to keycloak to authenticate, then returns with a token */}
            <button type="button" className="auth-submit-btn" onClick={login}>
              <LogIn size={18} style={{ verticalAlign: 'middle', marginRight: 8 }} />
              Login
            </button>

            {/* redirects to keycloak's self-service registration page */}
            <button
              type="button"
              className="auth-submit-btn"
              style={{ marginTop: '0.75rem', background: 'transparent', border: '1px solid currentColor' }}
              onClick={register}
            >
              <UserPlus size={18} style={{ verticalAlign: 'middle', marginRight: 8 }} />
              Create Account
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AccountPage;

import React from 'react';
import { Routes, Route, Link, Navigate } from 'react-router-dom';
import DashboardPage from '../../pages/DashboardPage';
import ProductManagementPage from '../../pages/ProductManagementPage';
import AdminUsersPage from '../../pages/AdminUsersPage';
import ScrollToTop from '../ScrollToTop';
import { useAppContext } from '../../context/AppContext';
import { LogOut } from 'lucide-react';
import '../../styles/pages/_layout.scss';

const AdminLayout = () => {
  // only full admins manage users; managers are staff but cannot reach the user-management area
  const { isAdmin, user, logout } = useAppContext();

  return (
    <div className="admin-app-wrapper">
      <header className="admin-header">
        <nav className="main-nav">
          {/* admin panel navigation */}
          <Link to="/admin/dashboard" className="nav-headers">Dashboard</Link>
          <Link to="/admin/dashboard" className="title">AURA</Link>
          <Link to="/admin/products" className="nav-headers">
            Product Management
          </Link>
          {/* user management is admin-only */}
          {isAdmin && <Link to="/admin/users" className="nav-headers">User Management</Link>}
          {/* lets staff jump to the public storefront without logging out */}
          <Link to="/" className="nav-headers">View Store</Link>

          {/* current account + logout: switching roles now means logging out and signing in
              as a different keycloak account (there is no fake role switcher anymore) */}
          <span className="nav-headers" style={{ marginLeft: 'auto', opacity: 0.8 }}>
            {user?.email}
          </span>
          <button className="nav-headers" onClick={logout} style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <LogOut size={16} /> Logout
          </button>
        </nav>
      </header>

      {/* fires window.scrollTo(0,0) on every route change */}
      <ScrollToTop />

      <main className="admin-main">
        {/* admin routing configuration */}
        <Routes>
          <Route path="/admin/dashboard" element={<DashboardPage />} />
          <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
          <Route path="/admin/products" element={<ProductManagementPage />} />
          {/* guard the route too, so a manager cannot reach it by typing the url */}
          {isAdmin && <Route path="/admin/users" element={<AdminUsersPage />} />}
          <Route path="*" element={<Navigate to="/admin/dashboard" replace />} />
        </Routes>
      </main>

      <footer className="admin-footer">Aura Admin Panel</footer>
    </div>
  );
};

export default AdminLayout;

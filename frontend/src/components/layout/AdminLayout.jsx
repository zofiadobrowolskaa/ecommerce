import React from 'react';
import { Routes, Route, Link, Navigate } from 'react-router-dom';
import DashboardPage from '../../pages/DashboardPage';
import ProductManagementPage from '../../pages/ProductManagementPage';
import AdminUsersPage from '../../pages/AdminUsersPage';
import ScrollToTop from '../ScrollToTop';
import { useAppContext } from '../../context/AppContext';
import { confirmDialog } from '../ConfirmDialog';
import { LogOut } from 'lucide-react';
import '../../styles/pages/_layout.scss';

const AdminLayout = () => {
  // only full admins manage users; managers are staff but cannot reach the user-management area
  const { isAdmin, user, logout } = useAppContext();

  // ask for confirmation before logging out, same as the customer side
  const handleLogout = async () => {
    const confirmed = await confirmDialog.show('Log Out', 'Are you sure you want to log out?');
    if (confirmed) logout();
  };

  return (
    <div className="admin-app-wrapper">
      <header className="admin-header">
        <nav className="main-nav">
          {/* left group: brand + section links */}
          <div className="nav-left">
            <Link to="/admin/dashboard" className="title">AURA</Link>
            <Link to="/admin/dashboard" className="nav-headers">Dashboard</Link>
            <Link to="/admin/products" className="nav-headers">Product Management</Link>
            {/* user management is admin-only */}
            {isAdmin && <Link to="/admin/users" className="nav-headers">User Management</Link>}
            {/* lets staff jump to the public storefront without logging out */}
            <Link to="/" className="nav-headers">View Store</Link>
          </div>

          {/* right group: logged-in account + logout. switching roles means logging out and
              signing in as a different keycloak account (there is no fake role switcher anymore) */}
          <div className="nav-right">
            <span className="nav-user">{user?.email}</span>
            <button type="button" className="nav-headers" onClick={handleLogout}>
              <LogOut size={16} /> Logout
            </button>
          </div>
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

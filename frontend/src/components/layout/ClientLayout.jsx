import React from 'react';
import { Routes, Route, Link, Navigate } from 'react-router-dom';
import CartIcon from '../CartIcon';
import ScrollToTop from '../ScrollToTop';
import { useAppContext } from '../../context/AppContext';
import { confirmDialog } from '../ConfirmDialog';
import { LogOut } from 'lucide-react';
import '../../styles/pages/_layout.scss';
import HomePage from '../../pages/HomePage';
import ProductListPage from '../../pages/ProductListPage';
import ProductDetailsPage from '../../pages/ProductDetailsPage';
import CartPage from '../../pages/CartPage';
import CheckoutPage from '../../pages/CheckoutPage';
import OrderConfirmationPage from '../../pages/OrderConfirmationPage';
import AccountPage from '../../pages/AccountPage';

const ClientLayout = () => {
  // staff browsing the storefront get a shortcut back to the panel + a logout, but no
  // customer-only items (Account profile and Cart) which are meaningless for them
  const { isStaff, logout } = useAppContext();

  // ask for confirmation before logging out, same dialog as the customer profile
  const handleLogout = async () => {
    const confirmed = await confirmDialog.show('Log Out', 'Are you sure you want to log out?');
    if (confirmed) logout();
  };

  return (
    <div className="client-app-wrapper">
      <header className="client-header">
        <nav className="main-nav">
        {/* client panel navigation */}
          <Link to="/" className="nav-headers">Home</Link>
          <Link to="/products" className="nav-headers">Shop</Link>
          <Link to="/" className="title">AURA</Link>
          {/* customers get their account/profile; staff do not shop so they have no profile here */}
          {!isStaff && <Link to="/account" className="nav-headers">Account</Link>}
          {/* staff get a jump-back to the panel and a logout available from the storefront too */}
          {isStaff && <Link to="/admin" className="nav-headers">Admin Panel</Link>}
          {isStaff && (
            <button type="button" className="nav-headers" onClick={handleLogout}>
              <LogOut size={16} /> Logout
            </button>
          )}
          {/* the cart is hidden for staff: admin/manager accounts browse but do not shop */}
          {!isStaff && <CartIcon />}
        </nav>
      </header>

      {/* fires window.scrollTo(0,0) on every route change */}
      <ScrollToTop />

      <main className="client-main">
        {/* client-side routing configuration */}
        <Routes>
            <Route path="/products" element={<ProductListPage />} />
             <Route path="/products/:id/:variantId" element={<ProductDetailsPage />} />
             <Route path="/cart" element={<CartPage />} />
             <Route path="/checkout" element={<CheckoutPage />} />
             <Route path="/order-confirmation/:id" element={<OrderConfirmationPage />} />
             <Route path="/account" element={<AccountPage />} />
             <Route path="/" element={<HomePage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      <footer className="client-footer">
        © {new Date().getFullYear()} Aura. All rights reserved.
      </footer>
    </div>
  );
};

export default ClientLayout;

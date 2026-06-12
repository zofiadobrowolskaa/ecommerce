import React from 'react';
import { useLocation } from 'react-router-dom';
import { useAppContext } from './context/AppContext';
import ClientLayout from './components/layout/ClientLayout';
import AdminLayout from './components/layout/AdminLayout';
import ConfirmDialog from './components/ConfirmDialog';
import { Toaster } from 'react-hot-toast';
import './styles/global.scss';

// app decides only about layout selection; routing is handled inside layouts.
function App() {
  // role comes from the signed keycloak token, so it cannot be faked from the client.
  const { isStaff } = useAppContext();
  const location = useLocation();

  // staff can use both areas: the management panel under /admin and the public storefront elsewhere.
  // the layout follows the current path, and each header links across to the other area.
  // non-staff never get the admin layout (and ClientLayout redirects /admin back to home).
  const showAdmin = isStaff && location.pathname.startsWith('/admin');

  return (
    <div className="app-container">
      <Toaster position="top-center" />
      <ConfirmDialog />

      {showAdmin ? <AdminLayout /> : <ClientLayout />}
    </div>
  );
}

export default App;

import React from 'react';
import {
  BrowserRouter, Navigate, Route, Routes, useLocation,
} from 'react-router-dom';
import {
  AuthProvider, CurrenciesProvider, RealtimeProvider, ToastProvider, useAuth,
} from './state.jsx';
import AppShell from './components/layout/AppShell.jsx';
import { ToastStack } from './components/ToastStack.jsx';
import Landing from './pages/Landing.jsx';
import Register from './pages/Register.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import CreateEscrow from './pages/CreateEscrow.jsx';
import EscrowDetail from './pages/EscrowDetail.jsx';
import Wallet from './pages/Wallet.jsx';
import Settings from './pages/Settings.jsx';
import Admin from './pages/Admin.jsx';
import NotFound from './pages/NotFound.jsx';

function RequireAuth({ children }) {
  const { isAuthed } = useAuth();
  const location = useLocation();
  if (!isAuthed) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  return children;
}

function RequireAdmin({ children }) {
  const { user } = useAuth();
  if (user?.role !== 'admin') return <Navigate to="/app" replace />;
  return children;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <CurrenciesProvider>
          <ToastProvider>
            <RealtimeProvider>
              <Routes>
                <Route path="/" element={<Landing />} />
                <Route path="/register" element={<Register />} />
                <Route path="/login" element={<Login />} />
                <Route
                  path="/app"
                  element={(
                    <RequireAuth>
                      <AppShell />
                    </RequireAuth>
                  )}
                >
                  <Route index element={<Dashboard />} />
                  <Route path="escrows/new" element={<CreateEscrow />} />
                  <Route path="escrows/:id" element={<EscrowDetail />} />
                  <Route path="wallet" element={<Wallet />} />
                  <Route path="settings" element={<Settings />} />
                  <Route
                    path="admin"
                    element={(
                      <RequireAdmin>
                        <Admin />
                      </RequireAdmin>
                    )}
                  />
                </Route>
                <Route path="*" element={<NotFound />} />
              </Routes>
              <ToastStack />
            </RealtimeProvider>
          </ToastProvider>
        </CurrenciesProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

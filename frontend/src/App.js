import React from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/AuthContext";
import { Toaster } from "./components/ui/sonner";
import Login from "./pages/Login";
import AgentDashboard from "./pages/AgentDashboard";
import QADashboard from "./pages/QADashboard";
import SupervisorDashboard from "./pages/SupervisorDashboard";
import ManagementDashboard from "./pages/ManagementDashboard";
import ITDashboard from "./pages/ITDashboard";
import KnowledgeBase from "./pages/KnowledgeBase";
import AuditLogs from "./pages/AuditLogs";
import Profile from "./pages/Profile";
import Layout from "./components/Layout";

const dashboards = {
  agent: AgentDashboard,
  qa: QADashboard,
  supervisor: SupervisorDashboard,
  management: ManagementDashboard,
  it: ITDashboard,
};

const Protected = ({ children, allow }) => {
  const { user, ready } = useAuth();
  if (!ready) return <div className="min-h-screen grid place-items-center text-sm text-[var(--ink-soft)]">Loading...</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (allow && !allow.includes(user.role)) return <Navigate to="/" replace />;
  return children;
};

const RoleDashboard = () => {
  const { user } = useAuth();
  if (!user) return null;
  const C = dashboards[user.role] || AgentDashboard;
  return <Layout><C /></Layout>;
};

const Page = ({ children, allow }) => (
  <Protected allow={allow}><Layout>{children}</Layout></Protected>
);

function AppRoutes() {
  const { user, ready } = useAuth();
  if (!ready) return <div className="min-h-screen grid place-items-center text-sm text-[var(--ink-soft)]">Loading...</div>;
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" /> : <Login />} />
      <Route path="/" element={<Protected><RoleDashboard /></Protected>} />

      {/* Section routes - they reuse the dashboard since dashboards include tabs */}
      <Route path="/violations" element={<Protected><RoleDashboard /></Protected>} />
      <Route path="/evaluations" element={<Protected><RoleDashboard /></Protected>} />
      <Route path="/appeals" element={<Protected><RoleDashboard /></Protected>} />
      <Route path="/team" element={<Protected><RoleDashboard /></Protected>} />
      <Route path="/users" element={<Protected allow={["it"]}><RoleDashboard /></Protected>} />

      <Route path="/knowledge" element={<Page allow={["agent", "qa", "supervisor"]}><KnowledgeBase /></Page>} />
      <Route path="/audit" element={<Page allow={["it", "management"]}><AuditLogs /></Page>} />
      <Route path="/profile" element={<Page><Profile /></Page>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes />
        <Toaster position="top-center" richColors />
      </BrowserRouter>
    </AuthProvider>
  );
}

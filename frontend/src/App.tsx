import React, { Suspense, lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { Loader2, ShieldCheck } from "lucide-react";
import { CandidatePreCheck } from "./pages/CandidatePreCheck";
import { CandidateInterview } from "./pages/CandidateInterview";
import { CandidateComplete } from "./pages/CandidateComplete";
import { CandidateBatchJoin } from "./pages/CandidateBatchJoin";
import { SecondaryLockScreen } from "./pages/SecondaryLockScreen";
import { TechScreenLogo } from "./components/TechScreenLogo";

// Lazy-load Admin & Recharts routes so Candidate initial bundle stays < 150KB gzipped
const LazyAdminLogin = lazy(() =>
  import("./pages/AdminLogin").then((m) => ({ default: m.AdminLogin }))
);
const LazyAdminDashboard = lazy(() =>
  import("./pages/AdminDashboard").then((m) => ({ default: m.AdminDashboard }))
);
const LazyCreateAssessment = lazy(() =>
  import("./pages/CreateAssessment").then((m) => ({ default: m.CreateAssessment }))
);
const LazyReportDetail = lazy(() =>
  import("./pages/ReportDetail").then((m) => ({ default: m.ReportDetail }))
);
const LazyAdminCurricula = lazy(() =>
  import("./pages/AdminCurricula").then((m) => ({ default: m.AdminCurricula }))
);
const LazyAdminCompanies = lazy(() =>
  import("./pages/AdminCompanies").then((m) => ({ default: m.AdminCompanies }))
);
const LazyCandidateExam = lazy(() =>
  import("./pages/CandidateExam").then((m) => ({ default: m.CandidateExam }))
);

const AdminRouteGuard: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const token = localStorage.getItem("ts_admin_token");
  if (!token) {
    return <Navigate to="/admin/login" replace />;
  }
  return children;
};

const PageLoader: React.FC = () => (
  <div className="min-h-screen bg-slate-50 flex items-center justify-center text-xs text-slate-500 gap-2">
    <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
    Loading portal...
  </div>
);

const NeutralLanding: React.FC = () => (
  <div className="min-h-[100dvh] bg-[#090D16] text-slate-100 flex flex-col">
    <header className="h-12 px-6 bg-[#0B101B] border-b border-white/[0.08] flex items-center justify-between">
      <div className="flex items-center gap-2.5">
        <TechScreenLogo className="w-6 h-6" />
        <span className="font-semibold text-sm text-white">TechScreen Assessment</span>
      </div>
      <span className="text-xs text-slate-400 flex items-center gap-1.5">
        <ShieldCheck className="w-4 h-4 text-emerald-400" />
        Technical Screening Infrastructure
      </span>
    </header>

    <main className="flex-1 flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-[#111827]/90 border border-white/[0.08] rounded-2xl p-8 text-center shadow-sm space-y-3">
        <h1 className="text-xl font-bold text-white">TechScreen Assessment Portal</h1>
        <p className="text-sm text-slate-400 leading-relaxed">
          Candidate assessments are accessed via the personalized invitation URL provided by your
          hiring coordinator.
        </p>
      </div>
    </main>
  </div>
);

export function App() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/" element={<NeutralLanding />} />

        {/* Candidate Stealth Portal (eagerly loaded, zero Recharts/Monaco in initial chunk) */}
        <Route path="/lock-screen" element={<SecondaryLockScreen />} />
        <Route path="/join/:batchCode" element={<CandidateBatchJoin />} />
        <Route path="/assess/:inviteToken" element={<CandidatePreCheck />} />
        <Route path="/assess/:inviteToken/exam" element={<LazyCandidateExam />} />
        <Route path="/assess/:inviteToken/live" element={<CandidateInterview />} />
        <Route path="/assess/:inviteToken/complete" element={<CandidateComplete />} />

        {/* Hidden Admin / Assessor Portal (lazy-loaded chunks) */}
        <Route path="/admin/login" element={<LazyAdminLogin />} />
        <Route
          path="/admin"
          element={
            <AdminRouteGuard>
              <LazyAdminDashboard />
            </AdminRouteGuard>
          }
        />
        <Route
          path="/admin/create"
          element={
            <AdminRouteGuard>
              <LazyCreateAssessment />
            </AdminRouteGuard>
          }
        />
        <Route
          path="/admin/curricula"
          element={
            <AdminRouteGuard>
              <LazyAdminCurricula />
            </AdminRouteGuard>
          }
        />
        <Route
          path="/admin/companies"
          element={
            <AdminRouteGuard>
              <LazyAdminCompanies />
            </AdminRouteGuard>
          }
        />
        <Route
          path="/admin/reports/:assessmentId"
          element={
            <AdminRouteGuard>
              <LazyReportDetail />
            </AdminRouteGuard>
          }
        />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export default App;

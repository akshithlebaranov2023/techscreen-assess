import React, { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Plus,
  Copy,
  Check,
  ExternalLink,
  Users,
  CheckCircle2,
  Clock,
  Trash2,
  Loader2,
  Award,
} from "lucide-react";
import { apiClient, AssessmentSummary, BatchLink } from "../api/client";
import { AdminLayout } from "../components/AdminLayout";

const LazyCohortChart = lazy(() =>
  import("../components/AnalyticsCharts").then((m) => ({ default: m.CohortReadinessChart }))
);

export const AdminDashboard: React.FC = () => {
  const [assessments, setAssessments] = useState<AssessmentSummary[]>([]);
  const [batchLinks, setBatchLinks] = useState<BatchLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const [assRes, batchRes] = await Promise.all([
        apiClient.get<AssessmentSummary[]>("/api/admin/assessments"),
        apiClient.get<BatchLink[]>("/api/admin/batch-links"),
      ]);
      setAssessments(assRes.data);
      setBatchLinks(batchRes.data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const stats = useMemo(() => {
    const total = assessments.length;
    const completed = assessments.filter((a) => a.status === "COMPLETED");
    const inProgress = assessments.filter((a) => a.status === "IN_PROGRESS").length;
    const scored = completed.filter((a) => typeof a.readiness_score === "number");
    const avgReadiness =
      scored.length > 0
        ? (
            scored.reduce((sum, a) => sum + (a.readiness_score || 0), 0) / scored.length
          ).toFixed(1)
        : "—";
    return { total, completedCount: completed.length, inProgress, avgReadiness };
  }, [assessments]);

  const chartData = useMemo(
    () =>
      assessments
        .filter((a) => typeof a.readiness_score === "number")
        .slice(0, 8)
        .map((a) => ({
          name: a.candidate_name.split(" ")[0],
          readiness: a.readiness_score || 0,
        })),
    [assessments]
  );

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2400);
  };

  const handleCopyInvite = (assessment: AssessmentSummary) => {
    const url = `${window.location.origin}/assess/${assessment.invite_token}`;
    navigator.clipboard.writeText(url);
    setCopiedId(`single-${assessment.id}`);
    showToast(`Copied invite link for ${assessment.candidate_name}`);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleCopyBatch = (batch: BatchLink) => {
    const url = `${window.location.origin}/join/${batch.batch_code}`;
    navigator.clipboard.writeText(url);
    setCopiedId(`batch-${batch.id}`);
    showToast(`Copied batch link /join/${batch.batch_code}`);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm("Delete this assessment record permanently?")) return;
    await apiClient.delete(`/api/admin/assessments/${id}`);
    setAssessments((prev) => prev.filter((a) => a.id !== id));
  };

  const handleDeleteBatch = async (id: number) => {
    if (!window.confirm("Delete this reusable batch link?")) return;
    await apiClient.delete(`/api/admin/batch-links/${id}`);
    setBatchLinks((prev) => prev.filter((b) => b.id !== id));
  };

  return (
    <AdminLayout
      title="Candidate Assessments"
      subtitle="Live cohort metrics, single-use & batch invite links, and token telemetry"
      actions={
        <Link
          to="/admin/create"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm"
        >
          <Plus className="w-4 h-4" />
          New Assessment Invite
        </Link>
      }
    >
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white text-xs font-medium px-4 py-2.5 rounded-lg shadow-lg border border-slate-700 flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-400" />
          {toastMsg}
        </div>
      )}

      {/* 4-Column Executive KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            Total Assessments
            <Users className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">{stats.total}</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            Completed
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {stats.completedCount}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            In Progress
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {stats.inProgress}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            Avg Readiness
            <Award className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {stats.avgReadiness}
            {stats.avgReadiness !== "—" && (
              <span className="text-xs font-normal text-slate-400"> / 100</span>
            )}
          </div>
        </div>
      </div>

      {/* Lazy-Loaded Cohort Readiness Chart */}
      {chartData.length > 0 && (
        <Suspense
          fallback={
            <div className="bg-white border border-slate-200 rounded-xl p-6 text-xs text-slate-500">
              Loading analytics chart...
            </div>
          }
        >
          <LazyCohortChart data={chartData} />
        </Suspense>
      )}

      {/* Reusable Batch / Group Links */}
      {batchLinks.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Reusable Batch / Group Links
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">{batchLinks.length} links</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider">
                <tr>
                  <th className="px-5 py-2.5 font-semibold">Cohort & Code</th>
                  <th className="px-5 py-2.5 font-semibold">Company Bar</th>
                  <th className="px-5 py-2.5 font-semibold">Default Track</th>
                  <th className="px-5 py-2.5 font-semibold">Seats Used</th>
                  <th className="px-5 py-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {batchLinks.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3">
                      <div className="font-semibold text-slate-900">{b.title}</div>
                      <div className="font-mono text-[11px] text-blue-600">/join/{b.batch_code}</div>
                    </td>
                    <td className="px-5 py-3 text-slate-700">{b.company_name}</td>
                    <td className="px-5 py-3 text-slate-600 max-w-xs truncate">
                      {b.curriculum_title}
                    </td>
                    <td className="px-5 py-3 tabular-nums">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                          b.used_count >= b.max_uses
                            ? "bg-red-50 text-red-700 border-red-200"
                            : "bg-blue-50 text-blue-700 border-blue-200"
                        }`}
                      >
                        {b.used_count} / {b.max_uses}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleCopyBatch(b)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                      >
                        {copiedId === `batch-${b.id}` ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Copy Link
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteBatch(b.id)}
                        className="inline-flex items-center p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        title="Delete batch link"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Candidate Assessments Table */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            Candidate Sessions
          </h2>
          <span className="text-xs text-slate-500 tabular-nums">{assessments.length} records</span>
        </div>

        {loading ? (
          <div className="p-10 flex items-center justify-center text-sm text-slate-500 gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading assessments...
          </div>
        ) : assessments.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-600">No candidate assessments created yet.</p>
            <Link
              to="/admin/create"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white"
            >
              <Plus className="w-4 h-4" />
              Create First Assessment Invite
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider">
                <tr>
                  <th className="px-5 py-2.5 font-semibold">Candidate</th>
                  <th className="px-5 py-2.5 font-semibold">Company</th>
                  <th className="px-5 py-2.5 font-semibold">Track</th>
                  <th className="px-5 py-2.5 font-semibold">Status</th>
                  <th className="px-5 py-2.5 font-semibold">Readiness</th>
                  <th className="px-5 py-2.5 font-semibold">Tokens / Runs</th>
                  <th className="px-5 py-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {assessments.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3">
                      <div className="font-semibold text-slate-900">{a.candidate_name}</div>
                      <div className="text-[11px] text-slate-500">
                        {a.candidate_email || "No email provided"}
                      </div>
                    </td>
                    <td className="px-5 py-3 text-slate-700 font-medium">{a.company_name}</td>
                    <td className="px-5 py-3 text-slate-600 max-w-[200px]">
                      <div className="truncate">{a.curriculum_title}</div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {a.academic_year || "4th Year"}
                        {a.custom_topics_text ? ` • ${a.custom_topics_text}` : ""}
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                          a.status === "COMPLETED"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : a.status === "IN_PROGRESS"
                            ? "bg-amber-50 text-amber-700 border-amber-200"
                            : "bg-slate-100 text-slate-700 border-slate-200"
                        }`}
                      >
                        {a.status}
                      </span>
                      {(a.integrity_violations_count ?? 0) > 0 && (
                        <div className="text-[10px] font-semibold text-red-600 mt-1 tabular-nums">
                          {a.integrity_violations_count} integrity flag(s)
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3 font-semibold text-slate-900 tabular-nums">
                      {typeof a.readiness_score === "number" ? `${a.readiness_score}/100` : "—"}
                    </td>
                    <td className="px-5 py-3 font-mono text-[11px] text-slate-600 tabular-nums">
                      <div>
                        {a.token_usage_log?.total_input_tokens ?? 0}in /{" "}
                        {a.token_usage_log?.total_output_tokens ?? 0}out
                      </div>
                      <div className="text-slate-400">
                        {a.token_usage_log?.compiler_runs_count ?? 0} runs
                      </div>
                    </td>
                    <td className="px-5 py-3 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleCopyInvite(a)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                      >
                        {copiedId === `single-${a.id}` ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Copy Link
                          </>
                        )}
                      </button>

                      <Link
                        to={`/admin/reports/${a.id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Audit
                      </Link>

                      <button
                        type="button"
                        onClick={() => handleDelete(a.id)}
                        className="inline-flex items-center p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        title="Delete assessment"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AdminLayout>
  );
};

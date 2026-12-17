import React, { Suspense, lazy, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Code2,
  MessageSquare,
  Award,
  Loader2,
  Lightbulb,
  Printer,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Cpu,
  ShieldCheck,
  ShieldAlert,
} from "lucide-react";
import { apiClient, AssessmentReportDetail } from "../api/client";
import { AdminLayout } from "../components/AdminLayout";

const LazyAnalyticsCharts = lazy(() =>
  import("../components/AnalyticsCharts").then((m) => ({ default: m.AnalyticsCharts }))
);

export const ReportDetail: React.FC = () => {
  const { assessmentId } = useParams<{ assessmentId: string }>();
  const [report, setReport] = useState<AssessmentReportDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [expandedTurnIds, setExpandedTurnIds] = useState<Record<number, boolean>>({});

  useEffect(() => {
    if (!assessmentId) return;
    apiClient
      .get<AssessmentReportDetail>(`/api/admin/assessments/${assessmentId}/report`)
      .then(({ data }) => {
        setReport(data);
        const initExpanded: Record<number, boolean> = {};
        data.turns.forEach((t) => {
          initExpanded[t.id] = true;
        });
        setExpandedTurnIds(initExpanded);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [assessmentId]);

  if (loading) {
    return (
      <AdminLayout title="Candidate Evaluation Report">
        <div className="p-12 flex items-center justify-center text-sm text-slate-600 gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
          Loading candidate report...
        </div>
      </AdminLayout>
    );
  }

  if (!report) {
    return (
      <AdminLayout title="Report Not Found">
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <p className="text-sm text-slate-700">Assessment report not found.</p>
          <Link to="/admin" className="text-xs text-blue-600 font-semibold mt-3 inline-block">
            Back to Assessments
          </Link>
        </div>
      </AdminLayout>
    );
  }

  const { assessment, final_report, turns, coding_submissions } = report;
  const totalTokens =
    (assessment.token_usage_log?.total_input_tokens ?? 0) +
    (assessment.token_usage_log?.total_output_tokens ?? 0);

  const handleCopyInvite = () => {
    navigator.clipboard.writeText(`${window.location.origin}/assess/${assessment.invite_token}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const toggleTurn = (id: number) => {
    setExpandedTurnIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <AdminLayout
      title={assessment.candidate_name}
      subtitle={`${assessment.company_name} • ${assessment.curriculum_title}`}
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyInvite}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? "Copied Link" : "Copy Invite"}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Export PDF
          </button>
        </div>
      }
    >
      {/* Print-visible Report Title Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-wrap items-center justify-between gap-4 print-break-inside-avoid">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-600">
            {assessment.company_name} • {assessment.academic_year || "4th Year"} •{" "}
            {assessment.curriculum_title}
          </span>
          <h2 className="text-xl font-bold text-slate-900 mt-0.5">{assessment.candidate_name}</h2>
          {assessment.custom_topics_text && (
            <p className="text-xs text-blue-700 font-medium mt-0.5">
              Focus Topics: {assessment.custom_topics_text}
            </p>
          )}
          <p className="text-xs text-slate-500 mt-0.5">
            {assessment.candidate_email ? `${assessment.candidate_email} • ` : ""}
            Panelist: {assessment.interviewer_name} • Status: {assessment.status}
          </p>
          <p className="text-xs text-slate-600 font-mono mt-1 tabular-nums">
            Target: {assessment.duration_minutes} min | Actual:{" "}
            {assessment.started_at && assessment.completed_at
              ? `${Math.max(
                  1,
                  Math.round(
                    (new Date(assessment.completed_at).getTime() -
                      new Date(assessment.started_at).getTime()) /
                      60000
                  )
                )} min`
              : "—"}
          </p>
          {assessment.auto_completed_reason === "API_QUOTA_EXHAUSTED" && (
            <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-[11px] font-medium text-amber-800">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              Session auto-completed: daily API quota reached across all keys (scored
              deterministically from saved responses).
            </div>
          )}
        </div>

        <span
          className={`px-3 py-1 rounded-full text-xs font-semibold border ${
            assessment.status === "COMPLETED"
              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
              : "bg-amber-50 text-amber-700 border-amber-200"
          }`}
        >
          {assessment.status}
        </span>
      </div>

      {/* 4-Column Executive KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 print-break-inside-avoid">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            Readiness Score
            <Award className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {final_report ? `${final_report.readiness_score}` : "—"}
            <span className="text-xs font-normal text-slate-400"> / 100</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            Technical Accuracy
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {final_report ? `${final_report.technical_score}%` : "—"}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            Coding Pass Rate
            <Code2 className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {final_report ? `${final_report.coding_score}%` : "—"}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            Token / Credit Usage
            <Cpu className="w-4 h-4 text-slate-500" />
          </div>
          <div className="text-lg font-bold text-slate-900 mt-1.5 font-mono tabular-nums">
            {totalTokens} tok
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            {assessment.token_usage_log?.compiler_runs_count ?? 0} compiler runs
          </div>
        </div>
      </div>

      {final_report ? (
        <>
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-1.5 print-break-inside-avoid">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Executive Summary
            </h3>
            <p className="text-sm text-slate-800 leading-relaxed">
              {final_report.executive_summary}
            </p>
          </div>

          <Suspense
            fallback={
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-xs text-slate-500">
                Loading analytics charts...
              </div>
            }
          >
            <LazyAnalyticsCharts
              technicalScore={final_report.technical_score}
              codingScore={final_report.coding_score}
              communicationScore={final_report.communication_score}
              readinessScore={final_report.readiness_score}
              strongTopics={final_report.strong_topics_json}
              weakTopics={final_report.weak_topics_json}
            />
          </Suspense>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 print-break-inside-avoid">
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                Strong Competencies
              </h3>
              {final_report.strong_topics_json.map((t, i) => (
                <div
                  key={i}
                  className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-3 text-xs"
                >
                  <div className="font-semibold text-slate-900 flex justify-between">
                    <span>{t.topic}</span>
                    <span className="tabular-nums">{t.score}/100</span>
                  </div>
                  {t.evidence && <p className="text-slate-600 mt-1">{t.evidence}</p>}
                </div>
              ))}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-700 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4" />
                Knowledge Gaps
              </h3>
              {final_report.weak_topics_json.map((t, i) => (
                <div
                  key={i}
                  className="bg-amber-50/70 border border-amber-200 rounded-lg p-3 text-xs"
                >
                  <div className="font-semibold text-slate-900 flex justify-between">
                    <span>{t.topic}</span>
                    <span className="tabular-nums">{t.score}/100</span>
                  </div>
                  {t.gap && <p className="text-slate-600 mt-1">{t.gap}</p>}
                </div>
              ))}
            </div>
          </div>

          {final_report.recommendations_json.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-2.5 print-break-inside-avoid">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Lightbulb className="w-4 h-4 text-blue-600" />
                Panel Recommendations
              </h3>
              <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm text-slate-700">
                {final_report.recommendations_json.map((rec, i) => (
                  <li key={i}>{rec}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-900">
          Assessment is not yet finalized. Readiness scores will appear once submitted.
        </div>
      )}

      {/* OA Exam Section A Breakdown (when OA_EXAM or FULL_LOOP was taken) */}
      {assessment.oa_exam_state_json?.oa_submitted && (() => {
        const oaState = assessment.oa_exam_state_json!;
        const mcqsList = Array.isArray(oaState.mcq_breakdown) ? oaState.mcq_breakdown : [];
        const computeSec = (key: "QUANT" | "REASONING" | "TECHNICAL") => {
          const pre = oaState.section_breakdown?.[key];
          if (pre && pre.total > 0) return pre;
          const matching = mcqsList.filter((q) => {
            const cat = (q.category || "").toUpperCase();
            if (key === "QUANT") return cat.includes("QUANT") || cat.includes("APTITUDE");
            if (key === "REASONING") return cat.includes("REASON") || cat.includes("LOGIC");
            return !cat.includes("QUANT") && !cat.includes("APTITUDE") && !cat.includes("REASON") && !cat.includes("LOGIC");
          });
          const total = matching.length;
          const correct = matching.filter((m) => m.is_correct).length;
          return { correct, total, accuracy: total > 0 ? Math.round((correct / total) * 1000) / 10 : null };
        };
        const quantStats = computeSec("QUANT");
        const reasonStats = computeSec("REASONING");
        const techStats = computeSec("TECHNICAL");

        return (
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3 print-break-inside-avoid">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Online Assessment (OA) Breakdown
              </h3>
              <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-semibold">
                  MCQ Total: {oaState.mcq_score} / {oaState.mcq_max_score} ({oaState.mcq_accuracy}%)
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full border font-semibold ${
                    oaState.oa_cutoff_passed
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-amber-50 text-amber-700 border-amber-200"
                  }`}
                >
                  OA Overall: {oaState.overall_oa_score}/100
                </span>
              </div>
            </div>

            {/* Sectional Accuracy Pills */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums">
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2">
                <span className="text-[11px] font-medium text-amber-800 block">
                  Quantitative Aptitude
                </span>
                <span className="text-sm font-bold text-slate-900">
                  {quantStats.total > 0 ? `${quantStats.accuracy}% (${quantStats.correct}/${quantStats.total})` : "N/A"}
                </span>
              </div>
              <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2">
                <span className="text-[11px] font-medium text-blue-800 block">
                  Logical Reasoning
                </span>
                <span className="text-sm font-bold text-slate-900">
                  {reasonStats.total > 0 ? `${reasonStats.accuracy}% (${reasonStats.correct}/${reasonStats.total})` : "N/A"}
                </span>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2">
                <span className="text-[11px] font-medium text-emerald-800 block">
                  Technical MCQs
                </span>
                <span className="text-sm font-bold text-slate-900">
                  {techStats.total > 0 ? `${techStats.accuracy}% (${techStats.correct}/${techStats.total})` : "N/A"}
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <span className="text-[11px] font-medium text-slate-600 block">
                  Coding Pass Rate
                </span>
                <span className="text-sm font-bold text-slate-900">
                  {oaState.coding_score ?? 0}%
                </span>
              </div>
            </div>

            {mcqsList.length > 0 && (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                {mcqsList.map((q, idx) => (
                  <div key={q.id} className="px-4 py-2.5 text-xs flex flex-col gap-1 bg-white">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">
                        Q{idx + 1} [{q.category} • {q.topic}]: {q.question}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded font-semibold shrink-0 ${
                          q.is_correct
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-red-50 text-red-700"
                        }`}
                      >
                        {q.is_correct ? "Correct" : q.chosen_index === null ? "Skipped" : "Incorrect"}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">{q.explanation}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* Assessment Integrity & Proctoring Scorecard */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3 print-break-inside-avoid">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            {(assessment.integrity_violations_count ?? 0) === 0 ? (
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-red-600" />
            )}
            Assessment Integrity &amp; Proctoring Log
          </h3>

          {(assessment.integrity_violations_count ?? 0) === 0 ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
              Clean Session — 0 Flags
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-red-50 text-red-700 border border-red-200 tabular-nums">
              {assessment.integrity_violations_count} Integrity Flag(s) • Limit{" "}
              {assessment.max_violations ?? 3}
            </span>
          )}
        </div>

        {assessment.proctoring_events && assessment.proctoring_events.length > 0 ? (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
            {assessment.proctoring_events.map((ev, idx) => (
              <div
                key={idx}
                className="px-4 py-2.5 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <span className="px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 font-mono text-[11px] font-semibold">
                    {ev.event_type}
                  </span>
                  <span className="text-slate-700">{ev.detail || "Policy violation logged."}</span>
                </div>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {new Date(ev.timestamp).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            No multi-monitor switches, fullscreen exits, tab switches, or external paste attempts
            detected during this session.
          </p>
        )}
      </div>

      {/* Coding Submissions */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3.5 print-break-inside-avoid">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
          <Code2 className="w-4 h-4 text-blue-600" />
          Coding Submissions ({coding_submissions.length})
        </h3>

        {coding_submissions.length === 0 ? (
          <p className="text-xs text-slate-500">No coding submissions recorded.</p>
        ) : (
          coding_submissions.map((sub) => (
            <div key={sub.id} className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-900">
                  {sub.problem_title} ({sub.language.toUpperCase()})
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 font-semibold border border-blue-200 tabular-nums">
                  {sub.passed_count} / {sub.total_count} Tests Passed
                </span>
              </div>
              <pre className="bg-slate-950 text-slate-100 p-4 text-xs font-mono overflow-x-auto">
                {sub.source_code}
              </pre>
              <div className="p-3.5 bg-white border-t border-slate-200 text-xs space-y-1">
                <div className="font-semibold text-slate-800">Panelist Code Review:</div>
                <p className="text-slate-600">{sub.ai_code_review}</p>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Turn-by-Turn Expandable Audit Viewer */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
          <MessageSquare className="w-4 h-4 text-blue-600" />
          Turn-by-Turn Transcript Audit ({turns.length} Turns)
        </h3>

        <div className="space-y-2.5">
          {turns.map((t) => {
            const expanded = expandedTurnIds[t.id] ?? true;
            const gaps = Array.isArray(t.ai_evaluation_json?.gaps)
              ? (t.ai_evaluation_json.gaps as string[]).filter(Boolean)
              : [];
            return (
              <div key={t.id} className="border border-slate-200 rounded-lg overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => toggleTurn(t.id)}
                  className="w-full px-4 py-2.5 bg-slate-50 hover:bg-slate-100/80 flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900 tabular-nums">#{t.turn_number}</span>
                    <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 font-medium">
                      {t.round_type}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-medium">
                      {t.topic_tag}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-200/70 text-slate-800 font-mono tabular-nums">
                      L{t.difficulty_level}
                    </span>
                    {typeof t.ai_evaluation_json?.score === "number" && (
                      <span className="font-semibold text-slate-900 tabular-nums">
                        Score: {String(t.ai_evaluation_json.score)}/10
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-slate-400">
                    <span>{new Date(t.created_at).toLocaleTimeString()}</span>
                    {expanded ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </div>
                </button>

                {expanded && (
                  <div className="p-4 space-y-2 bg-white border-t border-slate-100">
                    <div className="text-slate-800">
                      <span className="font-semibold text-slate-900">Panelist: </span>
                      {t.ai_question}
                    </div>
                    {t.candidate_answer && (
                      <div className="bg-slate-50 border-l-2 border-blue-500 pl-3 py-1.5 text-slate-700">
                        <span className="font-semibold text-slate-900">Candidate: </span>
                        {t.candidate_answer}
                      </div>
                    )}
                    {gaps.length > 0 && (
                      <div className="bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5 text-amber-800">
                        <strong>Knowledge Gap:</strong> {gaps.join("; ")}
                      </div>
                    )}
                    {Boolean(t.ai_evaluation_json?.notes) && (
                      <div className="text-slate-500">
                        <strong>Note:</strong> {String(t.ai_evaluation_json.notes)}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </AdminLayout>
  );
};

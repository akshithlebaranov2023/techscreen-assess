import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { OnMount } from "@monaco-editor/react";
import {
  AlertTriangle,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code2,
  Eraser,
  FlaskConical,
  ListChecks,
  Loader2,
  Lock,
  Maximize2,
  MonitorOff,
  Send,
  ShieldAlert,
  X,
} from "lucide-react";
import {
  apiClient,
  CandidateValidateInfo,
  OACodingProblem,
  OAMCQQuestion,
  OAStartData,
  OASubmitResult,
  SampleTestsRunResult,
} from "../api/client";
import { TechScreenLogo } from "../components/TechScreenLogo";
import { Badge, Button, StudioCard } from "../components/ui/primitives";
import { useProctoring } from "../hooks/useProctoring";
import { closeSharedLockWindow, useScreenLock } from "../hooks/useScreenLock";

const MonacoEditor = lazy(() => import("@monaco-editor/react"));

const LANGUAGE_OPTIONS: Array<{ value: "python" | "cpp" | "java"; label: string; monaco: string }> = [
  { value: "python", label: "Python 3", monaco: "python" },
  { value: "cpp", label: "C++17", monaco: "cpp" },
  { value: "java", label: "Java 17", monaco: "java" },
];

const MAX_RUNS_PER_PROBLEM = 10;
const RUN_COOLDOWN_SECONDS = 5;

function formatTimer(seconds: number): string {
  const s = Math.abs(seconds);
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  const clock = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  return seconds <= 0 ? `OT +${clock}` : clock;
}

export const CandidateExam: React.FC = () => {
  const { inviteToken } = useParams<{ inviteToken: string }>();
  const navigate = useNavigate();

  const [info, setInfo] = useState<CandidateValidateInfo | null>(null);
  const [mcqs, setMcqs] = useState<OAMCQQuestion[]>([]);
  const [codingProblems, setCodingProblems] = useState<OACodingProblem[]>([]);
  const [negativeMarking, setNegativeMarking] = useState(false);

  const [activeSection, setActiveSection] = useState<"MCQ" | "CODING">("MCQ");
  const [currentMcqIdx, setCurrentMcqIdx] = useState(0);
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, number>>({});
  const [markedForReview, setMarkedForReview] = useState<string[]>([]);
  const [visitedMcqs, setVisitedMcqs] = useState<Record<string, boolean>>({});

  const [currentProblemIdx, setCurrentProblemIdx] = useState(0);
  const [languageByProblem, setLanguageByProblem] = useState<
    Record<string, "python" | "cpp" | "java">
  >({});
  const [codeByProblemLang, setCodeByProblemLang] = useState<
    Record<string, Record<"python" | "cpp" | "java", string>>
  >({});
  const [runsUsedByProblem, setRunsUsedByProblem] = useState<Record<string, number>>({});
  const [testResultsByProblem, setTestResultsByProblem] = useState<
    Record<string, SampleTestsRunResult["test_results"]>
  >({});
  const [selectedCaseIdx, setSelectedCaseIdx] = useState(0);
  const [isRunningTests, setIsRunningTests] = useState(false);
  const [runCooldown, setRunCooldown] = useState(0);
  const [runError, setRunError] = useState<string | null>(null);

  const [secondsLeft, setSecondsLeft] = useState(45 * 60);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [transitionResult, setTransitionResult] = useState<OASubmitResult | null>(null);

  const startedRef = useRef(false);
  const autoSubmittedRef = useRef(false);
  const mcqAnswersRef = useRef(mcqAnswers);
  const markedRef = useRef(markedForReview);
  const codingProblemsRef = useRef(codingProblems);
  const languageByProblemRef = useRef(languageByProblem);
  const codeByProblemLangRef = useRef(codeByProblemLang);

  useEffect(() => {
    mcqAnswersRef.current = mcqAnswers;
  }, [mcqAnswers]);
  useEffect(() => {
    markedRef.current = markedForReview;
  }, [markedForReview]);
  useEffect(() => {
    codingProblemsRef.current = codingProblems;
  }, [codingProblems]);
  useEffect(() => {
    languageByProblemRef.current = languageByProblem;
  }, [languageByProblem]);
  useEffect(() => {
    codeByProblemLangRef.current = codeByProblemLang;
  }, [codeByProblemLang]);

  const submitAssessment = useCallback(
    async (isAuto = false) => {
      if (!inviteToken || autoSubmittedRef.current) return;
      autoSubmittedRef.current = true;
      setSubmitting(true);
      setShowConfirmModal(false);
      setError(null);

      try {
        const solutions = codingProblemsRef.current.map((prob) => {
          const lang = languageByProblemRef.current[prob.id] || "python";
          const code =
            codeByProblemLangRef.current[prob.id]?.[lang] ?? prob.starter_code?.[lang] ?? "";
          return {
            problem_id: prob.id,
            language: lang,
            source_code: code,
          };
        });

        const { data } = await apiClient.post<OASubmitResult>(
          `/api/candidate/${inviteToken}/oa/submit`,
          {
            mcq_answers: mcqAnswersRef.current,
            marked_for_review: markedRef.current,
            coding_solutions: solutions,
          }
        );

        if (data.next_route.endsWith("/live")) {
          setTransitionResult(data);
        } else {
          closeSharedLockWindow();
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          }
          navigate(`/assess/${inviteToken}/complete`, { replace: true });
        }
      } catch {
        autoSubmittedRef.current = false;
        setError(
          isAuto
            ? "Time expired and submission encountered a connection issue. Please click Submit Assessment."
            : "Failed to submit assessment. Please try again."
        );
      } finally {
        setSubmitting(false);
      }
    },
    [inviteToken, navigate]
  );

  const proctoring = useProctoring({
    inviteToken,
    enforceLockdown: Boolean(!loading && info && !transitionResult),
    maxViolations: 3,
    onMaxViolationsReached: () => submitAssessment(true),
  });

  const handleLockBroken = useCallback(
    (detail: string) => {
      proctoring.logEvent("SECONDARY_LOCK_BROKEN", detail);
    },
    [proctoring]
  );

  const screenLock = useScreenLock({
    enforceLockdown: Boolean(!loading && info && !transitionResult),
    onLockBroken: handleLockBroken,
  });

  useEffect(() => {
    if (!inviteToken || startedRef.current) return;
    startedRef.current = true;

    const initExam = async () => {
      try {
        const { data: meta } = await apiClient.get<CandidateValidateInfo>(
          `/api/candidate/${inviteToken}`
        );
        if (meta.status === "COMPLETED") {
          navigate(`/assess/${inviteToken}/complete`, { replace: true });
          return;
        }
        if (
          meta.assessment_mode === "LIVE_INTERVIEW" ||
          (meta.assessment_mode === "FULL_LOOP" && meta.oa_completed)
        ) {
          navigate(`/assess/${inviteToken}/live`, { replace: true });
          return;
        }
        setInfo(meta);

        const { data: oa } = await apiClient.post<OAStartData>(
          `/api/candidate/${inviteToken}/oa/start`
        );
        if (oa.quota_exhausted) {
          closeSharedLockWindow();
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          }
          navigate(`/assess/${inviteToken}/complete`, { replace: true });
          return;
        }
        setMcqs(oa.mcqs || []);
        setCodingProblems(oa.coding_problems || []);
        setNegativeMarking(Boolean(oa.negative_marking));

        const langInit: Record<string, "python" | "cpp" | "java"> = {};
        const codeInit: Record<string, Record<"python" | "cpp" | "java", string>> = {};
        for (const p of oa.coding_problems || []) {
          langInit[p.id] = "python";
          codeInit[p.id] = {
            python: p.starter_code?.python || "",
            cpp: p.starter_code?.cpp || "",
            java: p.starter_code?.java || "",
          };
        }
        setLanguageByProblem(langInit);
        setCodeByProblemLang(codeInit);

        if (oa.mcqs?.length) {
          setVisitedMcqs({ [oa.mcqs[0].id]: true });
        } else if (oa.coding_problems?.length) {
          setActiveSection("CODING");
        }

        const totalSec = (oa.duration_minutes || meta.duration_minutes || 45) * 60;
        const oaDurationSec =
          meta.assessment_mode === "FULL_LOOP"
            ? Math.max(15 * 60, Math.round(totalSec * 0.55))
            : totalSec;
        setSecondsLeft(oaDurationSec);
      } catch {
        setError("Unable to initialize the online assessment session.");
      } finally {
        setLoading(false);
      }
    };

    initExam();
  }, [inviteToken, navigate]);

  const lockdownPaused =
    proctoring.isMultiMonitor ||
    screenLock.secondaryLockBroken ||
    Boolean(proctoring.focusLostReason) ||
    !proctoring.isFullscreen;

  // Soft pacing timer: switches to OT +MM:SS when target reaches 00:00 (manual submit only)
  useEffect(() => {
    if (loading || !info || transitionResult || error) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => prev - 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [loading, info, transitionResult, error]);

  // Run button cooldown
  useEffect(() => {
    if (runCooldown <= 0) return;
    const t = window.setTimeout(() => setRunCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [runCooldown]);

  const currentMcq = mcqs[currentMcqIdx] || null;
  const currentProblem = codingProblems[currentProblemIdx] || null;
  const currentLang = currentProblem
    ? languageByProblem[currentProblem.id] || "python"
    : "python";
  const currentCode = currentProblem
    ? codeByProblemLang[currentProblem.id]?.[currentLang] ??
      currentProblem.starter_code?.[currentLang] ??
      ""
    : "";

  useEffect(() => {
    if (activeSection === "MCQ" && currentMcq) {
      setVisitedMcqs((prev) => (prev[currentMcq.id] ? prev : { ...prev, [currentMcq.id]: true }));
    }
  }, [activeSection, currentMcq]);

  const answeredCount = useMemo(
    () => mcqs.filter((q) => mcqAnswers[q.id] !== undefined).length,
    [mcqs, mcqAnswers]
  );

  const selectMcqOption = (questionId: string, optionIdx: number) => {
    setMcqAnswers((prev) => ({ ...prev, [questionId]: optionIdx }));
  };

  const clearMcqResponse = (questionId: string) => {
    setMcqAnswers((prev) => {
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
  };

  const toggleMarkReview = (questionId: string) => {
    setMarkedForReview((prev) =>
      prev.includes(questionId) ? prev.filter((id) => id !== questionId) : [...prev, questionId]
    );
  };

  const handleCodeChange = (val: string) => {
    if (!currentProblem) return;
    setCodeByProblemLang((prev) => ({
      ...prev,
      [currentProblem.id]: {
        ...(prev[currentProblem.id] || {
          python: currentProblem.starter_code?.python || "",
          cpp: currentProblem.starter_code?.cpp || "",
          java: currentProblem.starter_code?.java || "",
        }),
        [currentLang]: val,
      },
    }));
  };

  const handleRunTests = async () => {
    if (!inviteToken || !currentProblem) return;
    const used = runsUsedByProblem[currentProblem.id] || 0;
    if (isRunningTests || runCooldown > 0 || used >= MAX_RUNS_PER_PROBLEM) return;

    setIsRunningTests(true);
    setRunError(null);
    try {
      const { data } = await apiClient.post<SampleTestsRunResult>(
        `/api/candidate/${inviteToken}/oa/run`,
        {
          problem_id: currentProblem.id,
          language: currentLang,
          source_code: currentCode,
        }
      );
      setRunsUsedByProblem((prev) => ({
        ...prev,
        [currentProblem.id]: (prev[currentProblem.id] || 0) + 1,
      }));
      setRunCooldown(RUN_COOLDOWN_SECONDS);
      setTestResultsByProblem((prev) => ({
        ...prev,
        [currentProblem.id]: data.test_results,
      }));
      setSelectedCaseIdx(0);
    } catch {
      setRunError("Execution service could not run tests. Check syntax and try again.");
    } finally {
      setIsRunningTests(false);
    }
  };

  const handleEditorMount: OnMount = (editor) => {
    editor.onKeyDown((ev: { ctrlKey: boolean; metaKey: boolean; code: string }) => {
      if ((ev.ctrlKey || ev.metaKey) && (ev.code === "KeyC" || ev.code === "KeyX")) {
        const model = editor.getModel();
        const sel = editor.getSelection();
        if (model && sel && !sel.isEmpty()) {
          proctoring.recordInternalEditorCopy(model.getValueInRange(sel));
        }
      }
    });
  };

  const runsUsedForCurrent = currentProblem ? runsUsedByProblem[currentProblem.id] || 0 : 0;
  const runsRemaining = Math.max(0, MAX_RUNS_PER_PROBLEM - runsUsedForCurrent);
  const currentTests = currentProblem ? testResultsByProblem[currentProblem.id] || null : null;
  const activeCase = currentTests?.[selectedCaseIdx] || null;
  const monacoLang = LANGUAGE_OPTIONS.find((l) => l.value === currentLang)?.monaco || "python";

  if (loading) {
    return (
      <div className="h-[100dvh] bg-[#090D16] text-slate-200 flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm">
          <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
          Preparing timed assessment environment...
        </div>
      </div>
    );
  }

  if (error && !mcqs.length && !codingProblems.length) {
    return (
      <div className="h-[100dvh] bg-[#090D16] flex items-center justify-center p-6">
        <StudioCard className="max-w-md w-full p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-red-300">{error}</p>
          <Button variant="secondary" onClick={() => navigate(`/assess/${inviteToken}`)}>
            Return to Pre-Flight Check
          </Button>
        </StudioCard>
      </div>
    );
  }

  // Transition card for FULL_LOOP after Section 1 (OA) unlocks Live Technical Interview
  if (transitionResult) {
    return (
      <div className="h-[100dvh] bg-[#090D16] text-slate-100 flex items-center justify-center p-6">
        <StudioCard className="max-w-lg w-full p-7 space-y-5 border-emerald-500/30">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6 text-emerald-400" />
            </div>
            <div>
              <h1 className="text-base font-bold text-white">Online Assessment Submitted</h1>
              <p className="text-xs text-slate-400">
                Stage 1 of 2 completed • Live Panel Round Ready
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-lg bg-black/30 border border-white/10 p-3">
              <p className="text-[11px] text-slate-400">MCQ Accuracy</p>
              <p className="text-lg font-bold text-white tabular-nums">
                {transitionResult.mcq_accuracy}%
              </p>
            </div>
            <div className="rounded-lg bg-black/30 border border-white/10 p-3">
              <p className="text-[11px] text-slate-400">Coding Score</p>
              <p className="text-lg font-bold text-white tabular-nums">
                {transitionResult.coding_score}%
              </p>
            </div>
            <div className="rounded-lg bg-black/30 border border-white/10 p-3">
              <p className="text-[11px] text-slate-400">OA Composite</p>
              <p className="text-lg font-bold text-emerald-300 tabular-nums">
                {transitionResult.overall_oa_score}%
              </p>
            </div>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            {transitionResult.summary_message}
          </p>

          <Button
            className="w-full h-10"
            variant="emerald"
            onClick={() => navigate(`/assess/${inviteToken}/live`, { replace: true })}
          >
            Proceed to Live Technical Interview
            <ChevronRight className="w-4 h-4" />
          </Button>
        </StudioCard>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] bg-[#090D16] text-slate-100 flex flex-col overflow-hidden select-none">
      {/* Dual-Monitor / Secondary Lock Broken / Fullscreen Focus Overlay */}
      {lockdownPaused && (
        <div className="fixed inset-0 z-50 bg-[#090D16]/95 backdrop-blur-md flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#111827] border border-red-500/40 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center shrink-0">
                {screenLock.secondaryLockBroken ? (
                  <MonitorOff className="w-5 h-5 text-red-400" />
                ) : (
                  <ShieldAlert className="w-5 h-5 text-red-400" />
                )}
              </div>
              <div>
                <h2 className="text-base font-bold text-white">
                  {screenLock.secondaryLockBroken
                    ? "Secondary Display Lock Interrupted"
                    : !proctoring.isFullscreen
                    ? "Fullscreen Mode Required"
                    : "Assessment Window Focus Lost"}
                </h2>
                <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                  {screenLock.secondaryLockBroken
                    ? "The secondary display lock window was closed or minimized. Click below to restore the lock cover on your secondary display and resume."
                    : "Return to locked fullscreen mode to continue your timed assessment. Focus interruptions are recorded in telemetry."}
                </p>
              </div>
            </div>

            {screenLock.popupBlockedError && (
              <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                {screenLock.popupBlockedError}
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-white/10">
              <span className="text-[11px] font-semibold text-amber-300 tabular-nums">
                Flags recorded: {proctoring.integrityViolationsCount} / {proctoring.maxViolations}
              </span>
              <Button
                size="sm"
                onClick={() => {
                  screenLock.activateScreenLock();
                  proctoring.enterFullscreen();
                }}
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Restore Screen Lock
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Submit Confirmation Modal */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-[#111827] border border-white/15 rounded-2xl p-6 space-y-4 shadow-2xl">
            <h2 className="text-base font-bold text-white">Finish & Submit Assessment?</h2>
            <div className="space-y-1.5 text-xs text-slate-300 bg-black/30 border border-white/10 rounded-lg p-3.5">
              <p className="flex justify-between">
                <span>MCQs Answered:</span>
                <span className="font-semibold text-white tabular-nums">
                  {answeredCount} / {mcqs.length}
                </span>
              </p>
              <p className="flex justify-between">
                <span>Marked for Review:</span>
                <span className="font-semibold text-amber-300 tabular-nums">
                  {markedForReview.length}
                </span>
              </p>
              <p className="flex justify-between">
                <span>Coding Problems Included:</span>
                <span className="font-semibold text-white tabular-nums">
                  {codingProblems.length}
                </span>
              </p>
            </div>
            <p className="text-xs text-slate-400">
              Once submitted, you cannot revisit or edit your responses for this round.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setShowConfirmModal(false)}
                disabled={submitting}
              >
                Continue Reviewing
              </Button>
              <Button
                variant="emerald"
                size="sm"
                onClick={() => submitAssessment(false)}
                disabled={submitting}
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                Confirm Submit
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 44px Top Telemetry Bar */}
      <header className="h-11 px-4 bg-[#0B101B] border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <TechScreenLogo className="w-5 h-5" />
            <span className="text-xs font-bold tracking-tight text-white">TechScreen</span>
          </div>
          <span className="text-[10px] font-mono text-slate-400 hidden md:inline truncate">
            {info?.candidate_name} • {info?.company_name}
          </span>
        </div>

        {/* Section Switcher */}
        <div className="flex items-center gap-1 bg-white/[0.04] p-0.5 rounded-lg border border-white/10">
          <button
            type="button"
            onClick={() => setActiveSection("MCQ")}
            disabled={mcqs.length === 0}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-[11px] font-semibold transition-colors ${
              activeSection === "MCQ"
                ? "bg-blue-600 text-white"
                : "text-slate-300 hover:text-white disabled:opacity-40"
            }`}
          >
            <ListChecks className="w-3.5 h-3.5" />
            Section A: MCQs ({answeredCount}/{mcqs.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSection("CODING")}
            disabled={codingProblems.length === 0}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-[11px] font-semibold transition-colors ${
              activeSection === "CODING"
                ? "bg-blue-600 text-white"
                : "text-slate-300 hover:text-white disabled:opacity-40"
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            Section B: Coding ({codingProblems.length})
          </button>
        </div>

        {/* Timer & Final Submit */}
        <div className="flex items-center gap-2.5 shrink-0">
          {negativeMarking && (
            <Badge tone="amber" className="hidden lg:inline-flex">
              -0.25 Neg. Marking
            </Badge>
          )}
          <div
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono font-semibold border tabular-nums ${
              secondsLeft <= 0
                ? "bg-amber-500/20 text-amber-200 border-amber-400/50"
                : secondsLeft <= 180
                ? "bg-red-500/15 text-red-300 border-red-400/30"
                : "bg-white/5 text-slate-200 border-white/10"
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            {formatTimer(secondsLeft)}
          </div>
          <Button
            variant="emerald"
            size="xs"
            onClick={() => setShowConfirmModal(true)}
            disabled={submitting}
          >
            Finish &amp; Submit
          </Button>
        </div>
      </header>

      {secondsLeft <= 0 && !proctoring.clipboardWarning && (
        <div className="bg-amber-500/10 border-b border-amber-400/30 px-4 py-1 text-[11px] font-medium text-amber-200 flex items-center justify-center gap-2 shrink-0">
          Target time reached — you may continue and click Finish when ready.
        </div>
      )}

      {proctoring.clipboardWarning && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-1.5 text-[11px] font-medium text-amber-200 flex items-center justify-center gap-2 shrink-0">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
          {proctoring.clipboardWarning}
        </div>
      )}

      {error && (
        <div className="bg-red-500/15 border-b border-red-500/30 px-4 py-1.5 text-xs text-red-200 flex items-center justify-between shrink-0">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-red-300 underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Main Content Workspace */}
      {activeSection === "MCQ" && currentMcq ? (
        <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 p-3 overflow-hidden">
          {/* Left 8 Cols: Active Question */}
          <StudioCard className="lg:col-span-8 xl:col-span-9 flex flex-col min-h-0 overflow-hidden">
            <div className="px-5 py-3 border-b border-white/[0.08] flex items-center justify-between bg-[#0B101B]/60 shrink-0">
              <div className="flex items-center gap-2">
                <Badge tone="blue">
                  Question {currentMcqIdx + 1} of {mcqs.length}
                </Badge>
                <Badge
                  tone={
                    currentMcq.category === "QUANT"
                      ? "amber"
                      : currentMcq.category === "REASONING"
                      ? "blue"
                      : "emerald"
                  }
                >
                  {currentMcq.category === "QUANT"
                    ? "Quant Aptitude"
                    : currentMcq.category === "REASONING"
                    ? "Logical Reasoning"
                    : currentMcq.category === "TECHNICAL"
                    ? "Technical & Output"
                    : currentMcq.category}
                </Badge>
                <Badge tone="neutral">{currentMcq.topic}</Badge>
              </div>
              <span className="text-[11px] text-slate-400">
                +1.0 correct {negativeMarking ? "/ -0.25 wrong" : "/ 0 wrong"}
              </span>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
              <div className="text-sm sm:text-[15px] text-slate-100 leading-relaxed whitespace-pre-wrap font-medium">
                {currentMcq.question}
              </div>

              <div className="space-y-2.5">
                {currentMcq.options.map((opt, idx) => {
                  const selected = mcqAnswers[currentMcq.id] === idx;
                  const letter = String.fromCharCode(65 + idx);
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => selectMcqOption(currentMcq.id, idx)}
                      className={`w-full text-left flex items-start gap-3 p-3.5 rounded-xl border transition-all cursor-pointer ${
                        selected
                          ? "bg-blue-600/20 border-blue-400 text-white"
                          : "bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.06]"
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 border ${
                          selected
                            ? "bg-blue-500 border-blue-400 text-white"
                            : "bg-white/5 border-white/15 text-slate-400"
                        }`}
                      >
                        {letter}
                      </span>
                      <span className="text-xs sm:text-sm leading-relaxed pt-0.5 font-mono sm:font-sans">
                        {opt}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="px-5 py-3 border-t border-white/[0.08] bg-[#0B101B]/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => toggleMarkReview(currentMcq.id)}
                >
                  <Bookmark
                    className={`w-3.5 h-3.5 ${
                      markedForReview.includes(currentMcq.id)
                        ? "text-amber-400 fill-amber-400"
                        : "text-slate-400"
                    }`}
                  />
                  {markedForReview.includes(currentMcq.id)
                    ? "Unmark Review"
                    : "Mark for Review"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => clearMcqResponse(currentMcq.id)}
                  disabled={mcqAnswers[currentMcq.id] === undefined}
                >
                  <Eraser className="w-3.5 h-3.5" />
                  Clear Response
                </Button>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setCurrentMcqIdx((i) => Math.max(0, i - 1))}
                  disabled={currentMcqIdx === 0}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Previous
                </Button>
                {currentMcqIdx < mcqs.length - 1 ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setCurrentMcqIdx((i) => Math.min(mcqs.length - 1, i + 1))}
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="emerald"
                    size="sm"
                    onClick={() => setActiveSection("CODING")}
                    disabled={codingProblems.length === 0}
                  >
                    Proceed to Coding Section
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>
            </div>
          </StudioCard>

          {/* Right Cols: Question Palette */}
          <StudioCard className="lg:col-span-4 xl:col-span-3 flex flex-col min-h-0 overflow-hidden">
            <div className="px-4 py-3 border-b border-white/[0.08] bg-[#0B101B]/60 shrink-0 space-y-2">
              <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                Question Palette
              </h3>
              <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold tabular-nums">
                {mcqs.some((q) => q.category === "QUANT") && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-400/25">
                    Quant: {mcqs.filter((q) => q.category === "QUANT").length}
                  </span>
                )}
                {mcqs.some((q) => q.category === "REASONING") && (
                  <span className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-400/25">
                    Reasoning: {mcqs.filter((q) => q.category === "REASONING").length}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
                  Technical: {mcqs.filter((q) => q.category === "TECHNICAL").length}
                </span>
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
              <div className="grid grid-cols-5 gap-2">
                {mcqs.map((q, idx) => {
                  const isCurrent = idx === currentMcqIdx;
                  const isAnswered = mcqAnswers[q.id] !== undefined;
                  const isMarked = markedForReview.includes(q.id);
                  const isVisited = Boolean(visitedMcqs[q.id]);

                  let style = "bg-white/5 border-white/10 text-slate-400"; // Not Visited
                  if (isMarked && isAnswered) {
                    style = "bg-amber-500/25 border-amber-400 text-amber-200";
                  } else if (isMarked) {
                    style = "bg-amber-500/20 border-amber-500/60 text-amber-300";
                  } else if (isAnswered) {
                    style = "bg-emerald-600/25 border-emerald-400 text-emerald-200";
                  } else if (isVisited) {
                    style = "bg-slate-800 border-slate-600 text-slate-200";
                  }

                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setCurrentMcqIdx(idx)}
                      className={`h-9 rounded-lg text-xs font-bold border tabular-nums transition-all cursor-pointer ${style} ${
                        isCurrent ? "ring-2 ring-blue-500 ring-offset-1 ring-offset-[#111827]" : ""
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>

              <div className="pt-3 border-t border-white/10 space-y-2 text-[11px] text-slate-300">
                <div className="flex items-center gap-2">
                  <span className="w-3.5 h-3.5 rounded bg-emerald-600/25 border border-emerald-400 inline-block" />
                  <span>Answered ({answeredCount})</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-3.5 h-3.5 rounded bg-amber-500/20 border border-amber-500/60 inline-block" />
                  <span>Marked for Review ({markedForReview.length})</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-3.5 h-3.5 rounded bg-white/5 border border-white/10 inline-block" />
                  <span>Not Visited</span>
                </div>
              </div>
            </div>
          </StudioCard>
        </main>
      ) : (
        /* Section B: Coding & Debugging Cockpit (40/60 split) */
        <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 p-3 overflow-hidden">
          {/* Left 40% (5 cols): Problem Switcher & Statement */}
          <StudioCard className="lg:col-span-5 flex flex-col min-h-0 overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-white/[0.08] bg-[#0B101B]/60 flex items-center gap-2 overflow-x-auto shrink-0">
              {codingProblems.map((prob, idx) => (
                <button
                  key={prob.id}
                  type="button"
                  onClick={() => {
                    setCurrentProblemIdx(idx);
                    setSelectedCaseIdx(0);
                    setRunError(null);
                  }}
                  className={`px-3 py-1 rounded-md text-xs font-semibold whitespace-nowrap border transition-colors cursor-pointer ${
                    idx === currentProblemIdx
                      ? "bg-blue-600 border-blue-500 text-white"
                      : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  P{idx + 1}: {prob.problem_type === "DEBUGGING" ? "Fix the Bug" : "Coding"}
                </button>
              ))}
            </div>

            {currentProblem && (
              <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-white">{currentProblem.problem_title}</h2>
                  <Badge tone={currentProblem.problem_type === "DEBUGGING" ? "amber" : "blue"}>
                    {currentProblem.problem_type}
                  </Badge>
                </div>

                <div className="text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">
                  {currentProblem.problem_statement}
                </div>

                {currentProblem.constraints?.length > 0 && (
                  <div className="space-y-1.5">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Constraints
                    </h4>
                    <ul className="space-y-1 text-[11px] font-mono text-slate-300 bg-black/30 border border-white/10 rounded-lg p-3">
                      {currentProblem.constraints.map((c, i) => (
                        <li key={i}>• {c}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {currentProblem.examples?.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Sample Cases
                    </h4>
                    {currentProblem.examples.map((ex, i) => (
                      <div
                        key={i}
                        className="rounded-lg bg-black/30 border border-white/10 p-3 text-[11px] font-mono space-y-1"
                      >
                        <p className="text-slate-400">
                          Input: <span className="text-slate-100">{ex.input}</span>
                        </p>
                        <p className="text-slate-400">
                          Output: <span className="text-emerald-300">{ex.output}</span>
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </StudioCard>

          {/* Right 60% (7 cols): Lazy Monaco IDE + Test Console */}
          <div className="lg:col-span-7 flex flex-col min-h-0 bg-[#111827]/95 border border-white/[0.08] rounded-xl overflow-hidden">
            <div className="h-11 px-3.5 bg-[#0B101B] border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Language
                </span>
                <select
                  value={currentLang}
                  onChange={(e) => {
                    if (!currentProblem) return;
                    setLanguageByProblem((prev) => ({
                      ...prev,
                      [currentProblem.id]: e.target.value as "python" | "cpp" | "java",
                    }));
                  }}
                  className="bg-[#111827] border border-white/10 text-slate-100 text-xs rounded-md px-2.5 py-1 focus:outline-none focus:ring-1 focus:ring-blue-500"
                >
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2.5">
                <span className="text-[11px] text-slate-400 tabular-nums">
                  Runs {runsRemaining}/{MAX_RUNS_PER_PROBLEM}
                  {runCooldown > 0 ? ` • ${runCooldown}s` : ""}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={handleRunTests}
                  disabled={isRunningTests || runCooldown > 0 || runsRemaining <= 0}
                >
                  {isRunningTests ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <FlaskConical className="w-3 h-3 text-blue-400" />
                  )}
                  Run Sample Tests
                </Button>
              </div>
            </div>

            {runError && (
              <div className="px-3.5 py-1.5 bg-red-500/15 border-b border-red-500/25 text-xs text-red-200 shrink-0">
                {runError}
              </div>
            )}

            <div className="relative flex-1 min-h-0">
              {lockdownPaused && (
                <div className="absolute inset-0 z-20 bg-[#090D16]/85 backdrop-blur-sm flex items-center justify-center">
                  <div className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#111827] border border-white/15 text-xs text-slate-200">
                    <Lock className="w-3.5 h-3.5 text-amber-400" />
                    Editor locked while focus/display verification is paused.
                  </div>
                </div>
              )}

              <Suspense
                fallback={
                  <div className="h-full flex items-center justify-center text-xs text-slate-400 gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
                    Loading studio editor...
                  </div>
                }
              >
                <MonacoEditor
                  height="100%"
                  language={monacoLang}
                  theme="vs-dark"
                  value={currentCode}
                  onChange={(val) => handleCodeChange(val ?? "")}
                  onMount={handleEditorMount}
                  options={{
                    minimap: { enabled: false },
                    fontSize: 13,
                    scrollBeyondLastLine: false,
                    automaticLayout: true,
                    padding: { top: 10 },
                    contextmenu: false,
                  }}
                />
              </Suspense>
            </div>

            {currentTests && currentTests.length > 0 && (
              <div className="border-t border-white/[0.08] bg-[#0B101B] p-3 shrink-0 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {currentTests.map((tc, idx) => (
                    <button
                      key={tc.case_number}
                      type="button"
                      onClick={() => setSelectedCaseIdx(idx)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                        selectedCaseIdx === idx ? "ring-1 ring-white/40 " : ""
                      }${
                        tc.passed
                          ? "bg-emerald-500/15 border-emerald-400/35 text-emerald-300"
                          : "bg-red-500/15 border-red-400/35 text-red-300"
                      }`}
                    >
                      {tc.passed ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />}
                      Case {tc.case_number}
                    </button>
                  ))}
                </div>
                {activeCase && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono bg-black/30 border border-white/[0.06] rounded-lg p-2.5">
                    <div>
                      <span className="text-slate-500 block">Input</span>
                      <span className="text-slate-200 break-all">{activeCase.input || "—"}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Expected</span>
                      <span className="text-emerald-300 break-all">
                        {activeCase.expected || "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Actual</span>
                      <span
                        className={
                          activeCase.passed
                            ? "text-emerald-300 break-all"
                            : "text-red-300 break-all"
                        }
                      >
                        {activeCase.actual || "(empty)"}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </main>
      )}
    </div>
  );
};

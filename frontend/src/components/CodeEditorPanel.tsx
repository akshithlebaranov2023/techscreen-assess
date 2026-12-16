import React, { useEffect, useState } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";
import { Play, FlaskConical, Send, Loader2, Terminal, Lock, Check, X } from "lucide-react";
import {
  apiClient,
  CodeRunResult,
  CodeSubmitResult,
  CodingProblemSpec,
  SampleTestsRunResult,
} from "../api/client";
import { Badge, Button } from "./ui/primitives";

interface CodeEditorPanelProps {
  inviteToken: string;
  problem: CodingProblemSpec;
  onCodeSubmitted: (result: CodeSubmitResult) => void;
  onLatencyMeasured?: (ms: number) => void;
  paused?: boolean;
  onInternalCopy?: (text: string) => void;
}

const LANGUAGE_OPTIONS: Array<{ value: "python" | "cpp" | "java"; label: string; monaco: string }> = [
  { value: "python", label: "Python 3", monaco: "python" },
  { value: "cpp", label: "C++17", monaco: "cpp" },
  { value: "java", label: "Java 17", monaco: "java" },
];

const MAX_RUNS_PER_PROBLEM = 10;
const RUN_COOLDOWN_SECONDS = 5;

export const CodeEditorPanel: React.FC<CodeEditorPanelProps> = ({
  inviteToken,
  problem,
  onCodeSubmitted,
  onLatencyMeasured,
  paused = false,
  onInternalCopy,
}) => {
  const [language, setLanguage] = useState<"python" | "cpp" | "java">("python");
  const [codeByLang, setCodeByLang] = useState<Record<"python" | "cpp" | "java", string>>({
    python: problem.starter_code?.python || "",
    cpp: problem.starter_code?.cpp || "",
    java: problem.starter_code?.java || "",
  });
  const [customInput, setCustomInput] = useState<string>(
    problem.examples?.[0]?.input || ""
  );
  const [showStdin, setShowStdin] = useState(false);
  const [runOutput, setRunOutput] = useState<CodeRunResult | null>(null);
  const [testResults, setTestResults] = useState<CodeSubmitResult["test_results"] | null>(null);
  const [selectedCaseIdx, setSelectedCaseIdx] = useState<number>(0);
  const [isRunning, setIsRunning] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [runsUsed, setRunsUsed] = useState(0);
  const [cooldownLeft, setCooldownLeft] = useState(0);

  useEffect(() => {
    setCodeByLang({
      python: problem.starter_code?.python || "",
      cpp: problem.starter_code?.cpp || "",
      java: problem.starter_code?.java || "",
    });
    setCustomInput(problem.examples?.[0]?.input || "");
    setRunOutput(null);
    setTestResults(null);
    setSelectedCaseIdx(0);
    setRunsUsed(0);
    setCooldownLeft(0);
  }, [problem]);

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const timer = setTimeout(() => setCooldownLeft((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldownLeft]);

  const currentCode = codeByLang[language];
  const runsRemaining = Math.max(0, MAX_RUNS_PER_PROBLEM - runsUsed);
  const runDisabled = isRunning || isSubmitting || cooldownLeft > 0 || runsRemaining <= 0;

  const handleRunCustom = async () => {
    if (runDisabled) return;
    setIsRunning(true);
    setErrorMsg(null);
    setTestResults(null);
    const t0 = performance.now();
    try {
      const { data } = await apiClient.post<CodeRunResult>(
        `/api/candidate/${inviteToken}/run-code`,
        {
          language,
          source_code: currentCode,
          custom_input: customInput,
        }
      );
      onLatencyMeasured?.(Math.round(performance.now() - t0));
      setRunOutput(data);
      setRunsUsed((r) => r + 1);
      setCooldownLeft(RUN_COOLDOWN_SECONDS);
    } catch {
      setErrorMsg("Execution request failed. Please try again.");
    } finally {
      setIsRunning(false);
    }
  };

  const handleRunSampleTests = async () => {
    if (runDisabled) return;
    setIsRunning(true);
    setErrorMsg(null);
    setRunOutput(null);
    const t0 = performance.now();
    try {
      const { data } = await apiClient.post<SampleTestsRunResult>(
        `/api/candidate/${inviteToken}/run-sample`,
        {
          language,
          source_code: currentCode,
          test_cases: problem.test_cases || [],
        }
      );
      onLatencyMeasured?.(Math.round(performance.now() - t0));
      setTestResults(data.test_results);
      setSelectedCaseIdx(0);
      setRunsUsed((r) => r + 1);
      setCooldownLeft(RUN_COOLDOWN_SECONDS);
    } catch {
      setErrorMsg("Unable to execute sample tests right now.");
    } finally {
      setIsRunning(false);
    }
  };

  const handleSubmitSolution = async () => {
    setIsSubmitting(true);
    setErrorMsg(null);
    setRunOutput(null);
    const t0 = performance.now();
    try {
      const { data } = await apiClient.post<CodeSubmitResult>(
        `/api/candidate/${inviteToken}/submit-code`,
        {
          language,
          source_code: currentCode,
          problem_title: problem.problem_title,
          problem_statement: problem.problem_statement,
          test_cases: problem.test_cases || [],
        }
      );
      onLatencyMeasured?.(Math.round(performance.now() - t0));
      setTestResults(data.test_results);
      onCodeSubmitted(data);
    } catch {
      setErrorMsg("Submission failed. Please verify your code and retry.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditorMount: OnMount = (editor) => {
    editor.onKeyDown((ev: { ctrlKey: boolean; metaKey: boolean; code: string }) => {
      if ((ev.ctrlKey || ev.metaKey) && (ev.code === "KeyC" || ev.code === "KeyX")) {
        const model = editor.getModel();
        const sel = editor.getSelection();
        if (model && sel && !sel.isEmpty()) {
          onInternalCopy?.(model.getValueInRange(sel));
        }
      }
    });
  };

  const monacoLang =
    LANGUAGE_OPTIONS.find((l) => l.value === language)?.monaco || "python";
  const activeCase = testResults?.[selectedCaseIdx] || null;

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#111827]/95 border border-white/[0.08] rounded-xl overflow-hidden">
      {/* Compact Editor Toolbar */}
      <div className="h-11 px-3.5 bg-[#0B101B] border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Language
          </span>
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value as "python" | "cpp" | "java")}
            className="bg-[#111827] border border-white/10 text-slate-100 text-xs rounded-md px-2.5 py-1 focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowStdin((s) => !s)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
              showStdin
                ? "bg-blue-500/15 border-blue-400/40 text-blue-200"
                : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10"
            }`}
          >
            <Terminal className="w-3 h-3" />
            Custom Stdin
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline text-[11px] text-slate-400 tabular-nums">
            Runs {runsRemaining}/{MAX_RUNS_PER_PROBLEM}
            {cooldownLeft > 0 ? ` • ${cooldownLeft}s` : ""}
          </span>

          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={handleRunSampleTests}
            disabled={runDisabled}
          >
            {isRunning ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <FlaskConical className="w-3 h-3 text-blue-400" />
            )}
            Run Sample Tests
          </Button>

          <Button
            type="button"
            variant="primary"
            size="xs"
            onClick={handleSubmitSolution}
            disabled={isSubmitting || isRunning}
          >
            {isSubmitting ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Send className="w-3 h-3" />
            )}
            Submit Code
          </Button>
        </div>
      </div>

      {/* Optional Custom Stdin Drawer */}
      {showStdin && (
        <div className="px-3.5 py-2 bg-[#090D16] border-b border-white/[0.08] flex items-center gap-2 shrink-0">
          <textarea
            value={customInput}
            onChange={(e) => setCustomInput(e.target.value)}
            rows={2}
            placeholder="Custom stdin..."
            className="flex-1 bg-[#111827] border border-white/10 rounded-md px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500 resize-none"
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleRunCustom}
            disabled={runDisabled}
          >
            <Play className="w-3 h-3 text-emerald-400" />
            Run Stdin
          </Button>
        </div>
      )}

      {/* Monaco Code Editor (never triggers auto-run on keystrokes) */}
      <div className="flex-1 min-h-[220px]">
        <Editor
          height="100%"
          language={monacoLang}
          value={currentCode}
          theme="vs-dark"
          onMount={handleEditorMount}
          onChange={(val) =>
            setCodeByLang((prev) => ({ ...prev, [language]: val ?? "" }))
          }
          options={{
            minimap: { enabled: false },
            fontSize: 13,
            lineHeight: 20,
            fontFamily: "JetBrains Mono, monospace",
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: 4,
            padding: { top: 10 },
            readOnly: paused,
          }}
        />
      </div>

      {/* Inline Bottom Test Console Strip */}
      <div className="bg-[#090D16] border-t border-white/[0.08] px-3.5 py-2.5 space-y-2 shrink-0">
        {errorMsg && <div className="text-xs text-red-400">{errorMsg}</div>}

        {testResults ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {testResults.map((tr, i) => (
                <button
                  key={tr.case_number}
                  type="button"
                  onClick={() => setSelectedCaseIdx(i)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors tabular-nums ${
                    tr.passed
                      ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                      : "bg-red-500/15 border-red-500/40 text-red-300"
                  } ${selectedCaseIdx === i ? "ring-1 ring-white/40" : ""}`}
                >
                  {tr.is_hidden && <Lock className="w-2.5 h-2.5 opacity-80" />}
                  Case {tr.case_number}
                  {tr.passed ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />}
                </button>
              ))}
            </div>

            {activeCase && (
              <div className="bg-[#111827] border border-white/[0.08] rounded-lg px-3 py-2 font-mono text-[11px] text-slate-300 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4">
                  <span>
                    <span className="text-slate-500">Expected:</span> {activeCase.expected}
                  </span>
                  <span>
                    <span className="text-slate-500">Actual:</span>{" "}
                    <span className={activeCase.passed ? "text-emerald-300" : "text-red-300"}>
                      {activeCase.actual}
                    </span>
                  </span>
                </div>
                <Badge tone="neutral">{activeCase.execution_time_ms} ms</Badge>
              </div>
            )}
          </div>
        ) : runOutput ? (
          <div className="bg-[#111827] border border-white/[0.08] rounded-lg px-3 py-2 font-mono text-xs flex items-start justify-between gap-3 max-h-20 overflow-y-auto studio-scroll">
            <div className="whitespace-pre-wrap">
              {runOutput.stderr ? (
                <span className="text-red-400">{runOutput.stderr}</span>
              ) : (
                <span className="text-emerald-300">
                  {runOutput.stdout || "(No output printed)"}
                </span>
              )}
            </div>
            <Badge tone="neutral">{runOutput.execution_time_ms} ms</Badge>
          </div>
        ) : (
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 text-slate-500" />
              Test console ready. Click Run Sample Tests to verify visible cases.
            </span>
            <span className="tabular-nums">Single-call bundled runner</span>
          </div>
        )}
      </div>
    </div>
  );
};

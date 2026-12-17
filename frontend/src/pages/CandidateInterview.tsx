import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  CheckCircle2,
  Loader2,
  LogOut,
  Volume2,
  VolumeX,
  Video,
  VideoOff,
  Mic,
  Wifi,
  Settings2,
  RotateCcw,
  ShieldAlert,
  Maximize2,
} from "lucide-react";
import {
  apiClient,
  CandidateAnswerData,
  CandidateStartData,
  CandidateValidateInfo,
  CodeSubmitResult,
  CodingProblemSpec,
  InterviewTurn,
} from "../api/client";
import { useVoiceInterview } from "../hooks/useVoiceInterview";
import { useProctoring } from "../hooks/useProctoring";
import { useScreenLock, closeSharedLockWindow } from "../hooks/useScreenLock";
import { VoiceInterviewerBox } from "../components/VoiceInterviewerBox";
import { TechScreenLogo } from "../components/TechScreenLogo";
import { Badge, Button, StudioCard } from "../components/ui/primitives";

// Lazy-load Monaco CodeEditorPanel ONLY when Round 2 (Coding) starts
const LazyCodeEditorPanel = lazy(() =>
  import("../components/CodeEditorPanel").then((m) => ({ default: m.CodeEditorPanel }))
);

export const CandidateInterview: React.FC = () => {
  const { inviteToken } = useParams<{ inviteToken: string }>();
  const navigate = useNavigate();

  const [meta, setMeta] = useState<CandidateValidateInfo | null>(null);
  const [turns, setTurns] = useState<InterviewTurn[]>([]);
  const [currentTurn, setCurrentTurn] = useState<InterviewTurn | null>(null);
  const [codingProblem, setCodingProblem] = useState<CodingProblemSpec | null>(null);
  const [startedAtMs, setStartedAtMs] = useState<number>(Date.now());
  const [durationMinutes, setDurationMinutes] = useState<number>(45);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(45 * 60);

  const [loading, setLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isFinishing, setIsFinishing] = useState(false);
  const [showFinishConfirm, setShowFinishConfirm] = useState(false);
  const [shouldConclude, setShouldConclude] = useState(false);
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [latencyMs, setLatencyMs] = useState<number>(48);
  const [showVoiceSettings, setShowVoiceSettings] = useState(false);
  const [hasEnteredFullscreen, setHasEnteredFullscreen] = useState<boolean>(
    typeof document !== "undefined" ? Boolean(document.fullscreenElement) : false
  );

  // Live Candidate Webcam PiP & Mic Input Meter (released cleanly on unmount)
  const [camActive, setCamActive] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const voice = useVoiceInterview();

  const redirectGracefullyComplete = useCallback(() => {
    if (!inviteToken) return;
    voice.stopListening();
    voice.stopSpeaking();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    closeSharedLockWindow();
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    navigate(`/assess/${inviteToken}/complete`, { replace: true });
  }, [inviteToken, navigate, voice]);

  const handleFinishAssessment = useCallback(async () => {
    if (!inviteToken) return;
    setShowFinishConfirm(false);
    voice.stopListening();
    voice.stopSpeaking();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    closeSharedLockWindow();
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    setIsFinishing(true);
    try {
      await apiClient.post(`/api/candidate/${inviteToken}/finish`);
      navigate(`/assess/${inviteToken}/complete`, { replace: true });
    } catch {
      setError("Could not finalize submission. Please try again.");
      setIsFinishing(false);
    }
  }, [inviteToken, navigate, voice]);

  const proctor = useProctoring({
    inviteToken,
    enforceLockdown: hasEnteredFullscreen && !isFinishing && !loading,
    maxViolations: meta?.max_violations ?? 3,
    onMaxViolationsReached: handleFinishAssessment,
  });

  const screenLock = useScreenLock({
    enforceLockdown: hasEnteredFullscreen && !isFinishing && !loading,
    onLockBroken: useCallback(
      (detail: string) => {
        proctor.logEvent("SECONDARY_LOCK_BROKEN", detail);
      },
      [proctor]
    ),
  });

  useEffect(() => {
    if (proctor.isFullscreen && !hasEnteredFullscreen) {
      setHasEnteredFullscreen(true);
    }
  }, [proctor.isFullscreen, hasEnteredFullscreen]);

  // Bootstrap session + telemetry latency measurement
  useEffect(() => {
    if (!inviteToken) return;
    sessionStorage.setItem("ts_invite_token", inviteToken);

    const bootstrap = async () => {
      try {
        const t0 = performance.now();
        const { data: validateData } = await apiClient.get<CandidateValidateInfo>(
          `/api/candidate/${inviteToken}`
        );
        if (validateData.status === "COMPLETED") {
          navigate(`/assess/${inviteToken}/complete`, { replace: true });
          return;
        }
        setMeta(validateData);

        const { data: startData } = await apiClient.post<CandidateStartData>(
          `/api/candidate/${inviteToken}/start`
        );
        setLatencyMs(Math.round(performance.now() - t0));

        if (startData.quota_exhausted) {
          redirectGracefullyComplete();
          return;
        }

        setTurns(startData.turns);
        setCurrentTurn(startData.current_turn);
        setCodingProblem(startData.coding_problem);
        setDurationMinutes(startData.duration_minutes);
        const startTime = new Date(startData.started_at).getTime();
        setStartedAtMs(Number.isFinite(startTime) ? startTime : Date.now());

        if (startData.current_turn?.ai_question) {
          setTimeout(() => {
            voice.speak(startData.current_turn.ai_question);
          }, 250);
        }
      } catch {
        setError("Unable to initialize assessment session. Your link may have expired or been submitted.");
      } finally {
        setLoading(false);
      }
    };

    bootstrap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inviteToken]);

  // Attach local Webcam PiP + Mic meter with strict cleanup on unmount
  useEffect(() => {
    let cancelled = false;

    const initMedia = async () => {
      if (!navigator.mediaDevices?.getUserMedia) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        setCamActive(true);
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }

        const audioCtx = new AudioContext();
        audioCtxRef.current = audioCtx;
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 128;
        source.connect(analyser);
        const bins = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          if (cancelled) return;
          analyser.getByteFrequencyData(bins);
          let sum = 0;
          for (let i = 0; i < bins.length; i++) sum += bins[i];
          setMicLevel(Math.min(100, Math.round((sum / bins.length) * 1.9)));
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } catch {
        setCamActive(false);
      }
    };

    initMedia();

    return () => {
      cancelled = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  // Rebind video srcObject if layout switches between Q&A and Coding
  useEffect(() => {
    if (videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [codingProblem, currentTurn?.round_type]);

  // Soft pacing timer: transitions to OT +MM:SS at 00:00 without auto-submitting
  useEffect(() => {
    const interval = setInterval(() => {
      const elapsedSec = Math.floor((Date.now() - startedAtMs) / 1000);
      const rem = durationMinutes * 60 - elapsedSec;
      setRemainingSeconds(rem);
    }, 1000);
    return () => clearInterval(interval);
  }, [startedAtMs, durationMinutes]);

  const isOvertime = remainingSeconds <= 0;

  const formattedTime = useMemo(() => {
    const abs = Math.abs(remainingSeconds);
    const mins = Math.floor(abs / 60);
    const secs = abs % 60;
    const clock = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    return remainingSeconds <= 0 ? `OT +${clock}` : clock;
  }, [remainingSeconds]);

  const handleAnswerSubmit = async () => {
    if (!inviteToken || !currentTurn) return;
    const answerText = (
      voice.interimTranscript
        ? `${voice.transcript} ${voice.interimTranscript}`
        : voice.transcript
    ).trim();
    if (!answerText) return;

    // Zero-credit local guard: filter empty / <3 words / repeat phrases before calling backend
    const cleaned = answerText.toLowerCase().replace(/[^\w\s']/g, " ").trim();
    const words = cleaned.split(/\s+/).filter(Boolean);
    const repeatKeywords = [
      "repeat",
      "say that again",
      "can you hear me",
      "are you there",
      "pardon",
      "come again",
      "one more time",
      "audible",
    ];
    if (words.length <= 8 && repeatKeywords.some((kw) => cleaned.includes(kw))) {
      voice.stopListening();
      voice.setTranscript("");
      setLocalNotice("Replaying current question.");
      voice.speak(`Sure, let me repeat that question. ${currentTurn.ai_question}`);
      return;
    }
    if (words.length < 3) {
      setLocalNotice("Please provide a complete technical response (at least 3 words).");
      return;
    }

    setLocalNotice(null);
    voice.stopListening();
    voice.stopSpeaking();
    setIsSubmitting(true);
    const t0 = performance.now();

    try {
      const { data } = await apiClient.post<CandidateAnswerData>(
        `/api/candidate/${inviteToken}/answer`,
        {
          turn_id: currentTurn.id,
          answer_text: answerText,
        }
      );
      setLatencyMs(Math.round(performance.now() - t0));

      if (data.is_local_repeat) {
        setLocalNotice(data.repeat_message || "Please elaborate slightly further.");
        if (data.repeat_message) voice.speak(data.repeat_message);
        return;
      }

      setTurns((prev) =>
        prev.map((t) => (t.id === data.evaluated_turn.id ? data.evaluated_turn : t))
      );
      voice.setTranscript("");

      if (data.quota_exhausted) {
        redirectGracefullyComplete();
        return;
      }

      if (data.next_turn) {
        setTurns((prev) => [...prev, data.next_turn!]);
        setCurrentTurn(data.next_turn);
        voice.speak(data.next_turn.ai_question);
      }

      if (data.coding_problem) {
        setCodingProblem(data.coding_problem);
      } else if (data.next_turn?.round_type !== "CODING") {
        setCodingProblem(null);
      }

      if (data.should_conclude) {
        setShouldConclude(true);
      }
    } catch {
      setError("Failed to record your response. Please retry.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCodeSubmitted = (result: CodeSubmitResult) => {
    setCodingProblem(null);
    if (result.quota_exhausted) {
      redirectGracefullyComplete();
      return;
    }
    if (result.next_turn) {
      setTurns((prev) => [...prev, result.next_turn!]);
      setCurrentTurn(result.next_turn);
      voice.speak(result.next_turn.ai_question);
    }
  };

  if (loading) {
    return (
      <div className="h-[100dvh] bg-[#090D16] text-slate-200 flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm">
          <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
          Connecting to TechScreen session...
        </div>
      </div>
    );
  }

  if (error && !currentTurn) {
    return (
      <div className="h-[100dvh] bg-[#090D16] flex items-center justify-center p-6">
        <StudioCard className="max-w-md w-full p-8 text-center">
          <h2 className="text-lg font-semibold text-white">Session Unavailable</h2>
          <p className="text-sm text-slate-400 mt-2">{error}</p>
        </StudioCard>
      </div>
    );
  }

  const isCodingRound = Boolean(codingProblem && currentTurn?.round_type === "CODING");
  const sessionShortId = (inviteToken || "SESSION").slice(0, 8).toUpperCase();
  const isScreenFrozen = Boolean(
    hasEnteredFullscreen && (proctor.focusLostReason || screenLock.secondaryLockBroken)
  );

  return (
    <div className="h-[100dvh] bg-[#090D16] text-slate-100 flex flex-col overflow-hidden relative">
      {/* 1. Initial Fullscreen & Secondary Monitor Entry Gate */}
      {!hasEnteredFullscreen && !proctor.isFullscreen && (
        <div className="fixed inset-0 z-40 bg-[#090D16]/95 backdrop-blur-md flex items-center justify-center p-6">
          <StudioCard className="max-w-md w-full p-8 text-center space-y-4 border-blue-500/40">
            <Maximize2 className="w-11 h-11 text-blue-400 mx-auto" />
            <h2 className="text-xl font-bold text-white">Screen Lock &amp; Fullscreen Required</h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              This assessment runs in locked fullscreen mode
              {screenLock.isExtended
                ? " and covers your secondary display with a lock window."
                : "."}
            </p>
            {screenLock.popupBlockedError && (
              <p className="text-xs text-red-300 bg-red-500/15 border border-red-400/30 rounded-lg p-2.5">
                {screenLock.popupBlockedError}
              </p>
            )}
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={async () => {
                const ok = await screenLock.activateScreenLock();
                if (ok) setHasEnteredFullscreen(true);
              }}
              className="w-full"
            >
              <Maximize2 className="w-4 h-4" />
              Enter Fullscreen &amp; Lock Screen
            </Button>
          </StudioCard>
        </div>
      )}

      {/* 2. Focus Lost / Secondary Lock Broken Blocking Modal */}
      {isScreenFrozen && (
        <div className="fixed inset-0 z-50 bg-[#090D16]/90 backdrop-blur-xl flex items-center justify-center p-6">
          <StudioCard className="max-w-lg w-full p-8 text-center space-y-4 border-red-500/40">
            <ShieldAlert className="w-12 h-12 text-red-400 mx-auto" />
            <h2 className="text-xl font-bold text-white">
              {screenLock.secondaryLockBroken
                ? "Secondary Display Lock Broken"
                : "Focus Lost / Fullscreen Exited"}
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              {screenLock.secondaryLockBroken
                ? "Your secondary monitor lock window was closed or minimized. Restore screen lock immediately to resume your assessment."
                : "Return to locked fullscreen immediately. This event has been logged in your assessment telemetry."}
            </p>
            {screenLock.popupBlockedError && (
              <p className="text-xs text-red-300">{screenLock.popupBlockedError}</p>
            )}
            <div className="flex justify-center">
              <Badge tone="red">
                Integrity Strikes: {proctor.focusViolationsCount} / {proctor.maxViolations}
              </Badge>
            </div>
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={() => screenLock.activateScreenLock()}
              className="w-full"
            >
              <Maximize2 className="w-4 h-4" />
              Restore Screen Lock
            </Button>
          </StudioCard>
        </div>
      )}

      {/* Manual Finish Confirmation Modal */}
      {showFinishConfirm && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <StudioCard className="max-w-md w-full p-6 space-y-4 border-white/15">
            <h2 className="text-base font-bold text-white">Finish &amp; Submit Interview?</h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Once submitted, your recorded responses and code submissions will be finalized and
              forwarded to the evaluation panel. You will not be able to re-enter this link.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setShowFinishConfirm(false)}
                disabled={isFinishing}
              >
                Continue Interview
              </Button>
              <Button
                type="button"
                variant="emerald"
                size="sm"
                onClick={handleFinishAssessment}
                disabled={isFinishing}
              >
                {isFinishing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <LogOut className="w-3.5 h-3.5" />
                )}
                Confirm Finish
              </Button>
            </div>
          </StudioCard>
        </div>
      )}

      {/* Compact 44px Top Telemetry Bar */}
      <header className="h-11 px-4 bg-[#0B101B] border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <TechScreenLogo className="w-6 h-6" />
            <span className="font-semibold text-sm tracking-tight text-white">
              TechScreen
            </span>
          </div>

          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-red-500/15 border border-red-500/30 text-[10px] font-bold tracking-wider text-red-300 uppercase">
            <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
            REC
          </span>

          <span className="hidden sm:inline font-mono text-[11px] text-slate-400 tabular-nums">
            ID:{sessionShortId}
          </span>
        </div>

        {/* Round Stepper + Difficulty */}
        <div className="hidden md:flex items-center gap-1.5 text-[11px]">
          {[
            { key: "TECHNICAL_QA", label: "1. Technical" },
            { key: "CODING", label: "2. Coding" },
            { key: "BEHAVIORAL", label: "3. Behavioral" },
          ].map((step) => {
            const active = currentTurn?.round_type === step.key;
            return (
              <span
                key={step.key}
                className={`px-2.5 py-0.5 rounded-md border font-medium transition-colors ${
                  active
                    ? "bg-blue-600/20 border-blue-400/50 text-blue-200"
                    : "bg-white/[0.03] border-white/[0.07] text-slate-500"
                }`}
              >
                {step.label}
              </span>
            );
          })}
          {currentTurn && (
            <Badge tone="neutral" className="ml-1">
              L{currentTurn.difficulty_level}
            </Badge>
          )}
        </div>

        {/* Latency, Timer & Submit */}
        <div className="flex items-center gap-2.5 shrink-0">
          <span
            className="hidden sm:inline-flex items-center gap-1 text-[11px] text-emerald-400 font-mono tabular-nums"
            title="Round-trip API latency"
          >
            <Wifi className="w-3 h-3" />
            {latencyMs}ms
          </span>

          <div
            className={`px-2.5 py-1 rounded-md font-mono text-xs font-semibold border tabular-nums ${
              isOvertime
                ? "bg-amber-500/20 border-amber-400/50 text-amber-200"
                : remainingSeconds < 300
                ? "bg-red-500/15 border-red-500/40 text-red-300"
                : "bg-white/5 border-white/10 text-slate-100"
            }`}
          >
            {formattedTime}
          </div>

          <Button
            type="button"
            variant="emerald"
            size="xs"
            onClick={() => setShowFinishConfirm(true)}
            disabled={isFinishing}
          >
            {isFinishing ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <LogOut className="w-3 h-3" />
            )}
            Finish Interview
          </Button>
        </div>
      </header>

      {/* Main Zero-Scroll Studio Stage (blurs & freezes when screen lock is broken) */}
      <main
        className={`flex-1 min-h-0 p-3 sm:p-4 flex flex-col gap-3 overflow-hidden transition-all ${
          isScreenFrozen ? "blur-md pointer-events-none select-none" : ""
        }`}
      >
        {(localNotice || shouldConclude || isOvertime || proctor.clipboardWarning) && (
          <div
            className={`shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2 rounded-lg border text-xs ${
              proctor.clipboardWarning
                ? "bg-red-500/15 border-red-400/30 text-red-200"
                : isOvertime
                ? "bg-amber-500/10 border-amber-400/30 text-amber-200"
                : "bg-blue-500/10 border-blue-400/25 text-blue-200"
            }`}
          >
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              {proctor.clipboardWarning
                ? proctor.clipboardWarning
                : shouldConclude
                ? "Assessment rounds complete. Click Finish Interview in the top right to submit your evaluation."
                : isOvertime
                ? "Target time reached — you may continue and click Finish when ready."
                : localNotice}
            </span>
            {shouldConclude && !proctor.clipboardWarning && (
              <Button
                type="button"
                variant="emerald"
                size="xs"
                onClick={() => setShowFinishConfirm(true)}
              >
                Submit Assessment
              </Button>
            )}
          </div>
        )}

        {isCodingRound && codingProblem && inviteToken ? (
          /* ROUND 2: 40/60 Studio Coding Cockpit */
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-10 gap-3.5 overflow-hidden">
            {/* Left 40%: Dense Problem Typography + Compact Panelist Strip */}
            <StudioCard className="lg:col-span-4 flex flex-col min-h-0 overflow-hidden">
              <div className="px-4 py-3 bg-[#0B101B]/80 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <div className="text-[10px] uppercase tracking-wider font-semibold text-blue-400">
                    Coding Problem
                  </div>
                  <h2 className="text-sm font-semibold text-white truncate">
                    {codingProblem.problem_title}
                  </h2>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={() => currentTurn && voice.speak(currentTurn.ai_question)}
                  title="Replay instructions"
                >
                  <Volume2 className="w-3 h-3" />
                </Button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-4 space-y-4 text-xs sm:text-[13px] select-none">
                <p className="text-slate-200 whitespace-pre-line leading-relaxed">
                  {codingProblem.problem_statement}
                </p>

                {codingProblem.constraints && codingProblem.constraints.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Constraints & Target
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {codingProblem.constraints.map((c, idx) => (
                        <Badge key={idx} tone="neutral" className="font-mono text-[11px]">
                          {c}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                {codingProblem.examples && codingProblem.examples.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Sample I/O
                    </div>
                    {codingProblem.examples.slice(0, 2).map((ex, i) => (
                      <div
                        key={i}
                        className="rounded-lg bg-[#090D16] border border-white/[0.08] p-2.5 font-mono text-[11px] space-y-1"
                      >
                        <div className="text-slate-400">Example {i + 1}</div>
                        <div className="text-slate-200">
                          <span className="text-slate-500">In:</span>{" "}
                          {ex.input.replace(/\n/g, " | ")}
                        </div>
                        <div className="text-emerald-300">
                          <span className="text-slate-500">Out:</span> {ex.output}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="px-4 py-2.5 border-t border-white/[0.08] bg-[#0B101B]/60 flex items-center justify-between text-[11px] text-slate-400 shrink-0">
                <span>Panelist: {meta?.interviewer_name.split(",")[0]}</span>
                <span className="flex items-center gap-1.5 text-emerald-400">
                  <Mic className="w-3 h-3" />
                  Live Session
                </span>
              </div>
            </StudioCard>

            {/* Right 60%: Lazy-Loaded Monaco Editor & Console */}
            <div className="lg:col-span-6 min-h-0 flex flex-col">
              <Suspense
                fallback={
                  <StudioCard className="flex-1 flex items-center justify-center text-xs text-slate-400 gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                    Loading Code Studio...
                  </StudioCard>
                }
              >
                <LazyCodeEditorPanel
                  inviteToken={inviteToken}
                  problem={codingProblem}
                  onCodeSubmitted={handleCodeSubmitted}
                  onLatencyMeasured={setLatencyMs}
                  paused={isScreenFrozen}
                  onInternalCopy={proctor.recordInternalEditorCopy}
                />
              </Suspense>
            </div>
          </div>
        ) : (
          /* ROUND 1 & 3: Compact Split Stage + Right 320px Utility Rail */
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3.5 overflow-hidden">
            {/* Primary Stage */}
            <div className="flex-1 min-h-0 flex flex-col">
              {currentTurn && (
                <VoiceInterviewerBox
                  interviewerName={meta?.interviewer_name || "Karthik Rao, Principal Engineer"}
                  companyName={meta?.company_name || "Engineering"}
                  topicTag={currentTurn.topic_tag}
                  difficultyLevel={currentTurn.difficulty_level}
                  currentQuestion={currentTurn.ai_question}
                  turns={turns}
                  isSpeaking={voice.isSpeaking}
                  isListening={voice.isListening}
                  micLevel={micLevel}
                  transcript={voice.transcript}
                  interimTranscript={voice.interimTranscript}
                  onTranscriptChange={voice.setTranscript}
                  onStartListening={voice.startListening}
                  onStopListening={voice.stopListening}
                  onSubmitAnswer={handleAnswerSubmit}
                  isSubmitting={isSubmitting}
                  voiceError={voice.voiceError}
                  disableAnswerInput={shouldConclude}
                />
              )}
            </div>

            {/* Right Utility Rail (320px) */}
            <aside className="w-full lg:w-[320px] shrink-0 flex flex-col gap-3 min-h-0">
              {/* Live Candidate Webcam PiP */}
              <StudioCard className="p-3 space-y-2.5 shrink-0">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-300">
                  <span className="flex items-center gap-1.5">
                    {camActive ? (
                      <Video className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <VideoOff className="w-3.5 h-3.5 text-slate-500" />
                    )}
                    {meta?.candidate_name}
                  </span>
                  <Badge tone={camActive ? "emerald" : "neutral"}>
                    {camActive ? "Live PiP" : "Audio Mode"}
                  </Badge>
                </div>

                <div className="aspect-video w-full rounded-lg bg-[#090D16] border border-white/[0.08] overflow-hidden relative flex items-center justify-center">
                  <video
                    ref={videoRef}
                    autoPlay
                    muted
                    playsInline
                    className={`w-full h-full object-cover ${camActive ? "block" : "hidden"}`}
                  />
                  {!camActive && (
                    <span className="text-[11px] text-slate-500">Camera inactive</span>
                  )}
                </div>

                {/* Live Mic Input Meter */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span>Mic Input Level</span>
                    <span className="font-mono tabular-nums">{micLevel}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 transition-all duration-75"
                      style={{ width: `${micLevel}%` }}
                    />
                  </div>
                </div>
              </StudioCard>

              {/* Topic & Compact Studio Controls */}
              <StudioCard className="p-3.5 flex-1 min-h-0 flex flex-col justify-between gap-3 overflow-y-auto studio-scroll">
                <div className="space-y-3">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                      Active Topic
                    </div>
                    <div className="mt-1">
                      <Badge tone="blue">{currentTurn?.topic_tag || "Technical"}</Badge>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        voice.isSpeaking
                          ? voice.stopSpeaking()
                          : currentTurn && voice.speak(currentTurn.ai_question)
                      }
                    >
                      {voice.isSpeaking ? (
                        <>
                          <VolumeX className="w-3.5 h-3.5" />
                          Mute Audio
                        </>
                      ) : (
                        <>
                          <RotateCcw className="w-3.5 h-3.5" />
                          Replay Q
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setShowVoiceSettings((s) => !s)}
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      Voice
                    </Button>
                  </div>

                  {showVoiceSettings && (
                    <div className="pt-2 border-t border-white/[0.08] space-y-1.5">
                      <label className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold block">
                        Panelist Voice ({voice.selectedVoiceName})
                      </label>
                      <select
                        value={voice.selectedVoiceURI}
                        onChange={(e) => voice.setSelectedVoiceURI(e.target.value)}
                        className="w-full bg-[#090D16] border border-white/10 rounded-md px-2 py-1.5 text-[11px] text-slate-200"
                      >
                        {voice.availableVoices.length === 0 && (
                          <option value="">System Default Voice</option>
                        )}
                        {voice.availableVoices.map((v) => (
                          <option key={v.voiceURI} value={v.voiceURI}>
                            {v.name} ({v.lang})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-white/[0.08] text-[11px] text-slate-400 flex items-center justify-between">
                  <span>{meta?.company_name}</span>
                  <span className="font-mono tabular-nums">{turns.length} turns</span>
                </div>
              </StudioCard>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
};

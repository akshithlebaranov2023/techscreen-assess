import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Camera,
  CheckCircle2,
  AlertTriangle,
  Volume2,
  Shield,
  ArrowRight,
  Loader2,
  Clock,
  Building2,
  UserCheck,
} from "lucide-react";
import { apiClient, CandidateValidateInfo } from "../api/client";
import { useVoiceInterview } from "../hooks/useVoiceInterview";
import { useScreenLock } from "../hooks/useScreenLock";
import { TechScreenLogo } from "../components/TechScreenLogo";
import { Badge, Button, StudioCard } from "../components/ui/primitives";

export const CandidatePreCheck: React.FC = () => {
  const { inviteToken } = useParams<{ inviteToken: string }>();
  const navigate = useNavigate();

  const [info, setInfo] = useState<CandidateValidateInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmedIdentity, setConfirmedIdentity] = useState(false);

  const [mediaStatus, setMediaStatus] = useState<"idle" | "checking" | "ready" | "error">("idle");
  const [mediaMessage, setMediaMessage] = useState<string>("");
  const [audioLevel, setAudioLevel] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const voice = useVoiceInterview();
  const screenLock = useScreenLock({
    enforceLockdown: false,
  });

  useEffect(() => {
    if (!inviteToken) return;
    sessionStorage.setItem("ts_invite_token", inviteToken);

    apiClient
      .get<CandidateValidateInfo>(`/api/candidate/${inviteToken}`)
      .then(({ data }) => {
        if (data.status === "COMPLETED") {
          navigate(`/assess/${inviteToken}/complete`, { replace: true });
          return;
        }
        setInfo(data);
      })
      .catch(() => {
        setError("This assessment invitation link is invalid or has expired.");
      })
      .finally(() => setLoading(false));

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [inviteToken, navigate]);

  const handleTestMedia = async () => {
    setMediaStatus("checking");
    setMediaMessage("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }

      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      source.connect(analyser);
      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const updateMeter = () => {
        analyser.getByteFrequencyData(dataArray);
        const avg = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
        setAudioLevel(Math.min(100, Math.round(avg * 1.8)));
        rafRef.current = requestAnimationFrame(updateMeter);
      };
      updateMeter();

      setMediaStatus("ready");
      setMediaMessage("Camera and microphone verified.");
    } catch {
      try {
        const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = audioOnly;
        setMediaStatus("ready");
        setMediaMessage("Microphone verified. Camera unavailable; audio mode enabled.");
      } catch {
        setMediaStatus("error");
        setMediaMessage("Microphone permission denied. Typed response mode remains available.");
      }
    }
  };

  const handleTestVoice = () => {
    if (!info) return;
    voice.speak(
      `Hello ${info.candidate_name.split(" ")[0]}, welcome to your technical screening for ${info.company_name}. Please confirm your audio is clear before we begin.`
    );
  };

  const handleBegin = async () => {
    if (!inviteToken) return;
    const locked = await screenLock.activateScreenLock();
    if (!locked) return;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
      audioCtxRef.current.close().catch(() => {});
    }
    const goToExam =
      info?.assessment_mode === "OA_EXAM" ||
      (info?.assessment_mode === "FULL_LOOP" && !info?.oa_completed);
    navigate(goToExam ? `/assess/${inviteToken}/exam` : `/assess/${inviteToken}/live`);
  };

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-[#090D16] text-slate-200 flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm">
          <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
          Verifying assessment invitation...
        </div>
      </div>
    );
  }

  if (error || !info) {
    return (
      <div className="min-h-[100dvh] bg-[#090D16] flex items-center justify-center p-6">
        <StudioCard className="max-w-md w-full p-8 text-center">
          <AlertTriangle className="w-10 h-10 text-amber-400 mx-auto mb-3" />
          <h1 className="text-lg font-semibold text-white">Invitation Unavailable</h1>
          <p className="text-sm text-slate-400 mt-2">{error}</p>
        </StudioCard>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#090D16] text-slate-100 flex flex-col relative">
      <header className="h-12 px-6 bg-[#0B101B] border-b border-white/[0.08] flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <TechScreenLogo className="w-6 h-6" />
          <span className="font-semibold text-sm text-white">TechScreen Assessment</span>
          <span className="hidden sm:inline text-xs text-slate-500 ml-2">
            System & Identity Verification
          </span>
        </div>
        <Badge tone="emerald">
          <Shield className="w-3 h-3" />
          Encrypted Session
        </Badge>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-5 py-6 flex flex-col justify-center gap-4">
        <div
          className={`rounded-xl px-4 py-2.5 border text-xs flex items-center gap-2.5 ${
            voice.isRecommendedBrowser
              ? "bg-emerald-500/10 border-emerald-400/30 text-emerald-200"
              : "bg-amber-500/10 border-amber-400/30 text-amber-200"
          }`}
        >
          {voice.isRecommendedBrowser ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          )}
          <span>
            <strong>
              {voice.isRecommendedBrowser
                ? "Browser Verified: "
                : "Browser Recommendation: "}
            </strong>
            Microsoft Edge or Google Chrome is recommended for optimal neural voice clarity and
            live speech transcription.
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Session Summary */}
          <StudioCard className="lg:col-span-5 p-6 space-y-5">
            <div>
              <span className="text-[11px] uppercase tracking-wider font-semibold text-blue-400">
                Session Overview
              </span>
              <h1 className="text-xl font-bold text-white mt-1">Technical Screening Portal</h1>
              <p className="text-xs text-slate-400 mt-1">
                Confirm your candidate details and complete the audio/video pre-flight check.
              </p>
            </div>

            <div className="space-y-3 pt-3 border-t border-white/[0.08] text-xs sm:text-sm">
              <div className="flex items-start gap-3">
                <UserCheck className="w-4 h-4 text-blue-400 mt-0.5" />
                <div>
                  <div className="text-[11px] text-slate-400">Candidate</div>
                  <div className="font-semibold text-white">{info.candidate_name}</div>
                  {info.candidate_email && (
                    <div className="text-xs text-slate-400">{info.candidate_email}</div>
                  )}
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Building2 className="w-4 h-4 text-blue-400 mt-0.5" />
                <div>
                  <div className="text-[11px] text-slate-400">Panel & Track</div>
                  <div className="font-medium text-white">{info.company_name}</div>
                  <div className="text-xs text-slate-400">{info.curriculum_title}</div>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Clock className="w-4 h-4 text-blue-400 mt-0.5" />
                <div>
                  <div className="text-[11px] text-slate-400">Duration & Lead Panelist</div>
                  <div className="font-medium text-white tabular-nums">
                    {info.duration_minutes} Minutes
                  </div>
                  <div className="text-xs text-slate-400">{info.interviewer_name}</div>
                </div>
              </div>
            </div>

            <label className="flex items-start gap-2.5 pt-3 border-t border-white/[0.08] cursor-pointer">
              <input
                type="checkbox"
                checked={confirmedIdentity}
                onChange={(e) => setConfirmedIdentity(e.target.checked)}
                className="mt-1 rounded border-white/20 bg-[#090D16] text-blue-500"
              />
              <span className="text-xs text-slate-300 leading-relaxed">
                I confirm that I am <strong className="text-white">{info.candidate_name}</strong>{" "}
                and will complete this technical assessment independently.
              </span>
            </label>
          </StudioCard>

          {/* Right: Device & Audio Check */}
          <StudioCard className="lg:col-span-7 p-6 space-y-5 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-white text-base">
                  Device & Neural Voice Check
                </h2>
                <Button type="button" variant="secondary" size="sm" onClick={handleTestMedia}>
                  <Camera className="w-3.5 h-3.5" />
                  {mediaStatus === "ready" ? "Re-test Devices" : "Test Camera & Mic"}
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-[#090D16] rounded-xl overflow-hidden aspect-video flex items-center justify-center relative border border-white/[0.08]">
                  <video
                    ref={videoRef}
                    autoPlay
                    muted
                    playsInline
                    className="w-full h-full object-cover"
                  />
                  {mediaStatus !== "ready" && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-500 text-xs px-4 text-center">
                      <Camera className="w-6 h-6 mb-2 opacity-60" />
                      Click "Test Camera & Mic" to verify feed
                    </div>
                  )}
                </div>

                <div className="bg-[#090D16] border border-white/[0.08] rounded-xl p-4 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-200 mb-1.5">
                      Microphone Input Level
                    </div>
                    <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-400 transition-all duration-100"
                        style={{ width: `${audioLevel}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-slate-400 mt-2">
                      {mediaMessage || "Speak briefly after granting permission to verify input."}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-white/[0.08] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-200">
                        Panelist Voice
                      </span>
                      <button
                        type="button"
                        onClick={handleTestVoice}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        Test Voice
                      </button>
                    </div>
                    <select
                      value={voice.selectedVoiceURI}
                      onChange={(e) => voice.setSelectedVoiceURI(e.target.value)}
                      className="w-full bg-[#111827] border border-white/10 rounded-md px-2 py-1.5 text-xs text-slate-200"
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
                    {!voice.hasIndianVoice && voice.availableVoices.length > 0 && (
                      <p className="text-[11px] text-amber-300/90 leading-relaxed">
                        No <span className="font-mono">en-IN</span> voice found in this browser.
                        Open in <strong>Microsoft Edge</strong> for{" "}
                        <strong>Microsoft Prabhat Online (Natural)</strong>, or add English (India)
                        in Windows Speech Settings.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {(screenLock.isExtended || screenLock.popupBlockedError) && (
              <div
                className={`rounded-lg px-3.5 py-2 text-xs border ${
                  screenLock.popupBlockedError
                    ? "bg-red-500/15 border-red-400/30 text-red-200"
                    : "bg-blue-500/10 border-blue-400/25 text-blue-200"
                }`}
              >
                {screenLock.popupBlockedError ||
                  "Dual display detected: clicking Begin will lock your secondary monitor and enter fullscreen on this primary screen."}
              </div>
            )}

            <div className="pt-4 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] text-slate-400">
                Fullscreen lockdown &amp; display proctoring enabled.
              </span>
              <Button
                type="button"
                variant="primary"
                size="md"
                disabled={!confirmedIdentity}
                onClick={handleBegin}
                className="px-6"
              >
                Begin Technical Assessment
                <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </StudioCard>
        </div>
      </main>
    </div>
  );
};

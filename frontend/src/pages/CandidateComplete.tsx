import React, { useEffect } from "react";
import { useParams } from "react-router-dom";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import { TechScreenLogo } from "../components/TechScreenLogo";
import { Badge, StudioCard } from "../components/ui/primitives";
import { closeSharedLockWindow } from "../hooks/useScreenLock";

export const CandidateComplete: React.FC = () => {
  const { inviteToken } = useParams<{ inviteToken: string }>();

  useEffect(() => {
    closeSharedLockWindow();
  }, []);

  return (
    <div className="min-h-[100dvh] bg-[#090D16] text-slate-100 flex flex-col">
      <header className="h-12 px-6 bg-[#0B101B] border-b border-white/[0.08] flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <TechScreenLogo className="w-6 h-6" />
          <span className="font-semibold text-sm text-white">TechScreen Assessment</span>
        </div>
        <Badge tone="emerald">
          <ShieldCheck className="w-3 h-3" />
          Submission Locked
        </Badge>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <StudioCard className="max-w-lg w-full p-8 sm:p-10 text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-9 h-9 text-emerald-400" />
          </div>

          <div className="space-y-2">
            <h1 className="text-xl sm:text-2xl font-bold text-white">
              Assessment Submitted
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              Thank you. Your technical assessment responses and code submissions have been securely
              recorded and forwarded to the evaluation panel.
            </p>
          </div>

          <div className="bg-[#090D16] border border-white/[0.08] rounded-xl px-4 py-3 text-xs text-slate-400 space-y-1">
            <div>
              Session Reference:{" "}
              <span className="font-mono text-slate-200">{inviteToken?.slice(0, 12)}…</span>
            </div>
            <div>You may now safely close this browser window.</div>
          </div>
        </StudioCard>
      </main>
    </div>
  );
};

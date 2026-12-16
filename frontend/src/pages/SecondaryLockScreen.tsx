import React, { useEffect } from "react";
import { Lock, ShieldCheck } from "lucide-react";
import { TechScreenLogo } from "../components/TechScreenLogo";

export const SecondaryLockScreen: React.FC = () => {
  useEffect(() => {
    document.title = "TechScreen — Secondary Display Locked";
    const blockContext = (e: MouseEvent) => e.preventDefault();
    document.addEventListener("contextmenu", blockContext);
    return () => document.removeEventListener("contextmenu", blockContext);
  }, []);

  return (
    <div className="min-h-[100dvh] bg-[#090D16] text-slate-100 flex flex-col items-center justify-center p-8 select-none">
      <div className="max-w-md w-full bg-[#111827]/95 border border-white/[0.08] rounded-2xl p-8 text-center space-y-5 shadow-2xl">
        <div className="flex items-center justify-center gap-2.5">
          <TechScreenLogo className="w-7 h-7" />
          <span className="font-semibold text-base text-white">TechScreen Assessment</span>
        </div>

        <div className="w-16 h-16 rounded-2xl bg-blue-500/15 border border-blue-400/30 flex items-center justify-center mx-auto">
          <Lock className="w-8 h-8 text-blue-400" />
        </div>

        <div className="space-y-2">
          <h1 className="text-lg font-bold text-white">
            Secondary Display Locked — Assessment Active on Primary Screen
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            Do not close or minimize this cover window while your assessment is in progress.
            This window will close automatically once your session is submitted.
          </p>
        </div>

        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-400/25 text-[11px] font-semibold text-emerald-300">
          <ShieldCheck className="w-3.5 h-3.5" />
          Display Compliance Active
        </div>
      </div>
    </div>
  );
};

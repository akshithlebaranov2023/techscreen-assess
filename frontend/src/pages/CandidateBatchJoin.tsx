import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Clock,
  Loader2,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { apiClient, BatchJoinInfo, BatchJoinResult } from "../api/client";
import { TechScreenLogo } from "../components/TechScreenLogo";
import { Badge, Button, StudioCard } from "../components/ui/primitives";

export const CandidateBatchJoin: React.FC = () => {
  const { batchCode } = useParams<{ batchCode: string }>();
  const navigate = useNavigate();

  const [info, setInfo] = useState<BatchJoinInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [curriculumId, setCurriculumId] = useState<number | "">("");
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    if (!batchCode) return;
    apiClient
      .get<BatchJoinInfo>(`/api/candidate/batch/${batchCode}`)
      .then(({ data }) => {
        setInfo(data);
        setCurriculumId(data.default_curriculum_id);
      })
      .catch(() => {
        setError("This assessment link is invalid or no longer active.");
      })
      .finally(() => setLoading(false));
  }, [batchCode]);

  const handleCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchCode || !fullName.trim() || !email.trim()) return;
    setJoining(true);
    setError(null);
    try {
      const { data } = await apiClient.post<BatchJoinResult>(
        `/api/candidate/batch/${batchCode}/join`,
        {
          candidate_name: fullName.trim(),
          candidate_email: email.trim(),
          curriculum_id: curriculumId ? Number(curriculumId) : undefined,
        }
      );
      navigate(data.redirect_path, { replace: true });
    } catch (err: unknown) {
      const detail =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        "Unable to check in right now. Please verify your details.";
      setError(detail);
      setJoining(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-[#090D16] text-slate-200 flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm">
          <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
          Loading assessment portal...
        </div>
      </div>
    );
  }

  if (!info || !info.is_available) {
    return (
      <div className="min-h-[100dvh] bg-[#090D16] text-slate-100 flex flex-col">
        <header className="h-12 px-6 bg-[#0B101B] border-b border-white/[0.08] flex items-center">
          <div className="flex items-center gap-2.5">
            <TechScreenLogo className="w-6 h-6" />
            <span className="font-semibold text-sm text-white">TechScreen Assessment</span>
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center p-6">
          <StudioCard className="max-w-md w-full p-8 text-center space-y-3">
            <AlertTriangle className="w-10 h-10 text-amber-400 mx-auto" />
            <h1 className="text-lg font-semibold text-white">Registration Unavailable</h1>
            <p className="text-sm text-slate-400">
              {error ||
                "This assessment link has reached its maximum participant capacity or is no longer active."}
            </p>
          </StudioCard>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#090D16] text-slate-100 flex flex-col">
      <header className="h-12 px-6 bg-[#0B101B] border-b border-white/[0.08] flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <TechScreenLogo className="w-6 h-6" />
          <span className="font-semibold text-sm text-white">TechScreen Assessment</span>
          <span className="hidden sm:inline text-xs text-slate-500 ml-2">
            Candidate Check-In
          </span>
        </div>
        <Badge tone="emerald">
          <ShieldCheck className="w-3 h-3" />
          Secure Session
        </Badge>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <StudioCard className="max-w-lg w-full p-7 sm:p-8 space-y-5">
          <div className="space-y-1">
            <span className="text-[11px] uppercase tracking-wider font-semibold text-blue-400">
              {info.title}
            </span>
            <h1 className="text-2xl font-bold text-white">Candidate Registration</h1>
            <p className="text-xs sm:text-sm text-slate-400">
              Enter your details and choose your topic track to initialize your private session.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#090D16] border border-white/[0.08] rounded-xl p-3.5 text-xs">
            <div className="flex items-center gap-2.5">
              <Building2 className="w-4 h-4 text-blue-400 shrink-0" />
              <div>
                <div className="text-slate-500">Evaluation Panel</div>
                <div className="font-semibold text-white">{info.company_name}</div>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-blue-400 shrink-0" />
              <div>
                <div className="text-slate-500">Duration</div>
                <div className="font-semibold text-white tabular-nums">
                  {info.duration_minutes} mins • {info.interviewer_name.split(",")[0]}
                </div>
              </div>
            </div>
          </div>

          {error && (
            <div className="bg-red-500/10 border border-red-400/30 text-red-200 text-xs rounded-lg px-3.5 py-2.5">
              {error}
            </div>
          )}

          <form onSubmit={handleCheckIn} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Full Name
              </label>
              <div className="relative">
                <UserCheck className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                <input
                  type="text"
                  required
                  minLength={2}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full pl-9 pr-3.5 py-2.5 rounded-lg border border-white/10 bg-[#090D16] text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@university.edu"
                className="w-full px-3.5 py-2.5 rounded-lg border border-white/10 bg-[#090D16] text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Topic Track
              </label>
              <select
                value={curriculumId}
                onChange={(e) => setCurriculumId(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-lg border border-white/10 bg-[#090D16] text-sm text-white focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                {info.available_tracks.map((track) => (
                  <option key={track.id} value={track.id}>
                    {track.title}
                  </option>
                ))}
              </select>
            </div>

            <Button type="submit" variant="primary" size="md" disabled={joining} className="w-full py-2.5">
              {joining ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Initializing Assessment...
                </>
              ) : (
                <>
                  Proceed to System Check
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </Button>
          </form>
        </StudioCard>
      </main>
    </div>
  );
};

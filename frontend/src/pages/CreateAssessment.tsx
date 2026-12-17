import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Upload,
  Sparkles,
  Copy,
  Check,
  ExternalLink,
  Loader2,
  FileText,
  BookOpen,
  User,
  Users,
  GraduationCap,
} from "lucide-react";
import {
  apiClient,
  AssessmentSummary,
  BatchLink,
  CompanyProfile,
  Curriculum,
} from "../api/client";
import { AdminLayout } from "../components/AdminLayout";

const ACADEMIC_YEARS: Array<{
  value: "2nd Year" | "3rd Year" | "4th Year";
  title: string;
  desc: string;
}> = [
  {
    value: "2nd Year",
    title: "2nd Year",
    desc: "Foundations & Internship Prep (L1–L3)",
  },
  {
    value: "3rd Year",
    title: "3rd Year",
    desc: "Pre-Final / Summer Internship (L2–L4)",
  },
  {
    value: "4th Year",
    title: "4th Year",
    desc: "Final Campus Placement (L2–L4.5)",
  },
];

const QUICK_PRESET_CHIPS = [
  "DSA",
  "OS",
  "DBMS",
  "Computer Networks",
  "OOP",
  "System Design",
];

const OA_DEFAULT_WEIGHTS = {
  oa_exam: 35,
  dsa: 35,
  machine_coding_lld: 0,
  cs_fundamentals: 15,
  system_design: 0,
  debugging_code_review: 15,
  behavioral: 0,
};

export const CreateAssessment: React.FC = () => {
  const navigate = useNavigate();

  const [linkMode, setLinkMode] = useState<"single" | "batch">("single");
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [curricula, setCurricula] = useState<Curriculum[]>([]);

  // Single candidate fields
  const [candidateName, setCandidateName] = useState("");
  const [candidateEmail, setCandidateEmail] = useState("");

  // Batch link fields
  const [batchTitle, setBatchTitle] = useState("Campus Hiring Cohort 2026");
  const [maxUses, setMaxUses] = useState(20);

  // Shared configuration & Campus Calibration
  const [academicYear, setAcademicYear] = useState<"2nd Year" | "3rd Year" | "4th Year">("4th Year");
  const [assessmentMode, setAssessmentMode] = useState<"OA_EXAM" | "LIVE_INTERVIEW" | "FULL_LOOP">("LIVE_INTERVIEW");
  const [oaPattern, setOaPattern] = useState<"CAMPUS_STANDARD" | "PRODUCT_TECH">("CAMPUS_STANDARD");
  const [negativeMarking, setNegativeMarking] = useState(false);
  const [interviewerName, setInterviewerName] = useState("Karthik Rao, Principal Engineer");
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [maxViolations, setMaxViolations] = useState(20);
  const [oaMcqCount, setOaMcqCount] = useState(15);
  const [customizeTopics, setCustomizeTopics] = useState(false);
  const [selectedCompanyId, setSelectedCompanyId] = useState<number | "">("");
  const [customCompanyName, setCustomCompanyName] = useState("");
  const [weights, setWeights] = useState({
    oa_exam: 15,
    dsa: 30,
    machine_coding_lld: 10,
    cs_fundamentals: 20,
    system_design: 10,
    debugging_code_review: 5,
    behavioral: 10,
  });
  const [selectedCurriculumId, setSelectedCurriculumId] = useState<number | "">("");

  // Hybrid Topics: Multi-select preset chips + free-text custom topics
  const [selectedPresetChips, setSelectedPresetChips] = useState<string[]>([]);
  const [customTopicsFreeText, setCustomTopicsFreeText] = useState("");

  // Resume state (single mode only, optional)
  const [resumeRawText, setResumeRawText] = useState("");
  const [resumeParsed, setResumeParsed] = useState<Record<string, unknown>>({});
  const [uploadingResume, setUploadingResume] = useState(false);

  // Optional Syllabus PDF / Text builder
  const [syllabusMode, setSyllabusMode] = useState<"select" | "custom_text" | "custom_pdf">("select");
  const [customTitle, setCustomTitle] = useState("");
  const [customText, setCustomText] = useState("");
  const [customPdfFile, setCustomPdfFile] = useState<File | null>(null);
  const [parsingSyllabus, setParsingSyllabus] = useState(false);

  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdInvite, setCreatedInvite] = useState<AssessmentSummary | null>(null);
  const [createdBatch, setCreatedBatch] = useState<BatchLink | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    Promise.all([
      apiClient.get<CompanyProfile[]>("/api/admin/company-profiles"),
      apiClient.get<Curriculum[]>("/api/admin/curricula"),
    ])
      .then(([compRes, currRes]) => {
        setCompanies(compRes.data);
        setCurricula(currRes.data);
        if (compRes.data.length > 0) {
          const first = compRes.data[0];
          setSelectedCompanyId(first.id);
          setWeights({
            oa_exam: first.oa_exam_weight || 0,
            dsa: first.dsa_weight,
            machine_coding_lld: first.machine_coding_lld_weight || 0,
            cs_fundamentals: first.cs_fundamentals_weight,
            system_design: first.system_design_weight,
            debugging_code_review: first.debugging_code_review_weight || 0,
            behavioral: first.behavioral_weight,
          });
        }
        if (currRes.data.length > 0) setSelectedCurriculumId(currRes.data[0].id);
      })
      .catch(() => setError("Failed to load configuration presets."));
  }, []);

  const togglePresetChip = (chip: string) => {
    setSelectedPresetChips((prev) =>
      prev.includes(chip) ? prev.filter((c) => c !== chip) : [...prev, chip]
    );
  };

  const toOaWeights = (comp?: CompanyProfile) => {
    if (!comp) return { ...OA_DEFAULT_WEIGHTS };
    const oaSum =
      (comp.oa_exam_weight || 0) +
      comp.dsa_weight +
      comp.cs_fundamentals_weight +
      (comp.debugging_code_review_weight || 0);
    if (oaSum <= 0) return { ...OA_DEFAULT_WEIGHTS };
    const oa = Math.round(((comp.oa_exam_weight || 0) / oaSum) * 100);
    const dsa = Math.round((comp.dsa_weight / oaSum) * 100);
    const cs = Math.round((comp.cs_fundamentals_weight / oaSum) * 100);
    const dbg = Math.max(0, 100 - oa - dsa - cs);
    return {
      oa_exam: oa,
      dsa,
      machine_coding_lld: 0,
      cs_fundamentals: cs,
      system_design: 0,
      debugging_code_review: dbg,
      behavioral: 0,
    };
  };

  const toFullWeights = (comp?: CompanyProfile) => {
    if (!comp) {
      return {
        oa_exam: 15,
        dsa: 30,
        machine_coding_lld: 10,
        cs_fundamentals: 20,
        system_design: 10,
        debugging_code_review: 5,
        behavioral: 10,
      };
    }
    return {
      oa_exam: comp.oa_exam_weight || 0,
      dsa: comp.dsa_weight,
      machine_coding_lld: comp.machine_coding_lld_weight || 0,
      cs_fundamentals: comp.cs_fundamentals_weight,
      system_design: comp.system_design_weight,
      debugging_code_review: comp.debugging_code_review_weight || 0,
      behavioral: comp.behavioral_weight,
    };
  };

  const handleAssessmentModeChange = (nextMode: "OA_EXAM" | "LIVE_INTERVIEW" | "FULL_LOOP") => {
    const prevMode = assessmentMode;
    setAssessmentMode(nextMode);
    if (nextMode === "OA_EXAM") {
      setWeights({ ...OA_DEFAULT_WEIGHTS });
    } else if (prevMode === "OA_EXAM") {
      const found = companies.find((c) => c.id === selectedCompanyId);
      setWeights(toFullWeights(found));
    }
  };

  const handleCompanyChange = (compId: number) => {
    setSelectedCompanyId(compId);
    const found = companies.find((c) => c.id === compId);
    if (found) {
      setWeights(assessmentMode === "OA_EXAM" ? toOaWeights(found) : toFullWeights(found));
    }
  };

  const totalWeight =
    weights.oa_exam +
    weights.dsa +
    weights.machine_coding_lld +
    weights.cs_fundamentals +
    weights.system_design +
    weights.debugging_code_review +
    weights.behavioral;

  const autoBalanceWeights = () => {
    if (assessmentMode === "OA_EXAM") {
      const oaTotal =
        weights.oa_exam + weights.dsa + weights.cs_fundamentals + weights.debugging_code_review;
      if (oaTotal <= 0) {
        setWeights({ ...OA_DEFAULT_WEIGHTS });
        return;
      }
      const oa = Math.round((weights.oa_exam / oaTotal) * 100);
      const dsa = Math.round((weights.dsa / oaTotal) * 100);
      const cs = Math.round((weights.cs_fundamentals / oaTotal) * 100);
      const dbg = Math.max(0, 100 - oa - dsa - cs);
      setWeights({
        oa_exam: oa,
        dsa,
        machine_coding_lld: 0,
        cs_fundamentals: cs,
        system_design: 0,
        debugging_code_review: dbg,
        behavioral: 0,
      });
      return;
    }

    if (totalWeight <= 0) {
      setWeights(toFullWeights());
      return;
    }
    const oa = Math.round((weights.oa_exam / totalWeight) * 100);
    const dsa = Math.round((weights.dsa / totalWeight) * 100);
    const lld = Math.round((weights.machine_coding_lld / totalWeight) * 100);
    const cs = Math.round((weights.cs_fundamentals / totalWeight) * 100);
    const sd = Math.round((weights.system_design / totalWeight) * 100);
    const dbg = Math.round((weights.debugging_code_review / totalWeight) * 100);
    const beh = Math.max(0, 100 - oa - dsa - lld - cs - sd - dbg);
    setWeights({
      oa_exam: oa,
      dsa,
      machine_coding_lld: lld,
      cs_fundamentals: cs,
      system_design: sd,
      debugging_code_review: dbg,
      behavioral: beh,
    });
  };

  const buildCombinedCustomTopics = () => {
    const parts: string[] = [];
    if (customTopicsFreeText.trim()) {
      parts.push(customTopicsFreeText.trim());
    }
    if (selectedPresetChips.length > 0) {
      parts.push(selectedPresetChips.join(", "));
    }
    return parts.join(", ");
  };

  const handleResumeUpload = async (file: File) => {
    setUploadingResume(true);
    setError(null);
    const formData = new FormData();
    formData.append("file", file);
    try {
      const { data } = await apiClient.post<{
        raw_text: string;
        parsed: Record<string, unknown>;
      }>("/api/admin/upload-resume", formData);
      setResumeRawText(data.raw_text);
      setResumeParsed(data.parsed);
    } catch {
      setError("Failed to parse PDF resume. Ensure it contains selectable text.");
    } finally {
      setUploadingResume(false);
    }
  };

  const handleParseCustomSyllabus = async () => {
    if (!customTitle.trim()) {
      setError("Please enter a title for the custom syllabus or job description.");
      return;
    }
    setParsingSyllabus(true);
    setError(null);
    try {
      let created: Curriculum;
      if (syllabusMode === "custom_pdf") {
        if (!customPdfFile) {
          setError("Please attach a PDF syllabus or job description.");
          setParsingSyllabus(false);
          return;
        }
        const formData = new FormData();
        formData.append("title", customTitle);
        formData.append("file", customPdfFile);
        const res = await apiClient.post<Curriculum>("/api/admin/curricula/from-pdf", formData);
        created = res.data;
      } else {
        const res = await apiClient.post<Curriculum>("/api/admin/curricula/from-text", {
          title: customTitle,
          raw_source_text: customText,
        });
        created = res.data;
      }

      setCurricula((prev) => [created, ...prev]);
      setSelectedCurriculumId(created.id);
      setSyllabusMode("select");
      setCustomTitle("");
      setCustomText("");
      setCustomPdfFile(null);
    } catch {
      setError("Could not parse custom syllabus. Check input length and retry.");
    } finally {
      setParsingSyllabus(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCompanyId || !selectedCurriculumId) {
      setError("Select both a Company Interview Style and a Primary Curriculum.");
      return;
    }
    if (totalWeight !== 100) {
      setError(`Evaluation weights currently sum to ${totalWeight}%. Adjust them or click "Auto-Balance to 100%".`);
      return;
    }
    setCreating(true);
    setError(null);
    const combinedCustomTopics = buildCombinedCustomTopics();

    try {
      if (linkMode === "batch") {
        const { data } = await apiClient.post<BatchLink>("/api/admin/batch-links", {
          title: batchTitle.trim() || "Group Technical Assessment",
          interviewer_name: interviewerName,
          curriculum_id: Number(selectedCurriculumId),
          company_profile_id: Number(selectedCompanyId),
          duration_minutes: durationMinutes,
          academic_year: academicYear,
          custom_topics_text: combinedCustomTopics,
          custom_company_name: customCompanyName.trim(),
          evaluation_weights: weights,
          assessment_mode: assessmentMode,
          oa_pattern: oaPattern,
          negative_marking: negativeMarking,
          max_violations: maxViolations,
          max_uses: maxUses,
        });
        setCreatedBatch(data);
      } else {
        const { data } = await apiClient.post<AssessmentSummary>("/api/admin/assessments", {
          candidate_name: candidateName.trim(),
          candidate_email: candidateEmail.trim(),
          interviewer_name: interviewerName,
          curriculum_id: Number(selectedCurriculumId),
          company_profile_id: Number(selectedCompanyId),
          duration_minutes: durationMinutes,
          academic_year: academicYear,
          custom_topics_text: combinedCustomTopics,
          custom_company_name: customCompanyName.trim(),
          evaluation_weights: weights,
          assessment_mode: assessmentMode,
          oa_pattern: oaPattern,
          negative_marking: negativeMarking,
          max_violations: maxViolations,
          resume_raw_text: resumeRawText,
          resume_parsed_json: resumeParsed,
        });
        setCreatedInvite(data);
      }
    } catch {
      setError("Failed to generate assessment link.");
    } finally {
      setCreating(false);
    }
  };

  const selectedCurriculum = curricula.find((c) => c.id === selectedCurriculumId);
  const selectedCompany = companies.find((c) => c.id === selectedCompanyId);
  const isCustomCompanyActive =
    Boolean(customCompanyName.trim()) ||
    (selectedCompany ? selectedCompany.is_preset === false : false);
  const showFullTopicEditor = isCustomCompanyActive || customizeTopics;

  const companyFocusAreas = React.useMemo(() => {
    if (!selectedCompany) return ["DSA & Coding", "CS Core (OS/DBMS)", "Problem Solving"];
    const areas: string[] = [];
    if ((selectedCompany.oa_exam_weight || 0) >= 15) areas.push("Aptitude & Technical MCQs");
    if (selectedCompany.dsa_weight >= 20) areas.push("DSA & Coding");
    if (selectedCompany.cs_fundamentals_weight >= 15) areas.push("CS Core (OS / DBMS / CN)");
    if ((selectedCompany.machine_coding_lld_weight || 0) >= 10) areas.push("OOP / Machine Coding");
    if (selectedCompany.system_design_weight >= 10) areas.push("System Design");
    if ((selectedCompany.debugging_code_review_weight || 0) >= 10) areas.push("Debugging & Edge Cases");
    if (selectedCompany.behavioral_weight >= 10) areas.push("Behavioral & Ownership");
    return areas.length > 0 ? areas : ["Core CS", "DSA & Coding"];
  }, [selectedCompany]);

  const generatedUrl = createdInvite
    ? `${window.location.origin}/assess/${createdInvite.invite_token}`
    : createdBatch
    ? `${window.location.origin}/join/${createdBatch.batch_code}`
    : "";

  return (
    <AdminLayout
      title="Create Assessment Invite"
      subtitle="Calibrate academic year, combine preset tracks with free-text topics, and generate links"
      actions={
        <Link
          to="/admin"
          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
        >
          Back to Assessments
        </Link>
      }
    >
      <div className="max-w-4xl space-y-5">
        {createdInvite || createdBatch ? (
          <div className="bg-white border border-emerald-200 rounded-2xl p-8 shadow-sm space-y-5">
            <div className="space-y-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-emerald-600">
                {createdBatch ? "Reusable Batch Link Ready" : "Single-Use Invite Link Ready"}
              </span>
              <h2 className="text-xl font-bold text-slate-900">
                {createdBatch
                  ? `${createdBatch.title} (${createdBatch.academic_year} • Max ${createdBatch.max_uses})`
                  : `Single-Use Link Ready for ${createdInvite?.candidate_name} (${createdInvite?.academic_year})`}
              </h2>
              {(createdInvite?.custom_topics_text || createdBatch?.custom_topics_text) && (
                <p className="text-xs text-blue-700 font-medium">
                  Priority Focus:{" "}
                  {createdInvite?.custom_topics_text || createdBatch?.custom_topics_text}
                </p>
              )}
              <p className="text-sm text-slate-600">
                {createdBatch
                  ? "Share this URL with your group. Each student checks in with their Full Name, Email, and Topic Track."
                  : "Share this URL directly with the candidate. It opens the TechScreen Assessment portal with zero installation."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3">
              <input
                type="text"
                readOnly
                value={generatedUrl}
                className="flex-1 bg-transparent font-mono text-xs sm:text-sm text-slate-800 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(generatedUrl);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? "Copied!" : "Copy URL"}
              </button>
              <a
                href={generatedUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Preview Portal
              </a>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate("/admin")}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer"
              >
                Return to Dashboard
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreatedInvite(null);
                  setCreatedBatch(null);
                  setCandidateName("");
                  setCandidateEmail("");
                  setResumeRawText("");
                  setResumeParsed({});
                }}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Create Another Link
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreate} className="space-y-4">
            {error && (
              <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl px-4 py-2.5">
                {error}
              </div>
            )}

            {/* Mode Toggle */}
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 shadow-sm flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Invitation Mode</h2>
                <p className="text-xs text-slate-500">
                  Private 1-to-1 invite or reusable batch link with a max-uses cap.
                </p>
              </div>
              <div className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200">
                <button
                  type="button"
                  onClick={() => setLinkMode("single")}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    linkMode === "single"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <User className="w-3.5 h-3.5" />
                  Single Candidate Link
                </button>
                <button
                  type="button"
                  onClick={() => setLinkMode("batch")}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    linkMode === "batch"
                      ? "bg-white text-blue-700 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  Reusable Batch / Group Link
                </button>
              </div>
            </div>

            {/* 1. Candidate / Batch & Academic Year Calibration */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">
                {linkMode === "batch"
                  ? "1. Batch Cohort, Academic Year & Quota Guard"
                  : "1. Candidate Details & Campus Year Calibration"}
              </h2>

              {/* Assessment Mode Selector */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 block">
                  Assessment Mode
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      {
                        value: "OA_EXAM",
                        title: "Online Assessment (OA Exam)",
                        desc: "Timed MCQs + Output Prediction + Coding/Debugging (No Voice)",
                      },
                      {
                        value: "LIVE_INTERVIEW",
                        title: "Live AI Technical + HR Interview",
                        desc: "Karthik Rao Voice Panel + Live Coding + Behavioral",
                      },
                      {
                        value: "FULL_LOOP",
                        title: "Full Placement Loop (OA → Live)",
                        desc: "Timed OA Exam first, then unlocks Live Interview",
                      },
                    ] as const
                  ).map((m) => {
                    const active = assessmentMode === m.value;
                    return (
                      <button
                        key={m.value}
                        type="button"
                        onClick={() => handleAssessmentModeChange(m.value)}
                        className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                          active
                            ? "bg-slate-900 text-white border-slate-900"
                            : "bg-slate-50/70 border-slate-200 hover:bg-slate-100/70 text-slate-900"
                        }`}
                      >
                        <div className="text-xs font-bold">{m.title}</div>
                        <div
                          className={`text-[11px] mt-0.5 ${
                            active ? "text-slate-300" : "text-slate-500"
                          }`}
                        >
                          {m.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {assessmentMode !== "LIVE_INTERVIEW" && (
                  <div className="pt-2 space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 block">
                      OA Section A Pattern
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {(
                        [
                          {
                            value: "CAMPUS_STANDARD",
                            title: "Campus Drive Standard (Default)",
                            desc: "Quant (35%) + Logical Reasoning (35%) + Technical/Output MCQs (30%)",
                          },
                          {
                            value: "PRODUCT_TECH",
                            title: "Product Company Style",
                            desc: "Pure Technical & Code Output MCQs (100%)",
                          },
                        ] as const
                      ).map((pat) => {
                        const active = oaPattern === pat.value;
                        return (
                          <button
                            key={pat.value}
                            type="button"
                            onClick={() => setOaPattern(pat.value)}
                            className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                              active
                                ? "bg-blue-50 border-blue-500 ring-1 ring-blue-500"
                                : "bg-slate-50/70 border-slate-200 hover:bg-slate-100/70"
                            }`}
                          >
                            <div
                              className={`text-xs font-bold ${
                                active ? "text-blue-800" : "text-slate-900"
                              }`}
                            >
                              {pat.title}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">{pat.desc}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {assessmentMode !== "LIVE_INTERVIEW" && (
                  <label className="inline-flex items-center gap-2 pt-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={negativeMarking}
                      onChange={(e) => setNegativeMarking(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    Enable Negative Marking on Section A MCQs (-0.25 per wrong answer)
                  </label>
                )}
              </div>

              {/* Academic Year Selector */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <GraduationCap className="w-4 h-4 text-blue-600" />
                  Candidate Academic Year Calibration
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {ACADEMIC_YEARS.map((yr) => {
                    const active = academicYear === yr.value;
                    return (
                      <button
                        key={yr.value}
                        type="button"
                        onClick={() => setAcademicYear(yr.value)}
                        className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                          active
                            ? "bg-blue-50 border-blue-500 ring-1 ring-blue-500"
                            : "bg-slate-50/70 border-slate-200 hover:bg-slate-100/70"
                        }`}
                      >
                        <div
                          className={`text-xs font-bold ${
                            active ? "text-blue-800" : "text-slate-900"
                          }`}
                        >
                          {yr.title}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{yr.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-0.5">
                {linkMode === "batch" ? (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Batch / Cohort Title
                      </label>
                      <input
                        type="text"
                        required
                        value={batchTitle}
                        onChange={(e) => setBatchTitle(e.target.value)}
                        placeholder="e.g., Campus Placement Batch - 3rd Year"
                        className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Max Uses Cap (Protects Free-Tier Quotas)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        required
                        value={maxUses}
                        onChange={(e) => setMaxUses(Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Candidate Full Name
                      </label>
                      <input
                        type="text"
                        required
                        value={candidateName}
                        onChange={(e) => setCandidateName(e.target.value)}
                        placeholder="e.g., Ananya Sharma"
                        className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Candidate Email <span className="font-normal text-slate-400">(Optional)</span>
                      </label>
                      <input
                        type="email"
                        value={candidateEmail}
                        onChange={(e) => setCandidateEmail(e.target.value)}
                        placeholder="ananya@university.edu (optional)"
                        className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                      />
                    </div>
                  </>
                )}

                {assessmentMode !== "OA_EXAM" && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Interviewer Persona Name & Title
                    </label>
                    <input
                      type="text"
                      required
                      value={interviewerName}
                      onChange={(e) => setInterviewerName(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Duration (Minutes)
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={120}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
              </div>

              {/* Balanced 2-Column Row: Proctoring Strike Limit + OA MCQ Count */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Proctoring Strike Limit (Auto-Submit Threshold)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={maxViolations}
                    onChange={(e) => setMaxViolations(Math.max(1, Math.min(20, Number(e.target.value) || 20)))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm tabular-nums"
                  />
                </div>

                {assessmentMode !== "LIVE_INTERVIEW" && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      OA MCQ Count
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={30}
                      value={oaMcqCount}
                      onChange={(e) => setOaMcqCount(Math.max(5, Math.min(30, Number(e.target.value) || 15)))}
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm tabular-nums"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* 2. Hybrid Topic Selector (Auto-applied Preset Focus vs Custom Topics & PDF) */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">
                2. Company Style & Hybrid Topic Selection
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Company Calibration Preset
                  </label>
                  <select
                    value={selectedCompanyId}
                    onChange={(e) => handleCompanyChange(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    {companies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Custom Company / Drive Label{" "}
                    <span className="font-normal text-slate-400">(Optional override)</span>
                  </label>
                  <input
                    type="text"
                    value={customCompanyName}
                    onChange={(e) => setCustomCompanyName(e.target.value)}
                    placeholder="e.g., Infosys Specialist, Visa Campus, Startup SWE"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {selectedCompany && (
                <p className="text-xs text-slate-500 -mt-1">{selectedCompany.style_prompt}</p>
              )}

              {/* Editable % Weight Calibration Sliders */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    Customize Evaluation Weights (%)
                  </span>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-xs font-mono font-semibold px-2 py-0.5 rounded border tabular-nums ${
                        totalWeight === 100
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-amber-50 text-amber-700 border-amber-200"
                      }`}
                    >
                      Total: {totalWeight}%
                    </span>
                    {totalWeight !== 100 && (
                      <button
                        type="button"
                        onClick={autoBalanceWeights}
                        className="text-xs font-semibold text-blue-600 hover:text-blue-700 underline cursor-pointer"
                      >
                        Auto-Balance to 100%
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {(assessmentMode === "OA_EXAM"
                    ? ([
                        { key: "oa_exam", label: "Technical/Aptitude MCQs %" },
                        { key: "dsa", label: "DSA Coding %" },
                        { key: "debugging_code_review", label: "Debugging %" },
                        { key: "cs_fundamentals", label: "CS Core / SQL %" },
                      ] as const)
                    : ([
                        { key: "oa_exam", label: "OA Exam %" },
                        { key: "dsa", label: "DSA %" },
                        { key: "machine_coding_lld", label: "LLD / Machine %" },
                        { key: "cs_fundamentals", label: "CS Core %" },
                        { key: "system_design", label: "Sys Design %" },
                        { key: "debugging_code_review", label: "Debugging %" },
                        { key: "behavioral", label: "Behavioral %" },
                      ] as const)
                  ).map((item) => (
                    <div
                      key={item.key}
                      className="bg-white border border-slate-200 rounded-lg p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700">{item.label}</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={weights[item.key]}
                          onChange={(e) =>
                            setWeights((prev) => ({
                              ...prev,
                              [item.key]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                            }))
                          }
                          className="w-14 text-right font-mono text-xs border border-slate-300 rounded px-1.5 py-0.5 tabular-nums"
                        />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={weights[item.key]}
                        onChange={(e) =>
                          setWeights((prev) => ({
                            ...prev,
                            [item.key]: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-blue-600 cursor-pointer"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Hybrid Split: Auto-Applied Preset Focus Pills OR Full Track Selector + Free-Text Topics */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2.5 border-t border-slate-100">
                {showFullTopicEditor ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        Preset Tracks & Multi-Select Focus Chips
                      </label>
                      {!isCustomCompanyActive && (
                        <button
                          type="button"
                          onClick={() => setCustomizeTopics(false)}
                          className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 underline cursor-pointer"
                        >
                          Use Preset Summary
                        </button>
                      )}
                    </div>
                    <select
                      value={selectedCurriculumId}
                      onChange={(e) => setSelectedCurriculumId(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
                    >
                      {curricula.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.is_preset ? "[Preset] " : "[Custom] "}
                          {c.title}
                        </option>
                      ))}
                    </select>

                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {QUICK_PRESET_CHIPS.map((chip) => {
                        const active = selectedPresetChips.includes(chip);
                        return (
                          <button
                            key={chip}
                            type="button"
                            onClick={() => togglePresetChip(chip)}
                            className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                              active
                                ? "bg-blue-600 text-white border-blue-600"
                                : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                            }`}
                          >
                            {active ? "✓ " : "+ "}
                            {chip}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        Recommended Focus Areas ({selectedCompany?.name || "Preset"})
                      </label>
                      <button
                        type="button"
                        onClick={() => setCustomizeTopics(true)}
                        className="text-xs font-semibold text-blue-600 hover:text-blue-700 underline cursor-pointer"
                      >
                        Customize Topics
                      </button>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        {companyFocusAreas.map((area) => (
                          <span
                            key={area}
                            className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200"
                          >
                            {area}
                          </span>
                        ))}
                      </div>
                      {selectedCompany?.custom_notes && (
                        <p className="text-[11px] text-slate-600 leading-snug">
                          {selectedCompany.custom_notes}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Custom Topics / Free-Text Focus Areas{" "}
                    <span className="font-normal text-slate-400">(Saved directly on invite)</span>
                  </label>
                  <textarea
                    rows={3}
                    value={customTopicsFreeText}
                    onChange={(e) => setCustomTopicsFreeText(e.target.value)}
                    placeholder="Type any topics freely, e.g.: SQL Joins & Normalization, Deadlocks, Binary Search Trees, React Hooks, OOPS Polymorphism"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <p className="text-[11px] text-slate-500">
                    {assessmentMode === "OA_EXAM"
                      ? "80%+ of OA Technical MCQs and Coding problems will target these topics."
                      : assessmentMode === "FULL_LOOP"
                      ? "80%+ of Technical MCQs, Coding problems, and Karthik Rao's live questions will target these topics."
                      : "80%+ of Karthik Rao's technical questions and coding problem will target these topics + selected tracks."}
                  </p>
                </div>
              </div>

              {/* Section 2 Primary Track Competencies + Optional Syllabus PDF Uploader */}
              <div className="pt-2.5 border-t border-slate-100 space-y-2.5">
                {showFullTopicEditor && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSyllabusMode("select")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        syllabusMode === "select"
                          ? "bg-slate-900 text-white"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      Inspect Track Breakdown
                    </button>
                    <button
                      type="button"
                      onClick={() => setSyllabusMode("custom_text")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                        syllabusMode === "custom_text"
                          ? "bg-slate-900 text-white"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Save New Syllabus From Text
                    </button>
                    <button
                      type="button"
                      onClick={() => setSyllabusMode("custom_pdf")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                        syllabusMode === "custom_pdf"
                          ? "bg-slate-900 text-white"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload Optional Syllabus PDF
                    </button>
                  </div>
                )}

                {(!showFullTopicEditor || syllabusMode === "select") && selectedCurriculum && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
                    <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                      Primary Track Competencies ({selectedCurriculum.parsed_topics_json.length})
                    </div>

                    {assessmentMode !== "LIVE_INTERVIEW" && oaPattern === "CAMPUS_STANDARD" && (
                      <div className="bg-amber-50/80 border border-amber-200 rounded-lg p-3 space-y-1.5 text-xs">
                        <div className="font-bold text-amber-900">
                          OA Section A — Aptitude &amp; Reasoning (70% of MCQs)
                        </div>
                        <ul className="space-y-1 text-[11px] text-slate-700 leading-snug">
                          <li>
                            <span className="font-semibold text-slate-900">
                              Quantitative Aptitude (35%):
                            </span>{" "}
                            Percentages, Profit &amp; Loss, Ratio &amp; Proportion, Time &amp; Work,
                            Time/Speed/Distance, Probability &amp; P&amp;C.
                          </li>
                          <li>
                            <span className="font-semibold text-slate-900">
                              Logical Reasoning (35%):
                            </span>{" "}
                            Number/Letter Series, Coding-Decoding, Blood Relations, Direction Sense,
                            Seating Arrangements &amp; Syllogisms.
                          </li>
                          <li>
                            <span className="font-semibold text-slate-900">
                              Technical &amp; Output Prediction (30%):
                            </span>{" "}
                            Mapped to the active company/track topics.
                          </li>
                        </ul>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {selectedCurriculum.parsed_topics_json.map((t, i) => (
                        <div
                          key={i}
                          className="bg-white border border-slate-200 rounded-lg p-2 text-xs"
                        >
                          <div className="font-semibold text-slate-800">
                            {t.topic} ({t.weight}%)
                          </div>
                          <div className="text-slate-500 mt-0.5">{t.sample_focus}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {showFullTopicEditor && syllabusMode !== "select" && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
                    <input
                      type="text"
                      value={customTitle}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      placeholder="Track Title (e.g., Semester 6 CS Syllabus)"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                    />
                    {syllabusMode === "custom_text" ? (
                      <textarea
                        rows={3}
                        value={customText}
                        onChange={(e) => setCustomText(e.target.value)}
                        placeholder="Paste syllabus or job description..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      />
                    ) : (
                      <input
                        type="file"
                        accept=".pdf"
                        onChange={(e) => setCustomPdfFile(e.target.files?.[0] || null)}
                        className="block w-full text-xs text-slate-600"
                      />
                    )}
                    <button
                      type="button"
                      disabled={parsingSyllabus}
                      onClick={handleParseCustomSyllabus}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                    >
                      {parsingSyllabus && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Parse &amp; Attach Syllabus
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* 3. Resume Upload (Single Candidate mode only, Completely Optional) */}
            {linkMode === "single" && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      3. Candidate Resume{" "}
                      <span className="text-xs font-normal text-slate-500">
                        (Completely Optional)
                      </span>
                    </h2>
                    <p className="text-xs text-slate-500">
                      Leave blank to skip resume questions and focus directly on your selected
                      topics (saves parsing tokens).
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer">
                    {uploadingResume ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    Upload Resume PDF
                    <input
                      type="file"
                      accept=".pdf"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleResumeUpload(f);
                      }}
                    />
                  </label>
                </div>

                {Array.isArray(resumeParsed.skills) && resumeParsed.skills.length > 0 && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5 text-xs">
                    <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-blue-600" />
                      Extracted Skills
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(resumeParsed.skills as string[]).map((s, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={creating}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm disabled:opacity-60 cursor-pointer"
              >
                {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                {linkMode === "batch"
                  ? "Generate Reusable Batch Link"
                  : "Generate Single-Use Candidate Invite"}
              </button>
            </div>
          </form>
        )}
      </div>
    </AdminLayout>
  );
};

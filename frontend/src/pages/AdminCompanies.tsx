import React, { useEffect, useState } from "react";
import { Building2, Check, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { apiClient, CompanyProfile } from "../api/client";
import { AdminLayout } from "../components/AdminLayout";

const WEIGHT_FIELDS = [
  { key: "oa_exam_weight", label: "OA Exam %" },
  { key: "dsa_weight", label: "DSA %" },
  { key: "machine_coding_lld_weight", label: "LLD / Machine %" },
  { key: "cs_fundamentals_weight", label: "CS Core %" },
  { key: "system_design_weight", label: "Sys Design %" },
  { key: "debugging_code_review_weight", label: "Debugging %" },
  { key: "behavioral_weight", label: "Behavioral %" },
] as const;

export const AdminCompanies: React.FC = () => {
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [savedId, setSavedId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create custom company form state
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPrompt, setNewPrompt] = useState("");
  const [newNotes, setNewNotes] = useState("");
  const [newWeights, setNewWeights] = useState({
    oa_exam_weight: 20,
    dsa_weight: 25,
    machine_coding_lld_weight: 15,
    cs_fundamentals_weight: 20,
    system_design_weight: 5,
    debugging_code_review_weight: 5,
    behavioral_weight: 10,
  });
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    apiClient
      .get<CompanyProfile[]>("/api/admin/companies")
      .then(({ data }) => setCompanies(data))
      .finally(() => setLoading(false));
  }, []);

  const sumWeights = (c: CompanyProfile) =>
    (c.oa_exam_weight || 0) +
    (c.dsa_weight || 0) +
    (c.machine_coding_lld_weight || 0) +
    (c.cs_fundamentals_weight || 0) +
    (c.system_design_weight || 0) +
    (c.debugging_code_review_weight || 0) +
    (c.behavioral_weight || 0);

  const updateField = (
    id: number,
    field: (typeof WEIGHT_FIELDS)[number]["key"],
    value: number
  ) => {
    const clamped = Math.max(0, Math.min(100, value || 0));
    setCompanies((prev) =>
      prev.map((c) => (c.id === id ? { ...c, [field]: clamped } : c))
    );
  };

  const updateNotes = (id: number, custom_notes: string) => {
    setCompanies((prev) =>
      prev.map((c) => (c.id === id ? { ...c, custom_notes } : c))
    );
  };

  const handleSave = async (c: CompanyProfile) => {
    const sum = sumWeights(c);
    if (sum !== 100) {
      setError(`${c.name} weights must add up to 100% (currently ${sum}%).`);
      return;
    }
    setError(null);
    setSavingId(c.id);
    try {
      const { data } = await apiClient.put<CompanyProfile>(
        `/api/admin/companies/${c.id}`,
        {
          custom_notes: c.custom_notes || "",
          oa_exam_weight: c.oa_exam_weight,
          dsa_weight: c.dsa_weight,
          machine_coding_lld_weight: c.machine_coding_lld_weight,
          cs_fundamentals_weight: c.cs_fundamentals_weight,
          system_design_weight: c.system_design_weight,
          debugging_code_review_weight: c.debugging_code_review_weight,
          behavioral_weight: c.behavioral_weight,
        }
      );
      setCompanies((prev) => prev.map((item) => (item.id === c.id ? data : item)));
      setSavedId(c.id);
      setTimeout(() => setSavedId(null), 2000);
    } catch {
      setError(`Failed to save weights for ${c.name}.`);
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (c: CompanyProfile) => {
    if (!window.confirm(`Delete company profile "${c.name}"?`)) return;
    setError(null);
    try {
      await apiClient.delete(`/api/admin/companies/${c.id}`);
      setCompanies((prev) => prev.filter((item) => item.id !== c.id));
    } catch (err: unknown) {
      const detail =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        `Could not delete ${c.name}.`;
      setError(detail);
    }
  };

  const newSum =
    newWeights.oa_exam_weight +
    newWeights.dsa_weight +
    newWeights.machine_coding_lld_weight +
    newWeights.cs_fundamentals_weight +
    newWeights.system_design_weight +
    newWeights.debugging_code_review_weight +
    newWeights.behavioral_weight;

  const handleCreateCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newSum !== 100) {
      setError(`New company weights must sum to 100% (currently ${newSum}%).`);
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const { data } = await apiClient.post<CompanyProfile>("/api/admin/companies", {
        name: newName.trim(),
        style_prompt: newPrompt.trim(),
        custom_notes: newNotes.trim(),
        ...newWeights,
      });
      setCompanies((prev) => [data, ...prev]);
      setNewName("");
      setNewPrompt("");
      setNewNotes("");
      setShowCreate(false);
    } catch (err: unknown) {
      const detail =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        "Could not create company profile.";
      setError(detail);
    } finally {
      setCreating(false);
    }
  };

  return (
    <AdminLayout
      title="Company Calibration Profiles"
      subtitle="Create, customize, and manage 2026 hiring dimensions across presets & custom profiles"
      actions={
        <button
          type="button"
          onClick={() => setShowCreate((s) => !s)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          New Company Profile
        </button>
      }
    >
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg px-4 py-2.5">
          {error}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreateCustom}
          className="bg-white border border-blue-200 rounded-xl p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Create Custom Company Profile</h2>
            <span
              className={`text-xs font-mono px-2 py-0.5 rounded border tabular-nums ${
                newSum === 100
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-amber-50 text-amber-700 border-amber-200"
              }`}
            >
              Total: {newSum}%
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Company Name (e.g., Zoho, PhonePe, Cred)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder="Custom traits (e.g., 2 coding + output MCQs + SOLID LLD)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <textarea
            rows={2}
            required
            value={newPrompt}
            onChange={(e) => setNewPrompt(e.target.value)}
            placeholder="Interviewer calibration prompt (e.g., Focus on clean OOP/LLD, REST APIs, and edge cases)..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-center text-[11px]">
            {WEIGHT_FIELDS.map((f) => (
              <div key={f.key} className="bg-slate-50 rounded-md p-2 space-y-1">
                <div className="text-slate-600 font-medium">{f.label}</div>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={newWeights[f.key]}
                  onChange={(e) =>
                    setNewWeights((prev) => ({
                      ...prev,
                      [f.key]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-full text-center font-semibold bg-white border border-slate-200 rounded py-1 tabular-nums"
                />
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer"
            >
              {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Create Profile
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="p-8 flex items-center justify-center text-sm text-slate-500 gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading company profiles...
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {companies.map((c) => {
            const sum = sumWeights(c);
            return (
              <div
                key={c.id}
                className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-blue-600" />
                    <h3 className="text-sm font-bold text-slate-900">{c.name}</h3>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                        c.is_preset
                          ? "bg-slate-100 text-slate-600 border-slate-200"
                          : "bg-blue-50 text-blue-700 border-blue-200"
                      }`}
                    >
                      {c.is_preset ? "Preset" : "Custom"}
                    </span>
                  </div>
                  <span
                    className={`text-[11px] font-mono px-2 py-0.5 rounded border tabular-nums ${
                      sum === 100
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : "bg-amber-50 text-amber-700 border-amber-200"
                    }`}
                  >
                    {sum}%
                  </span>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">{c.style_prompt}</p>

                <input
                  type="text"
                  value={c.custom_notes || ""}
                  onChange={(e) => updateNotes(c.id, e.target.value)}
                  placeholder="Custom evaluation notes / traits..."
                  className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700"
                />

                <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5 pt-2 border-t border-slate-100 text-center text-[10px]">
                  {WEIGHT_FIELDS.map((f) => (
                    <div key={f.key} className="bg-slate-50 rounded-md p-1.5 space-y-1">
                      <div className="text-slate-500 font-medium truncate" title={f.label}>
                        {f.label}
                      </div>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={c[f.key]}
                        onChange={(e) => updateField(c.id, f.key, Number(e.target.value))}
                        className="w-full text-center font-semibold text-slate-900 bg-white border border-slate-200 rounded py-0.5 tabular-nums text-xs"
                      />
                    </div>
                  ))}
                </div>

                <div className="flex justify-between items-center pt-1">
                  <button
                    type="button"
                    onClick={() => handleDelete(c)}
                    className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>

                  <button
                    type="button"
                    disabled={savingId === c.id}
                    onClick={() => handleSave(c)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    {savingId === c.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : savedId === c.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    {savedId === c.id ? "Saved" : "Save Profile"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </AdminLayout>
  );
};

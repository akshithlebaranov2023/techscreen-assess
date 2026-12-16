import React, { useEffect, useState } from "react";
import { Building2, Check, Loader2, Save } from "lucide-react";
import { apiClient, CompanyProfile } from "../api/client";
import { AdminLayout } from "../components/AdminLayout";

export const AdminCompanies: React.FC = () => {
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [savedId, setSavedId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiClient
      .get<CompanyProfile[]>("/api/admin/company-profiles")
      .then(({ data }) => setCompanies(data))
      .finally(() => setLoading(false));
  }, []);

  const updateField = (
    id: number,
    field: "dsa_weight" | "cs_fundamentals_weight" | "system_design_weight" | "behavioral_weight",
    value: number
  ) => {
    const clamped = Math.max(0, Math.min(100, value || 0));
    setCompanies((prev) =>
      prev.map((c) => (c.id === id ? { ...c, [field]: clamped } : c))
    );
  };

  const handleSave = async (c: CompanyProfile) => {
    const sum =
      c.dsa_weight + c.cs_fundamentals_weight + c.system_design_weight + c.behavioral_weight;
    if (sum !== 100) {
      setError(`${c.name} weights must add up to 100% (currently ${sum}%).`);
      return;
    }
    setError(null);
    setSavingId(c.id);
    try {
      const { data } = await apiClient.put<CompanyProfile>(
        `/api/admin/company-profiles/${c.id}`,
        {
          dsa_weight: c.dsa_weight,
          cs_fundamentals_weight: c.cs_fundamentals_weight,
          system_design_weight: c.system_design_weight,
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

  return (
    <AdminLayout
      title="Company Calibration Profiles"
      subtitle="Customize default percentage weightings per company bar"
    >
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg px-4 py-2.5">
          {error}
        </div>
      )}

      {loading ? (
        <div className="p-8 flex items-center justify-center text-sm text-slate-500 gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading company profiles...
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {companies.map((c) => {
            const sum =
              c.dsa_weight +
              c.cs_fundamentals_weight +
              c.system_design_weight +
              c.behavioral_weight;
            return (
              <div
                key={c.id}
                className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-blue-600" />
                    <h3 className="text-sm font-bold text-slate-900">{c.name}</h3>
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

                <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-100 text-center text-[11px]">
                  {(
                    [
                      { key: "dsa_weight", label: "DSA %" },
                      { key: "cs_fundamentals_weight", label: "CS %" },
                      { key: "system_design_weight", label: "Design %" },
                      { key: "behavioral_weight", label: "Behavior %" },
                    ] as const
                  ).map((f) => (
                    <div key={f.key} className="bg-slate-50 rounded-md p-1.5 space-y-1">
                      <div className="text-slate-500 font-medium">{f.label}</div>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={c[f.key]}
                        onChange={(e) => updateField(c.id, f.key, Number(e.target.value))}
                        className="w-full text-center font-semibold text-slate-900 bg-white border border-slate-200 rounded py-0.5 tabular-nums"
                      />
                    </div>
                  ))}
                </div>

                <div className="flex justify-end pt-1">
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
                    {savedId === c.id ? "Saved" : "Save Weights"}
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

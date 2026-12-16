import React, { useEffect, useState } from "react";
import { BookOpen, Loader2, Sparkles, Upload } from "lucide-react";
import { apiClient, Curriculum } from "../api/client";
import { AdminLayout } from "../components/AdminLayout";

export const AdminCurricula: React.FC = () => {
  const [curricula, setCurricula] = useState<Curriculum[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [rawText, setRawText] = useState("");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiClient
      .get<Curriculum[]>("/api/admin/curricula")
      .then(({ data }) => setCurricula(data))
      .finally(() => setLoading(false));
  }, []);

  const handleCreateFromText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !rawText.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const { data } = await apiClient.post<Curriculum>("/api/admin/curricula/from-text", {
        title: title.trim(),
        raw_source_text: rawText.trim(),
      });
      setCurricula((prev) => [data, ...prev]);
      setTitle("");
      setRawText("");
    } catch {
      setError("Could not parse syllabus text.");
    } finally {
      setSaving(false);
    }
  };

  const handleUploadPdf = async () => {
    if (!title.trim() || !pdfFile) {
      setError("Provide a track title and attach a PDF file.");
      return;
    }
    setSaving(true);
    setError(null);
    const fd = new FormData();
    fd.append("title", title.trim());
    fd.append("file", pdfFile);
    try {
      const { data } = await apiClient.post<Curriculum>("/api/admin/curricula/from-pdf", fd);
      setCurricula((prev) => [data, ...prev]);
      setTitle("");
      setPdfFile(null);
    } catch {
      setError("Failed to parse PDF syllabus.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminLayout
      title="Curricula & Syllabi"
      subtitle="Preset computer science tracks and cached custom job descriptions"
    >
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-4">
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-blue-600" />
          Parse New Custom Syllabus or Job Description (Cached in PostgreSQL)
        </div>

        {error && (
          <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {error}
          </div>
        )}

        <form onSubmit={handleCreateFromText} className="space-y-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Syllabus / Role Title (e.g., Backend SWE - Distributed Systems)"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <textarea
            rows={3}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Paste topic list, university syllabus, or job description..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <Upload className="w-3.5 h-3.5 text-slate-400" />
              <input
                type="file"
                accept=".pdf"
                onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
                className="text-xs"
              />
              {pdfFile && (
                <button
                  type="button"
                  onClick={handleUploadPdf}
                  disabled={saving}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold"
                >
                  Parse PDF
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={saving || !title.trim() || !rawText.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Parse & Save Syllabus
            </button>
          </div>
        </form>
      </div>

      {loading ? (
        <div className="p-8 flex items-center justify-center text-sm text-slate-500 gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading curricula...
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {curricula.map((c) => (
            <div
              key={c.id}
              className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-blue-600 shrink-0" />
                  <h3 className="text-sm font-semibold text-slate-900">{c.title}</h3>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                    c.is_preset
                      ? "bg-slate-100 text-slate-700 border-slate-200"
                      : "bg-blue-50 text-blue-700 border-blue-200"
                  }`}
                >
                  {c.is_preset ? "Preset" : "Custom"}
                </span>
              </div>
              <div className="space-y-1.5">
                {c.parsed_topics_json.map((t, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between text-xs bg-slate-50 border border-slate-100 rounded-md px-2.5 py-1.5"
                  >
                    <span className="font-medium text-slate-800">{t.topic}</span>
                    <span className="font-mono text-slate-500 tabular-nums">{t.weight}%</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </AdminLayout>
  );
};

import React from "react";
import {
  ResponsiveContainer,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  RadialBarChart,
  RadialBar,
  PolarAngleAxis as RadialAngleAxis,
} from "recharts";

interface AnalyticsChartsProps {
  technicalScore: number;
  codingScore: number;
  communicationScore: number;
  readinessScore: number;
  strongTopics: Array<{ topic: string; score: number }>;
  weakTopics: Array<{ topic: string; score: number }>;
}

export const AnalyticsCharts: React.FC<AnalyticsChartsProps> = ({
  technicalScore,
  codingScore,
  communicationScore,
  readinessScore,
  strongTopics,
  weakTopics,
}) => {
  const gaugeData = [
    {
      name: "Readiness",
      value: Math.max(0, Math.min(100, readinessScore)),
      fill: readinessScore >= 75 ? "#10B981" : readinessScore >= 55 ? "#2563EB" : "#F59E0B",
    },
  ];

  const combinedTopics = [
    ...strongTopics.map((t) => ({
      topic: t.topic.length > 16 ? t.topic.slice(0, 14) + "…" : t.topic,
      score: t.score,
    })),
    ...weakTopics.map((t) => ({
      topic: t.topic.length > 16 ? t.topic.slice(0, 14) + "…" : t.topic,
      score: t.score,
    })),
  ].slice(0, 6);

  if (combinedTopics.length === 0) {
    combinedTopics.push(
      { topic: "Technical", score: technicalScore },
      { topic: "Coding", score: codingScore },
      { topic: "Communication", score: communicationScore }
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 print-break-inside-avoid">
      {/* Placement Readiness Radial Gauge */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col justify-between">
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Placement Readiness Gauge
          </h4>
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            Composite 0–100
          </span>
        </div>

        <div className="h-56 relative flex items-center justify-center">
          <ResponsiveContainer width="100%" height="100%">
            <RadialBarChart
              cx="50%"
              cy="55%"
              innerRadius="68%"
              outerRadius="96%"
              barSize={18}
              data={gaugeData}
              startAngle={210}
              endAngle={-30}
            >
              <RadialAngleAxis type="number" domain={[0, 100]} tick={false} />
              <RadialBar
                background={{ fill: "#F1F5F9" }}
                dataKey="value"
                cornerRadius={10}
              />
            </RadialBarChart>
          </ResponsiveContainer>
          <div className="absolute inset-0 flex flex-col items-center justify-center pt-3 pointer-events-none">
            <div className="text-3xl font-bold text-slate-900 tabular-nums">
              {readinessScore}
            </div>
            <div className="text-[11px] font-medium text-slate-500">Readiness Index</div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 text-center text-xs">
          <div>
            <div className="text-slate-400 text-[11px]">Technical</div>
            <div className="font-semibold text-slate-900 tabular-nums">{technicalScore}%</div>
          </div>
          <div>
            <div className="text-slate-400 text-[11px]">Coding</div>
            <div className="font-semibold text-slate-900 tabular-nums">{codingScore}%</div>
          </div>
          <div>
            <div className="text-slate-400 text-[11px]">Communication</div>
            <div className="font-semibold text-slate-900 tabular-nums">{communicationScore}%</div>
          </div>
        </div>
      </div>

      {/* Topic Mastery Radar / Bar Chart */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Topic Mastery Profile
          </h4>
          <span className="text-xs text-slate-400">{combinedTopics.length} topics</span>
        </div>
        <div className="h-64">
          {combinedTopics.length >= 3 ? (
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart cx="50%" cy="50%" outerRadius="72%" data={combinedTopics}>
                <PolarGrid stroke="#E2E8F0" />
                <PolarAngleAxis dataKey="topic" tick={{ fontSize: 11, fill: "#334155" }} />
                <PolarRadiusAxis domain={[0, 100]} tick={{ fontSize: 10 }} />
                <Radar
                  name="Mastery"
                  dataKey="score"
                  stroke="#2563EB"
                  fill="#3B82F6"
                  fillOpacity={0.32}
                />
                <Tooltip />
              </RadarChart>
            </ResponsiveContainer>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={combinedTopics} margin={{ top: 10, right: 16, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="topic" tick={{ fontSize: 11, fill: "#475569" }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: "#475569" }} />
                <Tooltip />
                <Bar dataKey="score" fill="#2563EB" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
};

export const CohortReadinessChart: React.FC<{
  data: Array<{ name: string; readiness: number }>;
}> = ({ data }) => (
  <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
    <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">
      Recent Placement Readiness Scores (0–100)
    </h2>
    <div className="h-48">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
          <XAxis dataKey="name" tick={{ fontSize: 11 }} />
          <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
          <Tooltip />
          <Bar dataKey="readiness" fill="#2563EB" radius={[5, 5, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  </div>
);

import React, { useEffect, useRef } from "react";
import { ShieldCheck, Send, Loader2, Mic } from "lucide-react";
import { AudioSpectrumCanvas } from "./AudioSpectrumCanvas";
import { Badge, Button, StudioCard } from "./ui/primitives";
import { InterviewTurn } from "../api/client";

interface VoiceInterviewerBoxProps {
  interviewerName: string;
  companyName: string;
  topicTag: string;
  difficultyLevel: number;
  currentQuestion: string;
  turns: InterviewTurn[];
  isSpeaking: boolean;
  isListening: boolean;
  micLevel: number;
  transcript: string;
  interimTranscript: string;
  onTranscriptChange: (val: string) => void;
  onStartListening: () => void;
  onStopListening: () => void;
  onSubmitAnswer: () => void;
  isSubmitting: boolean;
  voiceError: string | null;
  disableAnswerInput?: boolean;
}

const TECH_TERM_REGEX =
  /\b(O\(N\)|O\(log N\)|O\(1\)|O\(N\^2\)|SQL|NoSQL|ACID|BASE|MVCC|TCP|UDP|HTTP|HTTPS|TLS|DNS|REST|gRPC|WebSocket|HashMap|B\+ Tree|Redis|Kafka|Docker|FastAPI|PostgreSQL|Mutex|Semaphore|Deadlock|Thread|Process|Cache|Index|Sharding|Latency|Throughput)\b/g;

function renderHighlightedCaptions(text: string): React.ReactNode {
  const parts = text.split(TECH_TERM_REGEX);
  return parts.map((part, idx) => {
    if (idx % 2 === 1) {
      return (
        <span
          key={idx}
          className="px-1.5 py-0.5 mx-0.5 rounded bg-blue-500/20 text-blue-200 border border-blue-400/25 font-mono text-[13px]"
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const VoiceInterviewerBox: React.FC<VoiceInterviewerBoxProps> = ({
  interviewerName,
  companyName,
  topicTag,
  difficultyLevel,
  currentQuestion,
  turns,
  isSpeaking,
  isListening,
  micLevel,
  transcript,
  interimTranscript,
  onTranscriptChange,
  onStartListening,
  onStopListening,
  onSubmitAnswer,
  isSubmitting,
  voiceError,
  disableAnswerInput = false,
}) => {
  const captionEndRef = useRef<HTMLDivElement | null>(null);

  const initials = interviewerName
    .split(",")[0]
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  useEffect(() => {
    captionEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [currentQuestion, turns.length]);

  const combinedText = interimTranscript
    ? `${transcript}${transcript ? " " : ""}${interimTranscript}`
    : transcript;

  return (
    <StudioCard className="flex flex-col h-full min-h-0 overflow-hidden">
      {/* Studio Panelist Header */}
      <div className="px-5 py-3.5 border-b border-white/[0.08] bg-[#0B101B]/70 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-4">
          <AudioSpectrumCanvas
            isSpeaking={isSpeaking}
            isListening={isListening}
            micLevel={micLevel}
            initials={initials || "KR"}
            size={84}
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold text-base text-white tracking-tight">
                {interviewerName.split(",")[0]}
              </h2>
              <Badge tone="blue">
                <ShieldCheck className="w-3 h-3" />
                {companyName} Panel
              </Badge>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Principal Software Engineer • 15+ Yrs Exp.
            </p>
            <div className="flex items-center gap-2 mt-1.5">
              <Badge tone={isSpeaking ? "blue" : isListening ? "emerald" : "neutral"}>
                {isSpeaking
                  ? "Panelist Speaking"
                  : isListening
                  ? "Capturing Audio (en-IN)"
                  : "Awaiting Response"}
              </Badge>
              <Badge tone="neutral">L{difficultyLevel}</Badge>
            </div>
          </div>
        </div>

        <div className="hidden sm:block text-right">
          <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
            Active Focus
          </div>
          <div className="text-xs font-medium text-slate-200 mt-0.5">{topicTag}</div>
        </div>
      </div>

      {/* Auto-Scrolling Synchronized Captions Stage (select-none prevents copying questions) */}
      <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-5 space-y-3 select-none">
        {turns.slice(0, -1).slice(-3).map((t) => (
          <div
            key={t.id}
            className="rounded-lg bg-white/[0.03] border border-white/[0.06] px-3.5 py-2.5 space-y-1 opacity-75"
          >
            <div className="text-[11px] font-semibold text-slate-400 flex items-center justify-between">
              <span>Turn {t.turn_number} • {t.topic_tag}</span>
              <span className="font-mono">L{t.difficulty_level}</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">{t.ai_question}</p>
            {t.candidate_answer && (
              <p className="text-xs text-blue-300/90 border-l-2 border-blue-500/40 pl-2.5 mt-1">
                {t.candidate_answer}
              </p>
            )}
          </div>
        ))}

        {/* Active Live Prompt */}
        <div className="rounded-xl bg-gradient-to-b from-blue-950/35 to-[#0D1322] border border-blue-400/25 p-4 shadow-sm">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-semibold text-blue-300 mb-2">
            <span>Live Panelist Prompt</span>
            <span className="font-mono text-slate-400">Turn {turns.length || 1}</span>
          </div>
          <p className="text-sm sm:text-[15px] text-slate-100 leading-relaxed">
            {renderHighlightedCaptions(currentQuestion)}
          </p>
        </div>

        {voiceError && (
          <div className="text-xs bg-amber-500/10 border border-amber-400/30 text-amber-200 rounded-lg px-3.5 py-2">
            {voiceError}
          </div>
        )}
        <div ref={captionEndRef} />
      </div>

      {/* Candidate Answer Dock */}
      {!disableAnswerInput && (
        <div className="p-4 border-t border-white/[0.08] bg-[#0B101B]/80 space-y-2.5 shrink-0">
          <textarea
            value={combinedText}
            onChange={(e) => onTranscriptChange(e.target.value)}
            rows={2}
            placeholder="Speak via microphone or type your technical response here..."
            className="w-full rounded-lg border border-white/10 bg-[#111827] px-3.5 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500 resize-none"
          />

          <div className="flex items-center justify-between gap-3">
            <Button
              type="button"
              variant={isListening ? "danger" : "secondary"}
              size="sm"
              onClick={isListening ? onStopListening : onStartListening}
            >
              <Mic className="w-3.5 h-3.5" />
              {isListening ? "Stop Microphone" : "Speak Response"}
            </Button>

            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={onSubmitAnswer}
              disabled={isSubmitting || !combinedText.trim()}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Recording...
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  Submit Answer
                </>
              )}
            </Button>
          </div>
        </div>
      )}
    </StudioCard>
  );
};

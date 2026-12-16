import { useCallback, useEffect, useRef, useState } from "react";

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: SpeechRecognitionResultList;
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  }
}

const PREFERRED_VOICE_NAMES = [
  "Microsoft Prabhat Online (Natural)",
  "Microsoft Prabhat",
  "Microsoft Ravi",
  "Google English (India)",
  "Rishi",
];

const FEMALE_NAME_HINTS = [
  "neerja",
  "heera",
  "kalpana",
  "priya",
  "kavya",
  "swara",
  "aditi",
  "raveena",
  "female",
  "zira",
  "hazel",
  "susan",
];

export function stripMarkdownForSpeech(rawText: string): string {
  return rawText
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/^\s*[-*#>]+\s*/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function pickPreferredIndianMaleVoice(
  voices: SpeechSynthesisVoice[]
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;

  for (const preferred of PREFERRED_VOICE_NAMES) {
    const exact = voices.find((v) =>
      v.name.toLowerCase().includes(preferred.toLowerCase())
    );
    if (exact) return exact;
  }

  const enInMale = voices.find((v) => {
    const langMatch = v.lang.toLowerCase().startsWith("en-in");
    const lowerName = v.name.toLowerCase();
    const isFemale = FEMALE_NAME_HINTS.some((hint) => lowerName.includes(hint));
    return langMatch && !isFemale;
  });
  if (enInMale) return enInMale;

  const anyEnIn = voices.find((v) => v.lang.toLowerCase().startsWith("en-in"));
  if (anyEnIn) return anyEnIn;

  const anyEnglishMale = voices.find((v) => {
    const langMatch = v.lang.toLowerCase().startsWith("en");
    const lowerName = v.name.toLowerCase();
    const isFemale = FEMALE_NAME_HINTS.some((hint) => lowerName.includes(hint));
    return langMatch && !isFemale;
  });
  return anyEnglishMale || voices[0] || null;
}

export function useVoiceInterview() {
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState<string>("");
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const shouldKeepListeningRef = useRef(false);

  const speechSynthesisSupported =
    typeof window !== "undefined" && "speechSynthesis" in window;
  const speechRecognitionSupported =
    typeof window !== "undefined" &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  const isRecommendedBrowser =
    typeof navigator !== "undefined" &&
    /Edg\/|Chrome\//.test(navigator.userAgent) &&
    !/OPR\/|Firefox\//.test(navigator.userAgent);

  useEffect(() => {
    if (!speechSynthesisSupported) return;

    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      if (!voices.length) return;
      const sorted = [...voices].sort((a, b) => {
        const aIn = a.lang.toLowerCase().startsWith("en-in") ? 0 : 1;
        const bIn = b.lang.toLowerCase().startsWith("en-in") ? 0 : 1;
        if (aIn !== bIn) return aIn - bIn;
        return a.name.localeCompare(b.name);
      });
      setAvailableVoices(sorted);
      setSelectedVoiceURI((prev) => {
        if (prev && sorted.some((v) => v.voiceURI === prev)) return prev;
        const stored = sessionStorage.getItem("ts_voice_uri");
        if (stored && sorted.some((v) => v.voiceURI === stored)) return stored;
        const preferred = pickPreferredIndianMaleVoice(sorted);
        return preferred ? preferred.voiceURI : sorted[0].voiceURI;
      });
    };

    loadVoices();
    window.speechSynthesis.addEventListener("voiceschanged", loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", loadVoices);
      window.speechSynthesis.cancel();
    };
  }, [speechSynthesisSupported]);

  const updateSelectedVoiceURI = useCallback((uri: string) => {
    setSelectedVoiceURI(uri);
    sessionStorage.setItem("ts_voice_uri", uri);
  }, []);

  const stopSpeaking = useCallback(() => {
    if (!speechSynthesisSupported) return;
    window.speechSynthesis.cancel();
    setIsSpeaking(false);
  }, [speechSynthesisSupported]);

  const speak = useCallback(
    (rawText: string) => {
      if (!speechSynthesisSupported) return;
      const cleanText = stripMarkdownForSpeech(rawText);
      if (!cleanText) return;

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(cleanText);
      const voices = window.speechSynthesis.getVoices();
      const activeVoice =
        voices.find((v) => v.voiceURI === selectedVoiceURI) ||
        pickPreferredIndianMaleVoice(voices);

      if (activeVoice) {
        utterance.voice = activeVoice;
        utterance.lang = activeVoice.lang || "en-IN";
      } else {
        utterance.lang = "en-IN";
      }

      utterance.rate = 0.96;
      utterance.pitch = 0.92;
      utterance.volume = 1.0;

      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);

      window.speechSynthesis.speak(utterance);
    },
    [selectedVoiceURI, speechSynthesisSupported]
  );

  const stopListening = useCallback(() => {
    shouldKeepListeningRef.current = false;
    setIsListening(false);
    setInterimTranscript("");
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore if already ended
      }
    }
  }, []);

  const startListening = useCallback(() => {
    setVoiceError(null);
    if (!speechRecognitionSupported) {
      setVoiceError(
        "Speech recognition is unavailable in this browser. Please use Google Chrome, Microsoft Edge, or type your response below."
      );
      return;
    }

    stopSpeaking();

    const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Ctor) return;

    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch {
        // Ignore
      }
    }

    const recognition = new Ctor();
    recognition.lang = "en-IN";
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let finalChunk = "";
      let interimChunk = "";

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const piece = res[0]?.transcript || "";
        if (res.isFinal) {
          finalChunk += piece + " ";
        } else {
          interimChunk += piece;
        }
      }

      if (finalChunk.trim()) {
        setTranscript((prev) => (prev ? `${prev.trim()} ${finalChunk.trim()}` : finalChunk.trim()));
      }
      setInterimTranscript(interimChunk);
    };

    recognition.onerror = (ev: SpeechRecognitionErrorEventLike) => {
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
        setVoiceError("Microphone access was blocked. Allow microphone permission or type your answer.");
        shouldKeepListeningRef.current = false;
        setIsListening(false);
      } else if (ev.error !== "no-speech" && ev.error !== "aborted") {
        setVoiceError(`Voice recognition note: ${ev.error}`);
      }
    };

    recognition.onend = () => {
      if (shouldKeepListeningRef.current) {
        try {
          recognition.start();
        } catch {
          setIsListening(false);
          shouldKeepListeningRef.current = false;
        }
      } else {
        setIsListening(false);
      }
    };

    recognitionRef.current = recognition;
    shouldKeepListeningRef.current = true;
    try {
      recognition.start();
      setIsListening(true);
    } catch {
      setVoiceError("Unable to start microphone recognition.");
      shouldKeepListeningRef.current = false;
      setIsListening(false);
    }
  }, [speechRecognitionSupported, stopSpeaking]);

  useEffect(() => {
    return () => {
      shouldKeepListeningRef.current = false;
      if (recognitionRef.current) {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore
        }
      }
      if (speechSynthesisSupported) {
        window.speechSynthesis.cancel();
      }
    };
  }, [speechSynthesisSupported]);

  const hasIndianVoice = availableVoices.some((v) =>
    v.lang.toLowerCase().startsWith("en-in")
  );

  const selectedVoiceObj =
    availableVoices.find((v) => v.voiceURI === selectedVoiceURI) || null;

  return {
    availableVoices,
    selectedVoiceURI,
    selectedVoiceName: selectedVoiceObj?.name || "System Default",
    setSelectedVoiceURI: updateSelectedVoiceURI,
    hasIndianVoice,
    isRecommendedBrowser,
    speechSynthesisSupported,
    speechRecognitionSupported,
    isSpeaking,
    isListening,
    transcript,
    interimTranscript,
    setTranscript,
    voiceError,
    speak,
    stopSpeaking,
    startListening,
    stopListening,
  };
}

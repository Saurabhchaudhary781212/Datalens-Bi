import React, { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Globe,
  Mic,
  Play,
  Plus,
  Square,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import type { DatasetSchema, QueryTimings } from "../types/bi";
import { formatTitle } from "../utils/chartBuilder";
import { safeFetchJson } from "../utils/safeFetch";

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult:
    | ((event: {
        resultIndex: number;
        results: ArrayLike<{
          isFinal: boolean;
          0: { transcript: string };
        }>;
      }) => void)
    | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const SPEECH_LOCALE_MAP: Record<string, string> = {
  Auto: "en-US",
  English: "en-US",
  Hindi: "hi-IN",
  Spanish: "es-ES",
  French: "fr-FR",
  German: "de-DE",
  Arabic: "ar-SA",
  Japanese: "ja-JP",
};

interface CommandPromptBoxProps {
  questionInput: string;
  onQuestionInputChange: (val: string) => void;
  onRunQuestion: (question: string) => void;
  inputRef: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  schema: DatasetSchema;
  samplePrompts: string[];
  preferredLanguage: string;
  onPreferredLanguageChange: (lang: string) => void;
  languageOptions: string[];
  isRunningQuery: boolean;
  plainIntent: string;
  queryType: string;
  querySource: string;
  detectedLanguage: string;
  activeSql: string;
  editableSql: string;
  onEditableSqlChange: (val: string) => void;
  isEditingSql: boolean;
  onToggleEditSql: () => void;
  onRunCustomSql: () => void;
  lastTimings: QueryTimings | null;
  resultRowCount: number;
  isCurrentPinned: boolean;
  onPinCurrentQuery: () => void;
}

export const CommandPromptBox: React.FC<CommandPromptBoxProps> = ({
  questionInput,
  onQuestionInputChange,
  onRunQuestion,
  inputRef,
  schema,
  samplePrompts,
  preferredLanguage,
  onPreferredLanguageChange,
  languageOptions,
  isRunningQuery,
  plainIntent,
  queryType,
  querySource,
  detectedLanguage,
  activeSql,
  editableSql,
  onEditableSqlChange,
  isEditingSql,
  onToggleEditSql,
  onRunCustomSql,
  lastTimings,
  resultRowCount,
  isCurrentPinned,
  onPinCurrentQuery,
}) => {
  const [micModeActive, setMicModeActive] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [micBehavior, setMicBehavior] = useState<"insert" | "autorun">("autorun");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [micError, setMicError] = useState<string | null>(null);
  const [audioBars, setAudioBars] = useState<number[]>([22, 36, 48, 30, 20]);

  const [showFieldPicker, setShowFieldPicker] = useState(false);
  const [fieldSearch, setFieldSearch] = useState("");
  const [showPipelineBox, setShowPipelineBox] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const rafMeterRef = useRef<number | null>(null);
  const speechPulseIntervalRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Always read latest state/callbacks inside async SpeechRecognition/MediaRecorder handlers
  const micBehaviorRef = useRef(micBehavior);
  const questionInputRef = useRef(questionInput);
  const onRunQuestionRef = useRef(onRunQuestion);
  const onQuestionInputChangeRef = useRef(onQuestionInputChange);

  useEffect(() => {
    micBehaviorRef.current = micBehavior;
  }, [micBehavior]);

  useEffect(() => {
    questionInputRef.current = questionInput;
  }, [questionInput]);

  useEffect(() => {
    onRunQuestionRef.current = onRunQuestion;
  }, [onRunQuestion]);

  useEffect(() => {
    onQuestionInputChangeRef.current = onQuestionInputChange;
  }, [onQuestionInputChange]);

  // Keep external ref synced for global `/` and `Cmd+K` shortcut
  useEffect(() => {
    if (inputRef && "current" in inputRef) {
      (inputRef as React.MutableRefObject<HTMLTextAreaElement | null>).current =
        textareaRef.current;
    }
  }, [inputRef]);

  // Auto-resize textarea cleanly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(160, Math.max(54, el.scrollHeight))}px`;
  }, [questionInput, interimTranscript]);

  // Cleanup audio resources on unmount
  useEffect(() => {
    return () => {
      if (rafMeterRef.current) cancelAnimationFrame(rafMeterRef.current);
      if (speechPulseIntervalRef.current) {
        window.clearInterval(speechPulseIntervalRef.current);
      }
      recognitionRef.current?.stop();
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      void audioCtxRef.current?.close();
    };
  }, []);

  const stopAudioMeter = () => {
    if (rafMeterRef.current) {
      cancelAnimationFrame(rafMeterRef.current);
      rafMeterRef.current = null;
    }
    if (speechPulseIntervalRef.current) {
      window.clearInterval(speechPulseIntervalRef.current);
      speechPulseIntervalRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    setAudioBars([20, 32, 42, 28, 18]);
  };

  const startFallbackBarAnimation = () => {
    if (speechPulseIntervalRef.current) {
      window.clearInterval(speechPulseIntervalRef.current);
    }
    speechPulseIntervalRef.current = window.setInterval(() => {
      setAudioBars([
        22 + Math.round(Math.random() * 56),
        30 + Math.round(Math.random() * 68),
        36 + Math.round(Math.random() * 64),
        28 + Math.round(Math.random() * 62),
        20 + Math.round(Math.random() * 52),
      ]);
    }, 140);
  };

  const startLiveAudioMeter = (stream: MediaStream) => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) {
        startFallbackBarAnimation();
        return;
      }
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 32;
      source.connect(analyser);
      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(dataArray);
        const bars = [1, 2, 3, 4, 5].map((idx) => {
          const val = dataArray[idx] ?? 0;
          return Math.max(16, Math.min(100, Math.round((val / 255) * 100)));
        });
        setAudioBars(bars);
        rafMeterRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      startFallbackBarAnimation();
    }
  };

  const applySpokenText = (spoken: string) => {
    const clean = spoken.trim();
    if (!clean) return;

    if (micBehaviorRef.current === "autorun") {
      onQuestionInputChangeRef.current(clean);
      onRunQuestionRef.current(clean);
    } else {
      const existing = questionInputRef.current.trim();
      const prefix = existing ? `${existing} ` : "";
      const nextText = `${prefix}${clean}`;
      onQuestionInputChangeRef.current(nextText);
      setTimeout(() => {
        textareaRef.current?.focus();
      }, 40);
    }
  };

  const startMediaRecorderFlow = async () => {
    setMicError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMicError(
        "Microphone access is unavailable in this browser context. Please type or insert fields below."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      startLiveAudioMeter(stream);

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "audio/mp4";

      const recorder = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        stopAudioMeter();
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        setMicModeActive(false);

        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        if (blob.size < 400) {
          setMicError("No speech detected. Speak clearly while Mic Mode is active.");
          return;
        }

        setIsTranscribing(true);
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const res = String(reader.result || "");
              const comma = res.indexOf(",");
              resolve(comma !== -1 ? res.slice(comma + 1) : res);
            };
            reader.onerror = () => reject(new Error("Failed to read audio recording."));
            reader.readAsDataURL(blob);
          });

          const { res: response, payload } = await safeFetchJson<{
            transcript?: string;
            error?: string;
          }>("/api/ai/transcribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              audioBase64: base64,
              mimeType: mimeType.split(";")[0],
              preferredLanguage,
            }),
          });
          if (!response.ok) {
            throw new Error(payload?.error || "Voice transcription failed.");
          }
          if (payload.transcript) {
            applySpokenText(payload.transcript);
          } else {
            setMicError("Could not recognize any words. Please try again.");
          }
        } catch (err) {
          setMicError(
            err instanceof Error ? err.message : "Voice transcription failed."
          );
        } finally {
          setIsTranscribing(false);
        }
      };

      setMicModeActive(true);
      recorder.start(250);
    } catch (err) {
      stopAudioMeter();
      setMicModeActive(false);
      const msg =
        err instanceof Error && err.name === "NotAllowedError"
          ? "Microphone permission was denied. Allow mic access in your browser to use Voice Mode."
          : "Could not start microphone recording in this browser.";
      setMicError(msg);
    }
  };

  const stopMicMode = () => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      mediaRecorderRef.current.stop();
    } else {
      stopAudioMeter();
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
      setMicModeActive(false);
    }
  };

  const handleToggleMicMode = async () => {
    setMicError(null);
    if (micModeActive) {
      stopMicMode();
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechCtor = w.SpeechRecognition || w.webkitSpeechRecognition;

    if (!SpeechCtor) {
      await startMediaRecorderFlow();
      return;
    }

    try {
      const recognition = new SpeechCtor();
      recognition.lang = SPEECH_LOCALE_MAP[preferredLanguage] || "en-US";
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      let latestFullTranscript = "";
      let handledFallback = false;

      recognition.onresult = (event) => {
        let finalPart = "";
        let interimPart = "";
        for (let i = 0; i < event.results.length; i += 1) {
          const chunk = event.results[i][0]?.transcript || "";
          if (event.results[i].isFinal) {
            finalPart += `${chunk} `;
          } else {
            interimPart += chunk;
          }
        }
        const combined = `${finalPart}${interimPart}`.trim();
        latestFullTranscript = combined;
        setInterimTranscript(combined);
      };

      recognition.onerror = (ev) => {
        stopAudioMeter();
        recognitionRef.current = null;
        setMicModeActive(false);
        setInterimTranscript("");

        if (
          ev?.error === "network" ||
          ev?.error === "service-not-allowed" ||
          ev?.error === "language-not-supported" ||
          ev?.error === "audio-capture"
        ) {
          handledFallback = true;
          void startMediaRecorderFlow();
        } else if (ev?.error === "not-allowed") {
          setMicError(
            "Microphone permission was denied. Allow mic access in browser settings to speak queries."
          );
        } else if (ev?.error === "no-speech") {
          setMicError("No speech heard. Click Mic Mode and speak your question clearly.");
        } else if (ev?.error !== "aborted") {
          setMicError("Could not capture speech clearly. Please try again.");
        }
      };

      recognition.onend = () => {
        stopAudioMeter();
        recognitionRef.current = null;
        setMicModeActive(false);
        setInterimTranscript("");
        if (!handledFallback && latestFullTranscript.trim()) {
          applySpokenText(latestFullTranscript);
        }
      };

      recognitionRef.current = recognition;
      setMicModeActive(true);
      startFallbackBarAnimation();
      recognition.start();
    } catch {
      stopAudioMeter();
      await startMediaRecorderFlow();
    }
  };

  const insertFieldAtCursor = (fieldName: string) => {
    const el = textareaRef.current;
    const readable = fieldName.replace(/_/g, " ");
    if (!el) {
      const sep = questionInput.trim() ? " " : "";
      onQuestionInputChange(`${questionInput}${sep}${readable} `);
      setShowFieldPicker(false);
      return;
    }

    const start = el.selectionStart ?? questionInput.length;
    const end = el.selectionEnd ?? questionInput.length;
    // Remove trailing '@' trigger if user typed '@' to open picker
    const beforeRaw = questionInput.slice(0, start);
    const before = beforeRaw.endsWith("@") ? beforeRaw.slice(0, -1) : beforeRaw;
    const after = questionInput.slice(end);
    const needsSpace = before.length > 0 && !/\s$/.test(before);
    const insertion = `${needsSpace ? " " : ""}${readable} `;
    const nextValue = `${before}${insertion}${after}`;
    onQuestionInputChange(nextValue);
    setShowFieldPicker(false);
    setFieldSearch("");

    setTimeout(() => {
      el.focus();
      const pos = before.length + insertion.length;
      el.setSelectionRange(pos, pos);
    }, 20);
  };

  const handleInsertTemplate = (template: string) => {
    onQuestionInputChange(template);
    setShowFieldPicker(false);
    setTimeout(() => {
      textareaRef.current?.focus();
    }, 20);
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(activeSql);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const filteredColumns = schema.columns.filter((col) => {
    const q = fieldSearch.trim().toLowerCase();
    if (!q) return true;
    const alias = (schema.columnAliases[col] || "").toLowerCase();
    return col.toLowerCase().includes(q) || alias.includes(q);
  });

  return (
    <section className="space-y-3">
      {/* Unified Modern AI Command Dock */}
      <div
        className={`relative rounded-2xl border transition-all duration-200 glass-surface ${
          micModeActive
            ? "border-rose-500/70 ring-2 ring-rose-500/25 shadow-lg shadow-rose-500/10"
            : "border-slate-200/90 dark:border-slate-700/80 focus-within:border-sky-500/80 focus-within:ring-2 focus-within:ring-sky-500/25 shadow-sm dark:shadow-[0_8px_36px_rgba(2,6,23,0.45)]"
        }`}
      >
        {/* Active Voice Listening / Transcribing Banner */}
        <AnimatePresence>
          {(micModeActive || isTranscribing) && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="px-4 pt-3 pb-2 border-b border-slate-200/70 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3">
                {/* Live 5-bar amplitude equalizer */}
                <div className="flex items-end gap-1 h-5" aria-hidden="true">
                  {audioBars.map((height, idx) => (
                    <span
                      key={idx}
                      className={`w-1 rounded-full transition-all duration-75 ${
                        isTranscribing ? "bg-sky-500" : "bg-rose-500"
                      }`}
                      style={{ height: `${height}%` }}
                    />
                  ))}
                </div>
                <div className="text-xs">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {isTranscribing
                      ? "Transcribing your voice query..."
                      : "Mic Mode Active — Speak your question"}
                  </span>
                  {interimTranscript && (
                    <span className="ml-2 text-slate-500 dark:text-slate-300 italic">
                      “{interimTranscript}”
                    </span>
                  )}
                </div>
              </div>

              {micModeActive && (
                <button
                  type="button"
                  onClick={stopMicMode}
                  className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-500 text-white transition-colors cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  Stop &amp; {micBehavior === "autorun" ? "Analyze" : "Insert"}
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Prompt Textarea */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (questionInput.trim() && !isRunningQuery) {
              onRunQuestion(questionInput);
            }
          }}
        >
          <div className="px-4 pt-3.5 pb-1">
            <textarea
              ref={textareaRef}
              rows={2}
              value={questionInput}
              onChange={(e) => {
                const val = e.target.value;
                onQuestionInputChange(val);
                if (val.endsWith("@")) {
                  setShowFieldPicker(true);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (questionInput.trim() && !isRunningQuery) {
                    onRunQuestion(questionInput);
                  }
                } else if (e.key === "Escape") {
                  setShowFieldPicker(false);
                }
              }}
              placeholder="Ask a question in plain English or any language, type @ to insert a column, or use Mic Mode..."
              className="w-full resize-none bg-transparent text-sm sm:text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          {/* Integrated Bottom Action Toolbar */}
          <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 dark:border-slate-800/80">
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Mic Mode Button */}
              <button
                type="button"
                disabled={isTranscribing}
                onClick={() => void handleToggleMicMode()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-all cursor-pointer ${
                  micModeActive
                    ? "bg-rose-600 border-rose-600 text-white"
                    : "border-slate-200 dark:border-slate-700/90 bg-slate-100/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:border-sky-500/50 hover:text-sky-600 dark:hover:text-sky-400"
                }`}
              >
                <Mic className="w-3.5 h-3.5" />
                <span>{micModeActive ? "Listening" : "Mic Mode"}</span>
              </button>

              {/* Mic Behavior Toggle: Insert vs Auto-run */}
              <div
                className="inline-flex rounded-lg p-0.5 bg-slate-100 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80"
                title="Choose whether voice dictation inserts text for editing or runs immediately"
              >
                <button
                  type="button"
                  onClick={() => setMicBehavior("insert")}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                    micBehavior === "insert"
                      ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs"
                      : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                  }`}
                >
                  Insert Query
                </button>
                <button
                  type="button"
                  onClick={() => setMicBehavior("autorun")}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                    micBehavior === "autorun"
                      ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs"
                      : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                  }`}
                >
                  Auto-Analyze
                </button>
              </div>

              {/* Insert Dataset Column Popover Trigger */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowFieldPicker((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    showFieldPicker
                      ? "border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300"
                      : "border-slate-200 dark:border-slate-700/90 bg-slate-100/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:border-sky-500/50"
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Insert Field</span>
                </button>

                <AnimatePresence>
                  {showFieldPicker && (
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.98 }}
                      transition={{ duration: 0.14 }}
                      className="absolute left-0 bottom-full mb-2 w-72 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl z-30 p-3 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          Insert Column or Template
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowFieldPicker(false)}
                          className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <input
                        type="text"
                        value={fieldSearch}
                        onChange={(e) => setFieldSearch(e.target.value)}
                        placeholder="Filter columns..."
                        className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                      />

                      <div className="max-h-40 overflow-y-auto space-y-1">
                        {filteredColumns.map((col) => {
                          const isNum = schema.numeric.includes(col);
                          return (
                            <button
                              key={col}
                              type="button"
                              onClick={() => insertFieldAtCursor(col)}
                              className="w-full text-left px-2.5 py-1.5 text-xs rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                            >
                              <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                                {formatTitle(col)}
                              </span>
                              <span className="text-[10px] font-mono text-slate-400">
                                {isNum ? "num" : "cat"}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                        <div className="text-[10px] font-semibold text-slate-400">
                          Quick Patterns
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {[
                            `Average ${formatTitle(schema.numeric[0] || "value").toLowerCase()} by ${formatTitle(schema.categorical[0] || "category").toLowerCase()}`,
                            `Top 10 by ${formatTitle(schema.numeric[0] || "value").toLowerCase()}`,
                          ].map((tpl) => (
                            <button
                              key={tpl}
                              type="button"
                              onClick={() => handleInsertTemplate(tpl)}
                              className="px-2 py-1 text-[11px] rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer text-left"
                            >
                              {tpl}
                            </button>
                          ))}
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Compact Language Selector */}
              <div className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/90 bg-slate-100/80 dark:bg-slate-800/80">
                <Globe className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                <select
                  aria-label="Query language"
                  value={preferredLanguage}
                  onChange={(e) => onPreferredLanguageChange(e.target.value)}
                  className="bg-transparent text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
                >
                  {languageOptions.map((lang) => (
                    <option
                      key={lang}
                      value={lang}
                      className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    >
                      {lang === "Auto" ? "Auto Lang" : lang}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Right Dock Actions */}
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onPinCurrentQuery}
                disabled={isCurrentPinned}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700/90 text-slate-600 dark:text-slate-300 hover:border-sky-500/50 hover:text-sky-600 dark:hover:text-sky-400 disabled:opacity-45 transition-colors cursor-pointer"
                title="Bookmark this query in sidebar"
              >
                <Bookmark className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {isCurrentPinned ? "Pinned" : "Pin"}
                </span>
              </button>

              {questionInput.trim() && (
                <button
                  type="button"
                  onClick={() => onQuestionInputChange("")}
                  className="px-2 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                >
                  Clear
                </button>
              )}

              <button
                type="submit"
                disabled={isRunningQuery || isTranscribing || !questionInput.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-500 hover:to-sky-400 disabled:opacity-45 rounded-lg shadow-sm shadow-sky-500/25 transition-all cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>{isRunningQuery ? "Analyzing..." : "Analyze"}</span>
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Voice Permission / Transcription Error Feedback */}
      {micError && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800/80 bg-amber-50/90 dark:bg-amber-950/40 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
          <span>{micError}</span>
          <button
            type="button"
            onClick={() => setMicError(null)}
            className="p-1 hover:opacity-75 cursor-pointer"
            aria-label="Dismiss microphone notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Sample Prompts + Interpreted Result Strip */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
            Try:
          </span>
          {samplePrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={isRunningQuery}
              onClick={() => onRunQuestion(prompt)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200/90 dark:border-slate-800 glass-surface text-slate-700 dark:text-slate-200 hover:border-sky-500/50 hover:text-sky-600 dark:hover:text-sky-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {prompt}
            </button>
          ))}
        </div>

        {/* Interpreted Intent & Pipeline Toggle */}
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/80 glass-surface px-4 py-2.5 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                Active Query:
              </span>{" "}
              {plainIntent}
              <span className="text-slate-400 dark:text-slate-500 ml-2">
                {queryType} · {querySource} · {detectedLanguage}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowPipelineBox((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-sky-600 dark:text-slate-400 dark:hover:text-sky-400 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>
                {showPipelineBox ? "Hide SQL Pipeline" : "Inspect SQL Pipeline"}
              </span>
              {showPipelineBox ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          <AnimatePresence initial={false}>
            {showPipelineBox && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16 }}
                className="pt-3 border-t border-slate-200/70 dark:border-slate-800/80 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-slate-100/70 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      1. Language &amp; Schema Match
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                      {detectedLanguage} ·{" "}
                      {lastTimings
                        ? `Translated in ${lastTimings.aiSqlMs} ms`
                        : "Overview preset"}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-100/70 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      2. Read-Only SQL Validation
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 mt-1">
                      {lastTimings?.repaired
                        ? "Auto-repaired via AI & validated"
                        : "Validated SELECT / WITH query"}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-100/70 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      3. In-Memory SQLite Run
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                      {resultRowCount.toLocaleString()} rows{" "}
                      {lastTimings ? `in ${lastTimings.sqlExecMs} ms` : "loaded"}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Generated SQLite Query (table:{" "}
                      <code className="font-mono">dataframe</code>)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopySql()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {copiedSql ? (
                          <Check className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        {copiedSql ? "Copied" : "Copy"}
                      </button>
                      <button
                        type="button"
                        onClick={onToggleEditSql}
                        className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {isEditingSql ? "Cancel Edit" : "Edit & Run SQL"}
                      </button>
                    </div>
                  </div>

                  {isEditingSql ? (
                    <div className="space-y-2">
                      <textarea
                        value={editableSql}
                        onChange={(e) => onEditableSqlChange(e.target.value)}
                        rows={3}
                        className="w-full p-3 rounded-lg bg-slate-950 text-sky-100 text-xs font-mono border border-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={isRunningQuery || !editableSql.trim()}
                          onClick={onRunCustomSql}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-500 hover:to-sky-400 disabled:opacity-50 rounded-lg cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          Execute SQL
                        </button>
                      </div>
                    </div>
                  ) : (
                    <pre className="p-3 rounded-lg bg-slate-950 text-sky-100 text-xs font-mono overflow-x-auto border border-slate-800">
                      {activeSql}
                    </pre>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
};

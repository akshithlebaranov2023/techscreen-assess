import { useCallback, useEffect, useRef, useState } from "react";
import { apiClient } from "../api/client";

export type ProctorEventType =
  | "MULTI_MONITOR_DETECTED"
  | "SECONDARY_LOCK_BROKEN"
  | "FOCUS_LOST"
  | "TAB_SWITCH"
  | "FULLSCREEN_EXIT"
  | "EXTERNAL_PASTE_ATTEMPT"
  | "DEVTOOLS_SHORTCUT";

interface ScreenWithExtended extends Screen {
  isExtended?: boolean;
  addEventListener?: (type: string, listener: EventListener) => void;
  removeEventListener?: (type: string, listener: EventListener) => void;
}

interface WindowWithScreenDetails extends Window {
  getScreenDetails?: () => Promise<{ screens: unknown[] }>;
}

interface UseProctoringOptions {
  inviteToken?: string;
  enforceLockdown: boolean; // true inside live interview once session has started
  maxViolations?: number;
  onMaxViolationsReached?: () => void;
}

export function useProctoring({
  inviteToken,
  enforceLockdown,
  maxViolations = 3,
  onMaxViolationsReached,
}: UseProctoringOptions) {
  const [isMultiMonitor, setIsMultiMonitor] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(
    typeof document !== "undefined" ? Boolean(document.fullscreenElement) : false
  );
  const [focusLostReason, setFocusLostReason] = useState<
    "FULLSCREEN_EXIT" | "TAB_SWITCH" | null
  >(null);
  const [focusViolationsCount, setFocusViolationsCount] = useState(0);
  const [integrityViolationsCount, setIntegrityViolationsCount] = useState(0);
  const [clipboardWarning, setClipboardWarning] = useState<string | null>(null);

  const lastInternalCopyRef = useRef<string>("");
  const lastFocusEventMsRef = useRef<number>(0);
  const wasMultiMonitorRef = useRef<boolean>(false);
  const terminatedRef = useRef<boolean>(false);

  const logEvent = useCallback(
    async (eventType: ProctorEventType, detail = "") => {
      if (!inviteToken || terminatedRef.current) return;
      try {
        const { data } = await apiClient.post<{
          integrity_violations_count: number;
          focus_violations_count: number;
          max_violations: number;
          should_terminate: boolean;
        }>(`/api/candidate/${inviteToken}/proctor-event`, {
          event_type: eventType,
          detail,
        });
        setIntegrityViolationsCount(data.integrity_violations_count);
        setFocusViolationsCount(data.focus_violations_count);
        if (data.should_terminate && !terminatedRef.current) {
          terminatedRef.current = true;
          onMaxViolationsReached?.();
        }
      } catch {
        // Ignore network errors while recording telemetry
      }
    },
    [inviteToken, onMaxViolationsReached]
  );

  // 1. Multi-Monitor Detection (window.screen.isExtended + Window Management API)
  const checkMultiMonitor = useCallback(async () => {
    if (typeof window === "undefined") return;
    const scr = window.screen as ScreenWithExtended;
    let extended = Boolean(scr.isExtended);

    if (!extended) {
      const winDetails = window as WindowWithScreenDetails;
      if (winDetails.getScreenDetails && navigator.permissions?.query) {
        try {
          const perm = await navigator.permissions.query({
            name: "window-management" as PermissionName,
          });
          if (perm.state === "granted") {
            const details = await winDetails.getScreenDetails();
            if (details.screens.length > 1) extended = true;
          }
        } catch {
          // Window Management API unavailable or denied
        }
      }
    }

    setIsMultiMonitor(extended);

    if (extended && !wasMultiMonitorRef.current && enforceLockdown) {
      logEvent("MULTI_MONITOR_DETECTED", "Secondary display detected during assessment.");
    }
    wasMultiMonitorRef.current = extended;
  }, [enforceLockdown, logEvent]);

  useEffect(() => {
    checkMultiMonitor();
    const scr = window.screen as ScreenWithExtended;
    scr.addEventListener?.("change", checkMultiMonitor);
    const poll = window.setInterval(checkMultiMonitor, 3000);
    return () => {
      scr.removeEventListener?.("change", checkMultiMonitor);
      window.clearInterval(poll);
    };
  }, [checkMultiMonitor]);

  // 2. Fullscreen Lockdown & Focus/Tab Guard
  const enterFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
      setIsFullscreen(true);
      setFocusLostReason(null);
      return true;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      if (!fs && enforceLockdown) {
        const now = Date.now();
        if (now - lastFocusEventMsRef.current > 900) {
          lastFocusEventMsRef.current = now;
          setFocusLostReason("FULLSCREEN_EXIT");
          logEvent("FULLSCREEN_EXIT", "Candidate exited mandatory fullscreen.");
        }
      } else if (fs) {
        setFocusLostReason((prev) => (prev === "FULLSCREEN_EXIT" ? null : prev));
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden && enforceLockdown) {
        const now = Date.now();
        if (now - lastFocusEventMsRef.current > 900) {
          lastFocusEventMsRef.current = now;
          setFocusLostReason("TAB_SWITCH");
          logEvent("TAB_SWITCH", "Candidate switched browser tab or minimized window.");
        }
      }
    };

    let blurTimer: number | null = null;
    const onWindowBlur = () => {
      if (!enforceLockdown) return;
      if (blurTimer) window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(() => {
        if (!document.hasFocus() && enforceLockdown) {
          const now = Date.now();
          if (now - lastFocusEventMsRef.current > 900) {
            lastFocusEventMsRef.current = now;
            setFocusLostReason("TAB_SWITCH");
            logEvent("FOCUS_LOST", "Window focus lost to external application.");
          }
        }
      }, 180);
    };

    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("blur", onWindowBlur);

    return () => {
      if (blurTimer) window.clearTimeout(blurTimer);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [enforceLockdown, logEvent]);

  // 3. Anti-Copy / Anti-Paste & Shortcut Lockdown
  const showClipboardAlert = useCallback((msg: string) => {
    setClipboardWarning(msg);
    window.setTimeout(() => setClipboardWarning(null), 3200);
  }, []);

  const recordInternalEditorCopy = useCallback((text: string) => {
    if (text) {
      lastInternalCopyRef.current = text;
    }
  }, []);

  useEffect(() => {
    if (!enforceLockdown) return;

    const isInsideMonaco = (target: EventTarget | null): boolean => {
      return target instanceof Element && Boolean(target.closest(".monaco-editor"));
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const ctrlOrCmd = e.ctrlKey || e.metaKey;

      // Block DevTools & View-Source shortcuts
      if (
        e.key === "F12" ||
        (ctrlOrCmd && e.shiftKey && (key === "i" || key === "j" || key === "c")) ||
        (ctrlOrCmd && key === "u")
      ) {
        e.preventDefault();
        e.stopPropagation();
        showClipboardAlert("Developer tools and inspection shortcuts are disabled.");
        logEvent("DEVTOOLS_SHORTCUT", `Blocked shortcut: ${e.key}`);
        return;
      }

      // Block Ctrl+C / Ctrl+V outside Monaco Editor
      if (ctrlOrCmd && (key === "c" || key === "x" || key === "v") && !isInsideMonaco(e.target)) {
        e.preventDefault();
        e.stopPropagation();
        showClipboardAlert("Copy/paste is disabled outside the code editor.");
      }
    };

    const onCopyOrCut = (e: ClipboardEvent) => {
      if (isInsideMonaco(e.target)) {
        const selected = window.getSelection()?.toString() || "";
        if (selected) {
          lastInternalCopyRef.current = selected;
        }
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      showClipboardAlert("Copying assessment content is disabled.");
    };

    const onPaste = (e: ClipboardEvent) => {
      if (isInsideMonaco(e.target)) {
        const pasted = e.clipboardData?.getData("text/plain") || "";
        if (pasted && pasted !== lastInternalCopyRef.current) {
          e.preventDefault();
          e.stopPropagation();
          showClipboardAlert("External paste blocked. Only code copied within this editor may be pasted.");
          logEvent(
            "EXTERNAL_PASTE_ATTEMPT",
            `Blocked external paste (${pasted.length} chars) into code editor.`
          );
        }
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      showClipboardAlert("External paste is disabled in response fields.");
      logEvent("EXTERNAL_PASTE_ATTEMPT", "Blocked external paste outside code editor.");
    };

    document.addEventListener("contextmenu", onContextMenu, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("copy", onCopyOrCut, true);
    document.addEventListener("cut", onCopyOrCut, true);
    document.addEventListener("paste", onPaste, true);

    return () => {
      document.removeEventListener("contextmenu", onContextMenu, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("copy", onCopyOrCut, true);
      document.removeEventListener("cut", onCopyOrCut, true);
      document.removeEventListener("paste", onPaste, true);
    };
  }, [enforceLockdown, logEvent, showClipboardAlert]);

  return {
    isMultiMonitor,
    isFullscreen,
    focusLostReason,
    focusViolationsCount,
    integrityViolationsCount,
    maxViolations,
    clipboardWarning,
    enterFullscreen,
    recordInternalEditorCopy,
    logEvent,
  };
}

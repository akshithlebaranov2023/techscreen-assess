import { useCallback, useEffect, useRef, useState } from "react";

interface ScreenDetailed extends Screen {
  availLeft?: number;
  availTop?: number;
}

interface ScreenDetailsResult {
  screens: ScreenDetailed[];
  currentScreen: ScreenDetailed;
}

interface WindowWithScreenManagement extends Window {
  getScreenDetails?: () => Promise<ScreenDetailsResult>;
}

interface ScreenWithExtended extends Screen {
  isExtended?: boolean;
  addEventListener?: (type: string, listener: EventListener) => void;
  removeEventListener?: (type: string, listener: EventListener) => void;
}

// Module-scoped ref preserves the secondary lock popup across route transitions (PreCheck -> Live)
let sharedSecondaryLockWindow: Window | null = null;

export function closeSharedLockWindow(): void {
  if (sharedSecondaryLockWindow && !sharedSecondaryLockWindow.closed) {
    try {
      sharedSecondaryLockWindow.close();
    } catch {
      // Ignore close errors
    }
  }
  sharedSecondaryLockWindow = null;
}

interface UseScreenLockOptions {
  enforceLockdown: boolean;
  onLockBroken?: (detail: string) => void;
}

export function useScreenLock({ enforceLockdown, onLockBroken }: UseScreenLockOptions) {
  const [isExtended, setIsExtended] = useState<boolean>(() =>
    typeof window !== "undefined"
      ? Boolean((window.screen as ScreenWithExtended).isExtended)
      : false
  );
  const [secondaryLockBroken, setSecondaryLockBroken] = useState(false);
  const [popupBlockedError, setPopupBlockedError] = useState<string | null>(null);

  const reportedBreakRef = useRef(false);

  const checkExtended = useCallback(() => {
    const ext = Boolean((window.screen as ScreenWithExtended).isExtended);
    setIsExtended(ext);
    if (!ext) {
      setSecondaryLockBroken(false);
      reportedBreakRef.current = false;
      closeSharedLockWindow();
    }
  }, []);

  useEffect(() => {
    checkExtended();
    const scr = window.screen as ScreenWithExtended;
    scr.addEventListener?.("change", checkExtended);
    return () => scr.removeEventListener?.("change", checkExtended);
  }, [checkExtended]);

  const activateScreenLock = useCallback(async (): Promise<boolean> => {
    setPopupBlockedError(null);
    const ext = Boolean((window.screen as ScreenWithExtended).isExtended);
    setIsExtended(ext);

    // 1. If dual monitor is active, open /lock-screen cover window on secondary display
    if (ext) {
      let left = window.screen.availWidth;
      let top = 0;
      let width = window.screen.availWidth;
      let height = window.screen.availHeight;

      const winMgmt = window as WindowWithScreenManagement;
      if (winMgmt.getScreenDetails) {
        try {
          const details = await winMgmt.getScreenDetails();
          const secondary =
            details.screens.find((s) => s !== details.currentScreen) || details.screens[1];
          if (secondary) {
            left = secondary.availLeft ?? left;
            top = secondary.availTop ?? 0;
            width = secondary.availWidth || width;
            height = secondary.availHeight || height;
          }
        } catch {
          // Fallback to offset coordinates if Window Management prompt is declined
        }
      }

      if (!sharedSecondaryLockWindow || sharedSecondaryLockWindow.closed) {
        const features = `left=${left},top=${top},width=${width},height=${height},menubar=no,toolbar=no,location=no,status=no,resizable=no`;
        sharedSecondaryLockWindow = window.open(
          "/lock-screen",
          "ts_secondary_lock",
          features
        );
      } else {
        try {
          sharedSecondaryLockWindow.moveTo(left, top);
          sharedSecondaryLockWindow.resizeTo(width, height);
        } catch {
          // Ignore cross-screen move restrictions
        }
      }

      if (!sharedSecondaryLockWindow || sharedSecondaryLockWindow.closed) {
        setPopupBlockedError(
          "Popup blocked: allow popups for this site so the secondary display cover window can open."
        );
        return false;
      }
    }

    // 2. Put primary window into Fullscreen
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Fullscreen may require direct user gesture
    }

    reportedBreakRef.current = false;
    setSecondaryLockBroken(false);
    return true;
  }, []);

  // Poll every 1.5s to ensure secondary lock window stays open and un-minimized
  useEffect(() => {
    if (!enforceLockdown) return;

    const timer = window.setInterval(() => {
      const ext = Boolean((window.screen as ScreenWithExtended).isExtended);
      setIsExtended(ext);

      if (!ext) {
        setSecondaryLockBroken(false);
        return;
      }

      const win = sharedSecondaryLockWindow;
      let isMinimized = false;
      try {
        isMinimized = Boolean(
          win &&
            !win.closed &&
            (win.document?.hidden || win.outerWidth < 200 || win.outerHeight < 200)
        );
      } catch {
        isMinimized = false;
      }

      if (!win || win.closed || isMinimized) {
        setSecondaryLockBroken(true);
        if (!reportedBreakRef.current) {
          reportedBreakRef.current = true;
          onLockBroken?.(
            !win || win.closed
              ? "Secondary display lock window was closed."
              : "Secondary display lock window was minimized."
          );
        }
      }
    }, 1500);

    return () => window.clearInterval(timer);
  }, [enforceLockdown, onLockBroken]);

  return {
    isExtended,
    secondaryLockBroken,
    popupBlockedError,
    activateScreenLock,
    closeLockWindow: closeSharedLockWindow,
  };
}

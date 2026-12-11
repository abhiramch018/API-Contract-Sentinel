import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "apics.demoMode";
const EVENT_NAME = "apics:demoModeChanged";

export function useDemoMode(): {
  demoMode: boolean;
  setDemoMode: (enabled: boolean) => void;
  toggleDemoMode: () => void;
} {
  const [demoMode, setDemoModeState] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const handler = () => {
      try {
        setDemoModeState(window.localStorage.getItem(STORAGE_KEY) === "true");
      } catch {
        setDemoModeState(false);
      }
    };
    window.addEventListener(EVENT_NAME, handler);
    return () => window.removeEventListener(EVENT_NAME, handler);
  }, []);

  const setDemoMode = useCallback((enabled: boolean) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, String(enabled));
    } catch {
      // Ignore storage errors in restricted environments
    }
    setDemoModeState(enabled);
    window.dispatchEvent(new Event(EVENT_NAME));
  }, []);

  const toggleDemoMode = useCallback(() => {
    setDemoMode(!demoMode);
  }, [demoMode, setDemoMode]);

  return { demoMode, setDemoMode, toggleDemoMode };
}

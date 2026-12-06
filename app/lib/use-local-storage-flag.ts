"use client";

import { useCallback, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

// A boolean setting persisted in this browser's localStorage. Stays in sync
// across components and tabs.
export function useLocalStorageFlag(key: string, defaultValue: boolean) {
  const stored = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(key),
    () => null,
  );
  const value = stored === null ? defaultValue : stored === "true";

  const setValue = useCallback(
    (next: boolean) => {
      localStorage.setItem(key, String(next));
      listeners.forEach((listener) => listener());
    },
    [key],
  );

  return [value, setValue] as const;
}

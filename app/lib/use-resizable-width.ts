"use client";

import {
  KeyboardEvent,
  PointerEvent as ReactPointerEvent,
  RefObject,
  useSyncExternalStore,
} from "react";

const KEYBOARD_STEP = 16;

const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function writeWidth(storageKey: string, width: number) {
  localStorage.setItem(storageKey, String(width));
  listeners.forEach((listener) => listener());
}

export function useResizableWidth({
  storageKey,
  min,
  max,
  panelRef,
}: {
  storageKey: string;
  min: number;
  max: number;
  panelRef: RefObject<HTMLElement | null>;
}) {
  const stored = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(storageKey),
    () => null,
  );
  const width = stored === null ? null : clamp(Number(stored), min, max);

  function currentWidth() {
    return panelRef.current?.getBoundingClientRect().width ?? min;
  }

  return {
    width,
    handleProps: {
      onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
        e.preventDefault();
        const target = e.currentTarget;
        const startX = e.clientX;
        const startWidth = currentWidth();
        target.setPointerCapture(e.pointerId);

        const onMove = (ev: globalThis.PointerEvent) => {
          writeWidth(
            storageKey,
            clamp(startWidth + ev.clientX - startX, min, max),
          );
        };
        const onEnd = () => {
          target.removeEventListener("pointermove", onMove);
          target.removeEventListener("pointerup", onEnd);
          target.removeEventListener("pointercancel", onEnd);
        };

        target.addEventListener("pointermove", onMove);
        target.addEventListener("pointerup", onEnd);
        target.addEventListener("pointercancel", onEnd);
      },
      onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
        if (e.key === "ArrowLeft") {
          writeWidth(
            storageKey,
            clamp(currentWidth() - KEYBOARD_STEP, min, max),
          );
        } else if (e.key === "ArrowRight") {
          writeWidth(
            storageKey,
            clamp(currentWidth() + KEYBOARD_STEP, min, max),
          );
        } else {
          return;
        }
        e.preventDefault();
      },
    },
  };
}

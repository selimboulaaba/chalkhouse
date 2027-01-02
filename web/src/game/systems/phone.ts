// What a phone can do and a computer can't: buzz in your hand, and stay awake while you think about a shot.

import { useEffect } from "react";
import { canVibrate } from "@/lib/device";
import { getSettings, useSettings } from "@/lib/settings";
import { bus } from "../core/events";
import { rt } from "../core/runtime";
import { isMyTurn, useGame } from "../core/store";
import { isTouch, useTouch } from "../core/touch";

/** Milliseconds on, off, on... */
export function buzz(pattern: number | number[]): void {
  if (isTouch() && canVibrate() && getSettings().vibration) navigator.vibrate(pattern);
}

/** Your own strike, by how hard it was, and a double tap when it's your turn again. */
function useBuzz(): void {
  useEffect(() => {
    const offs = [
      bus.on("shot:strike", ({ power }) => {
        if (rt.cue.owner === rt.me) buzz(Math.round(12 + power * 38));
      }),
      bus.on("turn:changed", () => {
        // Alone every shot is yours.
        if (useGame.getState().mode !== "practice" && isMyTurn()) buzz([25, 70, 25]);
      }),
    ];
    return () => offs.forEach((off) => off());
  }, []);
}

/** The screen stays on. The browser lets go of it whenever the page is hidden, so it is asked for again. */
function useAwake(): void {
  const wanted = useSettings((s) => s.keepAwake);
  const touch = useTouch((s) => s.on);
  const on = wanted && touch;
  useEffect(() => {
    if (!on || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const ask = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const got = await navigator.wakeLock.request("screen");
        if (over) return void got.release();
        lock = got;
      } catch {
        // Low battery: the phone decides.
      }
    };
    void ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      over = true;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release();
    };
  }, [on]);
}

export function usePhone(): void {
  useBuzz();
  useAwake();
}

"use client";

import dynamic from "next/dynamic";
import { useEffect } from "react";
import { useSettings } from "@/lib/settings";
import { Spinner } from "@/ui";
import { useGame } from "./core/store";
import { useTouchDetection } from "./core/touch";
import { Hud } from "./hud/Hud";
import styles from "./hud/hud.module.css";
import { mixOf, setAudioSettings } from "./systems/audio";
import { usePhone } from "./systems/phone";

// WebGL only runs in the browser.
const GameCanvas = dynamic(() => import("./GameCanvas").then((m) => m.GameCanvas), { ssr: false });

/** Full-screen game: the 3D hall plus the HUD. The caller starts the director. */
export function GameScreen() {
  const control = useGame((s) => s.control);
  const error = useGame((s) => s.error);
  useTouchDetection();
  usePhone();
  // Push the sound mix to the audio engine now and whenever it changes.
  useEffect(() => {
    const apply = (s: ReturnType<typeof useSettings.getState>) =>
      setAudioSettings(mixOf(s));
    apply(useSettings.getState());
    return useSettings.subscribe(apply);
  }, []);

  // Dev-only hook for scripted playtests; stripped from production builds.
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    void Promise.all([import("./core/director"), import("./core/runtime"), import("./core/hall"), import("./core/hallStore"), import("./systems/voiceStore"), import("./scene/room/store")]).then(([d, r, h, s, v, p]) => {
      (window as unknown as Record<string, unknown>).__chalkhouse = { director: d.director, rt: r.rt, game: useGame, hall: h.hall, room: s.useHall, voice: v.useVoice, props: p.useRoom };
    });
  }, []);

  return (
    <main className={`on-night ${styles.stage}`}>
      <GameCanvas />
      <Hud />
      {control === "loading" && (
        <div className={styles.loading} role="status">
          <Spinner size={28} />
          <span>{error ?? "Racking the balls…"}</span>
        </div>
      )}
    </main>
  );
}

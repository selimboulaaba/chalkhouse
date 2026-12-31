"use client";

import dynamic from "next/dynamic";
import { useEffect } from "react";
import { useSettings } from "@/lib/settings";
import { Spinner } from "@/ui";
import { useGame } from "./core/store";
import { Hud } from "./hud/Hud";
import styles from "./hud/hud.module.css";
import { setVolume } from "./systems/audio";

// WebGL only runs in the browser.
const GameCanvas = dynamic(() => import("./GameCanvas").then((m) => m.GameCanvas), { ssr: false });

/** Full-screen game: the 3D hall plus the HUD. The caller starts the director. */
export function GameScreen() {
  const control = useGame((s) => s.control);
  const error = useGame((s) => s.error);
  const quality = useSettings((s) => s.quality);
  const sensitivity = useSettings((s) => s.cameraSensitivity);
  const invertY = useSettings((s) => s.invertY);
  const volume = useSettings((s) => s.volume);

  useEffect(() => setVolume(volume), [volume]);

  // Dev-only hook for scripted playtests; stripped from production builds.
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    void Promise.all([import("./core/director"), import("./core/runtime")]).then(([d, r]) => {
      (window as unknown as Record<string, unknown>).__chalkhouse = { director: d.director, rt: r.rt, game: useGame };
    });
  }, []);

  return (
    <main className={styles.stage}>
      <GameCanvas quality={quality} sensitivity={sensitivity} invertY={invertY} />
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

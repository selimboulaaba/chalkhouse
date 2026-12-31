"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useSession } from "@/lib/session";
import { director } from "@/game/core/director";
import type { BotLevel } from "@/game/core/pool";
import { useGame } from "@/game/core/store";
import { GameScreen } from "@/game/GameScreen";

const LEVELS: BotLevel[] = ["easy", "medium", "hard"];

/** Solo play works signed out too; a signed-in player brings their name and avatar. */
export function SoloGame() {
  const params = useSearchParams();
  const user = useSession((s) => s.user);
  const loading = useSession((s) => s.loading);
  const mode = params.get("mode") === "practice" ? "practice" : "bot";
  const levelParam = params.get("level") as BotLevel | null;
  const level = levelParam && LEVELS.includes(levelParam) ? levelParam : "medium";

  useEffect(() => {
    if (loading) return;
    const me = {
      userId: user?.id,
      name: user?.username ?? "You",
      avatar: user?.avatar ?? { color: "#C9A04E", hat: "none", cue: "walnut" },
    };
    director.startSolo(mode, level, me).catch((e: unknown) => {
      useGame.setState({ error: e instanceof Error ? `The game engine failed to load: ${e.message}` : "The game engine failed to load" });
    });
    return () => director.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, level, loading, user?.id]);

  return <GameScreen />;
}

"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { parseRules } from "@/lib/games";
import { guestAvatar } from "@/lib/profile";
import { offlinePlayer, useSession } from "@/lib/session";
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
  const sabotage = params.get("sabotage") !== "0";
  const rules = parseRules(params.get("game"));
  const level = levelParam && LEVELS.includes(levelParam) ? levelParam : "medium";

  useEffect(() => {
    if (loading) return;
    const player = user ?? offlinePlayer();
    const me = {
      userId: user?.id,
      name: player?.username ?? "You",
      avatar: player?.avatar ?? guestAvatar.get(),
    };
    director.startSolo(mode, level, me, sabotage, rules).catch((e: unknown) => {
      useGame.setState({ error: e instanceof Error ? `The game engine failed to load: ${e.message}` : "The game engine failed to load" });
    });
    return () => director.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, level, sabotage, rules, loading, user?.id]);

  return <GameScreen />;
}

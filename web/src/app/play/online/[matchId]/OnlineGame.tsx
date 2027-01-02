"use client";

import { use, useEffect } from "react";
import { realtime } from "@/lib/realtime";
import { RequireAuth } from "@/app/_components/RequireAuth";
import type { Net } from "@/game/core/director";
import { hall } from "@/game/core/hall";
import { useGame } from "@/game/core/store";
import { GameScreen } from "@/game/GameScreen";
import { voice } from "@/game/systems/voice";

const net: Net = {
  send: (msg) => realtime.send(msg as never),
  on: (type, handler) => realtime.on(type as never, handler as never),
};

function Room({ roomId }: { roomId: string }) {
  useEffect(() => {
    realtime.connect();
    voice.enter(roomId);
    hall.enter(roomId, net).catch((e: unknown) => {
      useGame.setState({ error: e instanceof Error ? `The game engine failed to load: ${e.message}` : "The game engine failed to load" });
    });
    return () => {
      voice.leave();
      hall.leave();
    };
  }, [roomId]);
  return <GameScreen />;
}

export function OnlineGame({ params }: { params: Promise<{ matchId: string }> }) {
  const { matchId: roomId } = use(params);
  return <RequireAuth>{() => <Room roomId={roomId} />}</RequireAuth>;
}

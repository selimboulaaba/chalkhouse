"use client";

import { Avatar } from "@/ui";
import { ballOn } from "../core/ballset";
import { BALL_COLORS } from "../core/constants";
import type { GameState, Group } from "../core/pool";
import { useGame, type SeatInfo } from "../core/store";
import styles from "./hud.module.css";
import { VoiceBadge } from "./VoiceHud";
import { PottedBalls, usePotted } from "./PottedTray";

const SOLIDS = [1, 2, 3, 4, 5, 6, 7];
const STRIPES = [9, 10, 11, 12, 13, 14, 15];

function MiniRack({ group, game }: { group: Group | null; game: GameState }) {
  if (!group) return null;
  const ids = group === "solids" ? SOLIDS : STRIPES;
  const left = ids.filter((id) => game.balls[id].on_table).length;
  return (
    <div className={styles.rackRow} role="img" aria-label={`${left} ${group} left`}>
      {ids.map((id) => {
        const gone = !game.balls[id].on_table;
        return (
          <span
            key={id}
            className={`${styles.mini} ${group === "stripes" ? styles.miniStripe : ""} ${gone ? styles.miniGone : ""}`}
            style={{ background: BALL_COLORS[id], ["--c" as string]: BALL_COLORS[id] }}
          />
        );
      })}
    </div>
  );
}

function Plate({ seat, info, game, right }: { seat: number; info: SeatInfo | null; game: GameState; right?: boolean }) {
  const active = game.phase !== "over" && game.turn === seat;
  const group = game.groups ? game.groups[seat] : null;
  const on = ballOn(game);
  const meta = !info
    ? "Waiting for a player"
    : info.connected === false
      ? "Disconnected"
      : on
        ? active
          ? on
          : "Waiting"
        : group
        ? group === "solids"
          ? "Solids"
          : "Stripes"
        : game.phase === "break"
          ? active
            ? "Breaking"
            : "Open table"
          : "Open table";
  return (
    <div className={`${styles.plate} ${active ? "on-red" : ""} ${right ? styles.plateRight : ""} ${active ? styles.plateActive : ""}`} aria-current={active ? "true" : undefined}>
      <Avatar avatar={info?.avatar as never} name={info?.name ?? "?"} size={54} online={info?.connected} />
      <div className={styles.plateText}>
        <span className={styles.plateName}>{info?.name ?? "Empty seat"}</span>
        <span className={styles.plateMeta}>{meta}</span>
        <MiniRack group={group} game={game} />
      </div>
      {game.snooker && (
        <span className={styles.plateScore} aria-label={`${game.snooker.scores[seat]} points`}>
          {game.snooker.scores[seat]}
        </span>
      )}
      <VoiceBadge mine={!right} />
    </div>
  );
}

/** Whose turn it is. While balls drop it shows those instead, so nothing covers the table. */
function TurnCapsule({ label, sub }: { label: string; sub: string }) {
  const potted = usePotted();
  return (
    <div className={styles.turn} data-potted={potted ? "" : undefined} aria-live="polite">
      <span className={styles.turnLabel}>{potted ? potted.headline : label}</span>
      {potted ? <PottedBalls key={potted.id} balls={potted.balls} /> : <span className={styles.turnSub}>{sub}</span>}
    </div>
  );
}

export function PlayerPlates() {
  const game = useGame((s) => s.game);
  const seats = useGame((s) => s.seats);
  const mode = useGame((s) => s.mode);
  const mySeat = useGame((s) => s.mySeat);
  const thinking = useGame((s) => s.opponentThinking);
  if (!game) return null;

  if (mode === "practice") {
    const left = game.balls.slice(1).filter((b) => b.on_table).length;
    return (
      <div className={styles.top}>
        <Plate seat={0} info={seats[0]} game={game} />
        <TurnCapsule label="Practice" sub={`${left} ${left === 1 ? "ball" : "balls"} on the table`} />
        <span />
      </div>
    );
  }

  const myTurn = game.turn === mySeat;
  const label = game.phase === "over" ? "Game over" : myTurn ? "Your shot" : thinking ? "Lining up" : "Their shot";
  return (
    <div className={styles.top}>
      <Plate seat={mySeat} info={seats[mySeat]} game={game} />
      <TurnCapsule label={label} sub={game.snooker?.run ? `Break of ${game.snooker.run}` : `Shot ${game.shot_number + 1}`} />
      <Plate seat={1 - mySeat} info={seats[1 - mySeat]} game={game} right />
    </div>
  );
}

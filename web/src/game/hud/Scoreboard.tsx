"use client";

import type { Rules } from "@/lib/games";
import { Avatar } from "@/ui";
import type { Group } from "../core/pool";
import { teamName, useGame } from "../core/store";
import styles from "./hud.module.css";

/** Under the loser's name. 9-ball has no groups, so there it's just the other player. */
function groupName(group: Group | undefined, rules: Rules): string {
  if (rules === "nine_ball") return "Runner-up";
  return group ? (group === "solids" ? "Solids" : "Stripes") : "Open table";
}

/** How the finished rack went, a column for each side in `order`. */
export function Scoreboard({ order }: { order: readonly number[] }) {
  const game = useGame((s) => s.game);
  const seats = useGame((s) => s.seats);
  const teams = useGame((s) => s.teams);
  const stats = useGame((s) => s.stats);
  if (!game) return null;
  return (
    <div className={styles.scoreboard} data-single={order.length === 1 || undefined}>
      {order.map((seat) => {
        const info = seats[seat];
          const name = teamName(teams[seat]) || info?.name;
        const st = stats[seat];
        const group = game.groups?.[seat];
        return (
          <div key={seat} className={styles.scoreCol} data-winner={game.winner === seat || undefined}>
            <Avatar avatar={info?.avatar as never} name={info?.name ?? "?"} size={76} decorative />
            <div className={styles.scoreName}>{name ?? "Player"}</div>
            <div className={styles.scoreGroup}>
              {[
                game.winner === seat && "Winner",
                game.snooker ? `${game.snooker.scores[seat]} points` : game.winner !== seat && groupName(group, game.rules),
              ]
                .filter(Boolean)
                .join(", ")}
            </div>
            <dl className={styles.scoreStats}>
              <div>
                <dt>Shots</dt>
                <dd>{st.shots}</dd>
              </div>
              <div>
                <dt>Potted</dt>
                <dd>{st.potted}</dd>
              </div>
              <div>
                <dt>Fouls</dt>
                <dd>{st.fouls}</dd>
              </div>
            </dl>
          </div>
        );
      })}
    </div>
  );
}

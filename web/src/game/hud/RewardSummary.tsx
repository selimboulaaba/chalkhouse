"use client";

import { levelUpChips, xpForLevel } from "@/lib/economy";
import { ChipIcon, Spinner } from "@/ui";
import { useGame } from "../core/store";
import styles from "./reward.module.css";

/** What the finished rack paid, and the way to the next level. */
export function RewardSummary() {
  const reward = useGame((s) => s.reward);
  const status = useGame((s) => s.rewardStatus);
  if (status === "pending") {
    return (
      <div className={styles.waiting} role="status">
        <Spinner size={16} label={null} /> Counting your chips
      </div>
    );
  }
  if (status === "none") return <p className={styles.waiting}>No chips this time. Racks pay up to 10 times a day, at least a minute apart, and only while you&apos;re online.</p>;
  if (!reward) return null;

  const { level, xp } = reward.profile;
  const from = xpForLevel(level);
  const need = xpForLevel(level + 1) - from;
  const have = Math.min(need, Math.max(0, xp - from));
  return (
    <section className={styles.wrap} aria-label="Rewards">
      <table className={styles.lines}>
        <thead className={styles.srOnly}>
          <tr>
            <th scope="col">For</th>
            <th scope="col">Chips</th>
            <th scope="col">XP</th>
          </tr>
        </thead>
        <tbody>
          {reward.lines.map((l) => (
            <tr key={l.label}>
              <th scope="row">{l.label}</th>
              <td>+{l.chips}</td>
              <td>+{l.xp} XP</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Total</th>
            <td>
              <ChipIcon size={16} /> +{reward.chips}
            </td>
            <td>+{reward.xp} XP</td>
          </tr>
        </tfoot>
      </table>
      {reward.levels_gained > 0 && (
        <p className={styles.levelUp}>
          Level {level}! <span>+{reward.level_chips || levelUpChips(level)} bonus chips</span>
        </p>
      )}
      <div className={styles.level}>
        <span className={styles.levelName}>Level {level}</span>
        <span className={styles.track} role="progressbar" aria-label={`Progress to level ${level + 1}`} aria-valuemin={0} aria-valuemax={need} aria-valuenow={have}>
          <span style={{ transform: `scaleX(${have / need})` }} />
        </span>
        <span className={styles.xp}>
          {have}/{need} XP
        </span>
      </div>
    </section>
  );
}

"use client";

import { itemById, LOADOUT_SLOTS, type SabotageId } from "@/lib/economy";
import { useKeyLabel } from "@/lib/keys";
import { useProfile } from "@/lib/profile";
import { ITEM_ACTIONS, useSettings } from "@/lib/settings";
import { cx, ItemIcon, Kbd, Tooltip } from "@/ui";
import { director } from "../core/director";
import { sentence, slotItem } from "../core/items";
import { MAX_ATTACKS_PER_RACK, type GameState } from "../core/pool";
import { rt } from "../core/runtime";
import { useGame } from "../core/store";
import styles from "./itembar.module.css";

/** One line on why attacks are off right now, or null. */
function attackNote(game: GameState, mySeat: number): string | null {
  const me = game.items[mySeat];
  if (game.phase === "break") return "Opens after the break";
  if (me.attacks >= MAX_ATTACKS_PER_RACK) return "None left this rack";
  if (game.turn === mySeat) return "Only on their turn";
  if (me.last_attack === game.shot_number) return "One per shot";
  return null;
}

function Slot({ item, code, game, mySeat }: { item: SabotageId | null; code: string | null; game: GameState; mySeat: number }) {
  const label = useKeyLabel();
  const selected = useGame((s) => s.selectedItem === item && item !== null);
  const owned = useProfile((s) => (item ? (s.profile?.inventory[item] ?? 0) : 0));
  if (!item) {
    return (
      <div className={cx(styles.slot, styles.empty)} aria-label="Empty slot">
        <Kbd className={styles.key}>{label(code)}</Kbd>
      </div>
    );
  }
  const info = itemById(item);
  // Read on render: the bar re-renders whenever the game, controls or item phase change.
  const problem = director.itemProblem(item);
  const left = info.per_rack - (game.items[mySeat].used[item] ?? 0);
  return (
    <Tooltip
      content={
        <>
          <strong>{info.name}.</strong> {info.desc}
        </>
      }
    >
      <button
        type="button"
        className={cx(styles.slot, selected && styles.selected)}
        aria-disabled={problem ? true : undefined}
        aria-pressed={info.use === "throw" ? selected : undefined}
        aria-label={`${info.name}, key ${label(code)}, ${info.free ? "free" : `${owned} owned`}, ${left} left this rack.${problem ? ` ${sentence(problem)}` : ""}`}
        // Keep the focus on the game: a focused button would take Enter and Space.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => director.pickItem(item)}
      >
        <Kbd className={styles.key}>{label(code)}</Kbd>
        {!info.free && <span className={styles.qty}>×{owned}</span>}
        <ItemIcon id={item} size={30} />
        <span className={styles.uses} aria-hidden>
          {Array.from({ length: info.per_rack }, (_, i) => (
            <span key={i} data-on={i < left || undefined} />
          ))}
        </span>
      </button>
    </Tooltip>
  );
}

/** Sabotage hotbar: spit, then the loadout. */
export function ItemBar() {
  const game = useGame((s) => s.game);
  const mode = useGame((s) => s.mode);
  const mySeat = useGame((s) => s.mySeat);
  const control = useGame((s) => s.control);
  useGame((s) => s.itemPhase); // slots depend on it through director.itemProblem
  const loadout = useProfile((s) => s.profile?.loadout);
  const keys = useSettings((s) => s.keys);
  const keyLabel = useKeyLabel();

  if (!game?.sabotage || mode === "practice" || game.phase === "over") return null;
  const watching = control === "shooting" && rt.cue.owner === "other";
  if (control !== "walk" && !watching) return null;

  const me = game.items[mySeat];
  const left = Math.max(0, MAX_ATTACKS_PER_RACK - me.attacks);
  const note = attackNote(game, mySeat);
  const tvLeft = !me.used.tv;
  const label = tvLeft ? "The old TV: on its stand, once per rack" : "The old TV: thrown";
  return (
    <div className={styles.wrap}>
      {(note || me.shield) && (
        <div className={styles.status}>
          {note && <span className={styles.note}>{note}</span>}
          {me.shield && <span className={styles.shield}>Bouncer on duty</span>}
        </div>
      )}
      <div className={styles.bar} role="toolbar" aria-label="Sabotage items" data-off={note ? "" : undefined}>
        {Array.from({ length: LOADOUT_SLOTS + 1 }, (_, i) => {
          const action = ITEM_ACTIONS[i];
          return <Slot key={action} item={slotItem(i, loadout)} code={keys[action][0] ?? keys[action][1]} game={game} mySeat={mySeat} />;
        })}
        <Tooltip content={label}>
          <div className={cx(styles.slot, styles.tv)} data-used={!tvLeft || undefined} role="img" aria-label={label}>
            <Kbd className={styles.key}>{keyLabel(keys.interact[0] ?? keys.interact[1])}</Kbd>
            <ItemIcon id="tv" size={30} />
          </div>
        </Tooltip>
        <div className={styles.left} role="img" aria-label={`${left} of ${MAX_ATTACKS_PER_RACK} attacks left`}>
          <span className={styles.pips} aria-hidden>
            {Array.from({ length: MAX_ATTACKS_PER_RACK }, (_, i) => (
              <span key={i} data-on={i < left || undefined} />
            ))}
          </span>
          <span aria-hidden>{left} left</span>
        </div>
      </div>
    </div>
  );
}

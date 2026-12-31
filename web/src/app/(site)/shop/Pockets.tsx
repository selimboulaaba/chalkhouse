'use client';

import { useState } from 'react';
import { ItemIcon, Kbd, Menu, cx, useToast, type MenuEntry } from '@/ui';
import { errorMessage } from '@/lib/api';
import { ITEMS, LOADOUT_SLOTS, itemById, type Profile, type SabotageId } from '@/lib/economy';
import { useKeyLabel } from '@/lib/keys';
import { useProfile } from '@/lib/profile';
import { ITEM_ACTIONS, useSettings } from '@/lib/settings';
import styles from './shop.module.css';

/** The loadout: four table pockets you fill with what you own. */
export function Pockets({ profile }: { profile: Profile }) {
  const setLoadout = useProfile((s) => s.setLoadout);
  const keys = useSettings((s) => s.keys);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const { loadout, inventory } = profile;
  const owned = ITEMS.filter((i) => !i.free && (inventory[i.id] ?? 0) > 0);

  const save = async (next: SabotageId[], message: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await setLoadout(next);
      setSaid(message);
    } catch (err) {
      toast.error("Couldn't change your pockets", errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const put = (slot: number, id: SabotageId) => {
    const next = [...loadout];
    const from = next.indexOf(id);
    // Already carried: the two pockets trade places (or it moves to the end).
    if (from >= 0 && slot < next.length) [next[from], next[slot]] = [next[slot], next[from]];
    else if (from >= 0) next.push(...next.splice(from, 1));
    else next[Math.min(slot, next.length)] = id;
    void save(next, `${itemById(id).name} is in pocket ${next.indexOf(id) + 1}.`);
  };

  const menuFor = (slot: number): MenuEntry[] => {
    const current = loadout[slot];
    const choices = owned.filter((i) => i.id !== current && (current || !loadout.includes(i.id)));
    const entries: MenuEntry[] = choices.map((i) => {
      const at = loadout.indexOf(i.id);
      return {
        label: at >= 0 ? `${i.name} (from pocket ${at + 1})` : `${i.name}, ${inventory[i.id]} owned`,
        icon: <ItemIcon id={i.id} size={24} />,
        onSelect: () => put(slot, i.id),
      };
    });
    if (current) {
      if (entries.length) entries.unshift({ type: 'label', label: 'Swap for' });
      if (entries.length) entries.push({ type: 'separator' });
      entries.push({
        label: `Take out ${itemById(current).name.toLowerCase()}`,
        onSelect: () => void save(loadout.filter((id) => id !== current), `${itemById(current).name} taken out.`),
      });
    } else if (!entries.length) {
      entries.push({ label: owned.length ? 'Everything you own is in a pocket' : 'Buy an item below first', disabled: true });
    }
    return entries;
  };

  return (
    <section className={cx('on-red', styles.pockets)} aria-labelledby="pockets-title">
      <div className={styles.pocketsHead}>
        <h2 id="pockets-title" className={styles.pocketsTitle}>
          Your pockets
        </h2>
        <p className={styles.pocketsText}>You can only use what you carry into a game. Pick a pocket to change it.</p>
      </div>

      <ul className={styles.holes} aria-busy={busy || undefined}>
        {Array.from({ length: LOADOUT_SLOTS }, (_, slot) => {
          const id = loadout[slot];
          const count = id ? (inventory[id] ?? 0) : 0;
          const name = id ? itemById(id).name : 'Empty';
          return (
            <li key={slot} className={styles.holeCell}>
              <Menu
                aria-label={`Pocket ${slot + 1}`}
                placement="bottom-start"
                items={menuFor(slot)}
                trigger={(p) => (
                  <button
                    type="button"
                    {...p}
                    className={cx(styles.hole, id && count === 0 && styles.holeOut)}
                    aria-label={id ? `Pocket ${slot + 1}: ${name}, ${count} left. Change` : `Pocket ${slot + 1}: empty. Fill`}
                  >
                    {id ? <ItemIcon id={id} size={58} /> : <span className={styles.plus} aria-hidden="true" />}
                    {id ? <span className={styles.count}>{count}</span> : null}
                  </button>
                )}
              />
              <span className={cx(styles.holeName, !id && styles.holeEmpty)}>{id && count === 0 ? `${name}, none left` : name}</span>
              <KeyHint code={keys[ITEM_ACTIONS[slot + 1]][0]} />
            </li>
          );
        })}
      </ul>

      <div className={styles.alwaysBox}>
        <p className={styles.alwaysTitle}>Always with you</p>
        <ul className={styles.alwaysList}>
          <li>
            <ItemIcon id="spit" size={34} />
            <span>Spit</span>
            <KeyHint code={keys[ITEM_ACTIONS[0]][0]} />
          </li>
          <li>
            <ItemIcon id="tv" size={34} />
            <span>The old TV, on its stand</span>
            <KeyHint code={keys.interact[0]} />
          </li>
        </ul>
      </div>
      <p className="sr-only" role="status">
        {said}
      </p>
    </section>
  );
}

function KeyHint({ code }: { code: string | null }) {
  const label = useKeyLabel();
  return code ? <Kbd>{label(code)}</Kbd> : null;
}

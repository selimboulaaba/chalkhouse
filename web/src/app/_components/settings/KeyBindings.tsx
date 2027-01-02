'use client';

import { useEffect, useState } from 'react';
import { Button, cx, toast } from '@/ui';
import { useKeyLabel } from '@/lib/keys';
import { useSettings, type KeyAction } from '@/lib/settings';
import styles from './settings.module.css';

const GROUPS: { title: string; actions: [KeyAction, string][] }[] = [
  {
    title: 'Walking',
    actions: [
      ['forward', 'Move forward'],
      ['back', 'Move back'],
      ['left', 'Move left'],
      ['right', 'Move right'],
      ['jog', 'Jog (hold)'],
      ['crouch', 'Crouch (hold)'],
      ['stepUp', 'Step up to the shot'],
      ['interact', 'Pick up, use, throw'],
      ['drop', 'Drop what you hold'],
      ['chalk', 'Use what you hold: chalk, drink'],
      ['smoke', 'Take a drag on your cigarette'],
      ['emote', 'Gestures (hold), or repeat the last (tap)'],
    ],
  },
  {
    title: 'Sabotage',
    actions: [
      ['item1', 'Spit'],
      ['item2', 'Pocket 1'],
      ['item3', 'Pocket 2'],
      ['item4', 'Pocket 3'],
      ['item5', 'Pocket 4'],
    ],
  },
  {
    title: 'Rooms',
    actions: [
      ['talk', 'Voice chat: mute, or push to talk'],
      ['chat', 'Write a message'],
    ],
  },
  {
    title: 'At the table',
    actions: [
      ['moveTip', 'Move hit point with mouse (hold)'],
      ['spinUp', 'Spin: follow'],
      ['spinDown', 'Spin: draw'],
      ['spinLeft', 'Spin: left english'],
      ['spinRight', 'Spin: right english'],
      ['spinReset', 'Center the spin'],
    ],
  },
];

const ACTION_NAMES: Record<KeyAction, string> = Object.fromEntries(GROUPS.flatMap((g) => g.actions)) as Record<KeyAction, string>;

type Capture = { action: KeyAction; slot: 0 | 1 } | null;

/** Click a key, press the new one. Esc cancels, Backspace or Delete clears the slot. */
export function KeyBindings() {
  const keys = useSettings((s) => s.keys);
  const bindKey = useSettings((s) => s.bindKey);
  const resetKeys = useSettings((s) => s.resetKeys);
  const label = useKeyLabel();
  const [capture, setCapture] = useState<Capture>(null);

  useEffect(() => {
    if (!capture) return;
    const onKey = (e: KeyboardEvent) => {
      // Capture phase on window: the game and the dialog never see this key.
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') return setCapture(null);
      const code = e.code === 'Backspace' || e.code === 'Delete' ? null : e.code;
      if (code === null && !keys[capture.action][1 - capture.slot]) {
        toast.error('Keep at least one key', `${ACTION_NAMES[capture.action]} needs a key.`);
        return setCapture(null);
      }
      const taken = bindKey(capture.action, capture.slot, code);
      if (code && taken.length) {
        toast.info(`${label(code)} moved`, `It was used for ${taken.map((a) => ACTION_NAMES[a].toLowerCase()).join(' and ')}.`);
      }
      setCapture(null);
    };
    // Clicking anywhere else cancels.
    const onDown = () => setCapture(null);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [capture, bindKey, keys, label]);

  return (
    <div className={styles.bindings}>
      <p className={styles.note}>
        Click a key, then press the one you want. Esc cancels, Backspace clears one. Esc and the mouse buttons
        can&apos;t be changed.
      </p>
      {GROUPS.map((g) => (
        <div key={g.title} className={styles.bindGroup}>
          <div className={styles.bindGroupTitle}>{g.title}</div>
          {g.actions.map(([action, name]) => (
            <div key={action} className={styles.bindRow}>
              <span className={styles.bindName}>{name}</span>
              {([0, 1] as const).map((slot) => {
                const active = capture?.action === action && capture.slot === slot;
                const code = keys[action][slot];
                return (
                  <button
                    key={slot}
                    type="button"
                    className={cx(styles.keyCap, active && styles.keyCapActive, !code && styles.keyCapEmpty)}
                    aria-label={`${name}, ${slot === 0 ? 'primary' : 'secondary'} key: ${code ? label(code) : 'none'}. Press to change.`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setCapture(active ? null : { action, slot })}
                  >
                    {active ? 'Press a key…' : code ? label(code) : 'Add'}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      ))}
      <div className={styles.footer}>
        <Button variant="ghost" size="sm" onClick={resetKeys}>
          Reset keys
        </Button>
      </div>
    </div>
  );
}
